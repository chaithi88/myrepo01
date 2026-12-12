import {linkedGuardianFixture} from './p2-126/positive-fixture.ts';
/**
 * T01 — Standard single-child happy path (SIMULATED, Oakridge synthetic seeds).
 * Oracles: INV-05 (no mandatory driver verification), INV-06 (staging ≠ handoff),
 * INV-01 (single handoff commit), INV-12 (durable outcome before success signals).
 */
import assert from 'node:assert/strict';
import { describe, it, before, after } from 'node:test';
import { IDS, closeHarness, inject, openHarness, type Harness } from './helpers.ts';
import { schoolDatesFromSeed } from './school-dates-from-seed.ts';

let h: Harness;
/** Unused school-day after the latest seed date (not a wall-clock literal). */
let schoolDate: string;

before(async () => {
  h = await openHarness();
  schoolDate = (await schoolDatesFromSeed(h.db, IDS.schoolOak, 1)).derived[0];
});

after(async () => {
  await closeHarness(h);
});

describe('T01 Standard single child happy path (SIMULATED)', () => {
  it('session → visit → batch stage → handoff → authorize-exit without driver verification', async () => {
    const create = await inject(h.app, 'POST', '/v1/sessions', {
      actorId: IDS.userOakRcc,
      schoolId: IDS.schoolOak,
      idem: 't01-sess-create',
      body: {
        schoolId: IDS.schoolOak,
        schoolDate,
        mode: 'STANDARD',
        policyRevision: 1,
      },
    });
    assert.equal(create.statusCode, 201, create.body);
    const session = create.json();
    assert.equal(session.mode, 'STANDARD');
    assert.equal(session.status, 'draft');

    const start = await inject(h.app, 'POST', `/v1/sessions/${session.sessionId}/start`, {
      actorId: IDS.userOakRcc,
      schoolId: IDS.schoolOak,
      idem: 't01-sess-start',
      body: { expectedVersion: 1 },
    });
    assert.equal(start.statusCode, 200, start.body);
    assert.equal(start.json().status, 'active');

    const visitRes = await inject(h.app, 'POST', '/v1/visits', {
      actorId: IDS.userOakRcc,
      schoolId: IDS.schoolOak,
      idem: 't01-visit',
      body: {
        sessionId: session.sessionId,
        laneId: 'lane-1',
        vehicleId: IDS.vehicleOak,
        studentIds: [IDS.studentAlice],
        queueImmediately: true,
      },
    });
    assert.equal(visitRes.statusCode, 201, visitRes.body);
    const visit = visitRes.json();
    assert.equal(visit.state, 'queued');
    assert.deepEqual(visit.studentIds, [IDS.studentAlice]);

    const batchRes = await inject(h.app, 'POST', '/v1/batches', {
      actorId: IDS.userOakRcc,
      schoolId: IDS.schoolOak,
      idem: 't01-batch',
      body: {
        sessionId: session.sessionId,
        laneId: 'lane-1',
        visitIds: [visit.visitId],
      },
    });
    assert.equal(batchRes.statusCode, 201, batchRes.body);
    const batch = batchRes.json();

    const lock = await inject(h.app, 'POST', `/v1/batches/${batch.batchId}/lock`, {
      actorId: IDS.userOakRcc,
      schoolId: IDS.schoolOak,
      idem: 't01-lock',
      body: { expectedVersion: 1, physicalOrderConfirmed: true },
    });
    assert.equal(lock.statusCode, 200, lock.body);

    const stage = await inject(h.app, 'POST', `/v1/batches/${batch.batchId}/stage`, {
      actorId: IDS.userOakRcc,
      schoolId: IDS.schoolOak,
      idem: 't01-stage',
      body: { expectedVersion: 2, studentIds: [IDS.studentAlice] },
    });
    assert.equal(stage.statusCode, 200, stage.body);
    assert.equal(stage.json().batch.state, 'staging');
    assert.equal(stage.json().dismissals[0].state, 'staging_requested');
    const dismissalId = stage.json().dismissals[0].dismissalId as string;
    // P2-131a7 §14.2/§14.6 item 3: dismissal versions are read from the latest response, never literals
    // (start provisions v1, the car visit bind makes v2, stage makes v3).
    let dismissalVersion = Number(stage.json().dismissals[0].version);

    // INV-06: staging is not handoff
    const premature = await inject(
      h.app,
      'POST',
      `/v1/dismissals/${dismissalId}/confirm-physical-handoff`,
      {
        actorId: IDS.userOakRcc, // pickup_staff — state denial not ROLE_DENIED
        schoolId: IDS.schoolOak,
        idem: 't01-premature-phys',
        body: { expectedVersion: dismissalVersion, releaseCommitId: '00000000-0000-4000-8000-000000000000' },
      },
    );
    assert.notEqual(premature.statusCode, 200, 'staging must not imply physical handoff');

    const ack = await inject(h.app, 'POST', `/v1/dismissals/${dismissalId}/acknowledge-staging`, {
      actorId: IDS.userOakTeacher,
      schoolId: IDS.schoolOak,
      idem: 't01-ack',
      body: { expectedVersion: dismissalVersion },
    });
    assert.equal(ack.statusCode, 200, ack.body);
    dismissalVersion = Number(ack.json().version);

    const ready = await inject(h.app, 'POST', `/v1/dismissals/${dismissalId}/ready`, {
      actorId: IDS.userOakTeacher,
      schoolId: IDS.schoolOak,
      idem: 't01-ready',
      body: { expectedVersion: dismissalVersion },
    });
    assert.equal(ready.statusCode, 200, ready.body);
    dismissalVersion = Number(ready.json().version);
    assert.equal(ready.json().state, 'ready_for_pickup');

    // P2-126: positive C1 fixture, independently linked guardian; no driver verification/QR.
    const guardian=await linkedGuardianFixture(h.db,IDS.studentAlice);
    const arrival=await inject(h.app,'POST',`/v1/visits/${visit.visitId}/guardian-arrival`,{actorId:IDS.userOakRcc,schoolId:IDS.schoolOak,body:{studentId:IDS.studentAlice,guardianUserId:guardian}});
    assert.equal(arrival.statusCode,200,arrival.body);
    // INV-05: Standard handoff without driver verification payload
    // HANDOFF_ROLES = pickup_staff (seed: userOakRcc); classroom_staff cannot handoff
    const handoff = await inject(h.app, 'POST', `/v1/dismissals/${dismissalId}/handoff`, {
      actorId: IDS.userOakRcc,
      schoolId: IDS.schoolOak,
      idem: 't01-handoff',
      body: { expectedVersion: dismissalVersion, visitId: visit.visitId },
    });
    assert.equal(handoff.statusCode, 200, handoff.body);
    assert.equal(handoff.json().state, 'release_authorized');
    assert.ok(handoff.json().releaseCommitId, 'INV-12: durable release commit id required');
    dismissalVersion = Number(handoff.json().version);

    const physical = await inject(
      h.app,
      'POST',
      `/v1/dismissals/${dismissalId}/confirm-physical-handoff`,
      {
        actorId: IDS.userOakRcc,
        schoolId: IDS.schoolOak,
        idem: 't01-phys',
        body: {
          expectedVersion: dismissalVersion,
          releaseCommitId: handoff.json().releaseCommitId,
        },
      },
    );
    assert.equal(physical.statusCode, 200, physical.body);
    assert.equal(physical.json().state, 'handed_over');
    dismissalVersion = Number(physical.json().version);

    // INV-01: no second handoff commit
    const second = await inject(h.app, 'POST', `/v1/dismissals/${dismissalId}/handoff`, {
      actorId: IDS.userOakRcc,
      schoolId: IDS.schoolOak,
      idem: 't01-handoff-2',
      body: { expectedVersion: dismissalVersion, visitId: visit.visitId },
    });
    assert.notEqual(second.statusCode, 200, 'no second handoff commit after handed_over');

    const exit = await inject(h.app, 'POST', `/v1/batches/${batch.batchId}/authorize-exit`, {
      actorId: IDS.userOakRcc,
      schoolId: IDS.schoolOak,
      idem: 't01-exit',
      body: { expectedVersion: 3, staffMovementConfirmation: true },
    });
    assert.equal(exit.statusCode, 200, exit.body);
    assert.equal(exit.json().batch.state, 'exit_authorized');
    assert.ok(exit.json().signalCommand?.commandId);
  });
});
