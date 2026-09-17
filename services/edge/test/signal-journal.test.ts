/**
 * SIMULATED signal durable journal + failure paths (W1-014).
 * Asserts: missing feedback, mismatch, expired, stale epoch — never silent success.
 */
import assert from 'node:assert/strict';
import { describe, it, afterEach } from 'node:test';
import { existsSync, rmSync } from 'node:fs';
import { SimulatedSignalController } from '@rideguard/device-adapters';
import { DurableEventLog } from '../src/durable-event-log.ts';
import { SignalDispatcher } from '../src/signal-dispatcher.ts';
import { EdgeHost } from '../src/edge-host.ts';
import { buildEdgeHttpApp } from '../src/http-server.ts';
import { loadEdgeConfig } from '../src/config.ts';
import { ObservationPipeline } from '../src/observation-pipeline.ts';
import { tempDataDir } from './helpers.ts';

const dirs: string[] = [];

afterEach(() => {
  for (const d of dirs.splice(0)) {
    if (existsSync(d)) rmSync(d, { recursive: true, force: true });
  }
});

function baseCmd(overrides: Record<string, unknown> = {}) {
  return {
    tenantId: 'tenant-sim-1',
    schoolId: 'school-sim-1',
    sessionId: 'session-sim',
    commandId: '11111111-1111-4111-8111-111111111101',
    batchId: 'batch-1',
    controllerEpoch: 1,
    desiredMovement: 'authorize_exit' as const,
    expectedState: 'exit_green',
    interlockEvidenceRef: 'sim://interlock',
    expiresAt: '2099-01-01T00:00:00.000Z',
    issuer: 'edge-sim',
    idempotencyKey: 'idem-base',
    ...overrides,
  };
}

describe('Signal durable journal (SIMULATED W1-014)', () => {
  it('journals requested then acknowledged; persist survives reload; no auto-replay', async () => {
    const dataDir = tempDataDir('rg-sig-');
    dirs.push(dataDir);
    const log = new DurableEventLog({ dataDir });
    const controller = new SimulatedSignalController({
      deviceId: 'sim-sig',
      activeControllerEpoch: 1,
      now: () => new Date('2026-09-17T15:00:00.000Z'),
    });
    await controller.connect();
    const dispatcher = new SignalDispatcher({ controller, journal: log });

    const result = await dispatcher.dispatch(
      baseCmd({
        commandId: '11111111-1111-4111-8111-111111111101',
        idempotencyKey: 'idem-happy',
        expiresAt: '2026-09-17T16:00:00.000Z',
      }),
    );
    assert.equal(result.phase, 'acknowledged');
    assert.equal(result.simulationMode, true);

    const phases = log.signalPhases('11111111-1111-4111-8111-111111111101');
    assert.ok(phases.length >= 2);
    assert.equal(phases[0]!.phase, 'requested');
    assert.equal(phases[1]!.phase, 'acknowledged');
    assert.equal(phases[0]!.actuationEnabled, false);

    const observed = dispatcher.observeFeedback(
      '11111111-1111-4111-8111-111111111101',
      'exit_green',
    );
    assert.equal(observed!.phase, 'observed');
    assert.ok(log.signalPhases('11111111-1111-4111-8111-111111111101').some((p) => p.phase === 'observed'));

    // Restart: reload journal, hydrate, do NOT auto-replay
    const log2 = new DurableEventLog({ dataDir });
    assert.ok(log2.signalPhases().length >= 3);
    const controller2 = new SimulatedSignalController({
      deviceId: 'sim-sig',
      activeControllerEpoch: 1,
    });
    await controller2.connect();
    const dispatcher2 = new SignalDispatcher({ controller: controller2, journal: log2 });
    const hydrate = dispatcher2.hydrateFromJournal();
    assert.equal(hydrate.skippedReplay, true);
    assert.ok(hydrate.hydratedCommands >= 1);
    // No extra dispatch happened — journal length unchanged after hydrate
    const afterHydrate = log2.signalPhases().length;
    assert.equal(afterHydrate, log.signalPhases().length);
    await controller.disconnect();
    await controller2.disconnect();
  });

  it('missing feedback → unverified then FEEDBACK_TIMEOUT failed (never silent success)', async () => {
    const dataDir = tempDataDir('rg-sig-miss-');
    dirs.push(dataDir);
    const log = new DurableEventLog({ dataDir });
    const controller = new SimulatedSignalController({
      deviceId: 'sim-sig',
      activeControllerEpoch: 1,
      suppressFeedback: true,
      now: () => new Date('2026-09-17T15:40:00.000Z'),
    });
    await controller.connect();
    const dispatcher = new SignalDispatcher({ controller, journal: log });
    const cmdId = '22222222-2222-4222-8222-222222222201';
    const dispatched = await dispatcher.dispatch(
      baseCmd({
        commandId: cmdId,
        idempotencyKey: 'idem-miss',
        expiresAt: '2026-09-17T15:45:00.000Z',
      }),
    );
    assert.equal(dispatched.phase, 'unverified');
    assert.equal(dispatched.code, 'FEEDBACK_MISSING');
    assert.notEqual(dispatched.phase, 'observed');

    const failed = dispatcher.failMissingFeedback(cmdId);
    assert.equal(failed!.phase, 'failed');
    const phases = log.signalPhases(cmdId);
    assert.ok(phases.some((p) => p.phase === 'requested'));
    assert.ok(phases.some((p) => p.phase === 'unverified' && p.code === 'FEEDBACK_MISSING'));
    assert.ok(phases.some((p) => p.phase === 'failed' && p.code === 'FEEDBACK_TIMEOUT'));
    // Never auto-green
    assert.ok(!phases.some((p) => p.phase === 'observed'));
    await controller.disconnect();
  });

  it('conflicting feedback → FEEDBACK_MISMATCH / failed', async () => {
    const dataDir = tempDataDir('rg-sig-mm-');
    dirs.push(dataDir);
    const log = new DurableEventLog({ dataDir });
    const controller = new SimulatedSignalController({
      deviceId: 'sim-sig',
      activeControllerEpoch: 1,
      now: () => new Date('2026-09-17T15:20:00.000Z'),
    });
    await controller.connect();
    const dispatcher = new SignalDispatcher({ controller, journal: log });
    const cmdId = '55555555-5555-4555-8555-555555555501';
    await dispatcher.dispatch(
      baseCmd({
        commandId: cmdId,
        idempotencyKey: 'idem-mm',
        expectedState: 'exit_green',
        expiresAt: '2026-09-17T15:30:00.000Z',
      }),
    );
    const fb = dispatcher.observeFeedback(cmdId, 'exit_red');
    assert.equal(fb!.phase, 'failed');
    assert.equal(fb!.observedState, 'exit_red');
    const mismatch = log.signalPhases(cmdId).find((p) => p.code === 'FEEDBACK_MISMATCH');
    assert.ok(mismatch);
    assert.equal(mismatch!.phase, 'failed');
    assert.notEqual(mismatch!.phase, 'observed');
    await controller.disconnect();
  });

  it('expired command → COMMAND_EXPIRED reject (INV-10); never auto-green', async () => {
    const dataDir = tempDataDir('rg-sig-exp-');
    dirs.push(dataDir);
    const log = new DurableEventLog({ dataDir });
    const controller = new SimulatedSignalController({
      deviceId: 'sim-sig',
      activeControllerEpoch: 1,
      now: () => new Date('2026-09-17T16:00:00.000Z'),
    });
    await controller.connect();
    const dispatcher = new SignalDispatcher({ controller, journal: log });
    const cmdId = '44444444-4444-4444-8444-444444444401';
    const result = await dispatcher.dispatch(
      baseCmd({
        commandId: cmdId,
        idempotencyKey: 'idem-exp',
        expiresAt: '2026-09-17T15:00:00.000Z',
      }),
    );
    assert.equal(result.ok, false);
    assert.equal(result.code, 'COMMAND_EXPIRED');
    assert.equal(result.phase, 'rejected');
    const phases = log.signalPhases(cmdId);
    assert.equal(phases[0]!.phase, 'requested');
    assert.equal(phases[1]!.phase, 'rejected');
    assert.equal(phases[1]!.code, 'COMMAND_EXPIRED');
    await controller.disconnect();
  });

  it('stale controller epoch → STALE_EPOCH reject (INV-09)', async () => {
    const dataDir = tempDataDir('rg-sig-stale-');
    dirs.push(dataDir);
    const log = new DurableEventLog({ dataDir });
    const controller = new SimulatedSignalController({
      deviceId: 'sim-sig',
      activeControllerEpoch: 5,
      now: () => new Date('2026-09-17T15:50:00.000Z'),
    });
    await controller.connect();
    const dispatcher = new SignalDispatcher({ controller, journal: log });
    const cmdId = '33333333-3333-4333-8333-333333333301';
    const result = await dispatcher.dispatch(
      baseCmd({
        commandId: cmdId,
        idempotencyKey: 'idem-stale',
        controllerEpoch: 4,
        expiresAt: '2026-09-17T16:00:00.000Z',
      }),
    );
    assert.equal(result.ok, false);
    assert.equal(result.code, 'STALE_EPOCH');
    assert.equal(result.phase, 'rejected');
    const phases = log.signalPhases(cmdId);
    assert.ok(phases.some((p) => p.phase === 'requested'));
    assert.ok(phases.some((p) => p.phase === 'rejected' && p.code === 'STALE_EPOCH'));
    await controller.disconnect();
  });

  it('restart does not auto-replay expired or stale commands to actuators', async () => {
    const dataDir = tempDataDir('rg-sig-noreplay-');
    dirs.push(dataDir);
    const log1 = new DurableEventLog({ dataDir });
    const ctrl1 = new SimulatedSignalController({
      deviceId: 'sim-sig',
      activeControllerEpoch: 1,
      now: () => new Date('2026-09-17T16:00:00.000Z'),
    });
    await ctrl1.connect();
    const d1 = new SignalDispatcher({ controller: ctrl1, journal: log1 });
    await d1.dispatch(
      baseCmd({
        commandId: '44444444-4444-4444-8444-444444444499',
        idempotencyKey: 'idem-noreplay-exp',
        expiresAt: '2020-01-01T00:00:00.000Z',
      }),
    );
    await ctrl1.disconnect();

    const log2 = new DurableEventLog({ dataDir });
    const ctrl2 = new SimulatedSignalController({
      deviceId: 'sim-sig',
      activeControllerEpoch: 1,
      now: () => new Date('2026-09-17T16:00:00.000Z'),
    });
    await ctrl2.connect();
    let dispatchCalls = 0;
    const original = ctrl2.dispatchCommand.bind(ctrl2);
    ctrl2.dispatchCommand = async (cmd) => {
      dispatchCalls += 1;
      return original(cmd);
    };
    const d2 = new SignalDispatcher({ controller: ctrl2, journal: log2 });
    const hydrate = d2.hydrateFromJournal();
    assert.equal(hydrate.skippedReplay, true);
    assert.equal(dispatchCalls, 0, 'hydrate must not call dispatchCommand');
    const latest = log2.latestSignalPhaseByCommand().get('44444444-4444-4444-8444-444444444499');
    assert.equal(latest?.phase, 'rejected');
    assert.equal(latest?.code, 'COMMAND_EXPIRED');
    await ctrl2.disconnect();
  });

  it('EdgeHost health reports actuationEnabled:false; HTTP signal routes journal phases', async () => {
    const dataDir = tempDataDir('rg-sig-http-');
    dirs.push(dataDir);
    const log = new DurableEventLog({ dataDir });
    const host = new EdgeHost({
      eventLog: log,
      signalJournal: log,
      controllerEpoch: 1,
      now: () => new Date('2026-09-17T15:10:00.000Z'),
    });
    await host.start();
    assert.equal(host.health().actuationEnabled, false);

    const config = loadEdgeConfig({ dataDir, signalActuationEnabled: false });
    const pipeline = new ObservationPipeline(log);
    const app = await buildEdgeHttpApp({
      config,
      pipeline,
      log,
      host,
      signals: host.signals,
    });
    await app.ready();

    const health = await app.inject({ method: 'GET', url: '/health' });
    assert.equal(health.statusCode, 200);
    assert.equal(health.json().actuationEnabled, false);
    assert.equal(health.json().simulationMode, true);

    const cmd = baseCmd({
      commandId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01',
      idempotencyKey: 'idem-http',
      expiresAt: '2026-09-17T15:20:00.000Z',
    });
    const disp = await app.inject({
      method: 'POST',
      url: '/v1/local/signals/dispatch',
      payload: cmd,
    });
    assert.equal(disp.statusCode, 202);
    const body = disp.json();
    assert.equal(body.phase, 'acknowledged');
    assert.equal(body.actuationEnabled, false);
    assert.ok(body.journaledPhases.some((p: { phase: string }) => p.phase === 'requested'));
    assert.ok(body.journaledPhases.some((p: { phase: string }) => p.phase === 'acknowledged'));

    const fb = await app.inject({
      method: 'POST',
      url: '/v1/local/signals/feedback',
      payload: {
        commandId: cmd.commandId,
        kind: 'observe',
        observedState: 'exit_green',
      },
    });
    assert.equal(fb.statusCode, 200);
    assert.equal(fb.json().phase, 'observed');

    await app.close();
    await host.stop();
  });
});
