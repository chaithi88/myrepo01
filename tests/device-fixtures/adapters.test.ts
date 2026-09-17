/**
 * SIMULATED device-adapter unit tests (W1-003 / RG-007).
 * Synthetic data only — not hardware verified.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  SimulatedLprAdapter,
  SimulatedLoopAdapter,
  SimulatedRfidAdapter,
  SimulatedSignalController,
  dedupeObservations,
  detectAssociationConflicts,
  type NormalizedObservation,
} from '../../packages/device-adapters/src/index.ts';

describe('SIMULATED adapters — normalized observations', () => {
  it('RFID adapter emits schema-aligned observation with simulationMode', async () => {
    const rfid = new SimulatedRfidAdapter('sim-rfid-t1');
    await rfid.connect();
    const seen: NormalizedObservation[] = [];
    rfid.subscribeObservations((o) => seen.push(o));
    const obs = rfid.emitRead({
      laneId: 'L1',
      credentialRef: 'TAG-1',
      observedAt: '2026-09-17T15:00:00.000Z',
    });
    assert.equal(obs.simulationMode, true);
    assert.equal(obs.observationType, 'rfid');
    assert.equal(obs.deviceId, 'sim-rfid-t1');
    assert.equal(obs.deviceSequence, 0);
    assert.equal(obs.laneId, 'L1');
    assert.equal(obs.credentialRef, 'TAG-1');
    assert.equal(obs.plateNormalized, null);
    assert.equal(typeof obs.observedAt, 'string');
    assert.equal(typeof obs.receivedAt, 'string');
    assert.ok(obs.quality >= 0 && obs.quality <= 1);
    assert.equal(seen.length, 1);
    assert.equal(rfid.health().status, 'healthy');
    assert.equal(rfid.health().simulationMode, true);
    assert.equal(rfid.capabilities().simulationMode, true);
    await rfid.disconnect();
  });

  it('LPR adapter normalizes plate and labels SIMULATED', async () => {
    const lpr = new SimulatedLprAdapter('sim-lpr-t1');
    await lpr.connect();
    const obs = lpr.emitRead({
      laneId: 'L2',
      plateNormalized: 'ab c123',
      plateJurisdiction: 'TX',
      observedAt: '2026-09-17T15:00:01.000Z',
    });
    assert.equal(obs.simulationMode, true);
    assert.equal(obs.observationType, 'lpr');
    assert.equal(obs.plateNormalized, 'ABC123');
    assert.equal(obs.credentialRef, null);
    assert.equal(obs.laneId, 'L2');
    await lpr.disconnect();
  });

  it('Loop adapter emits occupancy with simulationMode', async () => {
    const loop = new SimulatedLoopAdapter('sim-loop-t1');
    await loop.connect();
    const obs = loop.emitEvent({
      laneId: 'L1',
      occupied: true,
      observedAt: '2026-09-17T15:00:02.000Z',
    });
    assert.equal(obs.simulationMode, true);
    assert.equal(obs.observationType, 'loop');
    assert.equal(obs.loopOccupied, true);
    await loop.disconnect();
  });
});

describe('SIMULATED dedupe', () => {
  it('dedupes identical credential rapid re-reads and sequence keys', () => {
    const base: NormalizedObservation = {
      deviceId: 'sim-rfid',
      deviceSequence: 1,
      observedAt: '2026-09-17T15:00:00.000Z',
      receivedAt: '2026-09-17T15:00:00.010Z',
      laneId: 'L1',
      observationType: 'rfid',
      credentialRef: 'TAG-X',
      plateNormalized: null,
      plateJurisdiction: null,
      quality: 1,
      evidencePointer: null,
      simulationMode: true,
    };
    const dupWindow: NormalizedObservation = {
      ...base,
      deviceSequence: 2,
      observedAt: '2026-09-17T15:00:00.500Z',
      receivedAt: '2026-09-17T15:00:00.510Z',
    };
    const seqReplay: NormalizedObservation = {
      ...base,
      observedAt: '2026-09-17T15:00:01.000Z',
    };
    const result = dedupeObservations([base, dupWindow, seqReplay]);
    assert.equal(result.accepted.length, 1);
    assert.equal(result.duplicates.length, 2);
  });
});

describe('SIMULATED association conflict', () => {
  it('flags RFID vs LPR disagreement for human — no auto-authorize', () => {
    const rfid: NormalizedObservation = {
      deviceId: 'sim-rfid',
      deviceSequence: 1,
      observedAt: '2026-09-17T15:00:00.000Z',
      receivedAt: '2026-09-17T15:00:00.010Z',
      laneId: 'L2',
      observationType: 'rfid',
      credentialRef: 'TAG-OTHER',
      plateNormalized: null,
      plateJurisdiction: null,
      quality: 1,
      evidencePointer: null,
      simulationMode: true,
    };
    const lpr: NormalizedObservation = {
      deviceId: 'sim-lpr',
      deviceSequence: 1,
      observedAt: '2026-09-17T15:00:00.200Z',
      receivedAt: '2026-09-17T15:00:00.210Z',
      laneId: 'L2',
      observationType: 'lpr',
      credentialRef: null,
      plateNormalized: 'NOTSAME',
      plateJurisdiction: 'TX',
      quality: 0.9,
      evidencePointer: null,
      simulationMode: true,
    };
    const conflicts = detectAssociationConflicts([rfid, lpr]);
    assert.equal(conflicts.length, 1);
    assert.equal(conflicts[0]!.requiresHumanResolution, true);
    assert.equal(conflicts[0]!.autoAuthorize, false);
    assert.equal(conflicts[0]!.simulationMode, true);
    assert.equal(conflicts[0]!.kind, 'rfid_lpr_mismatch');
  });

  it('does not conflict when synthetic PAIR:plate matches', () => {
    const rfid: NormalizedObservation = {
      deviceId: 'sim-rfid',
      deviceSequence: 1,
      observedAt: '2026-09-17T15:00:00.000Z',
      receivedAt: '2026-09-17T15:00:00.010Z',
      laneId: 'L1',
      observationType: 'rfid',
      credentialRef: 'PAIR:MATCH1',
      plateNormalized: null,
      plateJurisdiction: null,
      quality: 1,
      evidencePointer: null,
      simulationMode: true,
    };
    const lpr: NormalizedObservation = {
      deviceId: 'sim-lpr',
      deviceSequence: 1,
      observedAt: '2026-09-17T15:00:00.100Z',
      receivedAt: '2026-09-17T15:00:00.110Z',
      laneId: 'L1',
      observationType: 'lpr',
      credentialRef: null,
      plateNormalized: 'MATCH1',
      plateJurisdiction: 'TX',
      quality: 0.9,
      evidencePointer: null,
      simulationMode: true,
    };
    assert.equal(detectAssociationConflicts([rfid, lpr]).length, 0);
  });
});

describe('SIMULATED signal controller fencing', () => {
  it('rejects stale controller epoch (INV-09)', async () => {
    const ctrl = new SimulatedSignalController({
      deviceId: 'sim-ctrl',
      activeControllerEpoch: 5,
    });
    await ctrl.connect();
    const result = await ctrl.dispatchCommand({
      tenantId: 't',
      schoolId: 's',
      sessionId: 'sess',
      commandId: '33333333-3333-4333-8333-333333333333',
      batchId: 'b',
      controllerEpoch: 4,
      desiredMovement: 'authorize_exit',
      expectedState: 'exit_green',
      interlockEvidenceRef: 'sim://x',
      expiresAt: '2099-01-01T00:00:00.000Z',
      issuer: 'test',
      idempotencyKey: 'k-stale',
    });
    assert.equal(result.ok, false);
    assert.equal(result.code, 'STALE_EPOCH');
    assert.equal(result.phase, 'rejected');
    assert.equal(result.simulationMode, true);
    await ctrl.disconnect();
  });

  it('rejects expired command — timeouts never auto-green (INV-10)', async () => {
    const ctrl = new SimulatedSignalController({
      deviceId: 'sim-ctrl',
      activeControllerEpoch: 1,
      now: () => new Date('2026-09-17T16:00:00.000Z'),
    });
    await ctrl.connect();
    const result = await ctrl.dispatchCommand({
      tenantId: 't',
      schoolId: 's',
      sessionId: 'sess',
      commandId: '44444444-4444-4444-8444-444444444444',
      batchId: 'b',
      controllerEpoch: 1,
      desiredMovement: 'authorize_exit',
      expectedState: 'exit_green',
      interlockEvidenceRef: 'sim://x',
      expiresAt: '2026-09-17T15:00:00.000Z',
      issuer: 'test',
      idempotencyKey: 'k-exp',
    });
    assert.equal(result.ok, false);
    assert.equal(result.code, 'COMMAND_EXPIRED');
    assert.equal(result.phase, 'rejected');
    await ctrl.disconnect();
  });

  it('missed feedback → unverified then failed (not silent success)', async () => {
    const ctrl = new SimulatedSignalController({
      deviceId: 'sim-ctrl',
      activeControllerEpoch: 1,
      suppressFeedback: true,
      now: () => new Date('2026-09-17T15:40:00.000Z'),
    });
    await ctrl.connect();
    const dispatched = await ctrl.dispatchCommand({
      tenantId: 't',
      schoolId: 's',
      sessionId: 'sess',
      commandId: '22222222-2222-4222-8222-222222222222',
      batchId: 'b',
      controllerEpoch: 1,
      desiredMovement: 'authorize_exit',
      expectedState: 'exit_green',
      interlockEvidenceRef: 'sim://x',
      expiresAt: '2026-09-17T15:45:00.000Z',
      issuer: 'test',
      idempotencyKey: 'k-miss',
    });
    assert.equal(dispatched.ok, true);
    assert.equal(dispatched.phase, 'unverified');
    assert.equal(dispatched.code, 'FEEDBACK_MISSING');
    assert.equal(dispatched.feedbackPending, true);

    const fb = await ctrl.readFeedback(dispatched.commandId);
    assert.ok(fb);
    assert.equal(fb!.phase, 'unverified');
    assert.equal(fb!.observedAt, null);

    const failed = ctrl.failMissingFeedback(dispatched.commandId);
    assert.ok(failed);
    assert.equal(failed!.phase, 'failed');
    await ctrl.disconnect();
  });

  it('acknowledged is not observed until feedback — never infer light from write', async () => {
    const ctrl = new SimulatedSignalController({
      deviceId: 'sim-ctrl',
      activeControllerEpoch: 1,
      now: () => new Date('2026-09-17T15:10:00.000Z'),
    });
    await ctrl.connect();
    const dispatched = await ctrl.dispatchCommand({
      tenantId: 't',
      schoolId: 's',
      sessionId: 'sess',
      commandId: '11111111-1111-4111-8111-111111111111',
      batchId: 'b',
      controllerEpoch: 1,
      desiredMovement: 'authorize_exit',
      expectedState: 'exit_green',
      interlockEvidenceRef: 'sim://x',
      expiresAt: '2026-09-17T15:15:00.000Z',
      issuer: 'test',
      idempotencyKey: 'k-ack',
    });
    assert.equal(dispatched.phase, 'acknowledged');
    assert.equal(dispatched.feedbackPending, true);
    const before = await ctrl.readFeedback(dispatched.commandId);
    assert.equal(before!.phase, 'acknowledged');
    assert.equal(before!.observedAt, null);

    const observed = ctrl.observeFeedback(dispatched.commandId, 'exit_green');
    assert.equal(observed!.phase, 'observed');
    assert.ok(observed!.observedAt);
    await ctrl.disconnect();
  });
});

describe('SIMULATED signal phases — requested before ack (W1-014)', () => {
  it('emits requested phase before acknowledged', async () => {
    const phases: string[] = [];
    const ctrl = new SimulatedSignalController({
      deviceId: 'sim-ctrl-req',
      activeControllerEpoch: 1,
      now: () => new Date('2026-09-17T15:10:00.000Z'),
      onPhaseChange: (e) => phases.push(e.phase),
    });
    await ctrl.connect();
    const dispatched = await ctrl.dispatchCommand({
      tenantId: 't',
      schoolId: 's',
      sessionId: 'sess',
      commandId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      batchId: 'b',
      controllerEpoch: 1,
      desiredMovement: 'authorize_exit',
      expectedState: 'exit_green',
      interlockEvidenceRef: 'sim://x',
      expiresAt: '2026-09-17T15:15:00.000Z',
      issuer: 'test',
      idempotencyKey: 'k-requested',
    });
    assert.deepEqual(phases, ['requested', 'acknowledged']);
    assert.equal(dispatched.phase, 'acknowledged');
    assert.equal(ctrl.isActuationEnabled(), false);
    await ctrl.disconnect();
  });

  it('conflicting feedback → FEEDBACK_MISMATCH / failed', async () => {
    const ctrl = new SimulatedSignalController({
      deviceId: 'sim-ctrl-mm',
      activeControllerEpoch: 1,
      now: () => new Date('2026-09-17T15:20:00.000Z'),
    });
    await ctrl.connect();
    const dispatched = await ctrl.dispatchCommand({
      tenantId: 't',
      schoolId: 's',
      sessionId: 'sess',
      commandId: '55555555-5555-4555-8555-555555555555',
      batchId: 'b',
      controllerEpoch: 1,
      desiredMovement: 'authorize_exit',
      expectedState: 'exit_green',
      interlockEvidenceRef: 'sim://x',
      expiresAt: '2026-09-17T15:30:00.000Z',
      issuer: 'test',
      idempotencyKey: 'k-mm',
    });
    assert.equal(dispatched.phase, 'acknowledged');
    const fb = ctrl.observeFeedback(dispatched.commandId, 'exit_red');
    assert.ok(fb);
    assert.equal(fb!.phase, 'failed');
    assert.equal(fb!.observedState, 'exit_red');
    assert.equal(fb!.expectedState, 'exit_green');
    const prior = await ctrl.dispatchCommand({
      tenantId: 't',
      schoolId: 's',
      sessionId: 'sess',
      commandId: '55555555-5555-4555-8555-555555555555',
      batchId: 'b',
      controllerEpoch: 1,
      desiredMovement: 'authorize_exit',
      expectedState: 'exit_green',
      interlockEvidenceRef: 'sim://x',
      expiresAt: '2026-09-17T15:30:00.000Z',
      issuer: 'test',
      idempotencyKey: 'k-mm',
    });
    assert.equal(prior.ok, false);
    assert.equal(prior.code, 'FEEDBACK_MISMATCH');
    assert.equal(prior.phase, 'failed');
    await ctrl.disconnect();
  });

  it('hydrateFromJournal does not claim live actuation', async () => {
    const ctrl = new SimulatedSignalController({
      deviceId: 'sim-ctrl-hyd',
      activeControllerEpoch: 1,
    });
    await ctrl.connect();
    ctrl.hydrateFromJournal([
      {
        commandId: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
        phase: 'acknowledged',
        controllerEpoch: 1,
        idempotencyKey: 'k-hyd',
        expectedState: 'exit_green',
      },
    ]);
    const tracked = ctrl.listTrackedCommands();
    assert.equal(tracked.length, 1);
    assert.equal(tracked[0]!.phase, 'acknowledged');
    assert.equal(ctrl.isActuationEnabled(), false);
    await ctrl.disconnect();
  });
});
