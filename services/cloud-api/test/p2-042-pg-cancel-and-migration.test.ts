/**
 * TASK-P2-042 Postgres-shaped checks. In-memory PGlite only; no TCP port, no demo database.
 *  - P2-040 cancel defect: isActiveInterval must compare instants. pg returns TIMESTAMPTZ as a
 *    JS Date, and String(Date) sorted after ISO strings, so a current relationship looked future.
 *  - Migration 0013 is additive and idempotent on a database that predates it.
 * Who may cancel is unchanged.
 */
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { openCloudDb, type DbClient } from '../src/db/client.js';
import { seedSyntheticFixture, SEED_SCHOOL_DATE } from '../src/db/seed.js';
import { IDS } from '../src/db/ids.js';
import { buildApp } from '../src/app.js';
import type { FastifyInstance } from 'fastify';
import { authHeaders } from './helpers/authHeaders.js';
import { isActiveInterval } from '../src/services/guardianService.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '../../..');
const MIGRATION_SQL = fs.readFileSync(
  path.join(REPO_ROOT, 'database/migrations/0013_p2_042_session_close.sql'),
  'utf8',
);

let db: DbClient;
let app: FastifyInstance;

function inject(method: string, url: string, actorId: string, idem: string | undefined, body?: unknown) {
  return app.inject({
    method,
    url,
    headers: authHeaders(actorId, IDS.schoolOak, idem),
    payload: body as object | undefined,
  });
}

before(async () => {
  db = await openCloudDb({ driver: 'pglite', pgliteMemory: true, seed: seedSyntheticFixture });
  app = await buildApp(db);
  await app.ready();
});

after(async () => {
  await app.close();
  await db.close();
});

describe('P2-042 isActiveInterval compares instants', () => {
  it('treats pg Date objects and ISO strings the same way', () => {
    const now = new Date('2026-10-09T17:00:00.000Z');
    const past = new Date('2026-09-01T05:00:00.000Z');
    const future = new Date('2026-12-01T05:00:00.000Z');
    // The old string comparison got this wrong: "Tue Sep 01 2026 ..." > "2026-10-09T..." is true.
    assert.equal(String(past) > now.toISOString(), true);
    assert.equal(isActiveInterval(past, null, now.toISOString()), true);
    assert.equal(isActiveInterval(past.toISOString(), null, now.toISOString()), true);
    assert.equal(isActiveInterval(past, future, now), true);
    assert.equal(isActiveInterval(future, null, now.toISOString()), false);
    assert.equal(isActiveInterval(future.toISOString(), null, now.toISOString()), false);
    assert.equal(isActiveInterval(past, past, now.toISOString()), false);
    assert.equal(isActiveInterval(past, now, now.toISOString()), false, 'to is exclusive');
    assert.equal(isActiveInterval(now, null, now.toISOString()), true, 'from is inclusive');
    assert.equal(isActiveInterval('not-a-date', null, now.toISOString()), false, 'fails closed');
    assert.equal(isActiveInterval(past, 'not-a-date', now.toISOString()), false, 'fails closed');
  });
});

describe('P2-042 guardian cancel on Postgres (PGlite)', { concurrency: 1 }, () => {
  it('relationship effective_from comes back as a Date, like node-postgres', async () => {
    const row = await db.get<{ effective_from: unknown }>(
      `SELECT effective_from FROM guardian_student_relationship WHERE id = ?`,
      [IDS.relAveryJordan],
    );
    assert.ok(row?.effective_from instanceof Date, `got ${typeof row?.effective_from}`);
  });

  it('guardian cancels own pending request (was 403 RELATIONSHIP_REQUIRED); others still cannot', async () => {
    const created = await inject('POST', `/v1/pickup-plans/${IDS.studentJordan}/change-requests`, IDS.userOakGuardianAvery, 'p2042-pg-create', {
      schoolDate: SEED_SCHOOL_DATE,
      toMethod: 'bus',
      reason: 'synthetic bus request',
      forceCutoffClass: 'cutoff-passed-school-review',
    });
    assert.equal(created.statusCode, 201, created.body);
    const change = created.json().changeRequest as { changeRequestId: string; version: number; disposition: string };
    assert.equal(change.disposition, 'pending_school_review');

    const otherGuardian = await inject(
      'POST',
      `/v1/pickup-plan-change-requests/${change.changeRequestId}/cancel`,
      IDS.userOakGuardianCasey,
      'p2042-pg-cancel-casey',
      { expectedVersion: change.version, reason: 'not mine' },
    );
    assert.equal(otherGuardian.statusCode, 403, otherGuardian.body);

    const rcc = await inject(
      'POST',
      `/v1/pickup-plan-change-requests/${change.changeRequestId}/cancel`,
      IDS.userOakRcc,
      'p2042-pg-cancel-rcc',
      { expectedVersion: change.version, reason: 'staff' },
    );
    assert.equal(rcc.statusCode, 403, rcc.body);

    const res = await inject(
      'POST',
      `/v1/pickup-plan-change-requests/${change.changeRequestId}/cancel`,
      IDS.userOakGuardianAvery,
      'p2042-pg-cancel-avery',
      { expectedVersion: change.version, reason: 'keeping car pickup' },
    );
    assert.equal(res.statusCode, 200, res.body);
    assert.equal(res.json().changeRequest.disposition, 'cancelled');
  });
});

describe('P2-042 migration 0013 is additive on Postgres', { concurrency: 1 }, () => {
  it('has no drops, rewrites, or NOT NULL columns added to existing tables', () => {
    const code = MIGRATION_SQL.split('\n').filter((l) => !l.trim().startsWith('--')).join('\n');
    assert.equal(/\bDROP\b|\bTRUNCATE\b|\bDELETE\s+FROM\b|\bUPDATE\s+\w+\s+SET\b|\bRENAME\b|ALTER\s+COLUMN/i.test(code), false);
    for (const m of code.matchAll(/ADD COLUMN IF NOT EXISTS\s+\w+\s+([^;]+);/gi)) {
      assert.equal(/NOT NULL/i.test(m[1]!), false, `nullable column expected: ${m[0]}`);
    }
    const creates = [...code.matchAll(/CREATE (TABLE|INDEX)\s+(IF NOT EXISTS\s+)?/gi)];
    assert.ok(creates.length >= 6);
    for (const c of creates) assert.ok(c[2], `CREATE without IF NOT EXISTS: ${c[0]}`);
  });

  it('applies twice onto a pre-0013 database without touching existing rows', async () => {
    const before = await db.all(`SELECT id, state, version FROM student_dismissal ORDER BY id`);
    const casesBefore = await db.all(`SELECT id, state, version FROM exception_case ORDER BY id`);
    // Simulate the preserved demo DB, which predates 0013.
    await db.exec(`
      DROP TABLE IF EXISTS visit_disassociation;
      DROP TABLE IF EXISTS exception_secondary_approval;
      DROP TABLE IF EXISTS session_closure_report;
      ALTER TABLE student_dismissal DROP COLUMN IF EXISTS held_responsible_staff_id;
      ALTER TABLE exception_case DROP COLUMN IF EXISTS delegation_id;
    `);
    await db.exec(MIGRATION_SQL);
    await db.exec(MIGRATION_SQL);
    assert.deepEqual(await db.all(`SELECT id, state, version FROM student_dismissal ORDER BY id`), before);
    assert.deepEqual(await db.all(`SELECT id, state, version FROM exception_case ORDER BY id`), casesBefore);
    const nulls = await db.get<{ c: number }>(
      `SELECT COUNT(*) AS c FROM student_dismissal WHERE held_responsible_staff_id IS NOT NULL`,
    );
    assert.equal(Number(nulls?.c), 0);
    for (const table of ['session_closure_report', 'exception_secondary_approval', 'visit_disassociation']) {
      const row = await db.get<{ c: number }>(`SELECT COUNT(*) AS c FROM ${table}`);
      assert.equal(Number(row?.c), 0, table);
    }
    const col = await db.get<{ c: number }>(
      `SELECT COUNT(*) AS c FROM information_schema.columns WHERE table_name = 'exception_case' AND column_name = 'delegation_id'`,
    );
    assert.equal(Number(col?.c), 1);
  });
});
