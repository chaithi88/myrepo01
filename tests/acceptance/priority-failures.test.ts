/**
 * W1-010 priority failure oracles (SIMULATED Oakridge/Pinecrest).
 * 1) Duplicate arrival/observation (INV-08)
 * 2) Wrong school / tenant scope (INV-03)
 * 3) Stale version / optimistic concurrency
 * 4) Blocked/held denial (domain RELEASE_HOLD + API denials)
 */
import assert from 'node:assert/strict';
import { describe, it, before, after } from 'node:test';
import { transitionStudentDismissal } from '../../packages/domain/src/states/studentDismissal.ts';
import { baseCtx } from '../state-machine/helpers.ts';
import {
  IDS,
  closeHarness,
  inject,
  openHarness,
  startStandardSession,
  type Harness,
} from './helpers.ts';
import { observedAtOnSchoolDate, schoolDatesFromSeed } from './school-dates-from-seed.ts';

let h: Harness;
/** Unused school-days after the latest seed date (not wall-clock literals). */
let days: string[];

before(async () => {
  h = await openHarness();
  days = (await schoolDatesFromSeed(h.db, IDS.schoolOak, 5)).derived;
});

after(async () => {
  await closeHarness(h);
});

describe('INV-08 duplicate arrival / observation (SIMULATED)', () => {
  it('duplicate deviceId+deviceSequence returns duplicate:true and does not create a second visit', async () => {
    const sessionId = await startStandardSession(h.app, days[0], 'w1010-dup');
    const payload = {
      sessionId,
      deviceId: 'sim-lpr-qa-dup',
      deviceSequence: 77,
      observedAt: observedAtOnSchoolDate(days[0]),
      laneId: 'L1',
      observationType: 'lpr',
      plateNormalized: 'SYN001',
      plateJurisdiction: 'TX',
      quality: 0.9,
      simulationMode: true,
    };

    const a = await inject(h.app, 'POST', '/v1/observations', {
      actorId: IDS.userOakRcc,
      schoolId: IDS.schoolOak,
      idem: 'w1010-dup-a',
      body: payload,
    });
    const b = await inject(h.app, 'POST', '/v1/observations', {
      actorId: IDS.userOakRcc,
      schoolId: IDS.schoolOak,
      idem: 'w1010-dup-b',
      body: payload,
    });

    assert.equal(a.statusCode, 202, a.body);
    assert.equal(b.statusCode, 202, b.body);
    assert.equal(a.json().duplicate, false);
    assert.equal(b.json().duplicate, true);
    assert.equal(a.json().receiptId, b.json().receiptId);
    assert.equal(a.json().visitId, b.json().visitId);
    assert.equal(a.json().autoAuthorize, false);
    assert.equal(b.json().autoAuthorize, false);

    const visitCount = await h.db.get<{ c: number }>(
      `SELECT COUNT(*) AS c FROM vehicle_visit WHERE session_id = ? AND school_id = ?`,
      [sessionId, IDS.schoolOak],
    );
    assert.equal(Number(visitCount?.c ?? 0), 1, 'INV-08: no duplicate visit from replayed observation');

    const obsCount = await h.db.get<{ c: number }>(
      `SELECT COUNT(*) AS c FROM observation WHERE session_id = ? AND device_id = ? AND device_sequence = ?`,
      [sessionId, 'sim-lpr-qa-dup', 77],
    );
    assert.equal(Number(obsCount?.c ?? 0), 1, 'INV-08: single durable observation row');
  });
});

describe('INV-03 wrong school / tenant scope (SIMULATED)', () => {
  it('Oak actor with Pine school header is denied', async () => {
    const res = await inject(h.app, 'GET', '/v1/me', {
      actorId: IDS.userOakRcc,
      schoolId: IDS.schoolPine,
    });
    assert.equal(res.statusCode, 403);
    assert.equal(res.json().code, 'CROSS_SCHOOL_DENIED');
  });

  it('Pine actor cannot ingest into Oak session', async () => {
    const sessionId = await startStandardSession(h.app, days[1], 'w1010-xschool');
    const res = await inject(h.app, 'POST', '/v1/observations', {
      actorId: IDS.userPineRcc,
      schoolId: IDS.schoolPine,
      idem: 'w1010-xschool-obs',
      body: {
        sessionId,
        deviceId: 'sim-lpr-xschool',
        deviceSequence: 1,
        observedAt: observedAtOnSchoolDate(days[1]),
        laneId: 'L1',
        observationType: 'lpr',
        plateNormalized: 'SYN001',
        simulationMode: true,
      },
    });
    assert.equal(res.statusCode, 404);
    assert.equal(res.json().code, 'SESSION_NOT_FOUND');
  });

  it('cannot attach Pine student to Oak visit', async () => {
    const sessionId = await startStandardSession(h.app, days[2], 'w1010-xstudent');
    const visit = await inject(h.app, 'POST', '/v1/visits', {
      actorId: IDS.userOakRcc,
      schoolId: IDS.schoolOak,
      idem: 'w1010-xstudent-visit',
      body: {
        sessionId,
        laneId: 'lane-1',
        vehicleId: IDS.vehicleOak,
        studentIds: [IDS.studentCarol],
      },
    });
    assert.equal(visit.statusCode, 403);
    assert.equal(visit.json().code, 'CROSS_SCHOOL_DENIED');
  });
});

describe('Stale version / optimistic concurrency (SIMULATED)', () => {
  it('stale expectedVersion is denied with VERSION_CONFLICT and no state regress', async () => {
    const create = await inject(h.app, 'POST', '/v1/sessions', {
      actorId: IDS.userOakRcc,
      schoolId: IDS.schoolOak,
      idem: 'w1010-stale-create',
      body: {
        schoolId: IDS.schoolOak,
        schoolDate: days[3],
        mode: 'STANDARD',
        policyRevision: 1,
      },
    });
    assert.equal(create.statusCode, 201, create.body);
    const sessionId = create.json().sessionId as string;

    const ok = await inject(h.app, 'POST', `/v1/sessions/${sessionId}/start`, {
      actorId: IDS.userOakRcc,
      schoolId: IDS.schoolOak,
      idem: 'w1010-stale-ok',
      body: { expectedVersion: 1 },
    });
    assert.equal(ok.statusCode, 200, ok.body);
    assert.equal(ok.json().status, 'active');
    assert.equal(ok.json().version, 2);

    const stale = await inject(h.app, 'POST', `/v1/sessions/${sessionId}/start`, {
      actorId: IDS.userOakRcc,
      schoolId: IDS.schoolOak,
      idem: 'w1010-stale-bad',
      body: { expectedVersion: 1 },
    });
    assert.equal(stale.statusCode, 409);
    assert.equal(stale.json().code, 'VERSION_CONFLICT');

    const row = await h.db.get<{ status: string; version: number }>(
      `SELECT status, version FROM dismissal_session WHERE id = ?`,
      [sessionId],
    );
    assert.equal(row?.status, 'active');
    assert.equal(Number(row?.version), 2);
  });
});

describe('Blocked / held denial (SIMULATED)', () => {
  it('domain RELEASE_HOLD blocks authorize_release and confirm_handoff (no regress)', () => {
    const authorize = transitionStudentDismissal(
      'ready_for_pickup',
      'authorize_release',
      baseCtx({
        mode: 'STANDARD',
        hasReleaseHold: true,
        associatedWithVisit: true,
      }),
    );
    assert.equal(authorize.ok, false);
    if (!authorize.ok) assert.equal(authorize.code, 'RELEASE_HOLD');

    const handoff = transitionStudentDismissal(
      'release_authorized',
      'confirm_handoff',
      baseCtx({
        mode: 'STANDARD',
        hasReleaseHold: true,
        associatedWithVisit: true,
      }),
    );
    assert.equal(handoff.ok, false);
    if (!handoff.ok) assert.equal(handoff.code, 'RELEASE_HOLD');
  });

  it('bay fields are rejected (PRD-004) — prohibited side effect none', async () => {
    const res = await inject(h.app, 'POST', '/v1/sessions', {
      actorId: IDS.userOakRcc,
      schoolId: IDS.schoolOak,
      idem: 'w1010-bay',
      body: {
        schoolId: IDS.schoolOak,
        schoolDate: days[4],
        mode: 'STANDARD',
        policyRevision: 1,
        bayId: 'bay-9',
      },
    });
    assert.equal(res.statusCode, 400);
    assert.equal(res.json().code, 'BAY_FORBIDDEN');
  });
});
