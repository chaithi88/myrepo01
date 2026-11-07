import {standardPartyFixture} from './helpers/standardPartyFixture.js';
import {pickupPersonFixture} from './helpers/pickupPersonFixture.js';
/**
 * TASK-P2-115b: a student is committed / handed over at most once per school date (fail closed), whatever the
 * session policy. P2-114a scenario D: two active sessions on the same school date let a guardian pickup go
 * arrival -> reserve -> commit -> handoff -> confirm at VR (S1) AND VS (S2), so the student was handed_over twice.
 * Refusal: 409 ALREADY_CONSUMED (frozen ErrorBody {code,message,requestId}) and nothing written (no rows, outbox,
 * audit or idempotency record; same as the existing 409 ALREADY_CONSUMED paths).
 * Drivers: sql.js + PGlite; + TCP pg with RG_TEST_TCP_PG=1 (throwaway loopback DB via the guarded harness).
 * Race (all drivers; meaningful on pg): RG_P2115B_RACE_2 (default 24) x 2-way, RG_P2115B_RACE_3 (default 12) x 3-way.
 * Synthetic data only. startSession / one-session-per-date is NOT changed here (pending Chandra).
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

const RACE2 = Number(process.env.RG_P2115B_RACE_2 ?? 24);
const RACE3 = Number(process.env.RG_P2115B_RACE_3 ?? 12);
const J = IDS.studentJordan;
let gSeq = 0x10;
const newUserId = () => `33333333-3333-4333-8333-33333311${(gSeq++).toString(16).padStart(4, '0')}`;
const hash = (t: string) => createHash('sha256').update(t).digest('hex');

for (const driver of TEST_DRIVERS) {
  describe(`P2-115b student once per school date (${driver})`, { concurrency: 1 }, () => {
    let db: DbClient;
    let app: FastifyInstance;
    const stats: Record<string, unknown> = {};
    const isSqlite = () => db.driver === 'sqljs';
    const post = (url: string, actor: string, body: unknown, idem = randomUUID()) =>
      app.inject({ method: 'POST', url, headers: authHeaders(actor, IDS.schoolOak, idem), payload: body as object });
    const count = async (sql: string, p: unknown[] = []) => Number((await db.get<{ c: number }>(sql, p as never))?.c ?? 0);
    const snapshot = async () => JSON.stringify({
      reservations: await db.all(`SELECT id, release_commit_id FROM release_reservation ORDER BY id`),
      delegations: await db.all(`SELECT id, state, version, consumption_release_commit_id FROM delegation ORDER BY id`),
      dismissals: await db.all(`SELECT id, state, version, visit_id, release_commit_id FROM student_dismissal ORDER BY id`),
      party: await count(`SELECT COUNT(*) AS c FROM visit_party`),
      audit: await count(`SELECT COUNT(*) AS c FROM audit_event`),
      outbox: await count(`SELECT COUNT(*) AS c FROM outbox_event`),
      idem: await count(`SELECT COUNT(*) AS c FROM idempotency_record`),
    });
    const handedOverToday = () => count(
      `SELECT COUNT(*) AS c FROM student_dismissal d JOIN dismissal_session s ON s.id = d.session_id
       WHERE d.student_id = ? AND d.state = 'handed_over' AND s.school_date = ?`, [J, SEED_SCHOOL_DATE]);
    const committedToday = () => count(
      `SELECT COUNT(*) AS c FROM release_reservation r JOIN dismissal_session s ON s.id = r.session_id
       WHERE r.student_id = ? AND r.release_commit_id IS NOT NULL AND s.school_date = ?`, [J, SEED_SCHOOL_DATE]);
    const log: string[] = [];
    const rec = (step: string, r: { statusCode: number; body: string }) => {
      let code: unknown = null;
      try { code = JSON.parse(r.body).code ?? null; } catch { /* non-json */ }
      log.push(`${step} -> ${r.statusCode}${code ? ' ' + code : ''}`);
    };
    /** Exact 409 ALREADY_CONSUMED ErrorBody and zero writes. */
    async function refused(r: { statusCode: number; body: string; json: () => any }, before: string, what: string) {
      assert.equal(r.statusCode, 409, `${what}: ${r.body}`);
      const b = r.json();
      assert.deepEqual(Object.keys(b).sort(), ['code', 'message', 'requestId'], what);
      assert.equal(b.code, 'ALREADY_CONSUMED', what);
      assert.equal(typeof b.message, 'string');
      assert.equal(await snapshot(), before, `${what} wrote something`);
    }

    async function newGuardian() {
      const id = newUserId();
      await db.run(`INSERT INTO app_user (id, display_name, email) VALUES (?, 'P2-115b guardian', ?)`, [id, `${id.slice(-8)}@synthetic.invalid`]);
      await db.run(
        `INSERT INTO guardian_student_relationship (id, tenant_id, school_id, guardian_user_id, student_id, source, ${isSqlite() ? 'permissions_json' : 'permissions'}, effective_from, effective_to, restriction_ref)
         VALUES (?, ?, ?, ?, ?, 'school_roster', ?, '2026-09-01T00:00:00.000Z', NULL, NULL)`,
        [randomUUID(), IDS.tenant, IDS.schoolOak, id, J, isSqlite() ? JSON.stringify(['view_today', 'create_delegation']) : ['view_today', 'create_delegation']],
      );
      return id;
    }
    async function newSession(mode: 'STANDARD' | 'ENHANCED_SECURITY') {
      // P2-123d: legacy same-date secondary sessions are closed fixtures; the release guard must still count their records.
      const id = randomUUID();
      await db.run(
        `INSERT INTO dismissal_session (id, tenant_id, school_id, school_date, mode, policy_revision, status, version) VALUES (?, ?, ?, ?, ?, 1, 'closed', 1)`,
        [id, IDS.tenant, IDS.schoolOak, SEED_SCHOOL_DATE, mode],
      );
      return id;
    }
    /** A visit holding Jordan in `session`, plus Jordan's ready_for_pickup dismissal there bound to it. */
    async function visitWithDismissal(session: string) {
      const visit = randomUUID();
      await db.run(`INSERT INTO vehicle_visit (id, tenant_id, school_id, session_id, lane_id, vehicle_id, family_id, state, version) VALUES (?, ?, ?, ?, 'L1', NULL, NULL, 'queued', 1)`, [visit, IDS.tenant, IDS.schoolOak, session]);
      await db.run(`INSERT INTO visit_student (visit_id, student_id) VALUES (?, ?)`, [visit, J]);
      await db.run(`DELETE FROM student_dismissal WHERE session_id = ? AND student_id = ?`, [session, J]);
      const dis = randomUUID();
      await db.run(
        `INSERT INTO student_dismissal (id, tenant_id, school_id, session_id, student_id, visit_id, state, version) VALUES (?, ?, ?, ?, ?, ?, 'ready_for_pickup', 1)`,
        [dis, IDS.tenant, IDS.schoolOak, session, J, visit],
      );
      await standardPartyFixture(db,visit,J);
      return { session, visit, dis };
    }
    const verify = async (visitId: string) =>
      db.run(`INSERT INTO driver_verification (id, visit_id, verifier_user_id, method, person_ref, authorization_revision) VALUES (?, ?, ?, 'staff_visual_id', ?, 1)`, [randomUUID(), visitId, IDS.userOakVerifier, await pickupPersonFixture(db,visitId)]);
    const arrive = (visit: string, g: string) =>
      post(`/v1/visits/${visit}/guardian-arrival`, IDS.userOakRcc, { studentId: J, guardianUserId: g });
    const vReserve = (v: { visit: string; session: string }, extra: Record<string, unknown> = {}) =>
      post(`/v1/visits/${v.visit}/students/${J}/reserve-release`, IDS.userOakRcc, { sessionId: v.session, edgeEpoch: 1, ...extra });
    const rCommit = (reservationId: string) => post(`/v1/release-reservations/${reservationId}/commit-consumption`, IDS.userOakRcc, {});
    const handoff = (v: { visit: string; dis: string }, extra: Record<string, unknown> = {}) =>
      post(`/v1/dismissals/${v.dis}/handoff`, IDS.userOakRcc, { expectedVersion: 1, visitId: v.visit, ...extra });
    const confirm = (v: { dis: string }, releaseCommitId: string, expectedVersion = 2) =>
      post(`/v1/dismissals/${v.dis}/confirm-physical-handoff`, IDS.userOakRcc, { expectedVersion, releaseCommitId });
    async function newDelegation() {
      const creator = await newGuardian();
      const id = randomUUID();
      const now = Date.now();
      await db.run(
        `INSERT INTO delegation (id, tenant_id, school_id, student_id, delegate_name, delegate_contact, school_date, window_start, window_end, creator_user_id, authorization_revision, state, version)
         VALUES (?, ?, ?, ?, 'P2115b Delegate', '+15555551150', ?, ?, ?, ?, 1, 'active', 1)`,
        [id, IDS.tenant, IDS.schoolOak, J, SEED_SCHOOL_DATE, new Date(now - 3600_000).toISOString(), new Date(now + 86400_000).toISOString(), creator],
      );
      return id;
    }
    async function qrValidate(del: string, visit: string) {
      const token = `tok-${randomUUID()}`;
      await db.run(`INSERT INTO qr_presentation (id, delegation_id, nonce_hash, expires_at, key_version) VALUES (?, ?, ?, '2099-01-01T00:00:00.000Z', 1)`, [randomUUID(), del, hash(token)]);
      const v = await post('/v1/qr-presentations/validate', IDS.userOakVerifier, { opaqueToken: token, visitId: visit });
      assert.equal(v.statusCode, 200, v.body);
      assert.equal(v.json().valid, true, v.body);
    }
    /** Remove Jordan's release state from earlier tests so each test starts with no release today. */
    async function resetJordan() {
      await db.run(`DELETE FROM release_reservation WHERE student_id = ?`, [J]);
      await db.run(`DELETE FROM student_dismissal WHERE student_id = ? AND session_id <> ?`, [J, IDS.sessionOakEnhanced]);
      await db.run(`UPDATE student_dismissal SET state = 'expected', release_commit_id = NULL WHERE student_id = ? AND session_id = ?`, [J, IDS.sessionOakEnhanced]);
      await db.run(`UPDATE dismissal_session SET status = 'closed' WHERE school_id = ? AND id <> ? AND status = 'active'`, [IDS.schoolOak, IDS.sessionOakEnhanced]);
    }
    /** Guardian arrived + verified at a fresh visit in `session`. */
    async function guardianAt(session: string, g?: string) {
      const guardian = g ?? (await newGuardian());
      const v = await visitWithDismissal(session);
      const status = await db.get<{status:string}>(`SELECT status FROM dismissal_session WHERE id = ?`,[session]);
      if(status?.status === 'closed') {
        // P2-123d: construct historical party data for the closed-session accounting/legacy-race fixture.
        // Ordinary guardian arrival correctly refuses closed sessions; no production guard is bypassed.
        await db.run(`INSERT INTO visit_party (id,tenant_id,school_id,visit_id,student_id,guardian_user_id,delegation_id,recorded_at,actor_id,actor_role,source) VALUES (?,?,?,?,?,?,NULL,?,?,'pickup_staff','checkpoint_confirm')`,[randomUUID(),IDS.tenant,IDS.schoolOak,v.visit,J,guardian,new Date().toISOString(),IDS.userOakRcc]);
      } else {
        const a = await arrive(v.visit, guardian);
        rec(`arrival ${session.slice(0, 4)}`, a);
        assert.ok(a.statusCode === 200 || a.statusCode === 201, a.body);
      }
      await verify(v.visit);
      return { ...v, g: guardian };
    }

    before(async () => {
      db = await openTestDb(driver);
      app = await buildApp(db);
      await app.ready();
    });
    after(async () => {
      console.log(`P2-115b[${driver}] STATS ${JSON.stringify(stats)}`);
      await app.close();
      await db.close();
    });

    it('scenario D sequential: guardian at VR (S1) and VS (S2, same date): second commit refused 409 ALREADY_CONSUMED, nothing written; handed_over once', async () => {
      await resetJordan();
      log.length = 0;
      const S2 = await newSession('ENHANCED_SECURITY');
      const g = await newGuardian();
      const VR = await guardianAt(IDS.sessionOakEnhanced, g);
      const VS = await guardianAt(S2, g);
      const rR = await vReserve(VR); rec('reserve VR', rR); assert.equal(rR.statusCode, 200, rR.body);
      const rS = await vReserve(VS); rec('reserve VS', rS); assert.equal(rS.statusCode, 200, rS.body);
      const cR = await rCommit(rR.json().reservationId); rec('commit VR', cR); assert.equal(cR.statusCode, 200, cR.body);
      const before1 = await snapshot();
      const cS = await rCommit(rS.json().reservationId); rec('commit VS', cS);
      const hR = await handoff(VR); rec('handoff VR', hR);
      const pR = await confirm(VR, cR.json().releaseCommitId); rec('confirm VR', pR);
      let hS: Awaited<ReturnType<typeof post>> | null = null;
      let pS: Awaited<ReturnType<typeof post>> | null = null;
      if (cS.statusCode === 200) {
        hS = await handoff(VS); rec('handoff VS', hS);
        pS = await confirm(VS, cS.json().releaseCommitId); rec('confirm VS', pS);
      }
      stats.sequentialGuardian = { steps: [...log], committedToday: await committedToday(), handedOverToday: await handedOverToday() };
      assert.equal(hR.statusCode, 200, hR.body);
      assert.equal(pR.statusCode, 200, pR.body);
      // Post-fix expectation.
      assert.equal(cS.statusCode, 409, `commit VS must be refused: ${cS.body}`);
      const snapAfterVR = JSON.parse(await snapshot());
      void snapAfterVR; void before1;
      assert.equal(await committedToday(), 1);
      assert.equal(await handedOverToday(), 1);
      // Exact refusal shape (re-issued commit on the still-uncommitted VS reservation: no writes).
      const b2 = await snapshot();
      await refused(await rCommit(rS.json().reservationId), b2, 'commit VS again');
      // VS handoff has no commit -> existing 403 AUTHORIZATION_INVALID, nothing written.
      const h2 = await handoff(VS);
      assert.equal(h2.statusCode, 403, h2.body);
      assert.equal(h2.json().code, 'AUTHORIZATION_INVALID');
      assert.equal(await snapshot(), b2);
    });

    it('commit guard order: VS committed first, then VR commit refused (either order)', async () => {
      await resetJordan();
      const S2 = await newSession('ENHANCED_SECURITY');
      const g = await newGuardian();
      const VR = await guardianAt(IDS.sessionOakEnhanced, g);
      const VS = await guardianAt(S2, g);
      const rR = await vReserve(VR); const rS = await vReserve(VS);
      const cS = await rCommit(rS.json().reservationId);
      assert.equal(cS.statusCode, 200, cS.body);
      const b = await snapshot();
      const cR = await rCommit(rR.json().reservationId);
      stats.reverseOrder = `commit VS ${cS.statusCode}, commit VR ${cR.statusCode} ${cR.json().code ?? ''}`;
      await refused(cR, b, 'commit VR after VS');
    });

    it('delegate cross-session: guardian committed at VR (S1); delegate at VS (S2) validate+reserve ok, commit refused 409 ALREADY_CONSUMED; grant stays active', async () => {
      await resetJordan();
      const S2 = await newSession('ENHANCED_SECURITY');
      const VR = await guardianAt(IDS.sessionOakEnhanced);
      const rR = await vReserve(VR);
      assert.equal((await rCommit(rR.json().reservationId)).statusCode, 200);
      const VS = await visitWithDismissal(S2);
      await verify(VS.visit);
      const del = await newDelegation();
      await qrValidate(del, VS.visit);
      // delegation route
      const dr = await post(`/v1/delegations/${del}/reserve-release`, IDS.userOakRcc, { studentId: J, sessionId: S2, visitId: VS.visit, authorizationRevision: 1, edgeEpoch: 1 });
      assert.equal(dr.statusCode, 200, dr.body);
      const b = await snapshot();
      const dc = await post(`/v1/delegations/${del}/commit-consumption`, IDS.userOakRcc, { reservationId: dr.json().reservationId });
      stats.delegateCrossSession = { delegationRouteCommit: `${dc.statusCode} ${dc.json().code ?? ''}` };
      await refused(dc, b, 'delegation-route commit at VS'); // snapshot taken before the party-neutral reserve below
      // party-neutral route
      const pr = await vReserve(VS);
      const b2 = dc.statusCode === 409 ? await snapshot() : '';
      const pc = pr.statusCode === 200 ? await rCommit(pr.json().reservationId) : pr;
      stats.delegateCrossSession = { delegationRouteCommit: `${dc.statusCode} ${dc.json().code ?? ''}`, partyNeutralReserve: pr.statusCode, partyNeutralCommit: `${pc.statusCode} ${pc.json().code ?? ''}` };
      assert.equal(pr.statusCode, 200, pr.body);
      await refused(pc, b2, 'party-neutral commit at VS');
      const grant = await db.get<{ state: string; version: number }>(`SELECT state, version FROM delegation WHERE id = ?`, [del]);
      assert.equal(String(grant?.state), 'active');
      assert.equal(Number(grant?.version), 1);
    });

    it('delegate same delegation at VR and VS (one session): unchanged, second commit 409 ALREADY_CONSUMED "Grant already consumed"', async () => {
      await resetJordan();
      const VR = await visitWithDismissal(IDS.sessionOakEnhanced);
      const del = await newDelegation();
      await qrValidate(del, VR.visit);
      const VS = { visit: randomUUID() };
      await db.run(`INSERT INTO vehicle_visit (id, tenant_id, school_id, session_id, lane_id, vehicle_id, family_id, state, version) VALUES (?, ?, ?, ?, 'L1', NULL, NULL, 'queued', 1)`, [VS.visit, IDS.tenant, IDS.schoolOak, IDS.sessionOakEnhanced]);
      await db.run(`INSERT INTO visit_student (visit_id, student_id) VALUES (?, ?)`, [VS.visit, J]);
      const rR = await post(`/v1/delegations/${del}/reserve-release`, IDS.userOakRcc, { studentId: J, sessionId: IDS.sessionOakEnhanced, visitId: VR.visit, authorizationRevision: 1, edgeEpoch: 1 });
      assert.equal(rR.statusCode, 200, rR.body);
      const rR2 = await post(`/v1/delegations/${del}/reserve-release`, IDS.userOakRcc, { studentId: J, sessionId: IDS.sessionOakEnhanced, visitId: VR.visit, authorizationRevision: 1, edgeEpoch: 1 });
      assert.equal(rR2.statusCode, 200, rR2.body);
      const c1 = await post(`/v1/delegations/${del}/commit-consumption`, IDS.userOakRcc, { reservationId: rR.json().reservationId });
      assert.equal(c1.statusCode, 200, c1.body);
      const b = await snapshot();
      const c2 = await post(`/v1/delegations/${del}/commit-consumption`, IDS.userOakRcc, { reservationId: rR2.json().reservationId });
      stats.delegateSameDelegation = `${c2.statusCode} ${c2.json().code} ${c2.json().message}`;
      await refused(c2, b, 'second commit of the same delegation');
      assert.equal(c2.json().message, 'Grant already consumed');
    });

    it('handoff guard: Enhanced release in S1 (handed_over), STANDARD session S2 same date: handoff refused 409 ALREADY_CONSUMED, nothing written', async () => {
      await resetJordan();
      const VR = await guardianAt(IDS.sessionOakEnhanced);
      const rR = await vReserve(VR);
      const cR = await rCommit(rR.json().reservationId);
      assert.equal(cR.statusCode, 200, cR.body);
      assert.equal((await handoff(VR)).statusCode, 200);
      assert.equal((await confirm(VR, cR.json().releaseCommitId)).statusCode, 200);
      const S2 = await newSession('STANDARD');
      const VS = await visitWithDismissal(S2);
      const b = await snapshot();
      const h = await handoff(VS);
      let p: Awaited<ReturnType<typeof post>> | null = null;
      if (h.statusCode === 200) p = await confirm(VS, h.json().releaseCommitId);
      stats.standardAfterEnhanced = { handoff: `${h.statusCode} ${h.json().code ?? ''}`, confirm: p ? p.statusCode : null, handedOverToday: await handedOverToday() };
      await refused(h, b, 'Standard handoff after Enhanced release');
      assert.equal(await handedOverToday(), 1);
    });

    it('handoff guard: committed (not yet handed over) in S1, STANDARD S2 handoff refused', async () => {
      await resetJordan();
      const VR = await guardianAt(IDS.sessionOakEnhanced);
      const rR = await vReserve(VR);
      assert.equal((await rCommit(rR.json().reservationId)).statusCode, 200);
      const S2 = await newSession('STANDARD');
      const VS = await visitWithDismissal(S2);
      const b = await snapshot();
      const h = await handoff(VS);
      stats.standardAfterCommitOnly = `${h.statusCode} ${h.json().code ?? ''}`;
      await refused(h, b, 'Standard handoff after Enhanced commit');
    });

    it('two STANDARD sessions same date: second handoff refused; confirm guard refuses a legacy second release_authorized', async () => {
      await resetJordan();
      const S2 = await newSession('STANDARD');
      const S3 = await newSession('STANDARD');
      const A = await visitWithDismissal(S2);
      const B = await visitWithDismissal(S3);
      const hA = await handoff(A);
      assert.equal(hA.statusCode, 200, hA.body);
      const b = await snapshot();
      const hB = await handoff(B);
      stats.twoStandard = `handoff A ${hA.statusCode}, handoff B ${hB.statusCode} ${hB.json().code ?? ''}`;
      await refused(hB, b, 'second Standard handoff');
      // Legacy row (as written before the fix): B already release_authorized. A confirms first; B's confirm is refused.
      const legacyCommit = randomUUID();
      await db.run(`UPDATE student_dismissal SET state = 'release_authorized', version = 2, release_commit_id = ? WHERE id = ?`, [legacyCommit, B.dis]);
      assert.equal((await confirm(A, hA.json().releaseCommitId)).statusCode, 200);
      const b2 = await snapshot();
      const pB = await confirm(B, legacyCommit);
      stats.confirmLegacy = `${pB.statusCode} ${pB.json().code ?? ''}`;
      await refused(pB, b2, 'confirm of a legacy second release_authorized');
      assert.equal(await handedOverToday(), 1);
    });

    it('handoff guard (independent of the commit guard): legacy committed reservation in S1 blocks an Enhanced handoff in S2 that has its own commit', async () => {
      await resetJordan();
      const S2 = await newSession('ENHANCED_SECURITY');
      const g = await newGuardian();
      const VR = await guardianAt(IDS.sessionOakEnhanced, g);
      const VS = await guardianAt(S2, g);
      const rR = await vReserve(VR);
      const rS = await vReserve(VS);
      const cS = await rCommit(rS.json().reservationId);
      assert.equal(cS.statusCode, 200, cS.body);
      // Simulate a pre-fix second commit in S1 (written directly).
      await db.run(`UPDATE release_reservation SET release_commit_id = ? WHERE id = ?`, [randomUUID(), rR.json().reservationId]);
      const b = await snapshot();
      const h = await handoff(VS);
      stats.handoffLegacyCommit = `${h.statusCode} ${h.json().code ?? ''}`;
      await refused(h, b, 'Enhanced handoff with a second committed release today');
    });

    it('legit: an uncommitted (live or expired) reservation in S1 does not block S2; re-reserve the same day commits once', async () => {
      await resetJordan();
      const S2 = await newSession('ENHANCED_SECURITY');
      const g = await newGuardian();
      const VR = await guardianAt(IDS.sessionOakEnhanced, g);
      const VS = await guardianAt(S2, g);
      const live = await vReserve(VR);
      assert.equal(live.statusCode, 200, live.body);
      const exp = await vReserve(VS);
      assert.equal(exp.statusCode, 200, exp.body);
      await db.run(`UPDATE release_reservation SET expires_at = ? WHERE id = ?`, [new Date(Date.now() - 60_000).toISOString(), exp.json().reservationId]);
      const ce = await rCommit(exp.json().reservationId);
      assert.equal(ce.statusCode, 409, ce.body);
      assert.equal(ce.json().code, 'RESERVATION_EXPIRED');
      const again = await vReserve(VS);
      assert.equal(again.statusCode, 200, again.body);
      const c = await rCommit(again.json().reservationId);
      assert.equal(c.statusCode, 200, c.body);
      assert.equal((await handoff(VS)).statusCode, 200);
      assert.equal((await confirm(VS, c.json().releaseCommitId)).statusCode, 200);
      const b = await snapshot();
      await refused(await rCommit(live.json().reservationId), b, 'S1 live reservation commit after S2 release');
      stats.legitReReserve = { expiredCommit: ce.json().code, handedOverToday: await handedOverToday() };
    });

    it('legit single session: guardian commit + same-key replay + handoff unaffected; hold after authorize still 200', async () => {
      await resetJordan();
      const VR = await guardianAt(IDS.sessionOakEnhanced);
      const r = await vReserve(VR);
      const k = randomUUID();
      const c = await post(`/v1/release-reservations/${r.json().reservationId}/commit-consumption`, IDS.userOakRcc, {}, k);
      assert.equal(c.statusCode, 200, c.body);
      const replay = await post(`/v1/release-reservations/${r.json().reservationId}/commit-consumption`, IDS.userOakRcc, {}, k);
      assert.equal(replay.statusCode, 200, replay.body);
      assert.equal(replay.json().releaseCommitId, c.json().releaseCommitId);
      const h = await handoff(VR);
      assert.equal(h.statusCode, 200, h.body);
      const held = await post(`/v1/dismissals/${VR.dis}/hold`, IDS.userOakRcc, { expectedVersion: 2, reason: 'p2115b synthetic' });
      stats.holdAfterAuthorize = held.statusCode;
      assert.equal(held.statusCode, 200, held.body);
      assert.equal((await db.get<{ state: string }>(`SELECT state FROM student_dismissal WHERE id = ?`, [VR.dis]))?.state, 'held');
    });

    it('G2 different guardians: guardian #1 full release at VR (S1); guardian #2 at VS (S2) commit refused 409 ALREADY_CONSUMED, nothing written', async () => {
      await resetJordan();
      const S2 = await newSession('ENHANCED_SECURITY');
      const VR = await guardianAt(IDS.sessionOakEnhanced);
      const VS = await guardianAt(S2);
      const rR = await vReserve(VR); const rS = await vReserve(VS);
      assert.equal(rS.statusCode, 200, rS.body);
      const cR = await rCommit(rR.json().reservationId);
      assert.equal(cR.statusCode, 200, cR.body);
      assert.equal((await handoff(VR)).statusCode, 200);
      assert.equal((await confirm(VR, cR.json().releaseCommitId)).statusCode, 200);
      const b = await snapshot();
      const cS = await rCommit(rS.json().reservationId);
      stats.g2DifferentGuardians = `${cS.statusCode} ${cS.json().code ?? ''}`;
      await refused(cS, b, 'guardian #2 commit at VS');
      assert.equal(await handedOverToday(), 1);
    });

    it('G3 delegate then guardian: delegate full release at VR (S1); guardian at VS (S2) commit refused 409 ALREADY_CONSUMED', async () => {
      await resetJordan();
      const S2 = await newSession('ENHANCED_SECURITY');
      const VR = await visitWithDismissal(IDS.sessionOakEnhanced);
      const del = await newDelegation();
      await qrValidate(del, VR.visit);
      const dr = await post(`/v1/delegations/${del}/reserve-release`, IDS.userOakRcc, { studentId: J, sessionId: IDS.sessionOakEnhanced, visitId: VR.visit, authorizationRevision: 1, edgeEpoch: 1 });
      assert.equal(dr.statusCode, 200, dr.body);
      const dc = await post(`/v1/delegations/${del}/commit-consumption`, IDS.userOakRcc, { reservationId: dr.json().reservationId });
      assert.equal(dc.statusCode, 200, dc.body);
      await verify(VR.visit); // verification after the QR validation / commit (as P2-088 D2)
      const h = await handoff(VR, { delegationId: del });
      assert.equal(h.statusCode, 200, h.body);
      assert.equal((await confirm(VR, dc.json().releaseCommitId)).statusCode, 200);
      const VS = await guardianAt(S2);
      const rS = await vReserve(VS);
      assert.equal(rS.statusCode, 200, rS.body);
      const b = await snapshot();
      const cS = await rCommit(rS.json().reservationId);
      stats.g3DelegateThenGuardian = `${cS.statusCode} ${cS.json().code ?? ''}`;
      await refused(cS, b, 'guardian commit at VS after delegate release at VR');
      assert.equal(await handedOverToday(), 1);
    });

    it('OBS-13: malformed / non-canonical reservationId on delegation commit-consumption -> 422 VALIDATION before any DB read, no writes, no idempotency record', async () => {
      await resetJordan();
      const del = await newDelegation();
      const bad: unknown[] = ['not-a-uuid', '', 'ABCDEF01-2345-4678-89AB-CDEF01234567', randomUUID().toUpperCase(), `${randomUUID()} `, 42, null, "x' OR '1'='1"];
      const out: string[] = [];
      for (const reservationId of bad) {
        const b = await snapshot();
        const r = await post(`/v1/delegations/${del}/commit-consumption`, IDS.userOakRcc, { reservationId });
        out.push(`${JSON.stringify(reservationId)} -> ${r.statusCode} ${(() => { try { return r.json().code; } catch { return 'non-json'; } })()}`);
        assert.equal(r.statusCode, 422, `${JSON.stringify(reservationId)}: ${r.body}`);
        const j = r.json();
        assert.deepEqual(Object.keys(j).sort(), ['code', 'message', 'requestId']);
        assert.equal(j.code, 'VALIDATION');
        assert.equal(j.message, 'reservationId must be a uuid');
        assert.equal(await snapshot(), b, `${JSON.stringify(reservationId)} wrote something`);
      }
      // canonical but unknown id: unchanged behaviour (not 5xx, not 422)
      const u = await post(`/v1/delegations/${del}/commit-consumption`, IDS.userOakRcc, { reservationId: randomUUID() });
      out.push(`unknown canonical -> ${u.statusCode} ${u.json().code ?? ''}`);
      stats.obs13 = out;
      assert.ok(u.statusCode >= 400 && u.statusCode < 500 && u.statusCode !== 422, u.body);
    });

    for (const [n, iters] of [[2, RACE2], [3, RACE3]] as const) {
      it(`OBS-12 race: ${iters} x ${n}-way one delegation reserved in ${n} same-date sessions, concurrent commits -> exactly one 200, every loser 409 ALREADY_CONSUMED`, async () => {
        const hist: Record<string, number> = {};
        let bad = 0;
        for (let i = 0; i < iters; i++) {
          await resetJordan();
          const del = await newDelegation();
          const rs: string[] = [];
          for (let k = 0; k < n; k++) {
            const v = await visitWithDismissal(await newSession('ENHANCED_SECURITY'));
            await qrValidate(del, v.visit);
            const r = await post(`/v1/delegations/${del}/reserve-release`, IDS.userOakRcc, { studentId: J, sessionId: v.session, visitId: v.visit, authorizationRevision: 1, edgeEpoch: 1 });
            assert.equal(r.statusCode, 200, r.body);
            rs.push(r.json().reservationId);
          }
          const cs = await Promise.all(rs.map((id) => post(`/v1/delegations/${del}/commit-consumption`, IDS.userOakRcc, { reservationId: id })));
          const codes = cs.map((c) => `${c.statusCode}${c.statusCode === 200 ? '' : ' ' + c.json().code}`).sort();
          hist[codes.join(',')] = (hist[codes.join(',')] ?? 0) + 1;
          if (cs.filter((c) => c.statusCode === 200).length !== 1 || cs.filter((c) => c.statusCode === 409 && c.json().code === 'ALREADY_CONSUMED').length !== n - 1) bad++;
          assert.equal(await committedToday(), 1);
        }
        stats[`obs12Delegate${n}way`] = { iters, badRounds: bad, hist };
        assert.equal(bad, 0, JSON.stringify(hist));
      });

      for (const kind of ['G2-different-guardians', 'G3-delegate+guardian'] as const) {
        it(`race ${kind}: ${iters} x ${n}-way concurrent commits in ${n} same-date Enhanced sessions -> exactly one 200 (rest 409 ALREADY_CONSUMED); then handoff+confirm -> handed_over once`, async () => {
          const perIter: number[] = []; const handed: number[] = []; const codes: Record<string, number> = {};
          for (let i = 0; i < iters; i++) {
            await resetJordan();
            const legs: { v: { session: string; visit: string; dis: string }; commit: () => ReturnType<typeof post>; handExtra: Record<string, unknown> }[] = [];
            for (let k = 0; k < n; k++) {
              const S = await newSession('ENHANCED_SECURITY');
              if (kind === 'G3-delegate+guardian' && k === 0) {
                const v = await visitWithDismissal(S);
                const del = await newDelegation(); await qrValidate(del, v.visit);
                const r = await post(`/v1/delegations/${del}/reserve-release`, IDS.userOakRcc, { studentId: J, sessionId: S, visitId: v.visit, authorizationRevision: 1, edgeEpoch: 1 });
                assert.equal(r.statusCode, 200, r.body);
                legs.push({ v, commit: () => post(`/v1/delegations/${del}/commit-consumption`, IDS.userOakRcc, { reservationId: r.json().reservationId }), handExtra: { delegationId: del } });
              } else {
                const v = await guardianAt(S);
                const r = await vReserve(v); assert.equal(r.statusCode, 200, r.body);
                legs.push({ v, commit: () => rCommit(r.json().reservationId), handExtra: {} });
              }
            }
            const out = await Promise.all(legs.map((l) => l.commit()));
            for (const o of out) { const key = `${o.statusCode} ${o.statusCode === 200 ? '' : o.json().code}`.trim(); codes[key] = (codes[key] ?? 0) + 1; }
            perIter.push(out.filter((o) => o.statusCode === 200).length);
            await Promise.all(legs.map(async (l, k) => {
              if (out[k].statusCode !== 200) return;
              if (l.handExtra.delegationId) await verify(l.v.visit);
              const h = await handoff(l.v, l.handExtra);
              if (h.statusCode === 200) await confirm(l.v, out[k].json().releaseCommitId);
            }));
            handed.push(await handedOverToday());
          }
          stats[`race_${kind}_${n}way`] = { iters, successesPerIter: perIter, handedOverPerIter: handed, codes };
          assert.ok(!Object.keys(codes).some((c) => c.startsWith('5')), JSON.stringify(codes));
          assert.deepEqual(perIter, Array(iters).fill(1), `successes per iteration ${JSON.stringify(perIter)}`);
          assert.equal(codes['409 ALREADY_CONSUMED'] ?? 0, iters * (n - 1), JSON.stringify(codes));
          assert.deepEqual(handed, Array(iters).fill(1), `handed_over per iteration ${JSON.stringify(handed)}`);
        });
      }
    }

    for (const [n, iters] of [[2, RACE2], [3, RACE3]] as const) {
      it(`race: ${iters} x ${n}-way concurrent guardian commits for Jordan in ${n} same-date Enhanced sessions -> exactly one 200 per iteration; then handoff+confirm each -> handed_over once`, async () => {
        const perIter: number[] = [];
        const handed: number[] = [];
        const codes: Record<string, number> = {};
        for (let i = 0; i < iters; i++) {
          await resetJordan();
          const g = await newGuardian();
          const vs = [];
          for (let k = 0; k < n; k++) vs.push(await guardianAt(await newSession('ENHANCED_SECURITY'), g));
          const res = [];
          for (const v of vs) { const r = await vReserve(v); assert.equal(r.statusCode, 200, r.body); res.push(r.json().reservationId as string); }
          const out = await Promise.all(res.map((id) => rCommit(id)));
          for (const o of out) { const key = `${o.statusCode} ${o.statusCode === 200 ? '' : o.json().code}`.trim(); codes[key] = (codes[key] ?? 0) + 1; }
          perIter.push(out.filter((o) => o.statusCode === 200).length);
          await Promise.all(vs.map(async (v, k) => {
            if (out[k].statusCode !== 200) return;
            const h = await handoff(v);
            if (h.statusCode === 200) await confirm(v, out[k].json().releaseCommitId);
          }));
          handed.push(await handedOverToday());
        }
        stats[`race${n}way`] = { iters, successesPerIter: perIter, handedOverPerIter: handed, codes, no5xx: !Object.keys(codes).some((c) => c.startsWith('5')) };
        assert.ok(!Object.keys(codes).some((c) => c.startsWith('5')), JSON.stringify(codes));
        assert.deepEqual(perIter, Array(iters).fill(1), `successes per iteration ${JSON.stringify(perIter)}`);
        assert.deepEqual(handed, Array(iters).fill(1), `handed_over per iteration ${JSON.stringify(handed)}`);
      });

      it(`race: ${iters} x ${n}-way concurrent STANDARD handoffs for Jordan in ${n} same-date sessions -> exactly one 200; confirm -> handed_over once`, async () => {
        const perIter: number[] = [];
        const handed: number[] = [];
        const codes: Record<string, number> = {};
        for (let i = 0; i < iters; i++) {
          await resetJordan();
          const vs = [];
          for (let k = 0; k < n; k++) vs.push(await visitWithDismissal(await newSession('STANDARD')));
          const out = await Promise.all(vs.map((v) => handoff(v)));
          for (const o of out) { const key = `${o.statusCode} ${o.statusCode === 200 ? '' : o.json().code}`.trim(); codes[key] = (codes[key] ?? 0) + 1; }
          perIter.push(out.filter((o) => o.statusCode === 200).length);
          await Promise.all(vs.map(async (v, k) => { if (out[k].statusCode === 200) await confirm(v, out[k].json().releaseCommitId); }));
          handed.push(await handedOverToday());
        }
        stats[`raceStandard${n}way`] = { iters, successesPerIter: perIter, handedOverPerIter: handed, codes };
        assert.ok(!Object.keys(codes).some((c) => c.startsWith('5')), JSON.stringify(codes));
        assert.deepEqual(perIter, Array(iters).fill(1), `successes per iteration ${JSON.stringify(perIter)}`);
        assert.deepEqual(handed, Array(iters).fill(1), `handed_over per iteration ${JSON.stringify(handed)}`);
      });
    }
  });
}
