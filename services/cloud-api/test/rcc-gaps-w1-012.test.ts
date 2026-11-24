import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { openCloudDb, type DbClient } from '../src/db/client.js';
import {seedSyntheticFixture, SEED_SCHOOL_DATE} from '../src/db/seed.js';
import { IDS } from '../src/db/ids.js';
import { buildApp } from '../src/app.js';
import type { FastifyInstance } from 'fastify';
import { authHeaders, mintTestToken } from './helpers/authHeaders.js';

/** Days after the seeded school-local date. UTC date-only math so DST cannot skip or duplicate a day. */
function schoolDateOffset(days: number): string {
  const [y, m, d] = SEED_SCHOOL_DATE.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

let db: DbClient;
let app: FastifyInstance;

function headers(actorId: string, schoolId: string, idem?: string, extra?: Record<string, string>) {
  const h: Record<string, string> = {
    authorization: `Bearer ${mintTestToken(actorId)}`,
    'x-school-id': schoolId,
    'content-type': 'application/json',
    ...extra,
  };
  if (idem) h['idempotency-key'] = idem;
  return h;
}

async function inject(
  method: string,
  url: string,
  opts: {
    actorId: string;
    schoolId: string;
    idem?: string;
    body?: unknown;
    extraHeaders?: Record<string, string>;
  },
) {
  return app.inject({
    method,
    url,
    headers: headers(opts.actorId, opts.schoolId, opts.idem, opts.extraHeaders),
    payload: opts.body as object | undefined,
  });
}

async function openSession(schoolDate: string, idemPrefix: string) {
  const create = await inject('POST', '/v1/sessions', {
    actorId: IDS.userOakRcc,
    schoolId: IDS.schoolOak,
    idem: `${idemPrefix}-create`,
    body: {
      schoolId: IDS.schoolOak,
      schoolDate,
      mode: 'STANDARD',
      policyRevision: 1,
    },
  });
  assert.equal(create.statusCode, 201, create.body);
  const sessionId = create.json().sessionId as string;
  const start = await inject('POST', `/v1/sessions/${sessionId}/start`, {
    actorId: IDS.userOakRcc,
    schoolId: IDS.schoolOak,
    idem: `${idemPrefix}-start`,
    body: { expectedVersion: 1 },
  });
  assert.equal(start.statusCode, 200, start.body);
  return sessionId;
}

async function queueVisit(sessionId: string, studentId: string, idem: string) {
  const visitRes = await inject('POST', '/v1/visits', {
    actorId: IDS.userOakRcc,
    schoolId: IDS.schoolOak,
    idem,
    body: {
      sessionId,
      laneId: 'lane-1',
      vehicleId: IDS.vehicleOak,
      studentIds: [studentId],
      queueImmediately: true,
    },
  });
  assert.equal(visitRes.statusCode, 201, visitRes.body);
  return visitRes.json() as { visitId: string; state: string };
}

async function createLockedBatch(sessionId: string, visitId: string, idemPrefix: string) {
  const batchRes = await inject('POST', '/v1/batches', {
    actorId: IDS.userOakRcc,
    schoolId: IDS.schoolOak,
    idem: `${idemPrefix}-batch`,
    body: { sessionId, laneId: 'lane-1', visitIds: [visitId] },
  });
  assert.equal(batchRes.statusCode, 201, batchRes.body);
  const batch = batchRes.json() as { batchId: string; version: number; state: string };
  const lock = await inject('POST', `/v1/batches/${batch.batchId}/lock`, {
    actorId: IDS.userOakRcc,
    schoolId: IDS.schoolOak,
    idem: `${idemPrefix}-lock`,
    body: { expectedVersion: batch.version, physicalOrderConfirmed: true },
  });
  assert.equal(lock.statusCode, 200, lock.body);
  return lock.json() as { batchId: string; version: number; state: string };
}

before(async () => {
  db = await openCloudDb({ filePath: null, seed: seedSyntheticFixture });
  app = await buildApp(db);
  await app.ready();
});

after(async () => {
  await app.close();
  await db.close();
});

describe('TASK-W1-012 RCC API gaps (hold/retain, list batches, snapshot)', () => {
  it('GET /v1/batches?sessionId= lists school-scoped batches', async () => {
    const sessionId = await openSession(schoolDateOffset(1), 'w012-list');
    const visit = await queueVisit(sessionId, IDS.studentAlice, 'w012-list-visit');
    const batch = await createLockedBatch(sessionId, visit.visitId, 'w012-list');

    const listed = await inject('GET', `/v1/batches?sessionId=${sessionId}`, {
      actorId: IDS.userOakRcc,
      schoolId: IDS.schoolOak,
    });
    assert.equal(listed.statusCode, 200, listed.body);
    const batches = listed.json().batches as Array<{ batchId: string; state: string }>;
    assert.ok(batches.some((b) => b.batchId === batch.batchId && b.state === 'locked'));

    const denied = await inject('GET', `/v1/batches?sessionId=${sessionId}`, {
      actorId: IDS.userPineRcc,
      schoolId: IDS.schoolPine,
    });
    assert.equal(denied.statusCode, 404);
    assert.equal(denied.json().code, 'SESSION_NOT_FOUND');
  });

  it('POST dismissal hold → held; stale version 409; idempotent replay', async () => {
    const sessionId = await openSession(schoolDateOffset(2), 'w012-hold');
    const visit = await queueVisit(sessionId, IDS.studentBob, 'w012-hold-visit');
    const batch = await createLockedBatch(sessionId, visit.visitId, 'w012-hold');
    const stage = await inject('POST', `/v1/batches/${batch.batchId}/stage`, {
      actorId: IDS.userOakRcc,
      schoolId: IDS.schoolOak,
      idem: 'w012-hold-stage',
      body: { expectedVersion: batch.version, studentIds: [IDS.studentBob] },
    });
    assert.equal(stage.statusCode, 200, stage.body);
    const dismissalId = stage.json().dismissals[0].dismissalId as string;
    const dVersion = stage.json().dismissals[0].version as number;

    const hold = await inject('POST', `/v1/dismissals/${dismissalId}/hold`, {
      actorId: IDS.userOakRcc,
      schoolId: IDS.schoolOak,
      idem: 'w012-hold-1',
      body: { expectedVersion: dVersion, reason: 'guardian delay' },
    });
    assert.equal(hold.statusCode, 200, hold.body);
    assert.equal(hold.json().state, 'held');
    assert.equal(hold.json().disposition, 'held');
    assert.equal(hold.json().version, dVersion + 1);

    const replay = await inject('POST', `/v1/dismissals/${dismissalId}/hold`, {
      actorId: IDS.userOakRcc,
      schoolId: IDS.schoolOak,
      idem: 'w012-hold-1',
      body: { expectedVersion: dVersion, reason: 'guardian delay' },
    });
    assert.equal(replay.statusCode, 200);
    assert.equal(replay.json().dismissalId, hold.json().dismissalId);
    assert.equal(replay.json().version, hold.json().version);

    const stale = await inject('POST', `/v1/dismissals/${dismissalId}/hold`, {
      actorId: IDS.userOakRcc,
      schoolId: IDS.schoolOak,
      idem: 'w012-hold-stale',
      body: { expectedVersion: dVersion, reason: 'again' },
    });
    assert.equal(stale.statusCode, 409);
    assert.equal(stale.json().code, 'VERSION_CONFLICT');
  });

  it('POST dismissal retain → dismissed_other_method; wrong-school staff denied', async () => {
    const sessionId = await openSession(schoolDateOffset(3), 'w012-retain');
    const visit = await queueVisit(sessionId, IDS.studentAlice, 'w012-retain-visit');
    const batch = await createLockedBatch(sessionId, visit.visitId, 'w012-retain');
    const stage = await inject('POST', `/v1/batches/${batch.batchId}/stage`, {
      actorId: IDS.userOakRcc,
      schoolId: IDS.schoolOak,
      idem: 'w012-retain-stage',
      body: { expectedVersion: batch.version, studentIds: [IDS.studentAlice] },
    });
    const dismissalId = stage.json().dismissals[0].dismissalId as string;
    const dVersion = stage.json().dismissals[0].version as number;

    const badStaff = await inject('POST', `/v1/dismissals/${dismissalId}/retain`, {
      actorId: IDS.userOakRcc,
      schoolId: IDS.schoolOak,
      idem: 'w012-retain-bad-staff',
      body: {
        expectedVersion: dVersion,
        reason: 'sibling stay',
        responsibleStaffId: IDS.userPineRcc,
        safeDisposition: 'office_supervised',
      },
    });
    // P2-050d: other-school responsible staff → 422 RESPONSIBLE_STAFF_INVALID, matching hold.
    assert.equal(badStaff.statusCode, 422);
    assert.equal(badStaff.json().code, 'RESPONSIBLE_STAFF_INVALID');

    const retain = await inject('POST', `/v1/dismissals/${dismissalId}/retain`, {
      actorId: IDS.userOakRcc,
      schoolId: IDS.schoolOak,
      idem: 'w012-retain-ok',
      body: {
        expectedVersion: dVersion,
        reason: 'sibling stay',
        responsibleStaffId: IDS.userOakTeacher,
        safeDisposition: 'office_supervised',
      },
    });
    assert.equal(retain.statusCode, 200, retain.body);
    assert.equal(retain.json().state, 'dismissed_other_method');
    assert.equal(retain.json().disposition, 'retained');
    assert.equal(retain.json().safeDisposition, 'office_supervised');
  });

  it('POST batch hold → held; cross-school denial on foreign batch', async () => {
    const sessionId = await openSession(schoolDateOffset(4), 'w012-bhold');
    const visit = await queueVisit(sessionId, IDS.studentBob, 'w012-bhold-visit');
    const batch = await createLockedBatch(sessionId, visit.visitId, 'w012-bhold');

    const held = await inject('POST', `/v1/batches/${batch.batchId}/hold`, {
      actorId: IDS.userOakRcc,
      schoolId: IDS.schoolOak,
      idem: 'w012-bhold-1',
      body: { expectedVersion: batch.version, reason: 'lane blocked' },
    });
    assert.equal(held.statusCode, 200, held.body);
    assert.equal(held.json().state, 'held');

    const foreign = await inject('POST', `/v1/batches/${batch.batchId}/hold`, {
      actorId: IDS.userPineRcc,
      schoolId: IDS.schoolPine,
      idem: 'w012-bhold-xschool',
      body: { expectedVersion: batch.version, reason: 'nope' },
    });
    assert.equal(foreign.statusCode, 404);
    assert.equal(foreign.json().code, 'BATCH_NOT_FOUND');
  });

  it('GET session snapshot is poll-friendly with etag / 304', async () => {
    const sessionId = await openSession(schoolDateOffset(5), 'w012-snap');
    const visit = await queueVisit(sessionId, IDS.studentAlice, 'w012-snap-visit');
    await createLockedBatch(sessionId, visit.visitId, 'w012-snap');

    const snap = await inject('GET', `/v1/sessions/${sessionId}/snapshot`, {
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

    const notModified = await inject('GET', `/v1/sessions/${sessionId}/snapshot`, {
      actorId: IDS.userOakRcc,
      schoolId: IDS.schoolOak,
      extraHeaders: { 'if-none-match': body.etag as string },
    });
    assert.equal(notModified.statusCode, 304);

    const denied = await inject('GET', `/v1/sessions/${sessionId}/snapshot`, {
      actorId: IDS.userPineRcc,
      schoolId: IDS.schoolPine,
    });
    assert.equal(denied.statusCode, 404);
    assert.equal(denied.json().code, 'SESSION_NOT_FOUND');
  });
});
