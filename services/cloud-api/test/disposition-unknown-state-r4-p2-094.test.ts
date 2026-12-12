/**
 * TASK-P2-094 — Architect ruling R4: a student_dismissal.state outside the 5 non-terminal + 4 terminal
 * values makes session close an internal error: 500 INTERNAL (generic body), the error reaches the route
 * error handler (which logs it), the session is not closed, nothing is written, and the row is neither
 * filtered nor relabelled. student_dismissal.state is plain TEXT with no CHECK (database/schema.sql,
 * schema.sqlite.sql), so the unknown state is injected directly on every driver. No CHECK is added here
 * (deferred by Coordinator because of demo-data risk).
 * Drivers: RG_P2094_DRIVERS (default sqljs,pglite; 'pg' via the QA TCP harness). Synthetic data only.
 */
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import type { DbClient } from '../src/db/client.js';
import { IDS } from '../src/db/ids.js';
import { SEED_SCHOOL_DATE } from '../src/db/seed.js';
import { buildApp } from '../src/app.js';
import { authHeaders } from './helpers/authHeaders.js';
import { openTestDb, type TestDriver } from './helpers/testDrivers.js';
import { reuseOrInsertDismissal, terminalizeSessionDismissals } from './helpers/startProvisionedRows.js';

const drivers: TestDriver[] = (process.env.RG_P2094_DRIVERS ?? 'sqljs,pglite')
  .split(',').map((d) => d.trim()).filter((d): d is TestDriver => d === 'sqljs' || d === 'pglite' || d === 'pg');
const RECON_ID = '0f0f0f0f-0000-4000-8000-000000009441';
const UNKNOWN = 'teleported_p2094';
const STUDENTS = {
  odd: '0000e0e1-0000-4000-8000-000000009441',
  waiting: '0000e0e2-0000-4000-8000-000000009442',
  done: '0000e0e3-0000-4000-8000-000000009443',
};

/** Days after the seeded school-local date. UTC date-only math so DST cannot skip or duplicate a day. */
function schoolDateOffset(days: number): string {
  const [y, m, d] = SEED_SCHOOL_DATE.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}
// Derived from SEED_SCHOOL_DATE, not wall-clock literals: always distinct from the seeded
// active session date, on any day (including when today equals an old hardcoded value).
const DATE_NONTERMINAL = schoolDateOffset(1);
const DATE_TERMINAL_OTHERS = schoolDateOffset(2);
const DATE_CONTROL = schoolDateOffset(3);

for (const driver of drivers) {
  describe(`P2-094 R4 unknown dismissal state on close (${driver})`, { concurrency: 1 }, () => {
    let db: DbClient;
    let app: FastifyInstance;
    const seen: Error[] = [];
    const inject = (method: string, url: string, body: unknown, idem = randomUUID()) =>
      app.inject({ method: method as 'POST', url, headers: authHeaders(IDS.userOakAdmin, IDS.schoolOak, idem), payload: body as object });
    const close = (sessionId: string, idem?: string) =>
      inject('POST', `/v1/sessions/${sessionId}/close`, { expectedVersion: 2, reconciliationReportId: RECON_ID, unresolvedCaseAcknowledgements: [] }, idem);
    const n = async (t: string) => Number((await db.get<{ c: number }>(`SELECT COUNT(*) AS c FROM ${t}`))!.c);
    const state = async (sessionId: string) => JSON.stringify({
      session: await db.get(`SELECT status, version FROM dismissal_session WHERE id = ?`, [sessionId]),
      dismissals: await db.all(`SELECT id, state, version FROM student_dismissal WHERE session_id = ? ORDER BY id`, [sessionId]),
      audit: await n('audit_event'), idem: await n('idempotency_record'), outbox: await n('outbox_event'),
    });
    async function newSession(date: string) {
      const c = await inject('POST', '/v1/sessions', { schoolId: IDS.schoolOak, schoolDate: date, mode: 'STANDARD', policyRevision: 1 });
      assert.equal(c.statusCode, 201, c.body);
      const id = c.json().sessionId as string;
      assert.equal((await inject('POST', `/v1/sessions/${id}/start`, { expectedVersion: 1 })).statusCode, 200);
      await terminalizeSessionDismissals(db, id);
      return id;
    }
    const addDismissal = (sessionId: string, studentId: string, st: string) =>
      reuseOrInsertDismissal(db, { sessionId, studentId, state: st });
    function assertGeneric500(res: Awaited<ReturnType<typeof close>>, what: string) {
      assert.equal(res.statusCode, 500, `${what}: ${res.body}`);
      const b = res.json();
      assert.equal(b.code, 'INTERNAL', what);
      assert.equal(b.message, 'Unexpected server error', what);
      assert.equal('details' in b, false, `${what}: no details`);
      assert.ok(!res.body.includes(UNKNOWN), `${what}: state leaked`);
      for (const s of Object.values(STUDENTS)) assert.ok(!res.body.includes(s), `${what}: student id leaked`);
    }

    before(async () => {
      db = await openTestDb(driver);
      app = await buildApp(db);
      // The route error handler logs non-ApiErrors (req.log.error); onError sees the same error first.
      app.addHook('onError', async (_req, _reply, err) => { seen.push(err); });
      await app.ready();
      await db.run(`INSERT INTO student (id, tenant_id, school_id, external_id, display_name, version) VALUES (?, ?, ?, NULL, 'Odd Synth', 1)`, [STUDENTS.odd, IDS.tenant, IDS.schoolOak]);
      await db.run(`INSERT INTO student (id, tenant_id, school_id, external_id, display_name, version) VALUES (?, ?, ?, NULL, 'Waiting Synth', 1)`, [STUDENTS.waiting, IDS.tenant, IDS.schoolOak]);
      await db.run(`INSERT INTO student (id, tenant_id, school_id, external_id, display_name, version) VALUES (?, ?, ?, NULL, 'Done Synth', 1)`, [STUDENTS.done, IDS.tenant, IDS.schoolOak]);
    });
    after(async () => {
      await app.close();
      await db.close();
    });

    it('unknown state next to a non-terminal one: 500 (not 409 DISPOSITION_INCOMPLETE), error surfaced, nothing written, row not relabelled', async () => {
      const sid = await newSession(DATE_NONTERMINAL);
      await addDismissal(sid, STUDENTS.odd, UNKNOWN);
      await addDismissal(sid, STUDENTS.waiting, 'expected');
      await addDismissal(sid, STUDENTS.done, 'handed_over');
      const before = await state(sid);
      seen.length = 0;
      const idem = randomUUID();
      assertGeneric500(await close(sid, idem), 'first');
      assert.equal(await state(sid), before, 'something was written');
      assert.equal(seen.length, 1, 'error reached the error handler');
      assert.match(seen[0]!.message, new RegExp(`unknown state.*"${UNKNOWN}"`));
      assert.ok(!(seen[0] as { statusCode?: number }).statusCode, 'plain internal error, not an ApiError');
      // Same Idempotency-Key: not cached; still 500, still nothing written.
      assertGeneric500(await close(sid, idem), 'replay');
      assert.equal(await state(sid), before, 'replay wrote something');
      const row = await db.get<{ state: string }>(`SELECT state FROM student_dismissal WHERE session_id = ? AND student_id = ?`, [sid, STUDENTS.odd]);
      assert.equal(row?.state, UNKNOWN, 'row relabelled');
    });

    it('unknown state with every other row terminal: 500, session NOT closed (not filtered out)', async () => {
      const sid = await newSession(DATE_TERMINAL_OTHERS);
      await addDismissal(sid, STUDENTS.odd, UNKNOWN);
      await addDismissal(sid, STUDENTS.done, 'handed_over');
      const before = await state(sid);
      assertGeneric500(await close(sid), 'terminal-only');
      assert.equal(await state(sid), before, 'something was written');
      const s = await db.get<{ status: string }>(`SELECT status FROM dismissal_session WHERE id = ?`, [sid]);
      assert.notEqual(s?.status, 'closed');
    });

    it('control: the same session closes once the row has a known terminal state', async () => {
      const sid = await newSession(DATE_CONTROL);
      await addDismissal(sid, STUDENTS.done, 'handed_over');
      const res = await close(sid);
      assert.equal(res.statusCode, 200, res.body);
    });
  });
}
