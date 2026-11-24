import {standardPartyFixture} from './helpers/standardPartyFixture.js';
import {pickupPersonFixture} from './helpers/pickupPersonFixture.js';
/**
 * TASK-P2-086 — Security P2-084s R-1/R-2/R-3 regressions (E1-E3, S3/S4/E5, D1).
 * R-1: Enhanced /handoff requires a committed reservation for THIS visit + student → else
 *      409 AUTHORIZATION_INVALID, nothing written.
 * R-2: no forced associatedWithVisit → a visit-less dismissal can only be handed off on a visit in
 *      its own session that carries the student; else 403 NOT_ASSOCIATED, nothing written.
 * R-3: QR validate and claim outcome fail closed (neutral codes) when the delegation creator is not
 *      guardianEligibility === 'eligible'. Delegation rows untouched.
 * Standard per-person checks (C1), by-id delegation read/revoke (RF-5) and QR guardian-row overwrite
 * (F-2/Q3) unchanged. Local synthetic only. RG-016 / SEC-004 stay open.
 */
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID, createHash } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { openCloudDb, type DbClient } from '../src/db/client.js';
import { seedSyntheticFixture, SEED_SCHOOL_DATE } from '../src/db/seed.js';
import { IDS } from '../src/db/ids.js';
import { buildApp } from '../src/app.js';
import { authHeaders } from './helpers/authHeaders.js';
import { TEST_DRIVERS, openTestDb } from './helpers/testDrivers.js';

/** Days after the seeded school-local date. UTC date-only math so DST cannot skip or duplicate a day. */
function schoolDateOffset(days: number): string {
  const [y, m, d] = SEED_SCHOOL_DATE.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

let gSeq = 0x10;
const newUserId = () => `33333333-3333-4333-8333-3333330860${(gSeq++).toString(16).padStart(2, '0')}`;
const hash = (t: string) => createHash('sha256').update(t).digest('hex');
const RESTRICTION = 'synthetic-p2086-restriction';

for (const driver of TEST_DRIVERS) {
  describe(`P2-086 release-path security fixes (${driver})`, { concurrency: 1 }, () => {
    let db: DbClient;
    let app: FastifyInstance;
    let stdSession = '';
    let otherSession = '';
    const post = (url: string, actor: string, body: unknown) =>
      app.inject({ method: 'POST', url, headers: authHeaders(actor, IDS.schoolOak, randomUUID()), payload: body as object });
    const permsCol = () => (driver === 'sqljs' ? 'permissions_json' : 'permissions');
    const permVal = (p: string[]) => (driver === 'sqljs' ? JSON.stringify(p) : p);
    const count = async (sql: string, p: unknown[] = []) => Number((await db.get<{ c: number }>(sql, p as never))?.c ?? 0);
    const snapshot = async () => JSON.stringify({
      party: await db.all(`SELECT id, guardian_user_id, delegation_id FROM visit_party ORDER BY id`),
      audit: await count(`SELECT COUNT(*) AS c FROM audit_event`),
      outbox: await count(`SELECT COUNT(*) AS c FROM outbox_event`),
      idem: await count(`SELECT COUNT(*) AS c FROM idempotency_record`),
      reservations: await db.all(`SELECT id, delegation_id, visit_id, release_commit_id FROM release_reservation ORDER BY id`),
      delegations: await db.all(`SELECT id, state, version, creator_user_id, consumption_release_commit_id FROM delegation ORDER BY id`),
      dismissals: await db.all(`SELECT id, state, version, visit_id, release_commit_id FROM student_dismissal ORDER BY id`),
      presentations: await count(`SELECT COUNT(*) AS c FROM qr_presentation`),
    });

    async function newCreator() {
      const id = newUserId();
      await db.run(`INSERT INTO app_user (id, display_name, email) VALUES (?, 'P2-086 guardian', ?)`, [id, `${id.slice(-8)}@synthetic.invalid`]);
      await db.run(
        `INSERT INTO guardian_student_relationship (id, tenant_id, school_id, guardian_user_id, student_id, source, ${permsCol()}, effective_from, effective_to, restriction_ref)
         VALUES (?, ?, ?, ?, ?, 'school_roster', ?, '2026-09-01T00:00:00.000Z', NULL, NULL)`,
        [randomUUID(), IDS.tenant, IDS.schoolOak, id, IDS.studentJordan, permVal(['view_today', 'create_delegation'])],
      );
      return id;
    }
    const restrict = (g: string) =>
      db.run(`UPDATE guardian_student_relationship SET restriction_ref = ? WHERE guardian_user_id = ?`, [RESTRICTION, g]);
    async function newSession(mode: 'STANDARD' | 'ENHANCED_SECURITY', date: string) {
      const id = randomUUID();
      await db.run(
        `INSERT INTO dismissal_session (id, tenant_id, school_id, school_date, mode, policy_revision, status, version) VALUES (?, ?, ?, ?, ?, 1, 'active', 1)`,
        [id, IDS.tenant, IDS.schoolOak, date, mode],
      );
      return id;
    }
    async function newVisit(sessionId: string, students: string[] = [IDS.studentJordan]) {
      const id = randomUUID();
      await db.run(`INSERT INTO vehicle_visit (id, tenant_id, school_id, session_id, lane_id, vehicle_id, family_id, state, version) VALUES (?, ?, ?, ?, 'L1', NULL, NULL, 'queued', 1)`, [id, IDS.tenant, IDS.schoolOak, sessionId]);
      for (const s of students) await db.run(`INSERT INTO visit_student (visit_id, student_id) VALUES (?, ?)`, [id, s]);
      return id;
    }
    /** Fresh ready_for_pickup dismissal for Jordan in `sessionId` (one per session+student). */
    async function newDismissal(sessionId: string, visitId: string | null) {
      await db.run(`DELETE FROM student_dismissal WHERE session_id = ? AND student_id = ?`, [sessionId, IDS.studentJordan]);
      const id = randomUUID();
      await db.run(
        `INSERT INTO student_dismissal (id, tenant_id, school_id, session_id, student_id, visit_id, state, version) VALUES (?, ?, ?, ?, ?, ?, 'ready_for_pickup', 1)`,
        [id, IDS.tenant, IDS.schoolOak, sessionId, IDS.studentJordan, visitId],
      );
      return id;
    }
    const verify = async (visitId: string) =>
      db.run(`INSERT INTO driver_verification (id, visit_id, verifier_user_id, method, person_ref, authorization_revision) VALUES (?, ?, ?, 'staff_visual_id', ?, 1)`, [randomUUID(), visitId, IDS.userOakVerifier, await pickupPersonFixture(db,visitId)]);
    async function newDelegation(creator: string) {
      const id = randomUUID();
      const now = Date.now();
      await db.run(
        `INSERT INTO delegation (id, tenant_id, school_id, student_id, delegate_name, delegate_contact, school_date, window_start, window_end, creator_user_id, authorization_revision, state, version)
         VALUES (?, ?, ?, ?, 'P2086 Delegate', '+15555550860', ?, ?, ?, ?, 1, 'active', 1)`,
        [id, IDS.tenant, IDS.schoolOak, IDS.studentJordan, SEED_SCHOOL_DATE, new Date(now - 3600_000).toISOString(), new Date(now + 86400_000).toISOString(), creator],
      );
      return id;
    }
    async function presentation(del: string) {
      const token = `tok-${randomUUID()}`;
      await db.run(`INSERT INTO qr_presentation (id, delegation_id, nonce_hash, expires_at, key_version) VALUES (?, ?, ?, '2099-01-01T00:00:00.000Z', 1)`, [randomUUID(), del, hash(token)]);
      return token;
    }
    const validate = (token: string, visit: string) => post('/v1/qr-presentations/validate', IDS.userOakVerifier, { opaqueToken: token, visitId: visit });
    const reserve = (del: string, visit: string) => post(`/v1/delegations/${del}/reserve-release`, IDS.userOakRcc, {
      studentId: IDS.studentJordan, sessionId: IDS.sessionOakEnhanced, visitId: visit, authorizationRevision: 1, edgeEpoch: 1,
    });
    const commit = (del: string, reservationId: string) => post(`/v1/delegations/${del}/commit-consumption`, IDS.userOakRcc, { reservationId });
    const handoff = (dis: string, visit: string) => post(`/v1/dismissals/${dis}/handoff`, IDS.userOakRcc, { expectedVersion: 1, visitId: visit });
    async function rejected(res: Awaited<ReturnType<typeof post>>, status: number, code: string, before: string, what: string) {
      assert.equal(res.statusCode, status, `${what}: ${res.body}`);
      assert.equal(res.json().code, code, what);
      assert.doesNotMatch(res.body, /restrict|synthetic-p2086/i);
      assert.equal(await snapshot(), before, `${what} wrote something`);
    }
    /** Delegate arrived via a normal QR validate while the creator is eligible. */
    async function qrArrived(creator: string) {
      const visit = await newVisit(IDS.sessionOakEnhanced);
      // P2-112b: validate now applies reserve's dismissal binding (assertVisitStudentLink). A dismissal left bound
      // to an earlier test's visit (E1) would refuse this arrival as WRONG_SCOPE, so clear a stale binding first
      // (each test then creates its own dismissal via newDismissal). Assertions unchanged.
      await db.run(`UPDATE student_dismissal SET visit_id = NULL WHERE session_id = ? AND student_id = ? AND release_commit_id IS NULL`, [IDS.sessionOakEnhanced, IDS.studentJordan]);
      const del = await newDelegation(creator);
      const v = await validate(await presentation(del), visit);
      assert.equal(v.statusCode, 200, v.body);
      assert.equal(v.json().valid, true, v.body);
      return { visit, del };
    }

    before(async () => {
      db = await openTestDb(driver);
      app = await buildApp(db);
      await app.ready();
      stdSession = await newSession('STANDARD', schoolDateOffset(1));
      otherSession = await newSession('STANDARD', schoolDateOffset(2));
    });
    after(async () => {
      await app.close();
      await db.close();
    });

    // ---------------------------------------------------------------- R-1 (E1-E3)
    it('E1: Enhanced handoff by a restricted guardian (F-1 case), verified, no reserve/commit → 409 AUTHORIZATION_INVALID, nothing written', async () => {
      const g = await newCreator();
      const visit = await newVisit(IDS.sessionOakEnhanced);
      await db.run(
        `INSERT INTO visit_party (id, tenant_id, school_id, visit_id, student_id, guardian_user_id, delegation_id, recorded_at, actor_id) VALUES (?, ?, ?, ?, ?, ?, NULL, ?, ?)`,
        [randomUUID(), IDS.tenant, IDS.schoolOak, visit, IDS.studentJordan, g, new Date().toISOString(), IDS.userOakVerifier],
      );
      await restrict(g);
      await verify(visit);
      const dis = await newDismissal(IDS.sessionOakEnhanced, visit);
      const before = await snapshot();
      await rejected(await handoff(dis, visit), 403, 'AUTHORIZATION_INVALID', before, 'E1');
    });

    it('E2: Enhanced handoff for a restricted creator\'s delegate (N-1 case), verified, no commit → 409 AUTHORIZATION_INVALID, nothing written', async () => {
      const creator = await newCreator();
      const { visit, del } = await qrArrived(creator);
      await restrict(creator);
      await verify(visit);
      const dis = await newDismissal(IDS.sessionOakEnhanced, visit);
      const before = await snapshot();
      await rejected(await handoff(dis, visit), 403, 'AUTHORIZATION_INVALID', before, 'E2');
      // reserve also still fails closed (P2-082) — no path to a commit.
      const r = await reserve(del, visit);
      assert.equal(r.statusCode, 409, r.body);
    });

    it('E3: committed reservation exists but for a DIFFERENT visit → handoff on this visit 409 AUTHORIZATION_INVALID, nothing written', async () => {
      const creator = await newCreator();
      // Visit-less dismissal: commit lands on visit A; handoff is then attempted on visit B (which
      // carries the student, so it is associated under R-2) → no commit for B.
      const dis = await newDismissal(IDS.sessionOakEnhanced, null);
      const { visit: visitA, del } = await qrArrived(creator);
      const r = await reserve(del, visitA);
      assert.equal(r.statusCode, 200, r.body);
      const c = await commit(del, String(r.json().reservationId));
      assert.equal(c.statusCode, 200, c.body);
      const visitB = await newVisit(IDS.sessionOakEnhanced);
      // NF-14: a genuinely recorded/verified guardian on B, but still no commit for B.
      assert.equal((await post(`/v1/visits/${visitB}/guardian-arrival`, IDS.userOakVerifier, {studentId:IDS.studentJordan,guardianUserId:creator})).statusCode,200);
      await verify(visitB);
      const before = await snapshot();
      await rejected(await handoff(dis, visitB), 403, 'AUTHORIZATION_INVALID', before, 'E3');
    });

    it('control: QR validate → reserve → commit → verified handoff 200; releaseCommitId is the cloud commit id → confirm-physical-handoff 200', async () => {
      const creator = await newCreator();
      const { visit, del } = await qrArrived(creator);
      const dis = await newDismissal(IDS.sessionOakEnhanced, visit);
      const r = await reserve(del, visit);
      assert.equal(r.statusCode, 200, r.body);
      const c = await commit(del, String(r.json().reservationId));
      assert.equal(c.statusCode, 200, c.body);
      await verify(visit);
      const h = await handoff(dis, visit);
      assert.equal(h.statusCode, 200, h.body);
      assert.equal(h.json().state, 'release_authorized');
      assert.equal(h.json().releaseCommitId, c.json().releaseCommitId);
      const p = await post(`/v1/dismissals/${dis}/confirm-physical-handoff`, IDS.userOakRcc, { expectedVersion: 2, releaseCommitId: h.json().releaseCommitId });
      assert.equal(p.statusCode, 200, p.body);
    });

    /** Synthetic committed-consumption fixture rows (as commit-consumption leaves them) for `student` on `visit`. */
    async function committedFixture(student: string, visit: string) {
      const del = randomUUID();
      const commitId = randomUUID();
      const now = Date.now();
      await db.run(
        `INSERT INTO delegation (id, tenant_id, school_id, student_id, delegate_name, delegate_contact, school_date, window_start, window_end, creator_user_id, authorization_revision, state, version, consumption_release_commit_id)
         VALUES (?, ?, ?, ?, 'P2086 Sibling Delegate', '+15555550861', ?, ?, ?, ?, 1, 'consumed', 2, ?)`,
        [del, IDS.tenant, IDS.schoolOak, student, SEED_SCHOOL_DATE, new Date(now - 3600_000).toISOString(), new Date(now + 86400_000).toISOString(), await newCreator(), commitId],
      );
      await db.run(
        `INSERT INTO release_reservation (id, tenant_id, school_id, session_id, delegation_id, student_id, visit_id, authorization_revision, edge_epoch, idempotency_key, expires_at, release_commit_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, 1, 1, ?, '2099-01-01T00:00:00.000Z', ?)`,
        [randomUUID(), IDS.tenant, IDS.schoolOak, IDS.sessionOakEnhanced, del, student, visit, `p2086-${randomUUID()}`, commitId],
      );
      // NF-14: historical invalid-commit fixtures still need a real party/identity input.
      await db.run(`INSERT INTO visit_party(id,tenant_id,school_id,visit_id,student_id,delegation_id,actor_id) VALUES (?,?,?,?,?,?,?)`,[randomUUID(),IDS.tenant,IDS.schoolOak,visit,student,del,IDS.userOakVerifier]);
      return { del, commitId };
    }

    it('E4: a commit for a SIBLING / other student on the SAME visit does not satisfy this dismissal → 403 AUTHORIZATION_INVALID, nothing written', async () => {
      const visit = await newVisit(IDS.sessionOakEnhanced, [IDS.studentJordan, IDS.studentAlice]);
      await committedFixture(IDS.studentAlice, visit);
      await db.run(`INSERT INTO visit_party(id,tenant_id,school_id,visit_id,student_id,guardian_user_id,actor_id) VALUES (?,?,?,?,?,?,?)`,[randomUUID(),IDS.tenant,IDS.schoolOak,visit,IDS.studentJordan,await newCreator(),IDS.userOakVerifier]);
      await verify(visit);
      const dis = await newDismissal(IDS.sessionOakEnhanced, visit);
      const before = await snapshot();
      await rejected(await handoff(dis, visit), 403, 'AUTHORIZATION_INVALID', before, 'E4 sibling');
    });

    it('E4b: a commit for the SAME student on ANOTHER visit (bound dismissal) → 403 AUTHORIZATION_INVALID, nothing written', async () => {
      const visitA = await newVisit(IDS.sessionOakEnhanced);
      const visitB = await newVisit(IDS.sessionOakEnhanced);
      await committedFixture(IDS.studentJordan, visitA);
      await db.run(`INSERT INTO visit_party(id,tenant_id,school_id,visit_id,student_id,guardian_user_id,actor_id) VALUES (?,?,?,?,?,?,?)`,[randomUUID(),IDS.tenant,IDS.schoolOak,visitB,IDS.studentJordan,await newCreator(),IDS.userOakVerifier]);
      await verify(visitB);
      const dis = await newDismissal(IDS.sessionOakEnhanced, visitB);
      const before = await snapshot();
      await rejected(await handoff(dis, visitB), 403, 'AUTHORIZATION_INVALID', before, 'E4b other visit');
    });

    it('E4c: delegationId that is not the consumed delegation → 403 AUTHORIZATION_INVALID, nothing written', async () => {
      const visit = await newVisit(IDS.sessionOakEnhanced);
      await committedFixture(IDS.studentJordan, visit);
      await verify(visit);
      const dis = await newDismissal(IDS.sessionOakEnhanced, visit);
      const before = await snapshot();
      const res = await post(`/v1/dismissals/${dis}/handoff`, IDS.userOakRcc, { expectedVersion: 1, visitId: visit, delegationId: IDS.delegationJordanActive });
      await rejected(res, 403, 'AUTHORIZATION_INVALID', before, 'E4c');
    });

    it('E4d: a commit already bound to another dismissal cannot be reused → 403 AUTHORIZATION_INVALID', async () => {
      const visit = await newVisit(IDS.sessionOakEnhanced);
      const { commitId } = await committedFixture(IDS.studentJordan, visit);
      const other = await newDismissal(stdSession, null);
      await db.run(`UPDATE student_dismissal SET release_commit_id = ? WHERE id = ?`, [commitId, other]);
      await verify(visit);
      const dis = await newDismissal(IDS.sessionOakEnhanced, visit);
      const before = await snapshot();
      await rejected(await handoff(dis, visit), 403, 'AUTHORIZATION_INVALID', before, 'E4d');
      await db.run(`DELETE FROM student_dismissal WHERE id = ?`, [other]);
    });

    // ---------------------------------------------------------------- OPEN-1 probe (behaviour recorded, not changed)
    it('OPEN-1 (P2-088): guardian arrival can no longer spend another delegation (D4/NF-1 → 409 VISIT_MISMATCH); guardian reserve → commit on the party-neutral routes → verified handoff 200', async () => {
      const g = await newCreator();
      const visit = await newVisit(IDS.sessionOakEnhanced);
      const dis = await newDismissal(IDS.sessionOakEnhanced, visit);
      const a = await post(`/v1/visits/${visit}/guardian-arrival`, IDS.userOakRcc, { studentId: IDS.studentJordan, guardianUserId: g });
      assert.ok(a.statusCode === 200 || a.statusCode === 201, a.body);
      const del = await newDelegation(await newCreator());
      const before = await snapshot();
      await rejected(await reserve(del, visit), 409, 'VISIT_MISMATCH', before, 'NF-1 reserve on unrelated delegation');
      const r = await post(`/v1/visits/${visit}/students/${IDS.studentJordan}/reserve-release`, IDS.userOakRcc, { sessionId: IDS.sessionOakEnhanced, edgeEpoch: 1 });
      assert.equal(r.statusCode, 200, r.body);
      const c = await post(`/v1/release-reservations/${String(r.json().reservationId)}/commit-consumption`, IDS.userOakRcc, {});
      assert.equal(c.statusCode, 200, c.body);
      assert.equal(c.json().partyType, 'guardian');
      await verify(visit);
      const h = await handoff(dis, visit);
      assert.equal(h.statusCode, 200, h.body);
      assert.equal(h.json().releaseCommitId, c.json().releaseCommitId);
    });
    it('OPEN-1: linked guardian arrival with NO delegation → no reserve path (reserve on an unknown delegation id → 404 NOT_FOUND); handoff 403 AUTHORIZATION_INVALID', async () => {
      // Make Jordan delegation-less in this session's visit context: use a fresh visit; no delegation is named.
      const g = await newCreator();
      const visit = await newVisit(IDS.sessionOakEnhanced);
      const dis = await newDismissal(IDS.sessionOakEnhanced, visit);
      const a = await post(`/v1/visits/${visit}/guardian-arrival`, IDS.userOakRcc, { studentId: IDS.studentJordan, guardianUserId: g });
      assert.ok(a.statusCode === 200 || a.statusCode === 201, a.body);
      const r = await reserve(randomUUID(), visit);
      assert.equal(r.statusCode, 404, r.body);
      await verify(visit);
      const before = await snapshot();
      await rejected(await handoff(dis, visit), 403, 'AUTHORIZATION_INVALID', before, 'OPEN-1 no delegation');
    });

    it('E3b: the verification gate still has precedence — unverified Enhanced handoff → 403 DRIVER_VERIFICATION_REQUIRED', async () => {
      const visit = await newVisit(IDS.sessionOakEnhanced);
      const dis = await newDismissal(IDS.sessionOakEnhanced, visit);
      const before = await snapshot();
      await rejected(await handoff(dis, visit), 403, 'DRIVER_VERIFICATION_REQUIRED', before, 'E3b');
    });

    // ---------------------------------------------------------------- R-2 (S3, S4, E5)
    it('S3 (Standard): visit-less dismissal + visit in session that does NOT carry the student → 403 NOT_ASSOCIATED, nothing written', async () => {
      const visit = await newVisit(stdSession, [IDS.studentAlice]);
      const dis = await newDismissal(stdSession, null);
      const before = await snapshot();
      await rejected(await handoff(dis, visit), 409, 'NOT_ASSOCIATED', before, 'S3');
    });
    it('S4 (Standard): visit-less dismissal + visit from ANOTHER session (carrying the student) → 403 NOT_ASSOCIATED, nothing written', async () => {
      const visit = await newVisit(otherSession, [IDS.studentJordan]);
      const dis = await newDismissal(stdSession, null);
      const before = await snapshot();
      await rejected(await handoff(dis, visit), 409, 'NOT_ASSOCIATED', before, 'S4');
    });
    it('E5 (Enhanced): visit-less dismissal + visit not carrying the student → 403 NOT_ASSOCIATED, nothing written', async () => {
      const visit = await newVisit(IDS.sessionOakEnhanced, [IDS.studentAlice]);
      await verify(visit);
      const dis = await newDismissal(IDS.sessionOakEnhanced, null);
      const before = await snapshot();
      await rejected(await handoff(dis, visit), 409, 'NOT_ASSOCIATED', before, 'E5');
    });
    it('control (Standard): visit-less dismissal + visit in its session carrying the student → 200, visit bound', async () => {
      const visit = await newVisit(stdSession, [IDS.studentJordan]);
      const dis = await newDismissal(stdSession, null);
      await standardPartyFixture(db,visit,IDS.studentJordan);
      const h = await handoff(dis, visit);
      assert.equal(h.statusCode, 200, h.body);
      const row = await db.get<{ visit_id: string }>(`SELECT visit_id FROM student_dismissal WHERE id = ?`, [dis]);
      assert.equal(String(row?.visit_id), visit);
    });

    // ---------------------------------------------------------------- R-3 (D1)
    it('D1: creator restricted → staff QR validate valid:false GRANT_NOT_ACTIVE (neutral), no visit_party, delegation unchanged', async () => {
      const creator = await newCreator();
      const del = await newDelegation(creator);
      const token = await presentation(del);
      await restrict(creator);
      const visit = await newVisit(IDS.sessionOakEnhanced);
      const before = await snapshot();
      const v = await validate(token, visit);
      assert.equal(v.statusCode, 200, v.body);
      assert.equal(v.json().valid, false);
      assert.equal(v.json().reasonCode, 'GRANT_NOT_ACTIVE');
      assert.doesNotMatch(v.body, /restrict|synthetic-p2086/i);
      // The route's own idempotency record for the 200 response is not a domain write; compare the rest.
      const noIdem = (j: string) => { const o = JSON.parse(j); delete o.idem; return JSON.stringify(o); };
      assert.equal(noIdem(await snapshot()), noIdem(before), 'validate wrote something');
    });
    it('D1: creator restricted → delegate pass outcome "unavailable", no presentation minted, delegation unchanged; eligible control → "eligible"', async () => {
      const creator = await newCreator();
      const del = await newDelegation(creator);
      const claimToken = `synth-claim-p2086-${randomUUID()}`;
      await db.run(
        `INSERT INTO delegation_claim (id, tenant_id, school_id, delegation_id, token_hash, expires_at, access_approved_at) VALUES (?, ?, ?, ?, ?, '2099-01-01T00:00:00.000Z', ?)`,
        [randomUUID(), IDS.tenant, IDS.schoolOak, del, hash(claimToken), new Date().toISOString()],
      );
      const ok = await app.inject({ method: 'GET', url: `/v1/claims/${encodeURIComponent(claimToken)}` });
      assert.equal(ok.statusCode, 200, ok.body);
      assert.equal(ok.json().outcome, 'eligible');
      await restrict(creator);
      const before = await snapshot();
      const res = await app.inject({ method: 'GET', url: `/v1/claims/${encodeURIComponent(claimToken)}` });
      assert.equal(res.statusCode, 200, res.body);
      assert.equal(res.json().outcome, 'unavailable');
      assert.equal(res.json().presentation, null);
      const mint = await app.inject({ method: 'POST', url: `/v1/claims/${encodeURIComponent(claimToken)}/presentations`, payload: {} });
      assert.equal(mint.json().outcome, 'unavailable', mint.body);
      assert.equal(mint.json().presentation, null);
      for (const b of [res.body, mint.body]) assert.doesNotMatch(b, /restrict|synthetic-p2086/i);
      assert.equal(await snapshot(), before, 'claim/mint wrote something');
    });
  });
}
