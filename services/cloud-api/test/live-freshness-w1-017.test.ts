import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { openCloudDb, type DbClient } from '../src/db/client.js';
import {seedSyntheticFixture, SEED_SCHOOL_DATE} from '../src/db/seed.js';
import { IDS } from '../src/db/ids.js';
import { buildApp } from '../src/app.js';
import { RECOMMENDED_STALE_AFTER_MS } from '../src/services/snapshotService.js';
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

type SseEvent = { event: string; data: Record<string, unknown> };

function parseSse(body: string): SseEvent[] {
  const events: SseEvent[] = [];
  const blocks = body.split('\n\n').map((b) => b.trim()).filter(Boolean);
  for (const block of blocks) {
    let event = 'message';
    const dataLines: string[] = [];
    for (const line of block.split('\n')) {
      if (line.startsWith('event:')) event = line.slice(6).trim();
      else if (line.startsWith('data:')) dataLines.push(line.slice(5).trim());
    }
    if (dataLines.length === 0) continue;
    events.push({ event, data: JSON.parse(dataLines.join('\n')) as Record<string, unknown> });
  }
  return events;
}

function assertFreshnessFields(obj: Record<string, unknown>, label: string) {
  assert.equal(typeof obj.generatedAt, 'string', `${label}.generatedAt`);
  assert.ok(!Number.isNaN(Date.parse(obj.generatedAt as string)), `${label}.generatedAt parseable`);
  assert.equal(typeof obj.serverTime, 'string', `${label}.serverTime`);
  assert.ok(!Number.isNaN(Date.parse(obj.serverTime as string)), `${label}.serverTime parseable`);
  assert.equal(obj.recommendedStaleAfterMs, RECOMMENDED_STALE_AFTER_MS, `${label}.recommendedStaleAfterMs`);
  assert.ok(obj.etag, `${label}.etag`);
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

describe('TASK-W1-017 live freshness (snapshot fields + SSE)', () => {
  it('GET snapshot includes freshness contract fields', async () => {
    const sessionId = await openSession(schoolDateOffset(1), 'w017-snap');
    const snap = await inject('GET', `/v1/sessions/${sessionId}/snapshot`, {
      actorId: IDS.userOakRcc,
      schoolId: IDS.schoolOak,
    });
    assert.equal(snap.statusCode, 200, snap.body);
    const body = snap.json() as Record<string, unknown>;
    assertFreshnessFields(body, 'snapshot');
    assert.equal(body.generatedAt, body.serverTime);
    assert.equal(snap.headers.etag, body.etag);

    const notModified = await inject('GET', `/v1/sessions/${sessionId}/snapshot`, {
      actorId: IDS.userOakRcc,
      schoolId: IDS.schoolOak,
      extraHeaders: { 'if-none-match': body.etag as string },
    });
    assert.equal(notModified.statusCode, 304);
  });

  it('SSE: open → hello + initial snapshot → ping heartbeat, then close', async () => {
    const sessionId = await openSession(schoolDateOffset(2), 'w017-sse');
    const res = await app.inject({
      method: 'GET',
      url: `/v1/sessions/${sessionId}/events?heartbeatMs=80&pollMs=200&maxDurationMs=350`,
      headers: headers(IDS.userOakRcc, IDS.schoolOak),
    });
    assert.equal(res.statusCode, 200, res.body);
    assert.match(String(res.headers['content-type'] ?? ''), /text\/event-stream/);

    const events = parseSse(res.body);
    const types = events.map((e) => e.event);
    assert.ok(types.includes('hello'), `expected hello in ${types.join(',')}`);
    assert.ok(types.includes('snapshot'), `expected snapshot in ${types.join(',')}`);
    assert.ok(types.includes('ping'), `expected ping in ${types.join(',')}`);

    const hello = events.find((e) => e.event === 'hello')!;
    assert.equal(hello.data.sessionId, sessionId);
    assert.equal(hello.data.recommendedStaleAfterMs, RECOMMENDED_STALE_AFTER_MS);
    assert.equal(hello.data.heartbeatIntervalMs, 80);
    assert.equal(hello.data.pollIntervalMs, 200);

    const initialSnap = events.find((e) => e.event === 'snapshot')!;
    assertFreshnessFields(initialSnap.data, 'sse.snapshot');
    assert.equal((initialSnap.data.session as { sessionId: string }).sessionId, sessionId);

    const ping = events.find((e) => e.event === 'ping')!;
    assert.equal(typeof ping.data.serverTime, 'string');
    assert.ok(ping.data.etag);
    assert.equal(ping.data.recommendedStaleAfterMs, RECOMMENDED_STALE_AFTER_MS);
  });

  it('SSE: emits another snapshot when etag changes after mutation', async () => {
    const sessionId = await openSession(schoolDateOffset(3), 'w017-change');

    const ssePromise = app.inject({
      method: 'GET',
      url: `/v1/sessions/${sessionId}/events?heartbeatMs=500&pollMs=80&maxDurationMs=700`,
      headers: headers(IDS.userOakRcc, IDS.schoolOak),
    });

    await new Promise((r) => setTimeout(r, 120));

    const visitRes = await inject('POST', '/v1/visits', {
      actorId: IDS.userOakRcc,
      schoolId: IDS.schoolOak,
      idem: 'w017-change-visit',
      body: {
        sessionId,
        laneId: 'lane-1',
        vehicleId: IDS.vehicleOak,
        studentIds: [IDS.studentAlice],
        queueImmediately: true,
      },
    });
    assert.equal(visitRes.statusCode, 201, visitRes.body);

    const res = await ssePromise;
    assert.equal(res.statusCode, 200, res.body);
    const events = parseSse(res.body);
    const snapshots = events.filter((e) => e.event === 'snapshot');
    assert.ok(snapshots.length >= 2, `expected ≥2 snapshots, got ${snapshots.length}: ${events.map((e) => e.event).join(',')}`);
    const etags = snapshots.map((s) => s.data.etag as string);
    assert.notEqual(etags[0], etags[etags.length - 1], 'etag should change after visit create');
    assertFreshnessFields(snapshots[snapshots.length - 1].data, 'sse.updated');
  });

  it('SSE denies cross-school session', async () => {
    const sessionId = await openSession(schoolDateOffset(4), 'w017-xschool');
    const res = await app.inject({
      method: 'GET',
      url: `/v1/sessions/${sessionId}/events?maxDurationMs=100`,
      headers: headers(IDS.userPineRcc, IDS.schoolPine),
    });
    assert.equal(res.statusCode, 404);
    assert.equal(res.json().code, 'SESSION_NOT_FOUND');
  });
});
