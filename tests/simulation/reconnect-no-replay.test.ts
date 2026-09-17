/**
 * INV-09 / INV-10 — reconnect must not replay stale/expired signal commands (SIMULATED).
 * Uses device-adapters SimulatedSignalController + edge stale-command fixture.
 * Not hardware verified. Not commissioned.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { SimulatedSignalController } from '../../packages/device-adapters/src/index.ts';
import { transitionSignalCommand } from '../../packages/domain/src/states/signalCommand.ts';
import { baseCtx } from '../state-machine/helpers.ts';
import { runFixtureFile } from '../../services/edge/src/scenario-runner.ts';

describe('INV-09/INV-10 reconnect without command replay (SIMULATED)', () => {
  it('queued command with old epoch is rejected after controller epoch bump (reconnect)', async () => {
    const ctrl = new SimulatedSignalController({
      deviceId: 'sim-ctrl-reconnect',
      activeControllerEpoch: 1,
    });
    await ctrl.connect();

    const queued = {
      tenantId: 'tenant-sim-1',
      schoolId: 'school-sim-1',
      sessionId: 'session-sim-reconnect',
      commandId: '55555555-5555-4555-8555-555555555501',
      batchId: 'batch-sim-reconnect',
      controllerEpoch: 1,
      desiredMovement: 'authorize_exit' as const,
      expectedState: 'exit_green',
      interlockEvidenceRef: 'sim://interlock/reconnect',
      expiresAt: '2099-01-01T00:00:00.000Z',
      issuer: 'edge-sim',
      idempotencyKey: 'idem-reconnect-queued',
    };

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

    const result = await ctrl.dispatchCommand({
      tenantId: 'tenant-sim-1',
      schoolId: 'school-sim-1',
      sessionId: 'session-sim-reconnect',
      commandId: '66666666-6666-4666-8666-666666666601',
      batchId: 'batch-sim-expired',
      controllerEpoch: 3,
      desiredMovement: 'authorize_exit',
      expectedState: 'exit_green',
      interlockEvidenceRef: 'sim://interlock/expired',
      expiresAt: '2026-09-17T15:00:00.000Z',
      issuer: 'edge-sim',
      idempotencyKey: 'idem-reconnect-expired',
    });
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
});
