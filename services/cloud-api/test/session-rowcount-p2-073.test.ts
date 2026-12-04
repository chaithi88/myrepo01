/**
 * TASK-P2-073 — session close / reopen / start check the guarded UPDATE row count (P2-058/P2-061
 * D-1 pattern). A competing write that wins the version just before the guarded UPDATE leaves it
 * 0 rows (what a blocked UPDATE sees on Postgres READ COMMITTED). Before the fix the version
 * read-back saw the competitor's nextVersion/status and the write passed (duplicate closure
 * report / audit / outbox). Now: 409 STALE_VERSION, full rollback. Synthetic only.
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
import { terminalizeSessionDismissals } from './helpers/startProvisionedRows.js';

/** Days after the seeded school-local date. UTC date-only math so DST cannot skip or duplicate a day. */
function schoolDateOffset(days: number): string {
  const [y, m, d] = SEED_SCHOOL_DATE.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

const RECON = '0f0f0f0f-0000-4000-8000-000000007301';

for (const driver of ['sqljs', 'pglite'] as const) {
  describe(`P2-073 session row-count guards (${driver})`, { concurrency: 1 }, () => {
    let db: DbClient;
    let app: FastifyInstance;
    let day = 0;
    const post = (url: string, body: unknown, idem = randomUUID()) =>
      app.inject({ method: 'POST', url, headers: authHeaders(IDS.userOakAdmin, IDS.schoolOak, idem), payload: body as object });
    const count = async (sql: string, p: string[] = []) => Number((await db.get<{ c: number }>(sql, p))?.c ?? 0);
    async function created(): Promise<string> {
      day += 1;
      const c = await post('/v1/sessions', { schoolId: IDS.schoolOak, schoolDate: schoolDateOffset(day), mode: 'STANDARD', policyRevision: 1 });
      assert.equal(c.statusCode, 201, c.body);
      return c.json().sessionId as string;
    }
    async function active(): Promise<string> {
      const sid = await created();
      assert.equal((await post(`/v1/sessions/${sid}/start`, { expectedVersion: 1 })).statusCode, 200);
      // P2-131b: start provisions expected rows; these tests isolate close/reopen row-count, not roster completeness.
      await terminalizeSessionDismissals(db, sid);
      return sid;
    }
    const closeBody = (v: number) => ({ expectedVersion: v, reconciliationReportId: RECON, unresolvedCaseAcknowledgements: [] });
    const snap = async (sid: string, idem: string) => ({
      session: JSON.stringify(await db.get(`SELECT status, version FROM dismissal_session WHERE id = ?`, [sid])),
      reports: await count(`SELECT COUNT(*) AS c FROM session_closure_report WHERE session_id = ?`, [sid]),
      audits: await count(`SELECT COUNT(*) AS c FROM audit_event WHERE session_id = ?`, [sid]),
      outbox: await count(`SELECT COUNT(*) AS c FROM outbox_event WHERE session_id = ?`, [sid]),
      idem: await count(`SELECT COUNT(*) AS c FROM idempotency_record WHERE key = ?`, [idem]),
    });
    /** Before the first UPDATE matching sqlRe, apply `competitor` on the same row, then run the UPDATE. */
    async function zeroRowAt<T>(sqlRe: RegExp, competitor: () => Promise<unknown>, run: () => Promise<T>) {
      const orig = db.run.bind(db);
      let fired = false;
      db.run = (async (sql: string, params?: unknown[]) => {
        if (!fired && sqlRe.test(sql)) {
          fired = true;
          await competitor();
        }
        return orig(sql, params as never);
      }) as DbClient['run'];
      try {
        return { result: await run(), fired: () => fired };
      } finally {
        db.run = orig;
      }
    }
    const setRow = (sid: string, status: string) => () =>
      db.run(`UPDATE dismissal_session SET status = ?, version = version + 1 WHERE id = ?`, [status, sid]);

    before(async () => {
      db = driver === 'sqljs'
        ? await openCloudDb({ driver: 'sqljs', filePath: null, seed: seedSyntheticFixture })
        : await openCloudDb({ driver: 'pglite', pgliteMemory: true, seed: seedSyntheticFixture });
      app = await buildApp(db);
      await app.ready();
    });
    after(async () => {
      await app.close();
      await db.close();
    });

    it('close: 0-row UPDATE (competing close won) → 409 STALE_VERSION, no report/audit/outbox/idempotency', async () => {
      const sid = await active();
      const idem = randomUUID();
      const { result, fired } = await zeroRowAt(/UPDATE dismissal_session SET status = 'closed'/, setRow(sid, 'closed'),
        () => post(`/v1/sessions/${sid}/close`, closeBody(2), idem));
      assert.ok(fired());
      assert.equal(result.statusCode, 409, result.body);
      assert.equal(result.json().code, 'STALE_VERSION');
      const s = await snap(sid, idem);
      assert.equal(s.reports, 0);
      assert.equal(await count(`SELECT COUNT(*) AS c FROM audit_event WHERE session_id = ? AND action = 'session_close'`, [sid]), 0);
      assert.equal(await count(`SELECT COUNT(*) AS c FROM outbox_event WHERE session_id = ? AND event_type = 'session.closed'`, [sid]), 0);
      assert.equal(s.idem, 0);
    });

    it('reopen: 0-row UPDATE (competing reopen won) → 409 STALE_VERSION, no audit/outbox/idempotency, report untouched', async () => {
      const sid = await active();
      assert.equal((await post(`/v1/sessions/${sid}/close`, closeBody(2))).statusCode, 200);
      const idem = randomUUID();
      const reportBefore = JSON.stringify(await db.all(`SELECT id, report_json FROM session_closure_report WHERE session_id = ?`, [sid]));
      const { result, fired } = await zeroRowAt(/UPDATE dismissal_session SET status = 'reopened'/, setRow(sid, 'reopened'),
        () => post(`/v1/sessions/${sid}/reopen`, { expectedVersion: 3, reason: 'Reconciliation found a late correction' }, idem));
      assert.ok(fired());
      assert.equal(result.statusCode, 409, result.body);
      assert.equal(result.json().code, 'STALE_VERSION');
      assert.equal(await count(`SELECT COUNT(*) AS c FROM audit_event WHERE session_id = ? AND action = 'session_reopen'`, [sid]), 0);
      assert.equal(await count(`SELECT COUNT(*) AS c FROM outbox_event WHERE session_id = ? AND event_type = 'session.reopened'`, [sid]), 0);
      assert.equal(JSON.stringify(await db.all(`SELECT id, report_json FROM session_closure_report WHERE session_id = ?`, [sid])), reportBefore);
      assert.equal((await snap(sid, idem)).idem, 0);
    });

    it('start: 0-row UPDATE (competing start won) → 409 STALE_VERSION, no idempotency success', async () => {
      const sid = await created();
      const idem = randomUUID();
      const { result, fired } = await zeroRowAt(/UPDATE dismissal_session SET status = 'active'/, setRow(sid, 'active'),
        () => post(`/v1/sessions/${sid}/start`, { expectedVersion: 1 }, idem));
      assert.ok(fired());
      assert.equal(result.statusCode, 409, result.body);
      assert.equal(result.json().code, 'STALE_VERSION');
      assert.equal((await snap(sid, idem)).idem, 0);
    });

    it('controls: start → close → reopen succeed once each; one report, unique audit versions', async () => {
      const sid = await active();
      assert.equal((await post(`/v1/sessions/${sid}/close`, closeBody(2))).statusCode, 200);
      assert.equal((await post(`/v1/sessions/${sid}/reopen`, { expectedVersion: 3, reason: 'Reconciliation found a late correction' })).statusCode, 200);
      assert.equal(await count(`SELECT COUNT(*) AS c FROM session_closure_report WHERE session_id = ?`, [sid]), 1);
      assert.equal(await count(`SELECT COUNT(*) AS c FROM (SELECT state_version FROM audit_event WHERE session_id = ? AND entity_type = 'dismissal_session' GROUP BY state_version HAVING COUNT(*) > 1) d`, [sid]), 0);
    });

    it('sequential stale close / reopen still 409 from the pre-check (unchanged)', async () => {
      const sid = await active();
      assert.equal((await post(`/v1/sessions/${sid}/close`, closeBody(2))).statusCode, 200);
      const again = await post(`/v1/sessions/${sid}/close`, closeBody(2));
      assert.equal(again.statusCode, 409, again.body);
      const staleReopen = await post(`/v1/sessions/${sid}/reopen`, { expectedVersion: 2, reason: 'Reconciliation found a late correction' });
      assert.equal(staleReopen.statusCode, 409, staleReopen.body);
    });
  });
}
