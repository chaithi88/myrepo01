import {standardPartyFixture} from './helpers/standardPartyFixture.js';
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { openCloudDb, type DbClient } from '../src/db/client.js';
import {seedSyntheticFixture, SEED_SCHOOL_DATE} from '../src/db/seed.js';
import { IDS } from '../src/db/ids.js';
import { buildApp } from '../src/app.js';
import type { FastifyInstance } from 'fastify';
import { authHeaders } from './helpers/authHeaders.js';

/** Days after the seeded school-local date. UTC date-only math so DST cannot skip or duplicate a day. */
function schoolDateOffset(days: number): string {
  const [y, m, d] = SEED_SCHOOL_DATE.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

let db: DbClient;
let app: FastifyInstance;

function headers(actorId: string, schoolId: string, idem?: string) {
  return authHeaders(actorId, schoolId, idem);
}

async function inject(
  method: string,
  url: string,
  opts: { actorId: string; schoolId: string; idem?: string; body?: unknown },
) {
  return app.inject({
    method,
    url,
    headers: headers(opts.actorId, opts.schoolId, opts.idem),
    payload: opts.body as object | undefined,
  });
}

before(async () => {
  db = await openCloudDb({
    filePath: null,
    seed: seedSyntheticFixture,
  });
  app = await buildApp(db);
  await app.ready();
});

after(async () => {
  await app.close();
  await db.close();
});

describe('cloud-api M1 persistence slice', () => {
  it('GET /health', async () => {
    const res = await app.inject({ method: 'GET', url: '/health' });
    assert.equal(res.statusCode, 200);
    assert.equal(res.json().ok, true);
    // P2-042g: health reports the driver actually opened (sqljs by default, pglite under CLOUD_DB_DRIVER=pglite); no longer hard-codes sqljs.
    assert.equal(res.json().persistence, db.driver);
    assert.ok(['sqljs', 'pglite', 'pg'].includes(res.json().persistence));
  });

  it('GET /v1/me returns membership for school scope', async () => {
    const res = await inject('GET', '/v1/me', {
      actorId: IDS.userOakRcc,
      schoolId: IDS.schoolOak,
    });
    assert.equal(res.statusCode, 200);
    assert.equal(res.json().actorId, IDS.userOakRcc);
    assert.equal(res.json().memberships[0].schoolId, IDS.schoolOak);
  });

  it('cross-school denial: Oak actor cannot use Pine school header', async () => {
    const res = await inject('GET', '/v1/me', {
      actorId: IDS.userOakRcc,
      schoolId: IDS.schoolPine,
    });
    assert.equal(res.statusCode, 403);
    assert.equal(res.json().code, 'CROSS_SCHOOL_DENIED');
  });

  it('happy path: session → visit → batch stage → handoff → authorize exit', async () => {
    const create = await inject('POST', '/v1/sessions', {
      actorId: IDS.userOakRcc,
      schoolId: IDS.schoolOak,
      idem: 'sess-create-1',
      body: {
        schoolId: IDS.schoolOak,
        schoolDate: schoolDateOffset(1),
        mode: 'STANDARD',
        policyRevision: 1,
      },
    });
    assert.equal(create.statusCode, 201, create.body);
    const session = create.json();
    assert.equal(session.mode, 'STANDARD');
    assert.equal(session.status, 'draft');
    assert.equal(session.version, 1);

    const start = await inject('POST', `/v1/sessions/${session.sessionId}/start`, {
      actorId: IDS.userOakRcc,
      schoolId: IDS.schoolOak,
      idem: 'sess-start-1',
      body: { expectedVersion: 1 },
    });
    assert.equal(start.statusCode, 200, start.body);
    assert.equal(start.json().status, 'active');
    assert.equal(start.json().version, 2);

    const visitRes = await inject('POST', '/v1/visits', {
      actorId: IDS.userOakRcc,
      schoolId: IDS.schoolOak,
      idem: 'visit-1',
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

    const batchRes = await inject('POST', '/v1/batches', {
      actorId: IDS.userOakRcc,
      schoolId: IDS.schoolOak,
      idem: 'batch-1',
      body: {
        sessionId: session.sessionId,
        laneId: 'lane-1',
        visitIds: [visit.visitId],
      },
    });
    assert.equal(batchRes.statusCode, 201, batchRes.body);
    const batch = batchRes.json();
    assert.equal(batch.state, 'forming');

    const lock = await inject('POST', `/v1/batches/${batch.batchId}/lock`, {
      actorId: IDS.userOakRcc,
      schoolId: IDS.schoolOak,
      idem: 'batch-lock-1',
      body: { expectedVersion: 1, physicalOrderConfirmed: true },
    });
    assert.equal(lock.statusCode, 200, lock.body);
    assert.equal(lock.json().state, 'locked');
    assert.equal(lock.json().version, 2);

    const stage = await inject('POST', `/v1/batches/${batch.batchId}/stage`, {
      actorId: IDS.userOakRcc,
      schoolId: IDS.schoolOak,
      idem: 'batch-stage-1',
      body: { expectedVersion: 2, studentIds: [IDS.studentAlice] },
    });
    assert.equal(stage.statusCode, 200, stage.body);
    assert.equal(stage.json().batch.state, 'staging');
    assert.equal(stage.json().dismissals[0].state, 'staging_requested');
    const dismissalId = stage.json().dismissals[0].dismissalId;

    // P2-131b: start provisions expected v1; visit bind bumps to v2; stage then v3.
    const ack = await inject('POST', `/v1/dismissals/${dismissalId}/acknowledge-staging`, {
      actorId: IDS.userOakTeacher,
      schoolId: IDS.schoolOak,
      idem: 'ack-1',
      body: { expectedVersion: 3 },
    });
    assert.equal(ack.statusCode, 200, ack.body);
    assert.equal(ack.json().state, 'staging_acknowledged');

    const ready = await inject('POST', `/v1/dismissals/${dismissalId}/ready`, {
      actorId: IDS.userOakTeacher,
      schoolId: IDS.schoolOak,
      idem: 'ready-1',
      body: { expectedVersion: 4 },
    });
    assert.equal(ready.statusCode, 200, ready.body);
    assert.equal(ready.json().state, 'ready_for_pickup');

    await standardPartyFixture(db,visit.visitId,IDS.studentAlice);
    const handoff = await inject('POST', `/v1/dismissals/${dismissalId}/handoff`, {
      actorId: IDS.userOakRcc,
      schoolId: IDS.schoolOak,
      idem: 'handoff-auth-1',
      body: { expectedVersion: 5, visitId: visit.visitId },
    });
    assert.equal(handoff.statusCode, 200, handoff.body);
    assert.equal(handoff.json().state, 'release_authorized');
    assert.ok(handoff.json().releaseCommitId);

    const physical = await inject(
      'POST',
      `/v1/dismissals/${dismissalId}/confirm-physical-handoff`,
      {
        actorId: IDS.userOakRcc,
        schoolId: IDS.schoolOak,
        idem: 'handoff-phys-1',
        body: {
          expectedVersion: 6,
          releaseCommitId: handoff.json().releaseCommitId,
        },
      },
    );
    assert.equal(physical.statusCode, 200, physical.body);
    assert.equal(physical.json().state, 'handed_over');

    const exit = await inject('POST', `/v1/batches/${batch.batchId}/authorize-exit`, {
      actorId: IDS.userOakRcc,
      schoolId: IDS.schoolOak,
      idem: 'exit-1',
      body: { expectedVersion: 3, staffMovementConfirmation: true },
    });
    assert.equal(exit.statusCode, 200, exit.body);
    assert.equal(exit.json().batch.state, 'exit_authorized');
    assert.ok(exit.json().signalCommand?.commandId);
  });

  it('duplicate Idempotency-Key replays same response', async () => {
    const body = {
      schoolId: IDS.schoolOak,
      schoolDate: schoolDateOffset(2),
      mode: 'STANDARD',
      policyRevision: 1,
    };
    const a = await inject('POST', '/v1/sessions', {
      actorId: IDS.userOakRcc,
      schoolId: IDS.schoolOak,
      idem: 'dup-session-key',
      body,
    });
    const b = await inject('POST', '/v1/sessions', {
      actorId: IDS.userOakRcc,
      schoolId: IDS.schoolOak,
      idem: 'dup-session-key',
      body,
    });
    assert.equal(a.statusCode, 201);
    assert.equal(b.statusCode, 201);
    assert.equal(a.json().sessionId, b.json().sessionId);
  });

  it('stale expectedVersion is denied with VERSION_CONFLICT', async () => {
    const create = await inject('POST', '/v1/sessions', {
      actorId: IDS.userOakRcc,
      schoolId: IDS.schoolOak,
      idem: 'stale-sess',
      body: {
        schoolId: IDS.schoolOak,
        schoolDate: schoolDateOffset(3),
        mode: 'STANDARD',
        policyRevision: 1,
      },
    });
    const sessionId = create.json().sessionId;
    await inject('POST', `/v1/sessions/${sessionId}/start`, {
      actorId: IDS.userOakRcc,
      schoolId: IDS.schoolOak,
      idem: 'stale-start-ok',
      body: { expectedVersion: 1 },
    });
    const stale = await inject('POST', `/v1/sessions/${sessionId}/start`, {
      actorId: IDS.userOakRcc,
      schoolId: IDS.schoolOak,
      idem: 'stale-start-bad',
      body: { expectedVersion: 1 },
    });
    assert.equal(stale.statusCode, 409);
    assert.equal(stale.json().code, 'VERSION_CONFLICT');
  });

  it('cannot attach Pine student to Oak visit (cross-school)', async () => {
    const create = await inject('POST', '/v1/sessions', {
      actorId: IDS.userOakRcc,
      schoolId: IDS.schoolOak,
      idem: 'xschool-sess',
      body: {
        schoolId: IDS.schoolOak,
        schoolDate: schoolDateOffset(4),
        mode: 'STANDARD',
        policyRevision: 1,
      },
    });
    const sessionId = create.json().sessionId;
    await inject('POST', `/v1/sessions/${sessionId}/start`, {
      actorId: IDS.userOakRcc,
      schoolId: IDS.schoolOak,
      idem: 'xschool-start',
      body: { expectedVersion: 1 },
    });
    const visit = await inject('POST', '/v1/visits', {
      actorId: IDS.userOakRcc,
      schoolId: IDS.schoolOak,
      idem: 'xschool-visit',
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

  it('Enhanced Security denies release without driver verification', async () => {
    const create = await inject('POST', '/v1/sessions', {
      actorId: IDS.userOakRcc,
      schoolId: IDS.schoolOak,
      idem: 'enh-sess',
      body: {
        schoolId: IDS.schoolOak,
        schoolDate: schoolDateOffset(5),
        mode: 'ENHANCED_SECURITY',
        policyRevision: 1,
      },
    });
    const sessionId = create.json().sessionId;
    await inject('POST', `/v1/sessions/${sessionId}/start`, {
      actorId: IDS.userOakRcc,
      schoolId: IDS.schoolOak,
      idem: 'enh-start',
      body: { expectedVersion: 1 },
    });
    const visitRes = await inject('POST', '/v1/visits', {
      actorId: IDS.userOakRcc,
      schoolId: IDS.schoolOak,
      idem: 'enh-visit',
      body: {
        sessionId,
        laneId: 'lane-1',
        vehicleId: IDS.vehicleOak,
        studentIds: [IDS.studentBob],
      },
    });
    assert.equal(visitRes.statusCode, 201, visitRes.body);
    const visitId = visitRes.json().visitId;

    const batchRes = await inject('POST', '/v1/batches', {
      actorId: IDS.userOakRcc,
      schoolId: IDS.schoolOak,
      idem: 'enh-batch',
      body: { sessionId, laneId: 'lane-1', visitIds: [visitId] },
    });
    await inject('POST', `/v1/batches/${batchRes.json().batchId}/lock`, {
      actorId: IDS.userOakRcc,
      schoolId: IDS.schoolOak,
      idem: 'enh-lock',
      body: { expectedVersion: 1, physicalOrderConfirmed: true },
    });
    const stage = await inject('POST', `/v1/batches/${batchRes.json().batchId}/stage`, {
      actorId: IDS.userOakRcc,
      schoolId: IDS.schoolOak,
      idem: 'enh-stage',
      body: { expectedVersion: 2, studentIds: [IDS.studentBob] },
    });
    const dismissalId = stage.json().dismissals[0].dismissalId;
    await inject('POST', `/v1/dismissals/${dismissalId}/acknowledge-staging`, {
      actorId: IDS.userOakTeacher,
      schoolId: IDS.schoolOak,
      idem: 'enh-ack',
      body: { expectedVersion: 3 },
    });
    await inject('POST', `/v1/dismissals/${dismissalId}/ready`, {
      actorId: IDS.userOakTeacher,
      schoolId: IDS.schoolOak,
      idem: 'enh-ready',
      body: { expectedVersion: 4 },
    });
    const denied = await inject('POST', `/v1/dismissals/${dismissalId}/handoff`, {
      actorId: IDS.userOakRcc,
      schoolId: IDS.schoolOak,
      idem: 'enh-handoff-denied',
      body: { expectedVersion: 5, visitId },
    });
    assert.equal(denied.statusCode, 403);
    assert.equal(denied.json().code, 'DRIVER_VERIFICATION_REQUIRED');
  });

  it('bay fields are rejected (PRD-004)', async () => {
    const res = await inject('POST', '/v1/sessions', {
      actorId: IDS.userOakRcc,
      schoolId: IDS.schoolOak,
      idem: 'bay-forbidden',
      body: {
        schoolId: IDS.schoolOak,
        schoolDate: schoolDateOffset(6),
        mode: 'STANDARD',
        policyRevision: 1,
        bayId: 'bay-9',
      },
    });
    assert.equal(res.statusCode, 400);
    assert.equal(res.json().code, 'BAY_FORBIDDEN');
  });

  it('observation duplicate device sequence returns duplicate:true', async () => {
    const create = await inject('POST', '/v1/sessions', {
      actorId: IDS.userOakRcc,
      schoolId: IDS.schoolOak,
      idem: 'obs-sess',
      body: {
        schoolId: IDS.schoolOak,
        schoolDate: schoolDateOffset(7),
        mode: 'STANDARD',
        policyRevision: 1,
      },
    });
    const sessionId = create.json().sessionId;
    await inject('POST', `/v1/sessions/${sessionId}/start`, {
      actorId: IDS.userOakRcc,
      schoolId: IDS.schoolOak,
      idem: 'obs-start',
      body: { expectedVersion: 1 },
    });
    const payload = {
      sessionId,
      deviceId: 'gate-lpr-1',
      deviceSequence: 42,
      observedAt: `${schoolDateOffset(7)}T21:00:00.000Z`,
      laneId: 'lane-1',
      observationType: 'lpr',
      plateNormalized: 'SYN001',
    };
    const a = await inject('POST', '/v1/observations', {
      actorId: IDS.userOakRcc,
      schoolId: IDS.schoolOak,
      idem: 'obs-1',
      body: payload,
    });
    const b = await inject('POST', '/v1/observations', {
      actorId: IDS.userOakRcc,
      schoolId: IDS.schoolOak,
      idem: 'obs-2',
      body: payload,
    });
    assert.equal(a.statusCode, 202);
    assert.equal(a.json().duplicate, false);
    assert.equal(b.statusCode, 202);
    assert.equal(b.json().duplicate, true);
    assert.equal(a.json().receiptId, b.json().receiptId);
  });

  it('list sessions is school-scoped', async () => {
    const oak = await inject('GET', '/v1/sessions', {
      actorId: IDS.userOakRcc,
      schoolId: IDS.schoolOak,
    });
    const pine = await inject('GET', '/v1/sessions', {
      actorId: IDS.userPineRcc,
      schoolId: IDS.schoolPine,
    });
    assert.equal(oak.statusCode, 200);
    assert.equal(pine.statusCode, 200);
    for (const s of oak.json().sessions) {
      assert.equal(s.schoolId, IDS.schoolOak);
    }
    for (const s of pine.json().sessions) {
      assert.equal(s.schoolId, IDS.schoolPine);
    }
  });
});
