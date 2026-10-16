/**
 * W1-016 — Hold/retain/list/snapshot HTTP oracles (SIMULATED Oakridge/Pinecrest).
 * Exercises W1-012 routes independently of backend package tests.
 * Synthetic data only.
 */
import assert from 'node:assert/strict';
import { describe, it, before, after } from 'node:test';
import {
  IDS,
  closeHarness,
  inject,
  openHarness,
  queueVisitAndLockBatch,
  startStandardSession,
  type Harness,
} from './helpers.ts';

let h: Harness;

before(async () => {
  h = await openHarness();
});

after(async () => {
  await closeHarness(h);
});

describe('W1-016 hold / retain / list / snapshot (SIMULATED HTTP)', () => {
  it('GET /v1/batches?sessionId= lists school-scoped batches; cross-school 404', async () => {
    const sessionId = await startStandardSession(h.app, '2026-11-01', 'w1016-list');
    const locked = await queueVisitAndLockBatch(h.app, sessionId, [IDS.studentAlice], 'w1016-list');

    const listed = await inject(h.app, 'GET', `/v1/batches?sessionId=${sessionId}`, {
      actorId: IDS.userOakRcc,
      schoolId: IDS.schoolOak,
    });
    assert.equal(listed.statusCode, 200, listed.body);
    const batches = listed.json().batches as Array<{ batchId: string; state: string }>;
    assert.ok(batches.some((b) => b.batchId === locked.batchId && b.state === 'locked'));

    const denied = await inject(h.app, 'GET', `/v1/batches?sessionId=${sessionId}`, {
      actorId: IDS.userPineRcc,
      schoolId: IDS.schoolPine,
    });
    assert.equal(denied.statusCode, 404);
    assert.equal(denied.json().code, 'SESSION_NOT_FOUND');
  });

  it('POST dismissal hold → held; Idempotency-Key replay; VERSION_CONFLICT on stale', async () => {
    const sessionId = await startStandardSession(h.app, '2026-11-02', 'w1016-hold');
    const locked = await queueVisitAndLockBatch(h.app, sessionId, [IDS.studentBob], 'w1016-hold');

    const stage = await inject(h.app, 'POST', `/v1/batches/${locked.batchId}/stage`, {
      actorId: IDS.userOakRcc,
      schoolId: IDS.schoolOak,
      idem: 'w1016-hold-stage',
      body: { expectedVersion: locked.batchVersion, studentIds: [IDS.studentBob] },
    });
    assert.equal(stage.statusCode, 200, stage.body);
    const dismissalId = stage.json().dismissals[0].dismissalId as string;
    const dVersion = stage.json().dismissals[0].version as number;

    const hold = await inject(h.app, 'POST', `/v1/dismissals/${dismissalId}/hold`, {
      actorId: IDS.userOakRcc,
      schoolId: IDS.schoolOak,
      idem: 'w1016-hold-1',
      body: { expectedVersion: dVersion, reason: 'guardian delay (synthetic)' },
    });
    assert.equal(hold.statusCode, 200, hold.body);
    assert.equal(hold.json().state, 'held');
    assert.equal(hold.json().disposition, 'held');
    assert.equal(hold.json().version, dVersion + 1);

    const replay = await inject(h.app, 'POST', `/v1/dismissals/${dismissalId}/hold`, {
      actorId: IDS.userOakRcc,
      schoolId: IDS.schoolOak,
      idem: 'w1016-hold-1',
      body: { expectedVersion: dVersion, reason: 'guardian delay (synthetic)' },
    });
    assert.equal(replay.statusCode, 200);
    assert.equal(replay.json().dismissalId, hold.json().dismissalId);
    assert.equal(replay.json().version, hold.json().version);
    assert.equal(replay.json().state, 'held');

    const stale = await inject(h.app, 'POST', `/v1/dismissals/${dismissalId}/hold`, {
      actorId: IDS.userOakRcc,
      schoolId: IDS.schoolOak,
      idem: 'w1016-hold-stale',
      body: { expectedVersion: dVersion, reason: 'stale retry' },
    });
    assert.equal(stale.statusCode, 409);
    assert.equal(stale.json().code, 'VERSION_CONFLICT');
  });

  it('POST dismissal retain → dismissed_other_method; foreign staff 422 RESPONSIBLE_STAFF_INVALID (P2-050d/P2-059c)', async () => {
    const sessionId = await startStandardSession(h.app, '2026-11-03', 'w1016-retain');
    const locked = await queueVisitAndLockBatch(h.app, sessionId, [IDS.studentAlice], 'w1016-retain');

    const stage = await inject(h.app, 'POST', `/v1/batches/${locked.batchId}/stage`, {
      actorId: IDS.userOakRcc,
      schoolId: IDS.schoolOak,
      idem: 'w1016-retain-stage',
      body: { expectedVersion: locked.batchVersion, studentIds: [IDS.studentAlice] },
    });
    assert.equal(stage.statusCode, 200, stage.body);
    const dismissalId = stage.json().dismissals[0].dismissalId as string;
    const dVersion = stage.json().dismissals[0].version as number;

    const badStaff = await inject(h.app, 'POST', `/v1/dismissals/${dismissalId}/retain`, {
      actorId: IDS.userOakRcc,
      schoolId: IDS.schoolOak,
      idem: 'w1016-retain-bad-staff',
      body: {
        expectedVersion: dVersion,
        reason: 'sibling stay (synthetic)',
        responsibleStaffId: IDS.userPineRcc,
        safeDisposition: 'office_supervised',
      },
    });
    // P2-085b CONTRACT: P2-050d Coordinator ruling (retain uses hold's check) as documented in TASK-P2-059c-CODES.md:
    // "RESPONSIBLE_STAFF_INVALID | 422 | POST /dismissals/{id}/retain (and hold) | ... (NOT CROSS_SCHOOL_DENIED)".
    assert.equal(badStaff.statusCode, 422);
    assert.equal(badStaff.json().code, 'RESPONSIBLE_STAFF_INVALID');

    const retain = await inject(h.app, 'POST', `/v1/dismissals/${dismissalId}/retain`, {
      actorId: IDS.userOakRcc,
      schoolId: IDS.schoolOak,
      idem: 'w1016-retain-ok',
      body: {
        expectedVersion: dVersion,
        reason: 'sibling stay (synthetic)',
        responsibleStaffId: IDS.userOakTeacher,
        safeDisposition: 'office_supervised',
      },
    });
    assert.equal(retain.statusCode, 200, retain.body);
    assert.equal(retain.json().state, 'dismissed_other_method');
    assert.equal(retain.json().disposition, 'retained');
    assert.equal(retain.json().safeDisposition, 'office_supervised');
    assert.notEqual(retain.json().state, 'handed_over', 'retain must not mark collected');
  });

  it('POST batch hold → held; cross-school BATCH_NOT_FOUND', async () => {
    const sessionId = await startStandardSession(h.app, '2026-11-04', 'w1016-bhold');
    const locked = await queueVisitAndLockBatch(h.app, sessionId, [IDS.studentBob], 'w1016-bhold');

    const held = await inject(h.app, 'POST', `/v1/batches/${locked.batchId}/hold`, {
      actorId: IDS.userOakRcc,
      schoolId: IDS.schoolOak,
      idem: 'w1016-bhold-1',
      body: { expectedVersion: locked.batchVersion, reason: 'lane blocked (synthetic)' },
    });
    assert.equal(held.statusCode, 200, held.body);
    assert.equal(held.json().state, 'held');

    const foreign = await inject(h.app, 'POST', `/v1/batches/${locked.batchId}/hold`, {
      actorId: IDS.userPineRcc,
      schoolId: IDS.schoolPine,
      idem: 'w1016-bhold-xschool',
      body: { expectedVersion: locked.batchVersion, reason: 'nope' },
    });
    assert.equal(foreign.statusCode, 404);
    assert.equal(foreign.json().code, 'BATCH_NOT_FOUND');
  });

  it('GET session snapshot + If-None-Match 304; cross-school 404', async () => {
    const sessionId = await startStandardSession(h.app, '2026-11-05', 'w1016-snap');
    await queueVisitAndLockBatch(h.app, sessionId, [IDS.studentAlice], 'w1016-snap');

    const snap = await inject(h.app, 'GET', `/v1/sessions/${sessionId}/snapshot`, {
      actorId: IDS.userOakRcc,
      schoolId: IDS.schoolOak,
    });
    assert.equal(snap.statusCode, 200, snap.body);
    const body = snap.json();
    assert.equal(body.session.sessionId, sessionId);
    assert.ok(Array.isArray(body.visits) && body.visits.length >= 1);
    assert.ok(Array.isArray(body.batches) && body.batches.length >= 1);
    assert.ok(Array.isArray(body.dismissals));
    assert.ok(body.etag);
    assert.equal(snap.headers.etag, body.etag);

    const notModified = await inject(h.app, 'GET', `/v1/sessions/${sessionId}/snapshot`, {
      actorId: IDS.userOakRcc,
      schoolId: IDS.schoolOak,
      extraHeaders: { 'if-none-match': body.etag as string },
    });
    assert.equal(notModified.statusCode, 304);

    const denied = await inject(h.app, 'GET', `/v1/sessions/${sessionId}/snapshot`, {
      actorId: IDS.userPineRcc,
      schoolId: IDS.schoolPine,
    });
    assert.equal(denied.statusCode, 404);
    assert.equal(denied.json().code, 'SESSION_NOT_FOUND');
  });
});
