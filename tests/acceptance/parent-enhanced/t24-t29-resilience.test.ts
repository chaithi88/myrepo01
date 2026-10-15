/**
 * T24–T29 resilience / WAN / staff JWT (TASK-P2-028).
 * Synthetic / simulated only. Does not claim production hardware or OIDC G1.
 *
 * Catalog: docs/acceptance/T17-T30-catalog.md
 * T24 Timeout after commit — durable releaseCommit survives signal timeout
 * T25 Edge restart mid-reservation — stale epoch denied; no dual consume
 * T26 WAN failure — fail closed; no forged success
 * T27 LAN failure — fail closed
 * T28 Cloud authorization unavailable — deny Enhanced release
 * T29 Staff token expiry — expired signed JWT cannot validate/reserve/commit
 */
import assert from 'node:assert/strict';
import { describe, it, before, after } from 'node:test';
import { SimulatedSignalController } from '../../../packages/device-adapters/src/index.ts';
import { transitionStudentDismissal } from '../../../packages/domain/src/states/studentDismissal.ts';
import { transitionSignalCommand } from '../../../packages/domain/src/states/signalCommand.ts';
import { mintSyntheticToken } from '../../../services/cloud-api/src/auth/syntheticToken.js';
import {
  advanceClock,
  commitRelease,
  createStore,
  putGrant,
  reserveRelease as protoReserve,
  revokeGrant,
  type Grant,
} from '../../security/qr-reservation-protocol.ts';
import {
  IDS,
  closeHarness,
  commitConsumption,
  insertDelegationWithPresentation,
  openHarness,
  prepareEnhancedVisitBinding,
  reserveRelease,
  validateQr,
  type Harness,
} from './helpers.ts';

function makeSignalCmd(
  overrides: Partial<{
    commandId: string;
    idempotencyKey: string;
    controllerEpoch: number;
    expiresAt: string;
  }> & { commandId: string; idempotencyKey: string; controllerEpoch: number },
) {
  return {
    tenantId: 'tenant-sim-1',
    schoolId: 'school-sim-1',
    sessionId: 'session-sim-t24',
    batchId: 'batch-sim-t24',
    desiredMovement: 'authorize_exit' as const,
    expectedState: 'exit_green' as const,
    interlockEvidenceRef: 'sim://interlock/t24',
    expiresAt: overrides.expiresAt ?? '2099-01-01T00:00:00.000Z',
    issuer: 'edge-sim',
    ...overrides,
  };
}

function seedGrant(overrides: Partial<Grant> = {}): { store: ReturnType<typeof createStore>; grant: Grant } {
  const store = createStore(1_000_000, 1);
  const grant: Grant = {
    grantId: 'grant-t24',
    studentId: 'student-alice',
    schoolId: 'school-oak',
    sessionId: 'session-oak-1',
    authorizationRevision: 1,
    state: 'active',
    presentationTokenHash: 'tok-hash-t24',
    presentationExpiresAtMs: 1_000_000 + 60_000,
    ...overrides,
  };
  putGrant(store, grant);
  return { store, grant };
}

let h: Harness;

before(async () => {
  process.env.AUTH_MODE = 'signed-synthetic';
  h = await openHarness();
});

after(async () => {
  await closeHarness(h);
});

describe('T24 Timeout after commit (SIMULATED)', () => {
  it('durable releaseCommit survives post-commit signal timeout; revoke cannot cancel', () => {
    const { store, grant } = seedGrant({ grantId: 'grant-t24-timeout' });
    const res = protoReserve(store, {
      role: 'pickup_staff',
      grantId: grant.grantId,
      visitId: 'visit-t24',
      schoolId: grant.schoolId,
      sessionId: grant.sessionId,
      authorizationRevision: 1,
      edgeEpoch: 1,
      idempotencyKey: 'idem-t24-res',
    });
    assert.equal(res.ok, true);
    if (!res.ok) return;
    const c = commitRelease(store, {
      role: 'pickup_staff',
      reservationId: res.value.reservationId,
      schoolId: grant.schoolId,
      idempotencyKey: 'idem-t24-commit',
    });
    assert.equal(c.ok, true);
    if (!c.ok) return;
    const commitId = c.value.releaseCommitId;
    assert.equal(store.grants.get(grant.grantId)?.state, 'consumed');
    assert.ok(store.commits.has(commitId));

    // Post-commit signal timeout/expiry — must NOT undo commit (INV-10/INV-12)
    advanceClock(store, 120_000);
    const sig = transitionSignalCommand('proposed', 'dispatch', {
      tenantId: 't',
      schoolId: grant.schoolId,
      sessionId: grant.sessionId,
      actorId: 'staff',
      expectedVersion: 1,
      currentVersion: 1,
      idempotencyKey: 'idem-t24-sig',
      mode: 'ENHANCED_SECURITY',
      associatedWithVisit: true,
      hasReleaseHold: false,
      driverVerified: true,
      authorizationValid: true,
      controllerEpoch: 1,
      activeControllerEpoch: 1,
      commandExpired: true,
    });
    assert.equal(sig.ok, false);
    if (!sig.ok) assert.equal(sig.code, 'COMMAND_EXPIRED');

    assert.equal(store.grants.get(grant.grantId)?.state, 'consumed');
    assert.ok(store.commits.has(commitId));
    const rev = revokeGrant(store, grant.grantId);
    assert.equal(rev.ok, false);
    if (!rev.ok) assert.equal(rev.code, 'ALREADY_COMMITTED');
  });

  it('SimulatedSignalController expired command after conceptual commit does not forge cancel', async () => {
    const ctrl = new SimulatedSignalController({
      deviceId: 'sim-t24',
      activeControllerEpoch: 1,
      now: () => new Date('2026-10-02T22:00:00.000Z'),
    });
    await ctrl.connect();
    const result = await ctrl.dispatchCommand(
      makeSignalCmd({
        commandId: 'dddddddd-dddd-4ddd-8ddd-dddddddddd01',
        controllerEpoch: 1,
        expiresAt: '2026-10-02T21:00:00.000Z',
        idempotencyKey: 'idem-t24-ctrl',
      }),
    );
    assert.equal(result.ok, false);
    assert.equal(result.code, 'COMMAND_EXPIRED');
    assert.equal(result.phase, 'rejected');
    assert.equal(result.simulationMode, true);
    await ctrl.disconnect();
  });
});

describe('T25 Edge restart during reservation (SIMULATED)', () => {
  it('protocol: epoch bump mid-reservation → stale denied; no dual consume', () => {
    const { store, grant } = seedGrant({ grantId: 'grant-t25' });
    const first = protoReserve(store, {
      role: 'pickup_staff',
      grantId: grant.grantId,
      visitId: 'visit-t25',
      schoolId: grant.schoolId,
      sessionId: grant.sessionId,
      authorizationRevision: 1,
      edgeEpoch: 1,
      idempotencyKey: 'idem-t25-a',
    });
    assert.equal(first.ok, true);
    if (!first.ok) return;

    store.activeEdgeEpoch = 2; // edge restart / epoch bump

    const stale = protoReserve(store, {
      role: 'pickup_staff',
      grantId: grant.grantId,
      visitId: 'visit-t25b',
      schoolId: grant.schoolId,
      sessionId: grant.sessionId,
      authorizationRevision: 1,
      edgeEpoch: 1,
      idempotencyKey: 'idem-t25-stale',
    });
    assert.equal(stale.ok, false);
    if (!stale.ok) assert.equal(stale.code, 'STALE_EPOCH');

    // Fresh epoch may reserve; commit first reservation then second attempt → already consumed
    const c = commitRelease(store, {
      role: 'pickup_staff',
      reservationId: first.value.reservationId,
      schoolId: grant.schoolId,
      idempotencyKey: 'idem-t25-commit',
    });
    assert.equal(c.ok, true);
    const second = protoReserve(store, {
      role: 'pickup_staff',
      grantId: grant.grantId,
      visitId: 'visit-t25c',
      schoolId: grant.schoolId,
      sessionId: grant.sessionId,
      authorizationRevision: 1,
      edgeEpoch: 2,
      idempotencyKey: 'idem-t25-dual',
    });
    assert.equal(second.ok, false);
    if (!second.ok) assert.equal(second.code, 'ALREADY_CONSUMED');
  });

  it('API inject: bump edge_controller_epoch → reserve with old epoch STALE_EPOCH', async () => {
    const delId = 'eeee0025-0001-4001-8001-000000000025';
    const token = 'synth-qr-t25-epoch';
    await insertDelegationWithPresentation(h, {
      delegationId: delId,
      presentationId: 'eeee0025-0001-4001-8001-000000000125',
      opaqueToken: token,
      studentId: IDS.studentRiley,
    });
    // P2-062b: bind Riley visit_student + visit_party so STALE_EPOCH is reachable (not VISIT_MISMATCH).
    const visitId = await prepareEnhancedVisitBinding(h, {
      studentId: IDS.studentRiley,
      delegationId: delId,
    });
    await h.db.run(`UPDATE edge_controller_epoch SET epoch = 2 WHERE school_id = ?`, [IDS.schoolOak]);

    const r = await reserveRelease(h.app, {
      delegationId: delId,
      studentId: IDS.studentRiley,
      visitId,
      idem: 't25-stale-epoch',
      edgeEpoch: 1,
    });
    assert.ok([400, 409, 422].includes(r.statusCode) || r.statusCode >= 400, r.body);
    const body = r.json() as { code?: string };
    assert.equal(body.code, 'STALE_EPOCH', r.body);

    // restore seed epoch for later suites sharing harness
    await h.db.run(`UPDATE edge_controller_epoch SET epoch = 1 WHERE school_id = ?`, [IDS.schoolOak]);
  });
});

describe('T26 WAN failure (SIMULATED fail-closed)', () => {
  it('offline SimulatedSignalController rejects dispatch — no forged success', async () => {
    const ctrl = new SimulatedSignalController({
      deviceId: 'sim-t26-wan',
      activeControllerEpoch: 3,
    });
    await ctrl.connect();
    await ctrl.disconnect();
    assert.equal(ctrl.health().status, 'offline');
    await assert.rejects(
      () =>
        ctrl.dispatchCommand(
          makeSignalCmd({
            commandId: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeee01',
            controllerEpoch: 3,
            idempotencyKey: 'idem-t26',
          }),
        ),
      /not connected/i,
    );
  });
});

describe('T27 LAN failure (SIMULATED fail-closed)', () => {
  it('disconnect/reconnect with epoch bump does not replay stale LAN-queued command', async () => {
    const ctrl = new SimulatedSignalController({
      deviceId: 'sim-t27-lan',
      activeControllerEpoch: 4,
    });
    await ctrl.connect();
    const queued = makeSignalCmd({
      commandId: 'ffffffff-ffff-4fff-8fff-ffffffffff01',
      controllerEpoch: 4,
      idempotencyKey: 'idem-t27-pre',
    });
    await ctrl.disconnect();
    await ctrl.connect();
    ctrl.bumpEpoch(); // → 5
    const stale = await ctrl.dispatchCommand(queued);
    assert.equal(stale.ok, false);
    assert.equal(stale.code, 'STALE_EPOCH');
    assert.equal(stale.phase, 'rejected');
    await ctrl.disconnect();
  });
});

describe('T28 Cloud authorization unavailable (SIMULATED)', () => {
  it('Enhanced authorize_release denied when authorizationValid=false', () => {
    const denied = transitionStudentDismissal('ready_for_pickup', 'authorize_release', {
      tenantId: 't',
      schoolId: IDS.schoolOak,
      sessionId: IDS.sessionOakEnhanced,
      actorId: IDS.userOakVerifier,
      expectedVersion: 1,
      currentVersion: 1,
      idempotencyKey: 'idem-t28',
      mode: 'ENHANCED_SECURITY',
      associatedWithVisit: true,
      hasReleaseHold: false,
      driverVerified: true,
      authorizationValid: false,
      controllerEpoch: 1,
      activeControllerEpoch: 1,
      commandExpired: false,
    });
    assert.equal(denied.ok, false);
    if (!denied.ok) assert.equal(denied.code, 'AUTHORIZATION_INVALID');
  });

  it('API validate without Authorization → 401 (auth unavailable / missing)', async () => {
    const res = await h.app.inject({
      method: 'POST',
      url: '/v1/qr-presentations/validate',
      headers: {
        'content-type': 'application/json',
        'x-school-id': IDS.schoolOak,
        'idempotency-key': 't28-no-auth',
      },
      payload: { opaqueToken: 'x', visitId: IDS.visitOakEnhanced },
    });
    assert.equal(res.statusCode, 401, res.body);
  });
});

describe('T29 Staff token expiry (signed-synthetic JWT TTL)', () => {
  it('expired staff JWT cannot validate / reserve / commit', async () => {
    const delId = 'eeee0029-0001-4001-8001-000000000029';
    const token = 'synth-qr-t29-expired-staff';
    await insertDelegationWithPresentation(h, {
      delegationId: delId,
      presentationId: 'eeee0029-0001-4001-8001-000000000129',
      opaqueToken: token,
      studentId: IDS.studentRiley,
    });

    const expired = mintSyntheticToken(IDS.userOakVerifier, {
      ttlSec: 60,
      nowSec: Math.floor(Date.now() / 1000) - 3600, // issued+exp in the past
    });

    const validate = await h.app.inject({
      method: 'POST',
      url: '/v1/qr-presentations/validate',
      headers: {
        authorization: `Bearer ${expired}`,
        'x-school-id': IDS.schoolOak,
        'content-type': 'application/json',
        'idempotency-key': 't29-validate',
      },
      payload: { opaqueToken: token, visitId: IDS.visitOakEnhanced },
    });
    assert.equal(validate.statusCode, 401, validate.body);
    assert.equal(validate.json().code, 'INVALID_TOKEN');
    assert.match(String(validate.json().message), /expired/i);

    const reserve = await h.app.inject({
      method: 'POST',
      url: `/v1/delegations/${delId}/reserve-release`,
      headers: {
        authorization: `Bearer ${expired}`,
        'x-school-id': IDS.schoolOak,
        'content-type': 'application/json',
        'idempotency-key': 't29-reserve',
      },
      payload: {
        studentId: IDS.studentRiley,
        sessionId: IDS.sessionOakEnhanced,
        visitId: IDS.visitOakEnhanced,
        authorizationRevision: 1,
        edgeEpoch: 1,
      },
    });
    assert.equal(reserve.statusCode, 401, reserve.body);
    assert.equal(reserve.json().code, 'INVALID_TOKEN');

    // Commit path also rejects expired (even with fake reservation id)
    const commit = await h.app.inject({
      method: 'POST',
      url: `/v1/delegations/${delId}/commit-consumption`,
      headers: {
        authorization: `Bearer ${expired}`,
        'x-school-id': IDS.schoolOak,
        'content-type': 'application/json',
        'idempotency-key': 't29-commit',
      },
      payload: { reservationId: '00000000-0000-4000-8000-000000000099' },
    });
    assert.equal(commit.statusCode, 401, commit.body);
    assert.equal(commit.json().code, 'INVALID_TOKEN');
  });
});
