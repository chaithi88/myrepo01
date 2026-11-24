/**
 * TASK-P2-021b / SEC-008 — Staff live-read role gate on session SSE + snapshot.
 * Guardian must not receive schoolwide live aggregate; staff OK; cross-school still 404.
 */
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { openCloudDb, type DbClient } from '../src/db/client.js';
import {seedSyntheticFixture, SEED_SCHOOL_DATE} from '../src/db/seed.js';
import { IDS } from '../src/db/ids.js';
import { buildApp } from '../src/app.js';
import type { FastifyInstance } from 'fastify';
import { mintTestToken } from './helpers/authHeaders.js';

/** Days after the seeded school-local date. UTC date-only math so DST cannot skip or duplicate a day. */
function schoolDateOffset(days: number): string {
  const [y, m, d] = SEED_SCHOOL_DATE.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

let db: DbClient;
let app: FastifyInstance;

function headers(actorId: string, schoolId: string, idem?: string) {
  const h: Record<string, string> = {
    authorization: `Bearer ${mintTestToken(actorId)}`,
    'x-school-id': schoolId,
    'content-type': 'application/json',
  };
  if (idem) h['idempotency-key'] = idem;
  return h;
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

before(async () => {
  db = await openCloudDb({ filePath: null, seed: seedSyntheticFixture });
  app = await buildApp(db);
  await app.ready();
});

after(async () => {
  await app.close();
  await db.close();
});

describe('TASK-P2-021b / SEC-008 live-read role gates', () => {
  it('guardian (Avery) denied ROLE_DENIED on snapshot — no schoolwide body', async () => {
    const sessionId = await openSession(schoolDateOffset(1), 'p2021b-g-snap');
    const res = await inject('GET', `/v1/sessions/${sessionId}/snapshot`, {
      actorId: IDS.userOakGuardianAvery,
      schoolId: IDS.schoolOak,
    });
    assert.equal(res.statusCode, 403, res.body);
    assert.equal(res.json().code, 'ROLE_DENIED');
    assert.ok(!('visits' in (res.json() as object)), 'must not return visits aggregate');
    assert.ok(!('session' in (res.json() as object)), 'must not return session aggregate');
  });

  it('guardian (Avery) denied ROLE_DENIED on SSE events — no stream body', async () => {
    const sessionId = await openSession(schoolDateOffset(2), 'p2021b-g-sse');
    const res = await app.inject({
      method: 'GET',
      url: `/v1/sessions/${sessionId}/events?maxDurationMs=100`,
      headers: headers(IDS.userOakGuardianAvery, IDS.schoolOak),
    });
    assert.equal(res.statusCode, 403, res.body);
    assert.equal(res.json().code, 'ROLE_DENIED');
    const ct = String(res.headers['content-type'] ?? '');
    assert.ok(!/text\/event-stream/i.test(ct), `must not open SSE stream, got content-type=${ct}`);
    assert.ok(!String(res.body).includes('event:'), 'must not emit SSE event frames');
    assert.ok(!String(res.body).includes('"visits"'), 'must not leak schoolwide visits');
  });

  it('staff (Oak RCC) snapshot 200 with aggregate', async () => {
    const sessionId = await openSession(schoolDateOffset(3), 'p2021b-rcc-snap');
    const res = await inject('GET', `/v1/sessions/${sessionId}/snapshot`, {
      actorId: IDS.userOakRcc,
      schoolId: IDS.schoolOak,
    });
    assert.equal(res.statusCode, 200, res.body);
    const body = res.json() as { session: { sessionId: string }; visits: unknown[]; etag: string };
    assert.equal(body.session.sessionId, sessionId);
    assert.ok(Array.isArray(body.visits));
    assert.ok(body.etag);
  });

  it('staff (Oak RCC) SSE stream opens (hello + snapshot)', async () => {
    const sessionId = await openSession(schoolDateOffset(4), 'p2021b-rcc-sse');
    const res = await app.inject({
      method: 'GET',
      url: `/v1/sessions/${sessionId}/events?heartbeatMs=80&pollMs=200&maxDurationMs=250`,
      headers: headers(IDS.userOakRcc, IDS.schoolOak),
    });
    assert.equal(res.statusCode, 200, res.body);
    assert.match(String(res.headers['content-type'] ?? ''), /text\/event-stream/);
    assert.ok(res.body.includes('event: hello'), 'expected hello');
    assert.ok(res.body.includes('event: snapshot'), 'expected snapshot');
  });

  it('cross-school staff still SESSION_NOT_FOUND on SSE (regression)', async () => {
    const sessionId = await openSession(schoolDateOffset(5), 'p2021b-xschool-sse');
    const res = await app.inject({
      method: 'GET',
      url: `/v1/sessions/${sessionId}/events?maxDurationMs=100`,
      headers: headers(IDS.userPineRcc, IDS.schoolPine),
    });
    assert.equal(res.statusCode, 404, res.body);
    assert.equal(res.json().code, 'SESSION_NOT_FOUND');
  });

  it('cross-school staff still SESSION_NOT_FOUND on snapshot (regression)', async () => {
    const sessionId = await openSession(schoolDateOffset(6), 'p2021b-xschool-snap');
    const res = await inject('GET', `/v1/sessions/${sessionId}/snapshot`, {
      actorId: IDS.userPineRcc,
      schoolId: IDS.schoolPine,
    });
    assert.equal(res.statusCode, 404, res.body);
    assert.equal(res.json().code, 'SESSION_NOT_FOUND');
  });
});
