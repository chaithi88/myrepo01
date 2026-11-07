import {linkedGuardianFixture} from './p2-126/positive-fixture.ts';
/**
 * T08-adjacent — Partial pickup / per-student disposition visibility (SIMULATED).
 * Sibling/carpool-style: Alice + Bob on one Oakridge visit; Alice handed over,
 * Bob retained (and a held variant remains visible). Snapshot/list show both.
 * INV-01 (independent students), INV-07 (dispositions visible for exit gating).
 * Synthetic Oakridge seeds only.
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

describe('T08 partial pickup disposition visibility (SIMULATED)', () => {
  it('one sibling handed over + one retained — both visible in snapshot with distinct states', async () => {
    const sessionId = await startStandardSession(h.app, '2026-11-10', 't08-partial');
    const locked = await queueVisitAndLockBatch(
      h.app,
      sessionId,
      [IDS.studentAlice, IDS.studentBob],
      't08-partial',
    );

    const stage = await inject(h.app, 'POST', `/v1/batches/${locked.batchId}/stage`, {
      actorId: IDS.userOakRcc,
      schoolId: IDS.schoolOak,
      idem: 't08-stage',
      body: {
        expectedVersion: locked.batchVersion,
        studentIds: [IDS.studentAlice, IDS.studentBob],
      },
    });
    assert.equal(stage.statusCode, 200, stage.body);
    const dismissals = stage.json().dismissals as Array<{
      dismissalId: string;
      studentId: string;
      version: number;
      state: string;
    }>;
    assert.equal(dismissals.length, 2);
    const alice = dismissals.find((d) => d.studentId === IDS.studentAlice);
    const bob = dismissals.find((d) => d.studentId === IDS.studentBob);
    assert.ok(alice && bob);

    // Advance Alice through handoff → handed_over
    const ack = await inject(h.app, 'POST', `/v1/dismissals/${alice!.dismissalId}/acknowledge-staging`, {
      actorId: IDS.userOakTeacher,
      schoolId: IDS.schoolOak,
      idem: 't08-alice-ack',
      body: { expectedVersion: alice!.version },
    });
    assert.equal(ack.statusCode, 200, ack.body);

    const ready = await inject(h.app, 'POST', `/v1/dismissals/${alice!.dismissalId}/ready`, {
      actorId: IDS.userOakTeacher,
      schoolId: IDS.schoolOak,
      idem: 't08-alice-ready',
      body: { expectedVersion: Number(ack.json().version) },
    });
    assert.equal(ready.statusCode, 200, ready.body);

    // P2-126: positive C1 fixture, independently linked guardian; no driver verification/QR.
    const guardian=await linkedGuardianFixture(h.db,IDS.studentAlice);
    const arrival=await inject(h.app,'POST',`/v1/visits/${locked.visitId}/guardian-arrival`,{actorId:IDS.userOakRcc,schoolId:IDS.schoolOak,body:{studentId:IDS.studentAlice,guardianUserId:guardian}});
    assert.equal(arrival.statusCode,200,arrival.body);
    // pickup_staff (RCC) for handoff / physical — teacher is classroom_staff only
    const handoff = await inject(h.app, 'POST', `/v1/dismissals/${alice!.dismissalId}/handoff`, {
      actorId: IDS.userOakRcc,
      schoolId: IDS.schoolOak,
      idem: 't08-alice-handoff',
      body: { expectedVersion: Number(ready.json().version), visitId: locked.visitId },
    });
    assert.equal(handoff.statusCode, 200, handoff.body);
    assert.ok(handoff.json().releaseCommitId);

    const physical = await inject(
      h.app,
      'POST',
      `/v1/dismissals/${alice!.dismissalId}/confirm-physical-handoff`,
      {
        actorId: IDS.userOakRcc,
        schoolId: IDS.schoolOak,
        idem: 't08-alice-phys',
        body: {
          expectedVersion: Number(handoff.json().version),
          releaseCommitId: handoff.json().releaseCommitId,
        },
      },
    );
    assert.equal(physical.statusCode, 200, physical.body);
    assert.equal(physical.json().state, 'handed_over');

    // Bob retained (not collected) — sibling stay / office supervised
    const retain = await inject(h.app, 'POST', `/v1/dismissals/${bob!.dismissalId}/retain`, {
      actorId: IDS.userOakRcc,
      schoolId: IDS.schoolOak,
      idem: 't08-bob-retain',
      body: {
        expectedVersion: bob!.version,
        reason: 'partial pickup — sibling retained (synthetic)',
        responsibleStaffId: IDS.userOakTeacher,
        safeDisposition: 'office_supervised',
      },
    });
    assert.equal(retain.statusCode, 200, retain.body);
    assert.equal(retain.json().state, 'dismissed_other_method');
    assert.equal(retain.json().disposition, 'retained');
    assert.notEqual(retain.json().state, 'handed_over');

    // Snapshot visibility: both students still listed with independent states
    const snap = await inject(h.app, 'GET', `/v1/sessions/${sessionId}/snapshot`, {
      actorId: IDS.userOakRcc,
      schoolId: IDS.schoolOak,
    });
    assert.equal(snap.statusCode, 200, snap.body);
    const snapDismissals = snap.json().dismissals as Array<{
      dismissalId: string;
      studentId: string;
      state: string;
    }>;
    const snapAlice = snapDismissals.find((d) => d.studentId === IDS.studentAlice);
    const snapBob = snapDismissals.find((d) => d.studentId === IDS.studentBob);
    assert.ok(snapAlice, 'Alice must remain visible in snapshot');
    assert.ok(snapBob, 'Bob (retained sibling) must remain visible in snapshot');
    assert.equal(snapAlice!.state, 'handed_over');
    assert.equal(snapBob!.state, 'dismissed_other_method');

    const listed = await inject(h.app, 'GET', `/v1/batches?sessionId=${sessionId}`, {
      actorId: IDS.userOakRcc,
      schoolId: IDS.schoolOak,
    });
    assert.equal(listed.statusCode, 200);
    assert.ok(
      (listed.json().batches as Array<{ batchId: string }>).some((b) => b.batchId === locked.batchId),
    );
  });

  it('held sibling remains visible while other progresses — per-student independence', async () => {
    const sessionId = await startStandardSession(h.app, '2026-11-11', 't08-held');
    const locked = await queueVisitAndLockBatch(
      h.app,
      sessionId,
      [IDS.studentAlice, IDS.studentBob],
      't08-held',
    );

    const stage = await inject(h.app, 'POST', `/v1/batches/${locked.batchId}/stage`, {
      actorId: IDS.userOakRcc,
      schoolId: IDS.schoolOak,
      idem: 't08-held-stage',
      body: {
        expectedVersion: locked.batchVersion,
        studentIds: [IDS.studentAlice, IDS.studentBob],
      },
    });
    assert.equal(stage.statusCode, 200, stage.body);
    const dismissals = stage.json().dismissals as Array<{
      dismissalId: string;
      studentId: string;
      version: number;
    }>;
    const alice = dismissals.find((d) => d.studentId === IDS.studentAlice)!;
    const bob = dismissals.find((d) => d.studentId === IDS.studentBob)!;

    const holdBob = await inject(h.app, 'POST', `/v1/dismissals/${bob.dismissalId}/hold`, {
      actorId: IDS.userOakRcc,
      schoolId: IDS.schoolOak,
      idem: 't08-held-bob',
      body: { expectedVersion: bob.version, reason: 'wait for guardian (synthetic)' },
    });
    assert.equal(holdBob.statusCode, 200, holdBob.body);
    assert.equal(holdBob.json().state, 'held');
    assert.equal(holdBob.json().disposition, 'held');

    // Alice can still be acknowledged independently
    const ackAlice = await inject(
      h.app,
      'POST',
      `/v1/dismissals/${alice.dismissalId}/acknowledge-staging`,
      {
        actorId: IDS.userOakTeacher,
        schoolId: IDS.schoolOak,
        idem: 't08-held-alice-ack',
        body: { expectedVersion: alice.version },
      },
    );
    assert.equal(ackAlice.statusCode, 200, ackAlice.body);
    assert.equal(ackAlice.json().state, 'staging_acknowledged');

    const snap = await inject(h.app, 'GET', `/v1/sessions/${sessionId}/snapshot`, {
      actorId: IDS.userOakRcc,
      schoolId: IDS.schoolOak,
    });
    assert.equal(snap.statusCode, 200, snap.body);
    const snapDismissals = snap.json().dismissals as Array<{
      studentId: string;
      state: string;
    }>;
    assert.equal(snapDismissals.find((d) => d.studentId === IDS.studentBob)?.state, 'held');
    assert.equal(
      snapDismissals.find((d) => d.studentId === IDS.studentAlice)?.state,
      'staging_acknowledged',
    );
  });
});
