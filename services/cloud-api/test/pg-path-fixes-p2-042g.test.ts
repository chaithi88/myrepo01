/**
 * TASK-P2-042g — regression tests for the Postgres-path product defects that made
 * `CLOUD_DB_DRIVER=pglite npm test` fail (and that hit the real-Postgres demo through the
 * same sql-prep rewrite used by PgStore). Runs on BOTH sql.js and PGlite.
 *
 * 1. sql-prep double alias: `m.roles_json AS roles_json` → `m.roles AS roles_json AS roles AS roles_json`
 *    and `permissions AS permissions_json` → `permissions AS permissions AS permissions_json`
 *    (PG 42601 → 500). Hit: hold with responsibleStaffId, session close with a held student,
 *    CSV import validate/commit.
 * 2. CSV import inserted `active` as integer literal 1 into a BOOLEAN column (PG 42804 → 500).
 *
 * No policy change: same roles, same codes, same outcomes as sql.js.
 * Synthetic only. exception_operator is never added to Oak seed or userOakRcc.
 */
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { openCloudDb, type DbClient } from '../src/db/client.js';
import { seedSyntheticFixture, SEED_SCHOOL_DATE } from '../src/db/seed.js';
import { IDS } from '../src/db/ids.js';
import { buildApp } from '../src/app.js';
import { rewriteSqliteSqlForPg } from '../src/db/sql-prep.js';
import type { FastifyInstance } from 'fastify';
import { authHeaders } from './helpers/authHeaders.js';


function schoolDateOffset(days: number): string {
  const [y, m, d] = SEED_SCHOOL_DATE.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

// One day after the seed date so POST /v1/sessions does not 409 SESSION_DATE_ACTIVE
// when SEED_SCHOOL_DATE is 2026-11-20 (the former literal).
const SESSION_DATE = schoolDateOffset(1);

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const HAPPY_CSV = readFileSync(path.join(__dirname, '../fixtures/imports/happy-path.csv'), 'utf8');

const HELD_STAFF = '33333333-3333-4333-8333-333333334a01'; // test-local pickup_staff

describe('P2-042g sql-prep SELECT alias rewrite (driver-independent unit)', () => {
  const cases: Array<[string, string]> = [
    ['SELECT m.roles_json AS roles_json FROM membership m', 'SELECT m.roles AS roles_json FROM membership m'],
    ['SELECT id, permissions AS permissions_json FROM r', 'SELECT id, permissions AS permissions_json FROM r'],
    ['SELECT tenant_id, roles_json, version FROM membership', 'SELECT tenant_id, roles AS roles_json, version FROM membership'],
    ['SELECT r.permissions_json, r.note FROM r', 'SELECT r.permissions AS permissions_json, r.note FROM r'],
    ['SELECT m.roles_json AS r FROM membership m', 'SELECT m.roles AS r FROM membership m'],
  ];
  for (const [input, expected] of cases) {
    it(`rewrites: ${input}`, () => {
      const out = rewriteSqliteSqlForPg(input);
      assert.equal(out, expected);
      assert.equal(/\bAS\s+\w+\s+AS\b/i.test(out), false, `double alias in ${out}`);
    });
  }
  it('non-SELECT still maps to the PG column names', () => {
    assert.equal(
      rewriteSqliteSqlForPg('UPDATE membership SET roles_json = ? WHERE id = ?'),
      'UPDATE membership SET roles = ? WHERE id = ?',
    );
  });
});

for (const driver of ['sqljs', 'pglite'] as const) {
  describe(`P2-042g PG-path regressions [${driver}]`, { concurrency: 1 }, () => {
    let db: DbClient;
    let app: FastifyInstance;

    const inject = (method: string, url: string, actorId: string, body?: unknown, idem = randomUUID()) =>
      app.inject({
        method,
        url,
        headers: authHeaders(actorId, IDS.schoolOak, idem),
        payload: body as object | undefined,
      });

    before(async () => {
      db =
        driver === 'sqljs'
          ? await openCloudDb({ driver: 'sqljs', filePath: null, seed: seedSyntheticFixture })
          : await openCloudDb({ driver: 'pglite', pgliteMemory: true, seed: seedSyntheticFixture });
      assert.equal(db.driver, driver);
      await db.run(`INSERT INTO app_user (id, display_name, email) VALUES (?, ?, ?)`, [
        HELD_STAFF,
        'P2-042g Held Staff',
        'p2042g-held@synthetic.invalid',
      ]);
      await db.run(
        `INSERT INTO membership (id, tenant_id, school_id, user_id, roles_json, version) VALUES (?, ?, ?, ?, ?, 1)`,
        [randomUUID(), IDS.tenant, IDS.schoolOak, HELD_STAFF, JSON.stringify(['pickup_staff'])],
      );
      app = await buildApp(db);
      await app.ready();
    });

    after(async () => {
      await app.close();
      await db.close();
    });

    it('GET /health reports this driver', async () => {
      const res = await app.inject({ method: 'GET', url: '/health' });
      assert.equal(res.statusCode, 200, res.body);
      assert.equal(res.json().persistence, driver);
    });

    it('hold with named staff, then school_admin close with that held student, succeeds (no 500)', async () => {
      const create = await inject('POST', '/v1/sessions', IDS.userOakAdmin, {
        schoolId: IDS.schoolOak,
        schoolDate: SESSION_DATE,
        mode: 'STANDARD',
        policyRevision: 1,
      });
      assert.equal(create.statusCode, 201, create.body);
      const sessionId = create.json().sessionId as string;
      const start = await inject('POST', `/v1/sessions/${sessionId}/start`, IDS.userOakAdmin, { expectedVersion: 1 });
      assert.equal(start.statusCode, 200, start.body);

      const dismissalId = randomUUID();
      await db.run(
        `INSERT INTO student_dismissal (id, tenant_id, school_id, session_id, student_id, state, version)
         VALUES (?, ?, ?, ?, ?, 'expected', 1)`,
        [dismissalId, IDS.tenant, IDS.schoolOak, sessionId, IDS.studentBob],
      );
      // dismissalService named-staff lookup (was `m.roles_json AS roles_json`).
      const bad = await inject('POST', `/v1/dismissals/${dismissalId}/hold`, IDS.userOakRcc, {
        expectedVersion: 1,
        reason: 'hold',
        responsibleStaffId: IDS.userOakGuardianAvery,
      });
      assert.equal(bad.statusCode, 422, bad.body);
      assert.equal(bad.json().code, 'RESPONSIBLE_STAFF_INVALID');
      const held = await inject('POST', `/v1/dismissals/${dismissalId}/hold`, IDS.userOakRcc, {
        expectedVersion: 1,
        reason: 'hold',
        responsibleStaffId: HELD_STAFF,
      });
      assert.equal(held.statusCode, 200, held.body);
      assert.equal(held.json().responsibleStaffId, HELD_STAFF);

      // sessionService held-staff check at close (same query shape). Roles unchanged: rcc denied.
      const body = {
        expectedVersion: 2,
        reconciliationReportId: '0f0f0f0f-0000-4000-8000-00000000a042',
        unresolvedCaseAcknowledgements: [],
      };
      const rcc = await inject('POST', `/v1/sessions/${sessionId}/close`, IDS.userOakRcc, body);
      assert.equal(rcc.statusCode, 403, rcc.body);
      const close = await inject('POST', `/v1/sessions/${sessionId}/close`, IDS.userOakAdmin, body);
      assert.equal(close.statusCode, 200, close.body);
      assert.equal(close.json().session.status, 'closed');
      const row = await db.get<{ state: string; held_responsible_staff_id: string }>(
        `SELECT state, held_responsible_staff_id FROM student_dismissal WHERE id = ?`,
        [dismissalId],
      );
      assert.equal(row?.state, 'held');
      assert.equal(row?.held_responsible_staff_id, HELD_STAFF);
    });

    it('CSV import validate + commit creates an active student (no 500)', async () => {
      const create = await inject(
        'POST',
        '/v1/imports',
        IDS.userOakAdmin,
        { csv: HAPPY_CSV, filename: 'happy-path.csv' },
        `p2042g-import-${driver}`,
      );
      assert.equal(create.statusCode, 201, create.body);
      const commit = await inject(
        'POST',
        `/v1/imports/${create.json().importId}/commit`,
        IDS.userOakAdmin,
        {},
        `p2042g-commit-${driver}`,
      );
      assert.equal(commit.statusCode, 200, commit.body);
      assert.equal(commit.json().status, 'committed');
      const nova = await db.get<{ active: unknown }>(
        `SELECT active FROM student WHERE school_id = ? AND external_id = ?`,
        [IDS.schoolOak, 'SYN-OAK-NEW1'],
      );
      assert.ok(nova, 'imported student exists');
      assert.equal(Boolean(nova!.active), true);
      assert.equal(nova!.active === true || Number(nova!.active) === 1, true);
    });
  });
}
