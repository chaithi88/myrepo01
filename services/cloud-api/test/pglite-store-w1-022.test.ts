/**
 * W1-022: meaningful suite under PGlite (in-memory).
 * Proves seed, school scope, INV-01 unique dismissal, version conflict, and
 * single-process parallel await races. Does NOT prove multi-connection FOR UPDATE.
 */
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { openCloudDb, type DbClient } from '../src/db/client.js';
import {seedSyntheticFixture, SEED_SCHOOL_DATE} from '../src/db/seed.js';
import { IDS } from '../src/db/ids.js';
import { buildApp } from '../src/app.js';
import type { FastifyInstance } from 'fastify';
import { v4 as uuidv4 } from 'uuid';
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
    driver: 'pglite',
    pgliteMemory: true,
    seed: seedSyntheticFixture,
  });
  app = await buildApp(db);
  await app.ready();
});

after(async () => {
  await app.close();
  await db.close();
});

describe('W1-022 PGlite store', () => {
  it('health reports pglite driver', async () => {
    const res = await app.inject({ method: 'GET', url: '/health' });
    assert.equal(res.statusCode, 200);
    assert.equal(res.json().persistence, 'pglite');
  });

  it('seed: GET /v1/me returns Oak membership roles', async () => {
    const res = await inject('GET', '/v1/me', {
      actorId: IDS.userOakRcc,
      schoolId: IDS.schoolOak,
    });
    assert.equal(res.statusCode, 200);
    assert.ok(res.json().memberships[0].roles.includes('rcc_operator'));
  });

  it('school scope: cross-school denied', async () => {
    const res = await inject('GET', '/v1/me', {
      actorId: IDS.userOakRcc,
      schoolId: IDS.schoolPine,
    });
    assert.equal(res.statusCode, 403);
    assert.equal(res.json().code, 'CROSS_SCHOOL_DENIED');
  });

  it('version conflict on stale expectedVersion', async () => {
    const create = await inject('POST', '/v1/sessions', {
      actorId: IDS.userOakRcc,
      schoolId: IDS.schoolOak,
      idem: `pglite-sess-${Date.now()}`,
      body: {
        schoolId: IDS.schoolOak,
        schoolDate: schoolDateOffset(1),
        mode: 'STANDARD',
        policyRevision: 1,
      },
    });
    assert.equal(create.statusCode, 201);
    const sessionId = create.json().sessionId;

    const start = await inject('POST', `/v1/sessions/${sessionId}/start`, {
      actorId: IDS.userOakRcc,
      schoolId: IDS.schoolOak,
      idem: `pglite-start-${Date.now()}`,
      body: { expectedVersion: 1 },
    });
    assert.equal(start.statusCode, 200);
    assert.equal(start.json().version, 2);

    const stale = await inject('POST', `/v1/sessions/${sessionId}/start`, {
      actorId: IDS.userOakRcc,
      schoolId: IDS.schoolOak,
      idem: `pglite-stale-${Date.now()}`,
      body: { expectedVersion: 1 },
    });
    assert.equal(stale.statusCode, 409);
    assert.equal(stale.json().code, 'VERSION_CONFLICT');
  });

  it('INV-01: UNIQUE (session_id, student_id) on student_dismissal', async () => {
    const create = await inject('POST', '/v1/sessions', {
      actorId: IDS.userOakRcc,
      schoolId: IDS.schoolOak,
      idem: `pglite-inv-sess-${Date.now()}`,
      body: {
        schoolId: IDS.schoolOak,
        schoolDate: schoolDateOffset(2),
        mode: 'STANDARD',
        policyRevision: 1,
      },
    });
    assert.equal(create.statusCode, 201);
    const sessionId = create.json().sessionId;

    const insertSql = `INSERT INTO student_dismissal
      (id, tenant_id, school_id, session_id, student_id, state, version)
     VALUES (?, ?, ?, ?, ?, 'expected', 1)`;
    await db.run(insertSql, [
      uuidv4(),
      IDS.tenant,
      IDS.schoolOak,
      sessionId,
      IDS.studentAlice,
    ]);

    let denied = false;
    try {
      await db.run(insertSql, [
        uuidv4(),
        IDS.tenant,
        IDS.schoolOak,
        sessionId,
        IDS.studentAlice,
      ]);
    } catch {
      denied = true;
    }
    assert.equal(denied, true, 'second insert for same session+student must fail (INV-01)');
  });

  it('single-process parallel awaits on one PGlite connection', async () => {
    const create = await inject('POST', '/v1/sessions', {
      actorId: IDS.userOakRcc,
      schoolId: IDS.schoolOak,
      idem: `pglite-race-sess-${Date.now()}`,
      body: {
        schoolId: IDS.schoolOak,
        schoolDate: schoolDateOffset(3),
        mode: 'STANDARD',
        policyRevision: 1,
      },
    });
    const sessionId = create.json().sessionId;
    const stamp = Date.now();

    const [a, b] = await Promise.all([
      inject('POST', `/v1/sessions/${sessionId}/start`, {
        actorId: IDS.userOakRcc,
        schoolId: IDS.schoolOak,
        idem: `pglite-race-a-${stamp}`,
        body: { expectedVersion: 1 },
      }),
      inject('POST', `/v1/sessions/${sessionId}/start`, {
        actorId: IDS.userOakRcc,
        schoolId: IDS.schoolOak,
        idem: `pglite-race-b-${stamp}`,
        body: { expectedVersion: 1 },
      }),
    ]);

    const ok = [a, b].filter((r) => r.statusCode === 200).length;
    const conflict = [a, b].filter((r) => r.statusCode === 409).length;
    // Optimistic version CAS: exactly one winner under serialized single-connection execution.
    assert.equal(ok, 1, `expected one success, got ${a.statusCode}/${b.statusCode}`);
    assert.equal(conflict, 1, `expected one VERSION_CONFLICT, got ${a.statusCode}/${b.statusCode}`);
  });
});
