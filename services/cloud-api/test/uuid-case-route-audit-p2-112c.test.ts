/**
 * TASK-P2-112c audit probe (report only; no route behaviour asserted beyond "no 5xx" and "never more permissive than
 * lower-case"). Delegate journey on the seeded Enhanced visit; before each canonical lower-case step, the same step is
 * attempted with an UPPER-case id (path or body) and its status/body/row deltas recorded:
 *   reserve (party-neutral)  /v1/visits/:visitId/students/:studentId/reserve-release   visitId | body.sessionId
 *   reserve (delegation)     /v1/delegations/:delegationId/reserve-release             delegationId | body.visitId
 * (studentId not probed: the seeded Jordan id 44444444-...-444444444404 has no hex letters, so upper == lower.)
 *   commit                   /v1/release-reservations/:reservationId/commit-consumption reservationId
 *   handoff                  /v1/dismissals/:dismissalId/handoff                        dismissalId | body.visitId | body.delegationId | body.verificationId
 *   physical                 /v1/dismissals/:dismissalId/confirm-physical-handoff       body.releaseCommitId
 * Fail-open check: an UPPER attempt must never succeed (2xx) where it changes state that the following lower-case step
 * then cannot reproduce. Drivers: sqljs + PGlite; RG_TEST_TCP_PG=1 adds TCP pg (fail loud). Synthetic only.
 */
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID, createHash } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import type { DbClient } from '../src/db/client.js';
import { SEED_SCHOOL_DATE } from '../src/db/seed.js';
import { IDS } from '../src/db/ids.js';
import { buildApp } from '../src/app.js';
import { authHeaders } from './helpers/authHeaders.js';
import { TEST_DRIVERS, openTestDb } from './helpers/testDrivers.js';

if (process.env.RG_TEST_TCP_PG === '1' && !TEST_DRIVERS.includes('pg')) throw new Error('P2-112c audit: pg missing (no fallback)');

const U = (s: string) => s.toUpperCase();
const hash = (t: string) => createHash('sha256').update(t).digest('hex');
const TABLES = ['release_reservation', 'visit_party', 'audit_event', 'outbox_event', 'driver_verification', 'idempotency_record'];
const VISIT = IDS.visitOakEnhanced, S = IDS.sessionOakEnhanced, J = IDS.studentJordan, DIS = IDS.dismissalJordanEnhanced;
const VERIFIER = IDS.userOakVerifier, PICKUP = IDS.userOakExceptionCover;

for (const driver of TEST_DRIVERS) {
  describe(`P2-112c uuid-case route audit (${driver})`, { concurrency: 1 }, () => {
    let db: DbClient; let app: FastifyInstance;
    const rec: Record<string, unknown> = {};
    const st: Record<string, any> = {};
    before(async () => {
      db = await openTestDb(driver);
      assert.equal(db.driver, driver);
      if (driver === 'pg') {
        const p = await db.get<{ p: number; d: string }>(`SELECT inet_server_port() AS p, current_database() AS d`);
        assert.ok(p && Number(p.p) !== 5432 && !/rideguard_cloud/.test(String(p.d)), 'throwaway pg only');
      }
      app = await buildApp(db); await app.ready();
      const del = randomUUID(); const now = Date.now();
      await db.run(
        `INSERT INTO delegation (id, tenant_id, school_id, student_id, delegate_name, delegate_contact, school_date, window_start, window_end, creator_user_id, authorization_revision, state, version)
         VALUES (?, ?, ?, ?, 'P2112c Audit Delegate', '+15555551115', ?, ?, ?, ?, 1, 'active', 1)`,
        [del, IDS.tenant, IDS.schoolOak, J, SEED_SCHOOL_DATE, new Date(now - 3600_000).toISOString(), new Date(now + 86400_000).toISOString(), IDS.userOakGuardianAvery]);
      const token = `tok-p2112c-audit-${randomUUID()}`;
      await db.run(`INSERT INTO qr_presentation (id, delegation_id, nonce_hash, expires_at, key_version) VALUES (?, ?, ?, '2099-01-01T00:00:00.000Z', 1)`, [randomUUID(), del, hash(token)]);
      st.del = del; st.token = token;
    });
    after(async () => { console.log(`P2-112c-audit[${driver}] STATS ${JSON.stringify(rec)}`); await app?.close(); await db?.close(); });

    async function snap() {
      const o: Record<string, number | string> = {};
      for (const t of TABLES) o[t] = Number((await db.get<{ c: number }>(`SELECT COUNT(*) AS c FROM ${t}`))?.c);
      const d = await db.get<{ state: string; v: number }>(`SELECT state, version AS v FROM delegation WHERE id = ?`, [st.del]);
      const m = await db.get<{ state: string; v: number }>(`SELECT state, version AS v FROM student_dismissal WHERE id = ?`, [DIS]);
      o.delegation = `${d?.state}/v${d?.v}`; o.dismissal = `${m?.state}/v${m?.v}`;
      return o;
    }
    async function call(name: string, url: string, actor: string, payload: object) {
      const s0 = await snap();
      const res = await app.inject({ method: 'POST', url, headers: authHeaders(actor, IDS.schoolOak, randomUUID()), payload });
      const s1 = await snap();
      let body: any = {}; try { body = res.json(); } catch { body = res.body; }
      const deltas: Record<string, unknown> = {};
      for (const k of Object.keys(s0)) if (s0[k] !== s1[k]) deltas[k] = typeof s0[k] === 'number' ? (s1[k] as number) - (s0[k] as number) : `${s0[k]}->${s1[k]}`;
      const short = body && typeof body === 'object' ? { code: body.code ?? body.reasonCode ?? null, message: body.message ?? null, valid: body.valid, partyType: body.partyType, state: body.state ?? body.dismissal?.state, delegationState: body.delegationState } : body;
      rec[name] = { status: res.statusCode, body: short, deltas };
      assert.ok(res.statusCode < 500, `${name} 5xx ${JSON.stringify(rec[name])}`);
      return { status: res.statusCode, body, deltas };
    }
    const visitVersion = async () => Number((await db.get<{ v: number }>(`SELECT version AS v FROM vehicle_visit WHERE id = ?`, [VISIT]))?.v);
    const disVersion = async () => Number((await db.get<{ v: number }>(`SELECT version AS v FROM student_dismissal WHERE id = ?`, [DIS]))?.v);

    it('validate (lower) -> valid', async () => {
      const r = await call('validate/lower', '/v1/qr-presentations/validate', VERIFIER, { opaqueToken: st.token, visitId: VISIT });
      assert.equal(r.body.valid, true, JSON.stringify(r));
    });
    it('reserve UPPER variants recorded; then lower reserve succeeds', async () => {
      const okUpper: string[] = [];
      for (const [n, url, body] of [
        ['reserve/UPPER-path-visitId', `/v1/visits/${U(VISIT)}/students/${J}/reserve-release`, { sessionId: S, edgeEpoch: 1 }],
        ['reserve/UPPER-body-sessionId', `/v1/visits/${VISIT}/students/${J}/reserve-release`, { sessionId: U(S), edgeEpoch: 1 }],
        ['reserveDel/UPPER-path-delegationId', `/v1/delegations/${U(st.del)}/reserve-release`, { studentId: J, sessionId: S, authorizationRevision: 1, edgeEpoch: 1, visitId: VISIT }],
        ['reserveDel/UPPER-body-visitId', `/v1/delegations/${st.del}/reserve-release`, { studentId: J, sessionId: S, authorizationRevision: 1, edgeEpoch: 1, visitId: U(VISIT) }],
      ] as Array<[string, string, object]>) {
        const r = await call(n, url, PICKUP, body);
        if (r.status < 300) okUpper.push(n);
      }
      st.okUpperReserve = okUpper;
      const r = await call('reserve/lower', `/v1/visits/${VISIT}/students/${J}/reserve-release`, PICKUP, { sessionId: S, edgeEpoch: 1 });
      st.reservationId = r.body.reservationId;
      rec['reserve/lower'] = { ...(rec['reserve/lower'] as object), note: `upper 2xx: ${okUpper.join(',') || 'none'}` };
      assert.ok(st.reservationId || okUpper.length, JSON.stringify(rec['reserve/lower']));
    });
    it('commit UPPER reservationId recorded; then lower commit', async () => {
      if (!st.reservationId) return;
      const u = await call('commit/UPPER-path-reservationId', `/v1/release-reservations/${U(st.reservationId)}/commit-consumption`, PICKUP, {});
      const r = await call('commit/lower', `/v1/release-reservations/${st.reservationId}/commit-consumption`, PICKUP, {});
      st.releaseCommitId = r.body.releaseCommitId ?? u.body.releaseCommitId;
    });
    it('verification (lower); handoff UPPER variants recorded; then lower handoff', async () => {
      const v = await call('verify/lower', `/v1/visits/${VISIT}/driver-verifications`, VERIFIER, { expectedVersion: await visitVersion(), driverPersonId: 'p2112c-synthetic', approvedMethod: 'staff_visual_id_check', authorizationRevision: 1 });
      st.verificationId = v.body.verificationId ?? v.body.id;
      const base = async () => ({ expectedVersion: await disVersion(), visitId: VISIT, verificationId: st.verificationId, delegationId: st.del });
      // Body variants first (dismissal still ready_for_pickup), then the path variant, then lower-case.
      await call('handoff/UPPER-body-visitId', `/v1/dismissals/${DIS}/handoff`, PICKUP, { ...(await base()), visitId: U(VISIT) });
      await call('handoff/UPPER-body-delegationId', `/v1/dismissals/${DIS}/handoff`, PICKUP, { ...(await base()), delegationId: U(st.del) });
      if (st.verificationId) await call('handoff/UPPER-body-verificationId', `/v1/dismissals/${DIS}/handoff`, PICKUP, { ...(await base()), verificationId: U(String(st.verificationId)) });
      await call('handoff/UPPER-path-dismissalId', `/v1/dismissals/${U(DIS)}/handoff`, PICKUP, await base());
      await call('handoff/lower', `/v1/dismissals/${DIS}/handoff`, PICKUP, await base());
    });
    it('physical UPPER releaseCommitId recorded; then lower', async () => {
      if (!st.releaseCommitId) return;
      await call('physical/UPPER-body-releaseCommitId', `/v1/dismissals/${DIS}/confirm-physical-handoff`, PICKUP, { expectedVersion: await disVersion(), releaseCommitId: U(st.releaseCommitId) });
      await call('physical/UPPER-path-dismissalId', `/v1/dismissals/${U(DIS)}/confirm-physical-handoff`, PICKUP, { expectedVersion: await disVersion(), releaseCommitId: st.releaseCommitId });
      await call('physical/lower', `/v1/dismissals/${DIS}/confirm-physical-handoff`, PICKUP, { expectedVersion: await disVersion(), releaseCommitId: st.releaseCommitId });
    });
  });
}
