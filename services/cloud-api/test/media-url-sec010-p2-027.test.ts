/**
 * TASK-P2-027 / SEC-010 — Photo/media URL inventory + fail-closed ingest.
 *
 * No student-photo or object-storage fetch surface exists. evidencePointer may
 * be an opaque sim:// reference only; fetchable URLs are rejected before write.
 * SEC-010 stays open for Security re-check. Synthetic only.
 */
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { openCloudDb, type DbClient } from '../src/db/client.js';
import {seedSyntheticFixture, SEED_SCHOOL_DATE} from '../src/db/seed.js';
import { IDS } from '../src/db/ids.js';
import { buildApp } from '../src/app.js';
import type { FastifyInstance } from 'fastify';
import { authHeaders } from './helpers/authHeaders.js';
import { tableColumns, existingTables } from './helpers/dbNeutral.js';

/** Days after the seeded school-local date. UTC date-only math so DST cannot skip or duplicate a day. */
function schoolDateOffset(days: number): string {
  const [y, m, d] = SEED_SCHOOL_DATE.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

let db: DbClient;
let app: FastifyInstance;

const MEDIA_ROUTE = /\/(media|photos?|files|objects|uploads|signed-urls?)(\/|$)/i;
const MEDIA_KEY = /(photo|mediaUrl|signedUrl|imageUrl|avatar|thumbnail|presign|evidencePointer)/i;
const HTTP_URL = /^https?:\/\//i;

function headers(actorId: string, schoolId: string, idem?: string, sessionId?: string) {
  const extra = sessionId ? { 'x-session-id': sessionId } : undefined;
  return authHeaders(actorId, schoolId, idem, extra);
}

async function inject(
  method: string,
  url: string,
  opts: {
    actorId: string;
    schoolId: string;
    idem?: string;
    sessionId?: string;
    body?: unknown;
  },
) {
  return app.inject({
    method,
    url,
    headers: headers(opts.actorId, opts.schoolId, opts.idem, opts.sessionId),
    payload: opts.body as object | undefined,
  });
}

function collectMediaLeaks(value: unknown, path: string, hits: string[]): void {
  if (Array.isArray(value)) {
    value.forEach((item, index) => collectMediaLeaks(item, `${path}[${index}]`, hits));
    return;
  }
  if (value && typeof value === 'object') {
    for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
      if (MEDIA_KEY.test(key)) hits.push(`${path}.${key}`);
      if (typeof child === 'string' && HTTP_URL.test(child.trim())) {
        hits.push(`${path}.${key}=${child}`);
      }
      collectMediaLeaks(child, `${path}.${key}`, hits);
    }
  }
}

async function startStandardSession(schoolDate: string, idemPrefix: string) {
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

describe('TASK-P2-027 / SEC-010 media URL absence', () => {
  it('route table has no photo/media/object fetch paths', () => {
    const routes = app.printRoutes();
    assert.equal(MEDIA_ROUTE.test(routes), false, routes);
    assert.equal(/fastify-static|@fastify\/static/i.test(routes), false);
  });

  it('student schema has no photo column and no media_object table', async () => {
    const names = await tableColumns(db, 'student');
    assert.ok(names.includes('display_name'));
    for (const name of names) {
      assert.equal(/photo|media|image|url/i.test(name), false, name);
    }
    assert.deepEqual(await existingTables(db, ['media_object', 'student_photo']), []);
    // Guard: the neutral lookup does find a real table on this driver.
    assert.deepEqual(await existingTables(db, ['student']), ['student']);
  });

  it('guardian today, plans, and staff snapshot contain no media URLs', async () => {
    const sessionId = await startStandardSession(schoolDateOffset(1), 'p2027-snap');
    const reads = [
      await inject('GET', `/v1/parent/today?schoolDate=${schoolDateOffset(1)}`, {
        actorId: IDS.userOakGuardianAvery,
        schoolId: IDS.schoolOak,
      }),
      await inject('GET', `/v1/pickup-plans?schoolDate=${schoolDateOffset(1)}`, {
        actorId: IDS.userOakGuardianAvery,
        schoolId: IDS.schoolOak,
      }),
      await inject('GET', `/v1/sessions/${sessionId}/snapshot`, {
        actorId: IDS.userOakRcc,
        schoolId: IDS.schoolOak,
      }),
    ];
    const hits: string[] = [];
    for (const res of reads) {
      assert.equal(res.statusCode, 200, res.body);
      collectMediaLeaks(res.json(), res.url ?? 'body', hits);
    }
    assert.deepEqual(hits, []);
  });

  it('fetchable evidencePointer is rejected and not stored', async () => {
    const sessionId = await startStandardSession(schoolDateOffset(2), 'p2027-url');
    const forbidden = [
      'https://cdn.example/schools/oak/students/avery.jpg?sig=raw',
      'http://127.0.0.1/photo.png',
      'data:image/png;base64,AAAA',
      'blob:http://localhost/photo',
      '//cdn.example/student.jpg',
    ];
    for (const [index, evidencePointer] of forbidden.entries()) {
      const res = await inject('POST', '/v1/observations', {
        actorId: IDS.userOakRcc,
        schoolId: IDS.schoolOak,
        idem: `p2027-forbid-${index}`,
        sessionId,
        body: {
          deviceId: 'sim-lpr-p1p2',
          deviceSequence: 900 + index,
          observedAt: `${schoolDateOffset(2)}T21:00:00.000Z`,
          laneId: 'L1',
          observationType: 'lpr',
          plateNormalized: 'SYN001',
          simulationMode: true,
          evidencePointer,
        },
      });
      assert.equal(res.statusCode, 400, res.body);
      assert.equal(res.json().code, 'EVIDENCE_URL_FORBIDDEN');
    }
    const stored = await db.get<{ n: number }>(
      `SELECT COUNT(*) AS n FROM observation WHERE session_id = ? AND evidence_pointer LIKE 'http%'`,
      [sessionId],
    );
    assert.equal(Number(stored?.n ?? 0), 0);
  });

  it('opaque sim:// evidencePointer is still accepted and not echoed', async () => {
    const sessionId = await startStandardSession(schoolDateOffset(3), 'p2027-sim');
    const res = await inject('POST', '/v1/observations', {
      actorId: IDS.userOakRcc,
      schoolId: IDS.schoolOak,
      idem: 'p2027-sim-ok',
      sessionId,
      body: {
        deviceId: 'sim-lpr-p1p2',
        deviceSequence: 42,
        observedAt: `${schoolDateOffset(3)}T21:00:00.000Z`,
        laneId: 'L1',
        observationType: 'lpr',
        plateNormalized: 'SYN001',
        simulationMode: true,
        evidencePointer: 'sim://lpr/sim-lpr-p1p2/SYN001',
      },
    });
    assert.equal(res.statusCode, 202, res.body);
    const body = res.json() as Record<string, unknown>;
    assert.equal(body.evidencePointer, undefined);
    assert.equal(JSON.stringify(body).includes('sim://'), false);
    const row = await db.get<{ evidence_pointer: string }>(
      `SELECT evidence_pointer FROM observation WHERE id = ?`,
      [body.receiptId],
    );
    assert.equal(row?.evidence_pointer, 'sim://lpr/sim-lpr-p1p2/SYN001');
  });
});
