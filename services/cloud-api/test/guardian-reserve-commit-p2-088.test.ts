import {pickupPersonFixture} from './helpers/pickupPersonFixture.js';
/**
 * TASK-P2-088 — Enhanced guardian reserve/commit path (P2-087 D1-D9 as recommended) + P2-088a.
 * D1 guardian-only Enhanced path; D2 party-neutral routes (R-A); D3 handoff eligibility recheck (NF-2);
 * D4 NF-1 bind on the delegation routes; D5 reuse VISIT_MISMATCH; D6 schema S-A (0018); D7 partyType
 * only; D8 audit only (no outbox); D9 no auto-void after a post-commit restriction.
 * P2-088a: cancel with a non-UUID change-request id → 404 NOT_FOUND (contract), not 500.
 * Drivers: sqljs + pglite by default; RG_P2088_DRIVERS=pg (with RG_QA_PG_ADMIN_URL) runs a throwaway
 * TCP Postgres via the guarded acceptance harness. Local synthetic only. RG-016 / SEC-004 stay open.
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

/** Days after the seeded school-local date. UTC date-only math so DST cannot skip or duplicate a day. */
function schoolDateOffset(days: number): string {
  const [y, m, d] = SEED_SCHOOL_DATE.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

type Driver = 'sqljs' | 'pglite' | 'pg';
const drivers: Driver[] = (process.env.RG_P2088_DRIVERS ?? 'sqljs,pglite')
  .split(',')
  .map((d) => d.trim())
  .filter((d): d is Driver => d === 'sqljs' || d === 'pglite' || d === 'pg');

let gSeq = 0x10;
const newUserId = () => `33333333-3333-4333-8333-3333330880${(gSeq++).toString(16).padStart(2, '0')}`;
const hash = (t: string) => createHash('sha256').update(t).digest('hex');
const RESTRICTION = 'synthetic-p2088-restriction';

for (const driver of drivers) {
  describe(`P2-088 guardian reserve/commit (${driver})`, { concurrency: 1 }, () => {
    let db: DbClient;
    let app: FastifyInstance;
    let dropDb: (() => Promise<void>) | null = null;
    const isSqlite = () => db.driver === 'sqljs';
    const post = (url: string, actor: string, body: unknown, idem = randomUUID()) =>
      app.inject({ method: 'POST', url, headers: authHeaders(actor, IDS.schoolOak, idem), payload: body as object });
    const permsCol = () => (isSqlite() ? 'permissions_json' : 'permissions');
    const permVal = (p: string[]) => (isSqlite() ? JSON.stringify(p) : p);
    const count = async (sql: string, p: unknown[] = []) => Number((await db.get<{ c: number }>(sql, p as never))?.c ?? 0);
    const snapshot = async () => JSON.stringify({
      party: await db.all(`SELECT id, guardian_user_id, delegation_id FROM visit_party ORDER BY id`),
      audit: await count(`SELECT COUNT(*) AS c FROM audit_event`),
      outbox: await count(`SELECT COUNT(*) AS c FROM outbox_event`),
      reservations: await db.all(`SELECT id, delegation_id, guardian_user_id, visit_party_id, visit_id, release_commit_id FROM release_reservation ORDER BY id`),
      delegations: await db.all(`SELECT id, state, version, consumption_release_commit_id FROM delegation ORDER BY id`),
      dismissals: await db.all(`SELECT id, state, version, visit_id, release_commit_id FROM student_dismissal ORDER BY id`),
    });
    async function rejected(res: Awaited<ReturnType<typeof post>>, status: number, code: string, before: string, what: string) {
      assert.equal(res.statusCode, status, `${what}: ${res.body}`);
      assert.equal(res.json().code, code, what);
      assert.doesNotMatch(res.body, /restrict|synthetic-p2088/i, `${what} leaked restriction detail`);
      assert.equal(await snapshot(), before, `${what} wrote something`);
    }

    async function newGuardian(student = IDS.studentJordan) {
      const id = newUserId();
      await db.run(`INSERT INTO app_user (id, display_name, email) VALUES (?, 'P2-088 guardian', ?)`, [id, `${id.slice(-8)}@synthetic.invalid`]);
      await db.run(
        `INSERT INTO guardian_student_relationship (id, tenant_id, school_id, guardian_user_id, student_id, source, ${permsCol()}, effective_from, effective_to, restriction_ref)
         VALUES (?, ?, ?, ?, ?, 'school_roster', ?, '2026-09-01T00:00:00.000Z', NULL, NULL)`,
        [randomUUID(), IDS.tenant, IDS.schoolOak, id, student, permVal(['view_today', 'create_delegation'])],
      );
      return id;
    }
    const restrict = (g: string) =>
      db.run(`UPDATE guardian_student_relationship SET restriction_ref = ? WHERE guardian_user_id = ?`, [RESTRICTION, g]);
    async function newSession(mode: 'STANDARD' | 'ENHANCED_SECURITY', date = SEED_SCHOOL_DATE) {
      const id = randomUUID();
      await db.run(
        `INSERT INTO dismissal_session (id, tenant_id, school_id, school_date, mode, policy_revision, status, version) VALUES (?, ?, ?, ?, ?, 1, 'active', 1)`,
        [id, IDS.tenant, IDS.schoolOak, date, mode],
      );
      return id;
    }
    async function newVisit(sessionId = IDS.sessionOakEnhanced, students: string[] = [IDS.studentJordan]) {
      const id = randomUUID();
      await db.run(`INSERT INTO vehicle_visit (id, tenant_id, school_id, session_id, lane_id, vehicle_id, family_id, state, version) VALUES (?, ?, ?, ?, 'L1', NULL, NULL, 'queued', 1)`, [id, IDS.tenant, IDS.schoolOak, sessionId]);
      for (const s of students) await db.run(`INSERT INTO visit_student (visit_id, student_id) VALUES (?, ?)`, [id, s]);
      return id;
    }
    async function newDismissal(sessionId: string, visitId: string | null, student = IDS.studentJordan) {
      await db.run(`DELETE FROM student_dismissal WHERE session_id = ? AND student_id = ?`, [sessionId, student]);
      const id = randomUUID();
      await db.run(
        `INSERT INTO student_dismissal (id, tenant_id, school_id, session_id, student_id, visit_id, state, version) VALUES (?, ?, ?, ?, ?, ?, 'ready_for_pickup', 1)`,
        [id, IDS.tenant, IDS.schoolOak, sessionId, student, visitId],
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
         VALUES (?, ?, ?, ?, 'P2088 Delegate', '+15555550880', ?, ?, ?, ?, 1, 'active', 1)`,
        [id, IDS.tenant, IDS.schoolOak, IDS.studentJordan, SEED_SCHOOL_DATE, new Date(now - 3600_000).toISOString(), new Date(now + 86400_000).toISOString(), creator],
      );
      return id;
    }
    async function qrValidateRaw(del: string, visit: string) {
      const token = `tok-${randomUUID()}`;
      await db.run(`INSERT INTO qr_presentation (id, delegation_id, nonce_hash, expires_at, key_version) VALUES (?, ?, ?, '2099-01-01T00:00:00.000Z', 1)`, [randomUUID(), del, hash(token)]);
      return post('/v1/qr-presentations/validate', IDS.userOakVerifier, { opaqueToken: token, visitId: visit });
    }
    async function qrValidate(del: string, visit: string) {
      const v = await qrValidateRaw(del, visit);
      assert.equal(v.statusCode, 200, v.body);
      assert.equal(v.json().valid, true, v.body);
    }
    /** P2-101: synthetic stand-in for a pre-P2-101 QR overwrite of a reserved row (QR now refuses it). */
    async function forceDelegateParty(del: string, visit: string) {
      await db.run(`UPDATE visit_party SET delegation_id = ?, guardian_user_id = NULL WHERE visit_id = ? AND student_id = ?`, [del, visit, IDS.studentJordan]);
    }
    const arrive = async (visit: string, g: string) => {
      const a = await post(`/v1/visits/${visit}/guardian-arrival`, IDS.userOakRcc, { studentId: IDS.studentJordan, guardianUserId: g });
      assert.ok(a.statusCode === 200 || a.statusCode === 201, a.body);
    };
    const vReserve = (visit: string, body: Record<string, unknown> = {}, student = IDS.studentJordan, actor = IDS.userOakRcc) =>
      post(`/v1/visits/${visit}/students/${student}/reserve-release`, actor, { sessionId: IDS.sessionOakEnhanced, edgeEpoch: 1, ...body });
    const rCommit = (reservationId: string, actor = IDS.userOakRcc, body: unknown = {}) =>
      post(`/v1/release-reservations/${reservationId}/commit-consumption`, actor, body);
    const dReserve = (del: string, visit: string) => post(`/v1/delegations/${del}/reserve-release`, IDS.userOakRcc, {
      studentId: IDS.studentJordan, sessionId: IDS.sessionOakEnhanced, visitId: visit, authorizationRevision: 1, edgeEpoch: 1,
    });
    const dCommit = (del: string, reservationId: string) => post(`/v1/delegations/${del}/commit-consumption`, IDS.userOakRcc, { reservationId });
    const handoff = (dis: string, visit: string, extra: Record<string, unknown> = {}) =>
      post(`/v1/dismissals/${dis}/handoff`, IDS.userOakRcc, { expectedVersion: 1, visitId: visit, ...extra });

    /** Guardian arrived + verified + dismissal on a fresh Enhanced visit. */
    async function guardianReady() {
      const g = await newGuardian();
      const visit = await newVisit();
      const dis = await newDismissal(IDS.sessionOakEnhanced, visit);
      await arrive(visit, g);
      await verify(visit);
      return { g, visit, dis };
    }

    before(async () => {
      if (driver === 'pg') {
        const harness = '../../../tests/acceptance/tcp-pg-harness.js';
        const { openTcpPgStore } = (await import(harness)) as { openTcpPgStore: () => Promise<{ db: DbClient; info: { dropDatabase: () => Promise<void> } }> };
        const opened = await openTcpPgStore();
        db = opened.db;
        dropDb = opened.info.dropDatabase;
      } else {
        db = driver === 'sqljs'
          ? await openCloudDb({ driver: 'sqljs', filePath: null, seed: seedSyntheticFixture })
          : await openCloudDb({ driver: 'pglite', pgliteMemory: true, seed: seedSyntheticFixture });
      }
      app = await buildApp(db);
      await app.ready();
    });
    after(async () => {
      await app.close();
      await db.close();
      if (dropDb) await dropDb();
    });

    // ------------------------------------------------------------------ D1 / D2 positive
    it('D1/D2: guardian arrival → party-neutral reserve → commit → verified handoff 200 → confirm 200; no delegation touched', async () => {
      const { visit, dis } = await guardianReady();
      const delsBefore = JSON.stringify(await db.all(`SELECT id, state, version FROM delegation ORDER BY id`));
      const r = await vReserve(visit);
      assert.equal(r.statusCode, 200, r.body);
      assert.equal(r.json().partyType, 'guardian');
      assert.equal(r.json().delegationId, null);
      assert.equal(r.json().releaseCommitId, null);
      assert.equal(r.json().visitId, visit);
      const c = await rCommit(String(r.json().reservationId));
      assert.equal(c.statusCode, 200, c.body);
      assert.equal(c.json().partyType, 'guardian');
      assert.equal(c.json().delegationId, null);
      assert.equal(c.json().delegationState, null);
      const h = await handoff(dis, visit);
      assert.equal(h.statusCode, 200, h.body);
      assert.equal(h.json().state, 'release_authorized');
      assert.equal(h.json().releaseCommitId, c.json().releaseCommitId);
      const p = await post(`/v1/dismissals/${dis}/confirm-physical-handoff`, IDS.userOakRcc, { expectedVersion: 2, releaseCommitId: c.json().releaseCommitId });
      assert.equal(p.statusCode, 200, p.body);
      assert.equal(JSON.stringify(await db.all(`SELECT id, state, version FROM delegation ORDER BY id`)), delsBefore, 'a delegation changed');
    });

    it('D2: delegate party on the party-neutral route (QR validated) → reserve partyType delegate → commit consumes THAT delegation → handoff 200', async () => {
      const creator = await newGuardian();
      const visit = await newVisit();
      const dis = await newDismissal(IDS.sessionOakEnhanced, visit);
      const del = await newDelegation(creator);
      await qrValidate(del, visit);
      const r = await vReserve(visit);
      assert.equal(r.statusCode, 200, r.body);
      assert.equal(r.json().partyType, 'delegate');
      assert.equal(r.json().delegationId, del);
      const c = await rCommit(String(r.json().reservationId));
      assert.equal(c.statusCode, 200, c.body);
      assert.equal(c.json().delegationState, 'consumed');
      const d = await db.get<{ state: string; consumption_release_commit_id: string }>(`SELECT state, consumption_release_commit_id FROM delegation WHERE id = ?`, [del]);
      assert.equal(d?.state, 'consumed');
      assert.equal(String(d?.consumption_release_commit_id), c.json().releaseCommitId);
      await verify(visit);
      const h = await handoff(dis, visit, { delegationId: del });
      assert.equal(h.statusCode, 200, h.body);
      assert.equal(h.json().releaseCommitId, c.json().releaseCommitId);
    });

    it('D2: Idempotency-Key replay on reserve and commit returns the same ids, one row each', async () => {
      const { visit } = await guardianReady();
      const k1 = randomUUID();
      const r1 = await post(`/v1/visits/${visit}/students/${IDS.studentJordan}/reserve-release`, IDS.userOakRcc, { sessionId: IDS.sessionOakEnhanced, edgeEpoch: 1 }, k1);
      const r2 = await post(`/v1/visits/${visit}/students/${IDS.studentJordan}/reserve-release`, IDS.userOakRcc, { sessionId: IDS.sessionOakEnhanced, edgeEpoch: 1 }, k1);
      assert.equal(r1.statusCode, 200, r1.body);
      assert.equal(r2.json().reservationId, r1.json().reservationId);
      const k2 = randomUUID();
      const c1 = await post(`/v1/release-reservations/${r1.json().reservationId}/commit-consumption`, IDS.userOakRcc, {}, k2);
      const c2 = await post(`/v1/release-reservations/${r1.json().reservationId}/commit-consumption`, IDS.userOakRcc, {}, k2);
      assert.equal(c1.statusCode, 200, c1.body);
      assert.equal(c2.statusCode, 200, c2.body);
      assert.equal(c2.json().releaseCommitId, c1.json().releaseCommitId);
      // Q-F: first response replay:false, same-key replays replay:true (reserve and commit).
      assert.equal(r1.json().replay, false);
      assert.equal(r2.json().replay, true);
      assert.equal(c1.json().replay, false);
      assert.equal(c2.json().replay, true);
      assert.equal(c2.json().reservationId, c1.json().reservationId);
      assert.equal(await count(`SELECT COUNT(*) AS c FROM release_reservation WHERE visit_id = ?`, [visit]), 1);
    });

    it('Q-B: guardian reservation always stores authorization_revision 0, ignoring the request value', async () => {
      const { visit } = await guardianReady();
      const r = await vReserve(visit, { authorizationRevision: 7 });
      assert.equal(r.statusCode, 200, r.body);
      const row = await db.get<{ authorization_revision: number }>(`SELECT authorization_revision FROM release_reservation WHERE id = ?`, [String(r.json().reservationId)]);
      assert.equal(Number(row?.authorization_revision), 0);
      const c = await rCommit(String(r.json().reservationId));
      assert.equal(c.statusCode, 200, c.body);
    });
    it('Q-E: VISIT_MISMATCH precedes DELEGATION_DATE_MISMATCH; date check only for a recorded delegate party', async () => {
      const creator = await newGuardian();
      const badDate = await newDelegation(creator);
      await db.run(`UPDATE delegation SET school_date = '2000-01-01' /* KEEP: expired/invalid sentinel, not a live session date */ WHERE id = ?`, [badDate]);
      // No recorded party (the wrong-date delegation is not on this visit) → VISIT_MISMATCH, not date.
      const v1 = await newVisit();
      await newDismissal(IDS.sessionOakEnhanced, v1);
      const b1 = await snapshot();
      await rejected(await vReserve(v1), 409, 'VISIT_MISMATCH', b1, 'no party beats date');
      // Recorded delegate with the wrong date → DELEGATION_DATE_MISMATCH.
      const v2 = await newVisit();
      await newDismissal(IDS.sessionOakEnhanced, v2);
      await db.run(`INSERT INTO visit_party (id, tenant_id, school_id, visit_id, student_id, guardian_user_id, delegation_id, recorded_at, actor_id) VALUES (?, ?, ?, ?, ?, NULL, ?, ?, ?)`,
        [randomUUID(), IDS.tenant, IDS.schoolOak, v2, IDS.studentJordan, badDate, new Date().toISOString(), IDS.userOakVerifier]);
      const b2 = await snapshot();
      await rejected(await vReserve(v2), 409, 'DELEGATION_DATE_MISMATCH', b2, 'delegate date');
      // Guardian party in a session whose date differs from any delegation → no date check → 200.
      const other = await newSession('ENHANCED_SECURITY', schoolDateOffset(1));
      const v3 = await newVisit(other);
      await arrive(v3, creator);
      const r = await vReserve(v3, { sessionId: other });
      assert.equal(r.statusCode, 200, r.body);
      assert.equal(r.json().partyType, 'guardian');
    });

    // ------------------------------------------------------------------ D2 negatives (nothing written)
    it('D2: no recorded party → reserve 409 VISIT_MISMATCH, nothing written', async () => {
      const visit = await newVisit();
      const before = await snapshot();
      await rejected(await vReserve(visit), 409, 'VISIT_MISMATCH', before, 'no party');
    });
    it('D2: visit not carrying the student → 409 VISIT_MISMATCH; visit in another session → 409 VISIT_SESSION_MISMATCH; unknown/non-UUID visit → 404 NOT_FOUND', async () => {
      const { visit } = await guardianReady();
      const before = await snapshot();
      await rejected(await vReserve(visit, {}, IDS.studentAlice), 409, 'VISIT_MISMATCH', before, 'other student');
      const other = await newSession('ENHANCED_SECURITY', schoolDateOffset(2));
      const ov = await newVisit(other);
      const b2 = await snapshot();
      await rejected(await vReserve(ov), 409, 'VISIT_SESSION_MISMATCH', b2, 'other session');
      await rejected(await vReserve(randomUUID()), 404, 'NOT_FOUND', b2, 'unknown visit');
      await rejected(await vReserve('not-a-uuid'), 404, 'NOT_FOUND', b2, 'non-UUID visit');
    });
    it('D2: Standard session → 409 MODE_NOT_ENHANCED; stale edge epoch → 409 STALE_EPOCH; unknown field / bad sessionId → 422 VALIDATION', async () => {
      const std = await newSession('STANDARD', schoolDateOffset(3));
      const visit = await newVisit(std);
      const before = await snapshot();
      await rejected(await vReserve(visit, { sessionId: std }), 409, 'MODE_NOT_ENHANCED', before, 'standard');
      const { visit: ev } = await guardianReady();
      const b2 = await snapshot();
      await rejected(await vReserve(ev, { edgeEpoch: 99 }), 409, 'STALE_EPOCH', b2, 'epoch');
      await rejected(await vReserve(ev, { guardianUserId: randomUUID() }), 422, 'VALIDATION', b2, 'client-chosen party field');
      await rejected(await vReserve(ev, { sessionId: 'x' }), 422, 'VALIDATION', b2, 'bad sessionId');
    });
    it('D2: roles — guardian / teacher cannot reserve or commit (403), nothing written', async () => {
      const { visit } = await guardianReady();
      const before = await snapshot();
      const g = await vReserve(visit, {}, IDS.studentJordan, IDS.userOakGuardianAvery);
      assert.equal(g.statusCode, 403, g.body);
      const t = await vReserve(visit, {}, IDS.studentJordan, IDS.userOakTeacher);
      assert.equal(t.statusCode, 403, t.body);
      const c = await rCommit(randomUUID(), IDS.userOakGuardianAvery);
      assert.equal(c.statusCode, 403, c.body);
      assert.equal(await snapshot(), before);
    });
    it('D2: commit unknown / non-UUID reservation → 404 RESERVATION_UNKNOWN; body field → 422', async () => {
      const before = await snapshot();
      await rejected(await rCommit(randomUUID()), 404, 'RESERVATION_UNKNOWN', before, 'unknown');
      await rejected(await rCommit('not-a-uuid'), 404, 'RESERVATION_UNKNOWN', before, 'non-UUID');
      const { visit } = await guardianReady();
      const r = await vReserve(visit);
      const b2 = await snapshot();
      await rejected(await rCommit(String(r.json().reservationId), IDS.userOakRcc, { delegationId: randomUUID() }), 422, 'VALIDATION', b2, 'extra field');
    });
    it('D2/races: second commit (other key) → 409 ALREADY_CONSUMED; a second reservation for the same visit+student → commit 409 ALREADY_CONSUMED; reserve after commit → 409 ALREADY_CONSUMED', async () => {
      const { visit } = await guardianReady();
      const r1 = await vReserve(visit);
      const r2 = await vReserve(visit);
      assert.equal(r2.statusCode, 200, r2.body);
      const c1 = await rCommit(String(r1.json().reservationId));
      assert.equal(c1.statusCode, 200, c1.body);
      const before = await snapshot();
      await rejected(await rCommit(String(r1.json().reservationId)), 409, 'ALREADY_CONSUMED', before, 'same reservation again');
      await rejected(await rCommit(String(r2.json().reservationId)), 409, 'ALREADY_CONSUMED', before, 'second reservation');
      await rejected(await vReserve(visit), 409, 'ALREADY_CONSUMED', before, 'reserve after commit');
    });
    it('D2: expired reservation → 409 RESERVATION_EXPIRED, nothing written', async () => {
      const { visit } = await guardianReady();
      const r = await vReserve(visit);
      await db.run(`UPDATE release_reservation SET expires_at = ? WHERE id = ?`, ['2000-01-01T00:00:00.000Z' /* KEEP: expired reservation sentinel */, String(r.json().reservationId)]);
      const before = await snapshot();
      await rejected(await rCommit(String(r.json().reservationId)), 409, 'RESERVATION_EXPIRED', before, 'expired');
    });
    it('D2: guardian restricted between reserve and commit → 409 VISIT_MISMATCH, nothing written', async () => {
      const { g, visit } = await guardianReady();
      const r = await vReserve(visit);
      await restrict(g);
      const before = await snapshot();
      await rejected(await rCommit(String(r.json().reservationId)), 409, 'VISIT_MISMATCH', before, 'restricted pre-commit');
    });
    it('D2 + P2-101 NF-9b: QR after a guardian reserve → 409 VISIT_PARTY_CONFLICT, nothing written; (legacy overwritten row) → commit 409 VISIT_MISMATCH; delegation not consumed', async () => {
      const { visit } = await guardianReady();
      const r = await vReserve(visit);
      const del = await newDelegation(await newGuardian());
      const pre = await snapshot();
      await rejected(await qrValidateRaw(del, visit), 409, 'VISIT_PARTY_CONFLICT', pre, 'P2-101 NF-9b: QR over a pending guardian reservation');
      await forceDelegateParty(del, visit); // NF-1 defence still holds if the row was re-pointed anyway
      const row = await db.get<{ guardian_user_id: string | null; delegation_id: string | null }>(`SELECT guardian_user_id, delegation_id FROM visit_party WHERE visit_id = ?`, [visit]);
      assert.equal(row?.guardian_user_id, null);
      assert.equal(String(row?.delegation_id), del);
      const before = await snapshot();
      await rejected(await rCommit(String(r.json().reservationId)), 409, 'VISIT_MISMATCH', before, 'party changed');
    });
    it('D2: commit for sibling / other visit never satisfies this handoff (403 AUTHORIZATION_INVALID)', async () => {
      const { visit: visitA, g } = await guardianReady();
      const r = await vReserve(visitA);
      assert.equal((await rCommit(String(r.json().reservationId))).statusCode, 200);
      const visitB = await newVisit();
      await db.run(`INSERT INTO visit_party(id,tenant_id,school_id,visit_id,student_id,guardian_user_id,actor_id) VALUES (?,?,?,?,?,?,?)`,[randomUUID(),IDS.tenant,IDS.schoolOak,visitB,IDS.studentJordan,g,IDS.userOakVerifier]);
      await verify(visitB);
      const dis = await newDismissal(IDS.sessionOakEnhanced, visitB);
      const before = await snapshot();
      await rejected(await handoff(dis, visitB), 403, 'AUTHORIZATION_INVALID', before, 'other visit');
    });

    // ------------------------------------------------------------------ D3 (NF-2) + D9
    it('D3/D9: guardian restricted AFTER commit → handoff 403 AUTHORIZATION_INVALID, nothing written; committed reservation kept (no auto-void)', async () => {
      const { g, visit, dis } = await guardianReady();
      const r = await vReserve(visit);
      const c = await rCommit(String(r.json().reservationId));
      assert.equal(c.statusCode, 200, c.body);
      await restrict(g);
      const before = await snapshot();
      await rejected(await handoff(dis, visit), 403, 'AUTHORIZATION_INVALID', before, 'NF-2 guardian');
      const kept = await db.get<{ release_commit_id: string }>(`SELECT release_commit_id FROM release_reservation WHERE id = ?`, [String(r.json().reservationId)]);
      assert.equal(String(kept?.release_commit_id), c.json().releaseCommitId);
    });
    it('D3/D9: delegate creator restricted AFTER commit (delegation route) → handoff 403 AUTHORIZATION_INVALID; delegation stays consumed', async () => {
      const creator = await newGuardian();
      const visit = await newVisit();
      const dis = await newDismissal(IDS.sessionOakEnhanced, visit);
      const del = await newDelegation(creator);
      await qrValidate(del, visit);
      const r = await dReserve(del, visit);
      assert.equal(r.statusCode, 200, r.body);
      const c = await dCommit(del, String(r.json().reservationId));
      assert.equal(c.statusCode, 200, c.body);
      await verify(visit);
      await restrict(creator);
      const before = await snapshot();
      await rejected(await handoff(dis, visit), 403, 'AUTHORIZATION_INVALID', before, 'NF-2 creator');
      const d = await db.get<{ state: string }>(`SELECT state FROM delegation WHERE id = ?`, [del]);
      assert.equal(d?.state, 'consumed');
    });

    // ------------------------------------------------------------------ D4 (NF-1) + D5
    it('D4/D5: guardian arrival + reserve on an unrelated active delegation (delegation route) → 409 VISIT_MISMATCH, nothing written; grant not consumable', async () => {
      const { visit } = await guardianReady();
      const del = await newDelegation(await newGuardian());
      const before = await snapshot();
      const res = await dReserve(del, visit);
      await rejected(res, 409, 'VISIT_MISMATCH', before, 'NF-1 reserve');
      assert.notEqual(res.json().code, 'PARTY_MISMATCH');
    });
    it('D4 + P2-101 NF-9b: delegation reserved, then another delegation QR → 409 VISIT_PARTY_CONFLICT, nothing written; (legacy re-pointed row) → old delegation commit 409 VISIT_MISMATCH; not consumed', async () => {
      const creator = await newGuardian();
      const visit = await newVisit();
      await newDismissal(IDS.sessionOakEnhanced, visit);
      const delA = await newDelegation(creator);
      await qrValidate(delA, visit);
      const r = await dReserve(delA, visit);
      assert.equal(r.statusCode, 200, r.body);
      const delB = await newDelegation(creator);
      const pre = await snapshot();
      await rejected(await qrValidateRaw(delB, visit), 409, 'VISIT_PARTY_CONFLICT', pre, 'P2-101 NF-9b: QR over a pending delegate reservation');
      await forceDelegateParty(delB, visit);
      const before = await snapshot();
      await rejected(await dCommit(delA, String(r.json().reservationId)), 409, 'VISIT_MISMATCH', before, 'NF-1 commit');
    });
    it('D4 control: delegate QR → delegation-route reserve/commit 200 (reservation binds visit_party_id)', async () => {
      const visit = await newVisit();
      await newDismissal(IDS.sessionOakEnhanced, visit);
      const del = await newDelegation(await newGuardian());
      await qrValidate(del, visit);
      const r = await dReserve(del, visit);
      assert.equal(r.statusCode, 200, r.body);
      const c = await dCommit(del, String(r.json().reservationId));
      assert.equal(c.statusCode, 200, c.body);
      const row = await db.get<{ visit_party_id: string | null }>(`SELECT visit_party_id FROM release_reservation WHERE id = ?`, [String(r.json().reservationId)]);
      assert.ok(row?.visit_party_id, 'visit_party_id bound');
    });
    it('D4: guardian reservation cannot be committed through a delegation route → 409 DELEGATION_MISMATCH, nothing written', async () => {
      const { visit } = await guardianReady();
      const r = await vReserve(visit);
      const del = await newDelegation(await newGuardian());
      const before = await snapshot();
      await rejected(await dCommit(del, String(r.json().reservationId)), 409, 'DELEGATION_MISMATCH', before, 'cross-route');
    });

    // ------------------------------------------------------------------ D6 schema
    it('D6: guardian reservation row is (delegation_id NULL, guardian_user_id, visit_party_id); XOR CHECK rejects both/neither; per-visit commit index exists', async () => {
      const { g, visit } = await guardianReady();
      const r = await vReserve(visit);
      const row = await db.get<{ delegation_id: string | null; guardian_user_id: string | null; visit_party_id: string | null }>(
        `SELECT delegation_id, guardian_user_id, visit_party_id FROM release_reservation WHERE id = ?`, [String(r.json().reservationId)]);
      assert.equal(row?.delegation_id, null);
      assert.equal(String(row?.guardian_user_id), g);
      const vp = await db.get<{ id: string }>(`SELECT id FROM visit_party WHERE visit_id = ?`, [visit]);
      assert.equal(String(row?.visit_party_id), String(vp?.id));
      const ins = (del: string | null, gu: string | null) => db.run(
        `INSERT INTO release_reservation (id, tenant_id, school_id, session_id, delegation_id, guardian_user_id, student_id, visit_id, authorization_revision, edge_epoch, idempotency_key, expires_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, 1, ?, '2099-01-01T00:00:00.000Z')`,
        [randomUUID(), IDS.tenant, IDS.schoolOak, IDS.sessionOakEnhanced, del, gu, IDS.studentJordan, visit, randomUUID()]);
      await assert.rejects(ins(null, null), 'neither party');
      await assert.rejects(ins(await newDelegation(g), g), 'both parties');
      const idx = isSqlite()
        ? await db.get<{ name: string }>(`SELECT name FROM sqlite_master WHERE type = 'index' AND name = 'release_reservation_one_commit_per_visit_student'`)
        : await db.get<{ name: string }>(`SELECT indexname AS name FROM pg_indexes WHERE indexname = 'release_reservation_one_commit_per_visit_student'`);
      assert.ok(idx, 'partial unique index present');
    });

    // ------------------------------------------------------------------ D7 / D8
    it('D7/D8: responses carry partyType only (no guardianUserId); audit release.reserve + release.commit written; no outbox event', async () => {
      const { g, visit } = await guardianReady();
      const outboxBefore = await count(`SELECT COUNT(*) AS c FROM outbox_event`);
      const r = await vReserve(visit);
      const c = await rCommit(String(r.json().reservationId));
      for (const res of [r, c]) {
        assert.equal(res.statusCode, 200, res.body);
        assert.ok(!('guardianUserId' in res.json()), 'guardianUserId echoed');
        assert.ok(!res.body.includes(g), 'guardian id in body');
      }
      const actions = (await db.all<{ action: string }>(`SELECT action FROM audit_event WHERE entity_id = ? ORDER BY recorded_at`, [String(r.json().reservationId)])).map((a) => a.action);
      assert.deepEqual(actions.sort(), ['release.commit', 'release.reserve']);
      assert.equal(await count(`SELECT COUNT(*) AS c FROM outbox_event`), outboxBefore, 'outbox written');
    });

    // ------------------------------------------------------------------ P2-088a
    it('P2-088a: cancel change request with a non-UUID id → 404 NOT_FOUND (guardian and school_admin), never 500', async () => {
      for (const actor of [IDS.userOakGuardianAvery, IDS.userOakAdmin]) {
        const res = await post('/v1/pickup-plan-change-requests/not-a-uuid/cancel', actor, { expectedVersion: 1 });
        assert.equal(res.statusCode, 404, `${actor}: ${res.body}`);
        assert.equal(res.json().code, 'NOT_FOUND');
      }
      const unknown = await post(`/v1/pickup-plan-change-requests/${randomUUID()}/cancel`, IDS.userOakAdmin, { expectedVersion: 1 });
      assert.equal(unknown.statusCode, 404, unknown.body);
    });
  });
}
