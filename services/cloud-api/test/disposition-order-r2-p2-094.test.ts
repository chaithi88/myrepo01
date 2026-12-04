/**
 * TASK-P2-094 — Architect ruling R2 on RG-016 PRD-009.2 ordering of details.remainingStudents:
 * displayName.toLowerCase() compared by UTF-16 code units (plain < / >; no localeCompare, no
 * Intl.Collator), then studentId by the same plain comparison. Mixed-case and non-ASCII names are
 * chosen so that localeCompare would give a DIFFERENT order (asserted below, so the test can't pass vacuously).
 * Drivers: RG_P2094_DRIVERS (default sqljs,pglite; 'pg' via the QA TCP harness). Synthetic data only.
 */
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import type { DbClient } from '../src/db/client.js';
import { IDS } from '../src/db/ids.js';
import { buildApp } from '../src/app.js';
import { authHeaders } from './helpers/authHeaders.js';
import { openTestDb, type TestDriver } from './helpers/testDrivers.js';
import { SEED_SCHOOL_DATE } from '../src/db/seed.js';
import { reuseOrInsertDismissal, terminalizeSessionDismissals } from './helpers/startProvisionedRows.js';

/** Days after the seeded school-local date. UTC date-only math so DST cannot skip or duplicate a day. */
function schoolDateOffset(days: number): string {
  const [y, m, d] = SEED_SCHOOL_DATE.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

const drivers: TestDriver[] = (process.env.RG_P2094_DRIVERS ?? 'sqljs,pglite')
  .split(',').map((d) => d.trim()).filter((d): d is TestDriver => d === 'sqljs' || d === 'pglite' || d === 'pg');
const RECON_ID = '0f0f0f0f-0000-4000-8000-000000009421';
const cu = (x: string, y: string) => (x < y ? -1 : x > y ? 1 : 0);
// [studentId, displayName]. Ids are chosen so the studentId tiebreak is visible too.
const NAMES: Array<[string, string]> = [
  ['0000d0d1-0000-4000-8000-000000009421', 'Émile Synth'],   // 'é' U+00E9 > 'z' by code unit; localeCompare puts it with 'e'
  ['0000d0d2-0000-4000-8000-000000009422', 'zoë Synth'],
  ['0000d0d3-0000-4000-8000-000000009423', 'Zack Synth'],
  ['0000d0d4-0000-4000-8000-000000009424', 'ångström Synth'], // 'å' U+00E5
  ['0000d0d5-0000-4000-8000-000000009425', 'Bob Synth'],
  ['0000d0d6-0000-4000-8000-000000009426', 'eve Synth'],
  ['0000d0d8-0000-4000-8000-000000009428', 'Ömer Synth'],    // tie with the next after lower-casing
  ['0000d0d7-0000-4000-8000-000000009427', 'ömer Synth'],    // lower id → first in the tie
];

for (const driver of drivers) {
  describe(`P2-094 R2 remainingStudents order by UTF-16 code units (${driver})`, { concurrency: 1 }, () => {
    let db: DbClient;
    let app: FastifyInstance;
    let sessionId = '';
    const inject = (method: string, url: string, body: unknown) =>
      app.inject({ method: method as 'POST', url, headers: authHeaders(IDS.userOakAdmin, IDS.schoolOak, randomUUID()), payload: body as object });

    before(async () => {
      db = await openTestDb(driver);
      app = await buildApp(db);
      await app.ready();
      const create = await inject('POST', '/v1/sessions', { schoolId: IDS.schoolOak, schoolDate: schoolDateOffset(1), mode: 'STANDARD', policyRevision: 1 });
      assert.equal(create.statusCode, 201, create.body);
      sessionId = create.json().sessionId as string;
      assert.equal((await inject('POST', `/v1/sessions/${sessionId}/start`, { expectedVersion: 1 })).statusCode, 200);
      await terminalizeSessionDismissals(db, sessionId);
      for (const [id, name] of NAMES) {
        await db.run(`INSERT INTO student (id, tenant_id, school_id, external_id, display_name, version) VALUES (?, ?, ?, NULL, ?, 1)`, [id, IDS.tenant, IDS.schoolOak, name]);
        await db.run(`INSERT INTO student_dismissal (id, tenant_id, school_id, session_id, student_id, state, version) VALUES (?, ?, ?, ?, ?, 'expected', 1)`, [randomUUID(), IDS.tenant, IDS.schoolOak, sessionId, id]);
      }
    });
    after(async () => {
      await app.close();
      await db.close();
    });

    it('409 list is in code-unit order of lower-cased names, then studentId; differs from localeCompare order', async () => {
      const res = await inject('POST', `/v1/sessions/${sessionId}/close`, { expectedVersion: 2, reconciliationReportId: RECON_ID, unresolvedCaseAcknowledgements: [] });
      assert.equal(res.statusCode, 409, res.body);
      const got = (res.json().details.remainingStudents as Array<{ studentId: string; displayName: string }>).map((x) => x.studentId);
      const expected = [
        '0000d0d5-0000-4000-8000-000000009425', // bob
        '0000d0d6-0000-4000-8000-000000009426', // eve
        '0000d0d3-0000-4000-8000-000000009423', // zack
        '0000d0d2-0000-4000-8000-000000009422', // zoë
        '0000d0d4-0000-4000-8000-000000009424', // ångström (U+00E5)
        '0000d0d1-0000-4000-8000-000000009421', // émile    (U+00E9)
        '0000d0d7-0000-4000-8000-000000009427', // ömer (lower id)
        '0000d0d8-0000-4000-8000-000000009428', // Ömer
      ];
      assert.deepEqual(got, expected);
      const byName = new Map(NAMES);
      const recomputed = [...NAMES].sort((a, b) => cu(a[1].toLowerCase(), b[1].toLowerCase()) || cu(a[0], b[0])).map((x) => x[0]);
      assert.deepEqual(got, recomputed);
      const locale = [...NAMES].sort((a, b) => a[1].toLowerCase().localeCompare(b[1].toLowerCase()) || cu(a[0], b[0])).map((x) => x[0]);
      assert.notDeepEqual(got, locale, 'names chosen so localeCompare would order differently');
      assert.equal(byName.get(got[4]!), 'ångström Synth');
    });
  });
}
