/**
 * INV-09 / INV-10 — reconnect must not replay stale/expired signal commands (SIMULATED).
 * W1-010 base + W1-016 expansion: epoch bump mid-queue, disconnect/reconnect, no actuation.
 * Uses device-adapters SimulatedSignalController + edge stale-command fixture.
 * Not hardware verified. Not commissioned.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { SimulatedSignalController } from '../../packages/device-adapters/src/index.ts';
import { transitionSignalCommand } from '../../packages/domain/src/states/signalCommand.ts';
import { baseCtx } from '../state-machine/helpers.ts';
import { runFixtureFile } from '../../services/edge/src/scenario-runner.ts';
import type { SignalCommandEnvelope } from '../../packages/device-adapters/src/types.ts';

function makeCmd(
  overrides: Partial<SignalCommandEnvelope> & Pick<SignalCommandEnvelope, 'commandId' | 'idempotencyKey' | 'controllerEpoch'>,
): SignalCommandEnvelope {
  return {
    tenantId: 'tenant-sim-1',
    schoolId: 'school-sim-1',
    sessionId: 'session-sim-reconnect',
    batchId: 'batch-sim-reconnect',
    desiredMovement: 'authorize_exit',
    expectedState: 'exit_green',
    interlockEvidenceRef: 'sim://interlock/reconnect',
    expiresAt: '2099-01-01T00:00:00.000Z',
    issuer: 'edge-sim',
    ...overrides,
  };
}

describe('INV-09/INV-10 reconnect without command replay (SIMULATED)', () => {
  it('queued command with old epoch is rejected after controller epoch bump (reconnect)', async () => {
    const ctrl = new SimulatedSignalController({
      deviceId: 'sim-ctrl-reconnect',
      activeControllerEpoch: 1,
    });
    await ctrl.connect();

    const queued = makeCmd({
      commandId: '55555555-5555-4555-8555-555555555501',
      controllerEpoch: 1,
      idempotencyKey: 'idem-reconnect-queued',
    });

    const newEpoch = ctrl.bumpEpoch();
    assert.equal(newEpoch, 2);

    const result = await ctrl.dispatchCommand(queued);
    assert.equal(result.ok, false);
    assert.equal(result.code, 'STALE_EPOCH');
    assert.equal(result.phase, 'rejected');
    assert.equal(result.simulationMode, true);

    await ctrl.disconnect();
  });

  it('expired command queued across reconnect is rejected (timeouts never auto-green)', async () => {
    const ctrl = new SimulatedSignalController({
      deviceId: 'sim-ctrl-expired',
      activeControllerEpoch: 3,
      now: () => new Date('2026-09-17T16:00:00.000Z'),
    });
    await ctrl.connect();

    const result = await ctrl.dispatchCommand(
      makeCmd({
        commandId: '66666666-6666-4666-8666-666666666601',
        batchId: 'batch-sim-expired',
        controllerEpoch: 3,
        expiresAt: '2026-09-17T15:00:00.000Z',
        idempotencyKey: 'idem-reconnect-expired',
        interlockEvidenceRef: 'sim://interlock/expired',
      }),
    );
    assert.equal(result.ok, false);
    assert.equal(result.code, 'COMMAND_EXPIRED');
    assert.equal(result.phase, 'rejected');
    assert.equal(result.simulationMode, true);

    await ctrl.disconnect();
  });

  it('domain signal machine rejects stale epoch and expired dispatch (INV-09/10)', () => {
    const stale = transitionSignalCommand(
      'proposed',
      'dispatch',
      baseCtx({ controllerEpoch: 1, activeControllerEpoch: 2 }),
    );
    assert.equal(stale.ok, false);
    if (!stale.ok) assert.equal(stale.code, 'STALE_EPOCH');

    const expired = transitionSignalCommand(
      'proposed',
      'dispatch',
      baseCtx({ commandExpired: true, controllerEpoch: 2, activeControllerEpoch: 2 }),
    );
    assert.equal(expired.ok, false);
    if (!expired.ok) assert.equal(expired.code, 'COMMAND_EXPIRED');
  });

  it('edge stale-command fixture rejects stale epoch and expired commands (SIMULATED)', async () => {
    const report = await runFixtureFile('stale-command.json');
    assert.equal(report.simulationMode, true);
    const stale = report.signalResults.find(
      (s) => s.commandId === '33333333-3333-4333-8333-333333333333',
    );
    const expired = report.signalResults.find(
      (s) => s.commandId === '44444444-4444-4444-8444-444444444444',
    );
    assert.ok(stale);
    assert.equal(stale!.ok, false);
    assert.equal(stale!.code, 'STALE_EPOCH');
    assert.equal(stale!.phase, 'rejected');
    assert.ok(expired);
    assert.equal(expired!.ok, false);
    assert.equal(expired!.code, 'COMMAND_EXPIRED');
    assert.equal(expired!.phase, 'rejected');
  });

  // --- W1-016 expansions ---

  it('epoch bump mid-queue rejects every pending command — no actuation (W1-016)', async () => {
    const ctrl = new SimulatedSignalController({
      deviceId: 'sim-ctrl-midqueue',
      activeControllerEpoch: 5,
    });
    await ctrl.connect();

    // Conceptual queue built before reconnect / epoch bump
    const queued: SignalCommandEnvelope[] = [
      makeCmd({
        commandId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01',
        batchId: 'batch-mid-1',
        controllerEpoch: 5,
        idempotencyKey: 'idem-mid-1',
      }),
      makeCmd({
        commandId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa02',
        batchId: 'batch-mid-2',
        controllerEpoch: 5,
        idempotencyKey: 'idem-mid-2',
      }),
      makeCmd({
        commandId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa03',
        batchId: 'batch-mid-3',
        controllerEpoch: 5,
        idempotencyKey: 'idem-mid-3',
      }),
    ];

    const bumped = ctrl.bumpEpoch();
    assert.equal(bumped, 6);

    for (const cmd of queued) {
      const result = await ctrl.dispatchCommand(cmd);
      assert.equal(result.ok, false, `command ${cmd.commandId} must not actuate`);
      assert.equal(result.code, 'STALE_EPOCH');
      assert.equal(result.phase, 'rejected');
      assert.equal(result.simulationMode, true);
      // No observed/acknowledged actuation path
      const feedback = await ctrl.readFeedback(cmd.commandId);
      assert.ok(feedback);
      assert.equal(feedback!.phase, 'rejected');
      assert.equal(feedback!.observedState, null);
    }

    await ctrl.disconnect();
  });

  it('disconnect/reconnect with epoch bump does not replay prior queued stale commands (W1-016)', async () => {
    const ctrl = new SimulatedSignalController({
      deviceId: 'sim-ctrl-disco',
      activeControllerEpoch: 10,
    });
    await ctrl.connect();

    const preDisconnect = makeCmd({
      commandId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb01',
      controllerEpoch: 10,
      idempotencyKey: 'idem-disco-pre',
    });

    // Simulate link loss before dispatch
    await ctrl.disconnect();
    assert.equal(ctrl.health().status, 'offline');

    await assert.rejects(
      () => ctrl.dispatchCommand(preDisconnect),
      /not connected/i,
      'offline controller must not actuate',
    );

    // Reconnect + epoch bump (controller restart fencing)
    await ctrl.connect();
    const newEpoch = ctrl.bumpEpoch();
    assert.equal(newEpoch, 11);
    assert.equal(ctrl.getActiveEpoch(), 11);

    const staleReplay = await ctrl.dispatchCommand(preDisconnect);
    assert.equal(staleReplay.ok, false);
    assert.equal(staleReplay.code, 'STALE_EPOCH');
    assert.equal(staleReplay.phase, 'rejected');

    // Fresh command at current epoch may acknowledge (still SIMULATED; not auto-green)
    const fresh = await ctrl.dispatchCommand(
      makeCmd({
        commandId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb02',
        controllerEpoch: 11,
        idempotencyKey: 'idem-disco-fresh',
      }),
    );
    assert.equal(fresh.ok, true);
    assert.equal(fresh.phase, 'acknowledged');
    assert.equal(fresh.feedbackPending, true);
    assert.equal(fresh.simulationMode, true);
    // INV-12-adjacent: ack ≠ observed physical success
    assert.notEqual(fresh.phase, 'observed');

    await ctrl.disconnect();
  });

  it('expired + stale mix after reconnect: neither actuates (W1-016)', async () => {
    const ctrl = new SimulatedSignalController({
      deviceId: 'sim-ctrl-mix',
      activeControllerEpoch: 7,
      now: () => new Date('2026-09-17T18:00:00.000Z'),
    });
    await ctrl.connect();
    ctrl.bumpEpoch(); // → 8 after "restart"

    const stale = await ctrl.dispatchCommand(
      makeCmd({
        commandId: 'cccccccc-cccc-4ccc-8ccc-cccccccccc01',
        controllerEpoch: 7,
        idempotencyKey: 'idem-mix-stale',
      }),
    );
    assert.equal(stale.ok, false);
    assert.equal(stale.code, 'STALE_EPOCH');

    const expired = await ctrl.dispatchCommand(
      makeCmd({
        commandId: 'cccccccc-cccc-4ccc-8ccc-cccccccccc02',
        controllerEpoch: 8,
        expiresAt: '2026-09-17T17:00:00.000Z',
        idempotencyKey: 'idem-mix-expired',
      }),
    );
    assert.equal(expired.ok, false);
    assert.equal(expired.code, 'COMMAND_EXPIRED');
    assert.equal(expired.phase, 'rejected');

    await ctrl.disconnect();
  });
});
