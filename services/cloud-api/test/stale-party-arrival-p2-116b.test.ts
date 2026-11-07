import {pickupPersonFixture} from './helpers/pickupPersonFixture.js';
/**
 * TASK-P2-116b (repro-first, liveness): a delegate pass QR-validated at a visit but never committed leaves a
 * delegate visit_party row; a real linked guardian then confirmed at that visit gets 409 VISIT_PARTY_CONFLICT
 * (guardianArrivalService.ts resolveExisting :145-150 treats ANY other existing row as binding).
 * Security P2-114s item 5 (S) / Architect P2-097s probe L2.
 *
 *   A1 delegate validated, never reserved               -> guardian arrival (liveness expectation: 200/201)
 *   A2 delegate validated + reserved, reservation expired -> guardian arrival (liveness expectation: 200/201)
 *   A3 delegate validated + reserved, delegation revoked (reservation unexpired, uncommitted) -> observed only
 *      (there is no reservation-release route; revoke is the only way a pending delegate reservation dies early)
 *   C1 control: delegate with a LIVE reservation       -> guardian must stay 409 VISIT_PARTY_CONFLICT, nothing written
 *   C2 control: delegate COMMITTED at the visit         -> guardian must stay 409 VISIT_PARTY_CONFLICT, nothing written
 *
 * RG_P2116B_EXPECT=fixed retains the historical pre-decision oracle for A1/A2 (do not use for acceptance);
 * The default baseline mode now asserts decision 1/16: ordinary arrival is 409, takeover must be explicit.
 * Controls are asserted identically in both modes. Drivers: sql.js + PGlite; + TCP pg with RG_TEST_TCP_PG=1.
 * Synthetic data only.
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

const EXPECT = process.env.RG_P2116B_EXPECT === 'fixed' ? 'fixed' : 'baseline';
const J = IDS.studentJordan;
let gSeq = 0x10;
const newUserId = () => `33333333-3333-4333-8333-33333316${(gSeq++).toString(16).padStart(4, '0')}`;
const hash = (t: string) => createHash('sha256').update(t).digest('hex');

for (const driver of TEST_DRIVERS) {
  describe(`P2-116b stale delegate party vs guardian arrival (${driver}, EXPECT=${EXPECT})`, { concurrency: 1 }, () => {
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
      await db.run(`INSERT INTO app_user (id, display_name, email) VALUES (?, 'P2-116b guardian', ?)`, [id, `${id.slice(-8)}@synthetic.invalid`]);
      await db.run(
        `INSERT INTO guardian_student_relationship (id, tenant_id, school_id, guardian_user_id, student_id, source, ${isSqlite() ? 'permissions_json' : 'permissions'}, effective_from, effective_to, restriction_ref)
         VALUES (?, ?, ?, ?, ?, 'school_roster', ?, '2026-09-01T00:00:00.000Z', NULL, NULL)`,
        [randomUUID(), IDS.tenant, IDS.schoolOak, id, J, isSqlite() ? JSON.stringify(['view_today', 'create_delegation']) : ['view_today', 'create_delegation']],
      );
      return id;
    }
    async function newSession(mode: 'STANDARD' | 'ENHANCED_SECURITY') {
      const id = randomUUID();
      await db.run(
        `INSERT INTO dismissal_session (id, tenant_id, school_id, school_date, mode, policy_revision, status, version) VALUES (?, ?, ?, ?, ?, 1, 'active', 1)`,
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
         VALUES (?, ?, ?, ?, 'P2116b Delegate', '+15555551150', ?, ?, ?, ?, 1, 'active', 1)`,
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
      const a = await arrive(v.visit, guardian);
      rec(`arrival ${session.slice(0, 4)}`, a);
      assert.ok(a.statusCode === 200 || a.statusCode === 201, a.body);
      await verify(v.visit);
      return { ...v, g: guardian };
    }


    const partyRow = (visit: string) =>
      db.get<Record<string, unknown>>(`SELECT id, guardian_user_id, delegation_id, actor_id, actor_role, source FROM visit_party WHERE visit_id = ? AND student_id = ?`, [visit, J]);
    const code = (r: { body: string }) => { try { return JSON.parse(r.body).code ?? ''; } catch { return ''; } };
    /** Delegate QR-validated at a fresh visit in the Enhanced seed session (driver verified). */
    async function delegateAt() {
      await resetJordan();
      const v = await visitWithDismissal(IDS.sessionOakEnhanced);
      await verify(v.visit);
      const del = await newDelegation();
      await qrValidate(del, v.visit);
      const p = await partyRow(v.visit);
      assert.equal(String(p?.delegation_id), del, 'delegate party row recorded by QR validate');
      return { ...v, del };
    }
    const dReserve = (v: { visit: string; session: string; del: string }) =>
      post(`/v1/delegations/${v.del}/reserve-release`, IDS.userOakRcc, { studentId: J, sessionId: v.session, visitId: v.visit, authorizationRevision: 1, edgeEpoch: 1 });
    /** Guardian arrival outcome for a fresh linked guardian (or the delegation creator). */
    async function guardianArrives(visit: string, g?: string) {
      const guardian = g ?? (await newGuardian());
      const before = await snapshot();
      const rowBefore = JSON.stringify(await partyRow(visit));
      const r = await arrive(visit, guardian);
      return { r, guardian, before, rowBefore, after: await snapshot(), rowAfter: JSON.stringify(await partyRow(visit)) };
    }
    function liveness(name: string, o: Awaited<ReturnType<typeof guardianArrives>>) {
      stats[name] = `${o.r.statusCode} ${code(o.r)}`;
      if (EXPECT === 'baseline') {
        assert.equal(o.r.statusCode, 409, `${name} baseline: ${o.r.body}`);
        assert.equal(code(o.r), 'VISIT_PARTY_CONFLICT');
        assert.equal(o.after, o.before, `${name} baseline wrote something`);
        return;
      }
      assert.ok(o.r.statusCode === 200 || o.r.statusCode === 201,
        `${name}: a legitimate guardian arrival must not be blocked by a delegate party row with no live reservation or commit; got ${o.r.statusCode} ${o.r.body}`);
      const b = o.r.json();
      assert.equal(b.visitParty.guardianUserId, o.guardian);
      assert.equal(b.grantsPickupAuthority, false);
      assert.equal(b.confirmsHandoff, false);
    }
    async function control(name: string, o: Awaited<ReturnType<typeof guardianArrives>>) {
      stats[name] = `${o.r.statusCode} ${code(o.r)}`;
      assert.equal(o.r.statusCode, 409, `${name}: ${o.r.body}`);
      const b = o.r.json();
      assert.deepEqual(Object.keys(b).sort(), ['code', 'message', 'requestId']);
      assert.equal(b.code, 'VISIT_PARTY_CONFLICT');
      assert.equal(b.message, 'A different party is already recorded for this student on this visit');
      assert.equal(o.after, o.before, `${name} wrote something`);
      assert.equal(o.rowAfter, o.rowBefore, `${name} changed the delegate party row`);
    }

    before(async () => {
      db = await openTestDb(driver);
      app = await buildApp(db);
      await app.ready();
    });
    after(async () => {
      console.log(`P2-116b[${driver}] EXPECT=${EXPECT} STATS ${JSON.stringify(stats)}`);
      await app.close();
      await db.close();
    });

    it('A1 decision 1: validated delegate blocks ordinary guardian arrival (explicit takeover required)', async () => {
      const v = await delegateAt();
      liveness('A1_validated_unreserved', await guardianArrives(v.visit));
    });

    it('A2 decision 1: expired reservation does not allow implicit guardian arrival', async () => {
      const v = await delegateAt();
      const dr = await dReserve(v);
      assert.equal(dr.statusCode, 200, dr.body);
      await db.run(`UPDATE release_reservation SET expires_at = ? WHERE id = ?`, ['2000-01-01T00:00:00.000Z', dr.json().reservationId]);
      liveness('A2_reserved_expired', await guardianArrives(v.visit));
    });

    it('A3 (observed) delegate reserved at VR, delegation revoked, reservation uncommitted + unexpired: guardian arrival outcome recorded', async () => {
      const v = await delegateAt();
      const dr = await dReserve(v);
      assert.equal(dr.statusCode, 200, dr.body);
      await db.run(`UPDATE delegation SET state = 'revoked', version = version + 1 WHERE id = ?`, [v.del]);
      const o = await guardianArrives(v.visit);
      stats.A3_revoked_pending_observed = `${o.r.statusCode} ${code(o.r)}`;
    });

    it('C1 control: delegate with a LIVE reservation at VR: guardian arrival stays 409 VISIT_PARTY_CONFLICT, nothing written, row kept', async () => {
      const v = await delegateAt();
      const dr = await dReserve(v);
      assert.equal(dr.statusCode, 200, dr.body);
      await control('C1_live_reservation', await guardianArrives(v.visit));
    });

    it('C2 control: delegate COMMITTED at VR: guardian arrival stays 409 VISIT_PARTY_CONFLICT, nothing written, row kept', async () => {
      const v = await delegateAt();
      const dr = await dReserve(v);
      assert.equal(dr.statusCode, 200, dr.body);
      const dc = await post(`/v1/delegations/${v.del}/commit-consumption`, IDS.userOakRcc, { reservationId: dr.json().reservationId });
      assert.equal(dc.statusCode, 200, dc.body);
      await control('C2_committed', await guardianArrives(v.visit));
    });

    it('C2b control: delegate COMMITTED and reservation now past expires_at: still 409 (a commit always binds)', async () => {
      const v = await delegateAt();
      const dr = await dReserve(v);
      assert.equal(dr.statusCode, 200, dr.body);
      const dc = await post(`/v1/delegations/${v.del}/commit-consumption`, IDS.userOakRcc, { reservationId: dr.json().reservationId });
      assert.equal(dc.statusCode, 200, dc.body);
      await db.run(`UPDATE release_reservation SET expires_at = ? WHERE id = ?`, ['2000-01-01T00:00:00.000Z', dr.json().reservationId]);
      await control('C2b_committed_expired', await guardianArrives(v.visit));
    });

    const takeover = (v: string, g: string, actor = IDS.userOakRcc) =>
      post(`/v1/visits/${v}/guardian-takeover`, actor, { studentId: J, guardianUserId: g });
    async function deadDelegate(expireReservation = true) {
      const v = await delegateAt();
      const dr = await dReserve(v); assert.equal(dr.statusCode, 200, dr.body);
      await db.run(`UPDATE delegation SET state = 'revoked', version = version + 1 WHERE id = ?`, [v.del]);
      if (expireReservation) await db.run(`UPDATE release_reservation SET expires_at = '2000-01-01T00:00:00.000Z' WHERE id = ?`, [dr.json().reservationId]);
      return { ...v, rid: dr.json().reservationId as string };
    }
    async function conflict(r: Awaited<ReturnType<typeof post>>, before: string, code = 'VISIT_PARTY_CONFLICT') {
      assert.equal(r.statusCode, 409, r.body); assert.equal(r.json().code, code, r.body);
      assert.equal(await snapshot(), before, 'refusal must write nothing');
    }
    it('decision 16: explicit takeover of revoked + expired reservation, audit before/after; fresh guardian reserve+commit; old permission cannot revive', async () => {
      const v = await deadDelegate(); const g = await newGuardian();
      const old = await partyRow(v.visit);
      const a = await takeover(v.visit, g); assert.equal(a.statusCode, 200, a.body);
      assert.equal(a.json().partyType, 'guardian'); assert.equal(a.json().grantRevived,false);
      assert.equal((await partyRow(v.visit))?.guardian_user_id,g);
      assert.deepEqual(Object.keys(a.json()).sort(),['grantRevived','partyType','source','studentId','visitId','visitPartyId']);
      const audits = await db.all<{before_state: unknown; after_state: unknown}>(`SELECT before_state, after_state FROM audit_event WHERE action = 'visit_party.guardian_takeover' AND entity_id = ?`, [String(old?.id)]);
      assert.equal(audits.length, 1); assert.ok(JSON.stringify(audits[0]).includes(v.del)); assert.ok(JSON.stringify(audits[0]).includes(g));
      const oldCommit = await post(`/v1/delegations/${v.del}/commit-consumption`, IDS.userOakRcc, { reservationId: v.rid });
      assert.equal(oldCommit.statusCode, 409, oldCommit.body);
      const h = await handoff(v); assert.equal(h.statusCode, 403, h.body);
      const tok=`tok-${randomUUID()}`; await db.run(`INSERT INTO qr_presentation (id,delegation_id,nonce_hash,expires_at,key_version) VALUES (?,?,?,'2099-01-01T00:00:00.000Z',1)`,[randomUUID(),v.del,hash(tok)]);
      const qr = await post('/v1/qr-presentations/validate', IDS.userOakVerifier, {opaqueToken: tok, visitId: v.visit});
      assert.equal(qr.statusCode,200,qr.body); assert.equal(qr.json().valid,false,qr.body);
      const neutralOld=await rCommit(v.rid); assert.equal(neutralOld.statusCode,409,neutralOld.body);
      const nr = await vReserve(v); assert.equal(nr.statusCode, 200, nr.body);
      const nc = await rCommit(nr.json().reservationId); assert.equal(nc.statusCode, 200, nc.body);
      assert.equal((await db.get<{guardian_user_id:string}>(`SELECT guardian_user_id FROM release_reservation WHERE id = ?`, [nr.json().reservationId]))?.guardian_user_id,g);
      const staleVerification = await handoff(v); assert.equal(staleVerification.statusCode,403,staleVerification.body);
      assert.equal(staleVerification.json().code,'DRIVER_VERIFICATION_REQUIRED');
      await verify(v.visit); const fresh=await handoff(v); assert.equal(fresh.statusCode,200,fresh.body);
      assert.equal((await confirm(v,nc.json().releaseCommitId)).statusCode,200);

    });
    it('decision 16: never-reserved delegate whose pass expired permits explicit takeover only', async () => {
      const v = await delegateAt(); const g = await newGuardian();
      await db.run(`UPDATE delegation SET window_end = '2000-01-01T00:00:00.000Z' WHERE id = ?`, [v.del]);
      const before = await snapshot(); await conflict(await arrive(v.visit,g),before);
      const a = await takeover(v.visit,g); assert.equal(a.statusCode,200,a.body);
    });
    it('decision 16: still-usable delegate pass blocks takeover even with no reservation or expired reservation', async () => {
      for (const reserved of [false,true]) {
        const v = await delegateAt(); const g = await newGuardian();
        if (reserved) { const dr=await dReserve(v); assert.equal(dr.statusCode,200,dr.body); await db.run(`UPDATE release_reservation SET expires_at = '2000-01-01T00:00:00.000Z' WHERE id = ?`,[dr.json().reservationId]); }
        const before=await snapshot(); await conflict(await takeover(v.visit,g),before,'TAKEOVER_NOT_ELIGIBLE');
      }
    });
    it('decision 16: revoked delegate + unexpired reservation refused conservatively; no permission is stolen', async () => {
      const v=await deadDelegate(false); const g=await newGuardian(); const before=await snapshot(); await conflict(await takeover(v.visit,g),before,'TAKEOVER_NOT_ELIGIBLE');
    });
    it('decision 16: committed permission and actual physical handoff can never be taken over', async () => {
      for (const physical of [false,true]) {
        const v=await delegateAt(); const dr=await dReserve(v); assert.equal(dr.statusCode,200,dr.body);
        const c=await post(`/v1/delegations/${v.del}/commit-consumption`,IDS.userOakRcc,{reservationId:dr.json().reservationId}); assert.equal(c.statusCode,200,c.body);
        if (physical) await db.run(`UPDATE student_dismissal SET state = 'handed_over', release_commit_id = ? WHERE id = ?`,[c.json().releaseCommitId,v.dis]);
        await db.run(`UPDATE release_reservation SET expires_at = '2000-01-01T00:00:00.000Z' WHERE id = ?`,[dr.json().reservationId]);
        const g=await newGuardian(); const before=await snapshot(); await conflict(await takeover(v.visit,g),before,physical?'HANDOFF_ALREADY_CONFIRMED':'TAKEOVER_NOT_ELIGIBLE');
      }
    });
    it('decision 16: handoff without reservation (legacy) blocks takeover; role and guardian eligibility still enforced', async () => {
      const v=await deadDelegate(); const g=await newGuardian();
      await db.run(`UPDATE student_dismissal SET state = 'handed_over' WHERE id = ?`,[v.dis]);
      const before=await snapshot(); await conflict(await takeover(v.visit,g),before,'HANDOFF_ALREADY_CONFIRMED');
      const denied=await takeover(v.visit,g,IDS.userOakTeacher); assert.equal(denied.statusCode,403,denied.body);
    });
    it('decision 16: revoked guardian relationship cannot take over; no writes',async()=>{
      const v=await deadDelegate(); const g=await newGuardian();
      await db.run(`UPDATE guardian_student_relationship SET effective_to = '2000-01-01T00:00:00.000Z' WHERE guardian_user_id = ?`,[g]);
      const before=await snapshot(); const r=await takeover(v.visit,g); assert.equal(r.statusCode,409,r.body); assert.equal(r.json().code,'VISIT_MISMATCH'); assert.equal(await snapshot(),before);
    });
    it('Q3: QR validate cannot replace even an unreserved guardian party',async()=>{
      await resetJordan(); const v=await guardianAt(IDS.sessionOakEnhanced); const del=await newDelegation();
      const token=`tok-${randomUUID()}`; await db.run(`INSERT INTO qr_presentation (id,delegation_id,nonce_hash,expires_at,key_version) VALUES (?,?,?,'2099-01-01T00:00:00.000Z',1)`,[randomUUID(),del,hash(token)]);
      const before=await snapshot(); const r=await post('/v1/qr-presentations/validate',IDS.userOakVerifier,{opaqueToken:token,visitId:v.visit}); await conflict(r,before);
    });
    it('pg race: 12 rounds explicit takeover vs delegate reserve on same visit; no stale permission revival or silent overwrite',async()=>{
      for(let i=0;i<12;i++) {
        const v=await deadDelegate(); const g=await newGuardian();
        const [a,r]=await Promise.all([takeover(v.visit,g),dReserve(v)]);
        assert.equal(a.statusCode,200,a.body); assert.equal(r.statusCode,409,r.body);
        const row=await partyRow(v.visit); assert.equal(row?.guardian_user_id,g);
      }
    });
    it('pg race: 12 rounds two distinct guardians explicitly taking over; exactly one success and one conflict',async()=>{
      for(let i=0;i<12;i++) {
        const v=await deadDelegate(); const g1=await newGuardian(),g2=await newGuardian();
        const rs=await Promise.all([takeover(v.visit,g1),takeover(v.visit,g2)]);
        assert.deepEqual(rs.map(r=>r.statusCode).sort(),[200,409]);
        assert.equal(rs.find(r=>r.statusCode===409)?.json().code,'VISIT_PARTY_CONFLICT');
      }
    });

    it('pg race: 12 rounds active delegate reserve vs explicit takeover; reservation wins, guardian never steals it',async()=>{
      for(let i=0;i<12;i++) {
        const v=await delegateAt(); const g=await newGuardian();
        const [a,r]=await Promise.all([takeover(v.visit,g),dReserve(v)]);
        assert.equal(a.statusCode,409,a.body); assert.equal(a.json().code,'TAKEOVER_NOT_ELIGIBLE'); assert.equal(r.statusCode,200,r.body);
        assert.equal((await partyRow(v.visit))?.delegation_id,v.del);
      }
    });

    it('P2-120a: same-key replay writes no second audit; body mismatch rejected; restricted guardian cannot replay',async()=>{
      const v=await deadDelegate();const g=await newGuardian();const key=randomUUID();
      const send=(guardianUserId:string)=>post(`/v1/visits/${v.visit}/guardian-takeover`,IDS.userOakRcc,{studentId:J,guardianUserId},key);
      const first=await send(g);assert.equal(first.statusCode,200,first.body);const before=await snapshot();
      const replay=await send(g);assert.equal(replay.statusCode,200,replay.body);assert.deepEqual(replay.json(),first.json());assert.equal(await snapshot(),before);
      const other=await newGuardian();const mismatch=await send(other);assert.equal(mismatch.statusCode,409,mismatch.body);assert.equal(mismatch.json().code,'IDEMPOTENCY_KEY_REUSE');
      await db.run(`UPDATE guardian_student_relationship SET restriction_ref = 'synthetic-restriction' WHERE guardian_user_id = ?`,[g]);
      const restricted=await send(g);assert.equal(restricted.statusCode,409,restricted.body);assert.equal(restricted.json().code,'PICKUP_RESTRICTED');
    });
    it('P2-120a: cross-school, closed session and malformed body cannot cause takeover',async()=>{
      const v=await deadDelegate();const g=await newGuardian();
      const malformed=await post(`/v1/visits/${v.visit}/guardian-takeover`,IDS.userOakRcc,{studentId:J,guardianUserId:g,force:true});assert.equal(malformed.statusCode,422,malformed.body);
      const cross=await post(`/v1/visits/${v.visit}/guardian-takeover`,IDS.userPineRcc,{studentId:J,guardianUserId:g});assert.equal(cross.statusCode,403,cross.body);
      await db.run(`UPDATE dismissal_session SET status = 'closed' WHERE id = ?`,[v.session]);
      const closed=await takeover(v.visit,g);assert.equal(closed.statusCode,409,closed.body);assert.equal(closed.json().code,'SESSION_CLOSED');
      await db.run(`UPDATE dismissal_session SET status = 'active' WHERE id = ?`,[v.session]);
    });
  });
}
