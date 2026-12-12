/**
 * TASK-P2-065 — close-session acknowledgement fields reasonForRemainingOpen and nextFollowUp are
 * capped at 500 Unicode code points (same counting as P2-059c). 500 accepted; 501 → 422
 * VALIDATION, no truncation, nothing written. Required-field rules unchanged. A longer row already
 * stored (written before the cap) still reads back through reopen unchanged. Synthetic only.
 */
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { openCloudDb, type DbClient } from '../src/db/client.js';
import {seedSyntheticFixture, SEED_SCHOOL_DATE} from '../src/db/seed.js';
import { IDS } from '../src/db/ids.js';
import { buildApp } from '../src/app.js';
import { authHeaders } from './helpers/authHeaders.js';
import { TEST_DRIVERS, openTestDb } from './helpers/testDrivers.js';
import { terminalizeSessionDismissals } from './helpers/startProvisionedRows.js';

/** Days after the seeded school-local date. UTC date-only math so DST cannot skip or duplicate a day. */
function schoolDateOffset(days: number): string {
  const [y, m, d] = SEED_SCHOOL_DATE.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

const OP = '33333333-3333-4333-8333-333333506501';
const RECON = '0f0f0f0f-0000-4000-8000-000000006501';
const EMOJI = '\u{1F697}'; // 1 code point, 2 UTF-16 units

for (const driver of TEST_DRIVERS) {
  describe(`P2-065 close acknowledgement 500 cap (${driver})`, { concurrency: 1 }, () => {
    let db: DbClient;
    let app: FastifyInstance;
    let day = 0;
    const inject = (url: string, body: unknown, actor = IDS.userOakAdmin) =>
      app.inject({ method: 'POST', url, headers: authHeaders(actor, IDS.schoolOak, randomUUID()), payload: body as object });
    const count = async (sql: string, p: string[] = []) => Number((await db.get<{ c: number }>(sql, p))?.c ?? 0);

    async function sessionWithOpenCase() {
      day += 1;
      const c = await inject('/v1/sessions', { schoolId: IDS.schoolOak, schoolDate: schoolDateOffset(day), mode: 'STANDARD', policyRevision: 1 });
      assert.equal(c.statusCode, 201, c.body);
      const sessionId = c.json().sessionId as string;
      assert.equal((await inject(`/v1/sessions/${sessionId}/start`, { expectedVersion: 1 })).statusCode, 200);
      // P2-131b: start provisions expected rows; this file tests acknowledgement field caps, not roster completeness.
      await terminalizeSessionDismissals(db, sessionId);
      const ex = await inject('/v1/exceptions', { sessionId, type: 'unknown_tag', severity: 'high', reason: 'Synthetic P2-065 case.', ownerUserId: OP }, OP);
      assert.equal(ex.statusCode, 201, ex.body);
      return { sessionId, caseId: ex.json().exceptionId as string };
    }
    const state = async (sessionId: string) => ({
      session: await db.get(`SELECT status, version FROM dismissal_session WHERE id = ?`, [sessionId]),
      reports: await count(`SELECT COUNT(*) AS c FROM session_closure_report WHERE session_id = ?`, [sessionId]),
      audits: await count(`SELECT COUNT(*) AS c FROM audit_event WHERE session_id = ?`, [sessionId]),
      outbox: await count(`SELECT COUNT(*) AS c FROM outbox_event`),
      idem: await count(`SELECT COUNT(*) AS c FROM idempotency_record`),
    });
    const close = (sessionId: string, caseId: string, reasonForRemainingOpen: unknown, nextFollowUp: unknown) =>
      inject(`/v1/sessions/${sessionId}/close`, {
        expectedVersion: 2, reconciliationReportId: RECON,
        unresolvedCaseAcknowledgements: [{ caseId, reasonForRemainingOpen, nextFollowUp }],
      });

    before(async () => {
      db = await openTestDb(driver);
      await db.run(`INSERT INTO app_user (id, display_name, email) VALUES (?, 'P2-065 op', 'p2065op@synthetic.invalid')`, [OP]);
      await db.run(`INSERT INTO membership (id, tenant_id, school_id, user_id, roles_json, version) VALUES (?, ?, ?, ?, ?, 1)`, [randomUUID(), IDS.tenant, IDS.schoolOak, OP, JSON.stringify(['exception_operator'])]);
      app = await buildApp(db);
      await app.ready();
    });
    after(async () => {
      await app.close();
      await db.close();
    });

    for (const field of ['reasonForRemainingOpen', 'nextFollowUp'] as const) {
      for (const [label, text] of [['ascii', 'r'.repeat(501)], ['emoji', EMOJI.repeat(501)]] as const) {
        it(`${field} 501 code points (${label}) → 422 VALIDATION, nothing written`, async () => {
          const { sessionId, caseId } = await sessionWithOpenCase();
          const before = await state(sessionId);
          const r = field === 'reasonForRemainingOpen'
            ? await close(sessionId, caseId, text, 'Front office follow-up')
            : await close(sessionId, caseId, 'Tag not identified', text);
          assert.equal(r.statusCode, 422, r.body);
          assert.equal(r.json().code, 'VALIDATION');
          assert.match(r.json().message, new RegExp(field));
          assert.deepEqual(await state(sessionId), before);
        });
      }
    }

    it('exactly 500 code points in both fields (emoji = 1000 UTF-16 units) → 200, stored untruncated', async () => {
      const { sessionId, caseId } = await sessionWithOpenCase();
      const reason = EMOJI.repeat(500);
      const next = 'n'.repeat(500);
      const r = await close(sessionId, caseId, reason, next);
      assert.equal(r.statusCode, 200, r.body);
      const ack = r.json().closureReport.acknowledgements[0];
      assert.equal(ack.reasonForRemainingOpen, reason);
      assert.equal(ack.nextFollowUp, next);
      const stored = await db.get<{ report_json: string }>(`SELECT report_json FROM session_closure_report WHERE session_id = ?`, [sessionId]);
      const parsed = JSON.parse(String(stored!.report_json));
      assert.equal(parsed.acknowledgements[0].reasonForRemainingOpen, reason);
    });

    it('required-field rules unchanged: blank / missing / non-string → 422 VALIDATION', async () => {
      const { sessionId, caseId } = await sessionWithOpenCase();
      for (const [a, b] of [['   ', 'x'], ['x', ''], [undefined, 'x'], ['x', 42]] as const) {
        const r = await close(sessionId, caseId, a, b);
        assert.equal(r.statusCode, 422, r.body);
        assert.equal(r.json().code, 'VALIDATION');
      }
    });

    it('a stored pre-cap row with 2000-char acknowledgement fields still reads back (reopen) unchanged', async () => {
      const { sessionId, caseId } = await sessionWithOpenCase();
      const long = 'L'.repeat(2000);
      const reportId = randomUUID();
      const reportJson = JSON.stringify({
        closureReportId: reportId, sessionId, schoolId: IDS.schoolOak, closedByActorId: IDS.userOakAdmin,
        closedAt: new Date().toISOString(), sessionVersionClosed: 3, reconciliationReportId: RECON, studentDispositionCounts: [],
        acknowledgements: [{ caseId, acknowledgingActorId: IDS.userOakAdmin, acknowledgedAt: new Date().toISOString(),
          reasonForRemainingOpen: long, nextFollowUp: long, clearsHold: false, resolvesCase: false }],
        immutable: true, unresolvedCasesRemainOpen: true, clearsHolds: false, marksCollected: false,
      });
      await db.run(`UPDATE dismissal_session SET status = 'closed', version = 3 WHERE id = ?`, [sessionId]);
      await db.run(
        `INSERT INTO session_closure_report (id, tenant_id, school_id, session_id, closed_by, session_version, report_json, created_at)
         VALUES (?, ?, ?, ?, ?, 3, ?, ?)`,
        [reportId, IDS.tenant, IDS.schoolOak, sessionId, IDS.userOakAdmin, reportJson, new Date().toISOString()],
      );
      const r = await inject(`/v1/sessions/${sessionId}/reopen`, { expectedVersion: 3, reason: 'Reconciliation found a late correction' });
      assert.equal(r.statusCode, 200, r.body);
      const after = await db.get<{ report_json: string }>(`SELECT report_json FROM session_closure_report WHERE id = ?`, [reportId]);
      assert.equal(String(after!.report_json), reportJson);
      assert.equal(JSON.parse(String(after!.report_json)).acknowledgements[0].reasonForRemainingOpen.length, 2000);
    });
  });
}
