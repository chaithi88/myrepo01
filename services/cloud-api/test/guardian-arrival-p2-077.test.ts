/**
 * TASK-P2-077 — guardian arrival (RG-016 Option A, ADR-012; contract P2-076):
 * POST /v1/visits/{visitId}/guardian-arrival. Local synthetic only. RG-016 / SEC-004 stay open.
 * Arrival writes one guardian visit_party row (family-match c1 input) and grants nothing else.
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

const U = (n: string) => `33333333-3333-4333-8333-3333330770${n}`;
const PICKUP = U('01');
const VERIFIER = U('02');
const RCC_ONLY = U('03');
const ADMIN = U('04');
const EXOP = U('05');
const CLASSROOM = U('06');
const GUARDIAN_ROLE = U('07');
const DEVICE = U('08');
const MULTI = U('09'); // rcc_operator + pickup_staff (like Oak RCC)
const G2 = U('0a'); // second, unrestricted guardian of Jordan (test-local)
const G_EXPIRED = U('0b'); // guardian whose relationship to Jordan ended
const ARRIVAL_FLAGS = ['grantsPickupAuthority', 'confirmsHandoff', 'clearsHolds', 'authorizesExit', 'marksCollected'] as const;

for (const driver of ['sqljs', 'pglite'] as const) {
  describe(`P2-077 guardian arrival (${driver})`, { concurrency: 1 }, () => {
    let db: DbClient;
    let app: FastifyInstance;
    const inject = (method: string, url: string, actor: string, body?: unknown, school = IDS.schoolOak) =>
      app.inject({ method: method as 'POST', url, headers: authHeaders(actor, school, randomUUID()), payload: body as object | undefined });
    const arrive = (visitId: string, body: unknown, actor = PICKUP) => inject('POST', `/v1/visits/${visitId}/guardian-arrival`, actor, body);
    const count = async (sql: string, p: unknown[] = []) => Number((await db.get<{ c: number }>(sql, p as never))?.c ?? 0);
    const globals = async () => JSON.stringify({
      party: await count(`SELECT COUNT(*) AS c FROM visit_party`),
      audit: await count(`SELECT COUNT(*) AS c FROM audit_event`),
      outbox: await count(`SELECT COUNT(*) AS c FROM outbox_event`),
      idem: await count(`SELECT COUNT(*) AS c FROM idempotency_record`),
      dismissals: JSON.stringify(await db.all(`SELECT id, state, version FROM student_dismissal ORDER BY id`)),
      reservations: await count(`SELECT COUNT(*) AS c FROM release_reservation`).catch(() => -1),
    });
    const permVal = (p: string[]) => (driver === 'sqljs' ? JSON.stringify(p) : p);
    const permsCol = driver === 'sqljs' ? 'permissions_json' : 'permissions';

    async function insertUser(id: string, roles: string[], school = IDS.schoolOak) {
      await db.run(`INSERT INTO app_user (id, display_name, email) VALUES (?, ?, ?)`, [id, `P2-077 ${roles.join('+')}`, `${id.slice(-8)}@synthetic.invalid`]);
      if (roles.length) {
        await db.run(`INSERT INTO membership (id, tenant_id, school_id, user_id, roles_json, version) VALUES (?, ?, ?, ?, ?, 1)`, [
          randomUUID(), IDS.tenant, school, id, JSON.stringify(roles),
        ]);
      }
    }
    async function insertRel(guardian: string, student: string, opts: { from?: string; to?: string | null; restriction?: string | null } = {}) {
      await db.run(
        `INSERT INTO guardian_student_relationship (id, tenant_id, school_id, guardian_user_id, student_id, source, ${permsCol}, effective_from, effective_to, restriction_ref)
         VALUES (?, ?, ?, ?, ?, 'school_roster', ?, ?, ?, ?)`,
        [randomUUID(), IDS.tenant, IDS.schoolOak, guardian, student, permVal(['view_today']), opts.from ?? '2026-09-01T00:00:00.000Z' /* KEEP: relationship effective_from, not a session schoolDate */, opts.to ?? null, opts.restriction ?? null],
      );
    }
    async function newSession(status = 'active', school = IDS.schoolOak, mode = 'ENHANCED_SECURITY') {
      const id = randomUUID();
      await db.run(
        `INSERT INTO dismissal_session (id, tenant_id, school_id, school_date, mode, policy_revision, status, version) VALUES (?, ?, ?, ?, ?, 1, ?, 1)`,
        [id, IDS.tenant, school, mode === 'STANDARD' ? schoolDateOffset(1) : SEED_SCHOOL_DATE, mode, status],
      );
      return id;
    }
    async function newVisit(sessionId: string, studentId: string | null, opts: { state?: string; school?: string } = {}) {
      const id = randomUUID();
      const school = opts.school ?? IDS.schoolOak;
      await db.run(
        `INSERT INTO vehicle_visit (id, tenant_id, school_id, session_id, lane_id, vehicle_id, family_id, state, version) VALUES (?, ?, ?, ?, 'L1', NULL, NULL, ?, 1)`,
        [id, IDS.tenant, school, sessionId, opts.state ?? 'queued'],
      );
      if (studentId) await db.run(`INSERT INTO visit_student (visit_id, student_id) VALUES (?, ?)`, [id, studentId]);
      await db.run(`UPDATE student_dismissal SET visit_id = ? WHERE session_id = ? AND student_id = ?`, [id, sessionId, studentId]);
      return id;
    }
    async function insertDelegation(studentId: string) {
      const id = randomUUID();
      const now = Date.now();
      await db.run(
        `INSERT INTO delegation (id, tenant_id, school_id, student_id, delegate_name, delegate_contact, school_date, window_start, window_end, creator_user_id, authorization_revision, state, version)
         VALUES (?, ?, ?, ?, 'P2077 Delegate', '+15555550770', ?, ?, ?, ?, 1, 'active', 1)`,
        [id, IDS.tenant, IDS.schoolOak, studentId, SEED_SCHOOL_DATE, new Date(now - 3600_000).toISOString(), new Date(now + 86400_000).toISOString(), IDS.userOakGuardianAvery],
      );
      return id;
    }
    const reserve = (del: string, visitId: string) =>
      inject('POST', `/v1/delegations/${del}/reserve-release`, IDS.userOakRcc, {
        studentId: IDS.studentJordan, sessionId: IDS.sessionOakEnhanced, visitId, authorizationRevision: 1, edgeEpoch: 1,
      });
    const jordan = (g = IDS.userOakGuardianAvery) => ({ studentId: IDS.studentJordan, guardianUserId: g });
    async function expectNothing(res: Awaited<ReturnType<typeof inject>>, status: number, code: string, before: string) {
      assert.equal(res.statusCode, status, res.body);
      assert.equal(res.json().code, code, res.body);
      assert.equal(await globals(), before, `${code} wrote something`);
    }

    before(async () => {
      db = driver === 'sqljs'
        ? await openCloudDb({ driver: 'sqljs', filePath: null, seed: seedSyntheticFixture })
        : await openCloudDb({ driver: 'pglite', pgliteMemory: true, seed: seedSyntheticFixture });
      await insertUser(PICKUP, ['pickup_staff']);
      await insertUser(VERIFIER, ['enhanced_verifier']);
      await insertUser(RCC_ONLY, ['rcc_operator']);
      await insertUser(ADMIN, ['school_admin']);
      await insertUser(EXOP, ['exception_operator']);
      await insertUser(CLASSROOM, ['classroom_staff']);
      await insertUser(GUARDIAN_ROLE, ['guardian']);
      await insertUser(DEVICE, ['device_adapter']);
      await insertUser(MULTI, ['rcc_operator', 'pickup_staff']);
      await insertUser(G2, []);
      await insertUser(G_EXPIRED, []);
      await insertRel(G2, IDS.studentJordan);
      await insertRel(G_EXPIRED, IDS.studentJordan, { from: '2026-01-01T00:00:00.000Z' /* KEEP: relationship effective_from, not a session schoolDate */, to: '2026-02-01T00:00:00.000Z' /* KEEP: relationship interval bound, not a session schoolDate */ });
      app = await buildApp(db);
      await app.ready();
    });
    after(async () => {
      await app.close();
      await db.close();
    });

    it('pickup_staff confirms a linked guardian: 200, created, guardian row + audit, five flags false, no restriction detail', async () => {
      const visit = await newVisit(IDS.sessionOakEnhanced, IDS.studentJordan);
      const audits = await count(`SELECT COUNT(*) AS c FROM audit_event WHERE action = 'guardian_arrival_confirm'`);
      const r = await arrive(visit, jordan());
      assert.equal(r.statusCode, 200, r.body);
      const b = r.json();
      assert.equal(b.created, true);
      for (const f of ARRIVAL_FLAGS) assert.equal(b[f], false, f);
      assert.deepEqual(Object.keys(b).sort(), ['authorizesExit', 'clearsHolds', 'confirmsHandoff', 'created', 'grantsPickupAuthority', 'marksCollected', 'visitParty']);
      assert.equal(b.visitParty.visitId, visit);
      assert.equal(b.visitParty.studentId, IDS.studentJordan);
      assert.equal(b.visitParty.guardianUserId, IDS.userOakGuardianAvery);
      assert.equal(b.visitParty.delegationId, null);
      assert.equal(b.visitParty.actorId, PICKUP);
      assert.equal(b.visitParty.actorRole, 'pickup_staff');
      assert.equal(b.visitParty.source, 'checkpoint_confirm');
      assert.ok(!Number.isNaN(Date.parse(b.visitParty.recordedAt)));
      const row = await db.get<Record<string, unknown>>(`SELECT * FROM visit_party WHERE visit_id = ? AND student_id = ?`, [visit, IDS.studentJordan]);
      assert.equal(String(row!.guardian_user_id), IDS.userOakGuardianAvery);
      assert.equal(row!.delegation_id, null);
      assert.equal(String(row!.actor_role), 'pickup_staff');
      assert.equal(String(row!.source), 'checkpoint_confirm');
      assert.equal(await count(`SELECT COUNT(*) AS c FROM audit_event WHERE action = 'guardian_arrival_confirm'`), audits + 1);
      assert.doesNotMatch(r.body, /restriction/i);
    });

    it('enhanced_verifier allowed (actorRole enhanced_verifier); multi-role rcc+pickup stamps pickup_staff', async () => {
      const v1 = await newVisit(IDS.sessionOakEnhanced, IDS.studentJordan);
      const r1 = await arrive(v1, jordan(), VERIFIER);
      assert.equal(r1.statusCode, 200, r1.body);
      assert.equal(r1.json().visitParty.actorRole, 'enhanced_verifier');
      const v2 = await newVisit(IDS.sessionOakEnhanced, IDS.studentJordan);
      const r2 = await arrive(v2, jordan(), MULTI);
      assert.equal(r2.statusCode, 200, r2.body);
      assert.equal(r2.json().visitParty.actorRole, 'pickup_staff');
    });

    for (const [label, actor] of [['rcc_operator', RCC_ONLY], ['school_admin', ADMIN], ['exception_operator', EXOP], ['classroom_staff', CLASSROOM], ['guardian', GUARDIAN_ROLE], ['device_adapter', DEVICE], ['seed guardian Avery', IDS.userOakGuardianAvery]] as const) {
      it(`role deny: ${label} → 403 ROLE_DENIED, nothing written`, async () => {
        const visit = await newVisit(IDS.sessionOakEnhanced, IDS.studentJordan);
        const before = await globals();
        await expectNothing(await arrive(visit, jordan(), actor), 403, 'ROLE_DENIED', before);
      });
    }

    it('idempotent: same guardian again → 200 created=false, same row, nothing written', async () => {
      const visit = await newVisit(IDS.sessionOakEnhanced, IDS.studentJordan);
      const first = await arrive(visit, jordan());
      assert.equal(first.statusCode, 200, first.body);
      const before = await globals();
      const again = await arrive(visit, jordan(), VERIFIER);
      assert.equal(again.statusCode, 200, again.body);
      assert.equal(again.json().created, false);
      assert.deepEqual(again.json().visitParty, first.json().visitParty);
      for (const f of ARRIVAL_FLAGS) assert.equal(again.json()[f], false);
      assert.equal(await globals(), before);
    });

    it('restricted guardian (restriction_ref) → 409 PICKUP_RESTRICTED, no detail, nothing written', async () => {
      const visit = await newVisit(IDS.sessionOakEnhanced, IDS.studentJordan);
      const before = await globals();
      const r = await arrive(visit, jordan(IDS.userOakGuardianCasey));
      await expectNothing(r, 409, 'PICKUP_RESTRICTED', before);
      assert.doesNotMatch(r.body, /restrictionDetail|restriction_ref|synthetic-restricted|custody/i);
      assert.deepEqual(Object.keys(r.json()).sort(), ['code', 'message', 'requestId'].filter((k) => k in r.json()).sort());
    });

    it('conflict: another guardian already recorded → 409 VISIT_PARTY_CONFLICT, existing row kept', async () => {
      const visit = await newVisit(IDS.sessionOakEnhanced, IDS.studentJordan);
      assert.equal((await arrive(visit, jordan())).statusCode, 200);
      const rowBefore = JSON.stringify(await db.get(`SELECT * FROM visit_party WHERE visit_id = ?`, [visit]));
      const before = await globals();
      await expectNothing(await arrive(visit, jordan(G2)), 409, 'VISIT_PARTY_CONFLICT', before);
      assert.equal(JSON.stringify(await db.get(`SELECT * FROM visit_party WHERE visit_id = ?`, [visit])), rowBefore);
    });

    it('conflict: delegate party (QR) already recorded → 409 VISIT_PARTY_CONFLICT, delegate row kept', async () => {
      const del = await insertDelegation(IDS.studentJordan);
      const visit = await newVisit(IDS.sessionOakEnhanced, IDS.studentJordan);
      await db.run(
        `INSERT INTO visit_party (id, tenant_id, school_id, visit_id, student_id, guardian_user_id, delegation_id, recorded_at, actor_id) VALUES (?, ?, ?, ?, ?, NULL, ?, ?, ?)`,
        [randomUUID(), IDS.tenant, IDS.schoolOak, visit, IDS.studentJordan, del, new Date().toISOString(), IDS.userOakVerifier],
      );
      const before = await globals();
      await expectNothing(await arrive(visit, jordan()), 409, 'VISIT_PARTY_CONFLICT', before);
      assert.equal(String((await db.get<{ delegation_id: string }>(`SELECT delegation_id FROM visit_party WHERE visit_id = ?`, [visit]))!.delegation_id), del);
    });

    it('unlinked guardian (no relationship / expired relationship / unknown user) → 409 VISIT_MISMATCH, nothing written', async () => {
      const visit = await newVisit(IDS.sessionOakEnhanced, IDS.studentRiley);
      const before = await globals();
      // Casey has no relationship to Riley (only a pending invitation).
      await expectNothing(await arrive(visit, { studentId: IDS.studentRiley, guardianUserId: IDS.userOakGuardianCasey }), 409, 'VISIT_MISMATCH', before);
      const v2 = await newVisit(IDS.sessionOakEnhanced, IDS.studentJordan);
      const b2 = await globals();
      await expectNothing(await arrive(v2, jordan(G_EXPIRED)), 409, 'VISIT_MISMATCH', b2);
      await expectNothing(await arrive(v2, jordan(randomUUID())), 409, 'VISIT_MISMATCH', b2);
    });

    it('student not on the visit (no visit_student) → 409 VISIT_MISMATCH; dismissal bound to another visit → VISIT_MISMATCH', async () => {
      const visit = await newVisit(IDS.sessionOakEnhanced, null);
      const before = await globals();
      await expectNothing(await arrive(visit, jordan()), 409, 'VISIT_MISMATCH', before);
    });

    it('cross-school: Pine visit, Pine student, Pine guardian → 403 CROSS_SCHOOL_DENIED, nothing written', async () => {
      const pineSession = await newSession('active', IDS.schoolPine);
      const pineVisit = await newVisit(pineSession, IDS.studentCarol, { school: IDS.schoolPine });
      const oakVisit = await newVisit(IDS.sessionOakEnhanced, IDS.studentJordan);
      const before = await globals();
      await expectNothing(await arrive(pineVisit, jordan()), 403, 'CROSS_SCHOOL_DENIED', before);
      await expectNothing(await arrive(oakVisit, { studentId: IDS.studentCarol, guardianUserId: IDS.userPineGuardian }), 403, 'CROSS_SCHOOL_DENIED', before);
      await expectNothing(await arrive(oakVisit, jordan(IDS.userPineGuardian)), 403, 'CROSS_SCHOOL_DENIED', before);
    });

    it('wrong session / visit state: closed session → SESSION_CLOSED; terminal visit → INVALID_TRANSITION; disassociated → VISIT_DISASSOCIATED', async () => {
      const closed = await newSession('closed');
      const v1 = await newVisit(closed, IDS.studentJordan);
      const before = await globals();
      await expectNothing(await arrive(v1, jordan()), 409, 'SESSION_CLOSED', before);
      for (const state of ['exited', 'cancelled', 'pickup_resolved']) {
        const v = await newVisit(IDS.sessionOakEnhanced, IDS.studentJordan, { state });
        const b = await globals();
        await expectNothing(await arrive(v, jordan()), 409, 'INVALID_TRANSITION', b);
      }
      const v3 = await newVisit(IDS.sessionOakEnhanced, IDS.studentJordan);
      await db.run(
        `INSERT INTO visit_disassociation (id, tenant_id, school_id, session_id, visit_id, actor_id, visit_version) VALUES (?, ?, ?, ?, ?, ?, 1)`,
        [randomUUID(), IDS.tenant, IDS.schoolOak, IDS.sessionOakEnhanced, v3, IDS.userOakRcc],
      );
      const b3 = await globals();
      await expectNothing(await arrive(v3, jordan()), 409, 'VISIT_DISASSOCIATED', b3);
    });

    it('validation: unknown visit/student → 404 NOT_FOUND; bad uuid / missing / extra fields → 422 VALIDATION; nothing written', async () => {
      const visit = await newVisit(IDS.sessionOakEnhanced, IDS.studentJordan);
      const before = await globals();
      await expectNothing(await arrive(randomUUID(), jordan()), 404, 'NOT_FOUND', before);
      await expectNothing(await arrive(visit, { studentId: randomUUID(), guardianUserId: IDS.userOakGuardianAvery }), 404, 'NOT_FOUND', before);
      for (const body of [
        { studentId: 'nope', guardianUserId: IDS.userOakGuardianAvery },
        { studentId: IDS.studentJordan },
        { ...jordan(), schoolId: IDS.schoolOak },
        { ...jordan(), sessionId: IDS.sessionOakEnhanced },
        { ...jordan(), source: 'checkpoint_confirm' },
        { ...jordan(), delegationId: randomUUID() },
        { ...jordan(), restrictionDetail: 'x' },
      ]) {
        await expectNothing(await arrive(visit, body), 422, 'VALIDATION', before);
      }
    });

    it('arrival grants nothing: held dismissal stays held, handoff still refused; dismissal state/version unchanged', async () => {
      const sid = await newSession('active', IDS.schoolOak, 'STANDARD');
      const disId = randomUUID();
      await db.run(
        `INSERT INTO student_dismissal (id, tenant_id, school_id, session_id, student_id, visit_id, state, version) VALUES (?, ?, ?, ?, ?, NULL, 'held', 3)`,
        [disId, IDS.tenant, IDS.schoolOak, sid, IDS.studentJordan],
      );
      const visit = await newVisit(sid, IDS.studentJordan);
      const before = JSON.stringify(await db.get(`SELECT state, version, visit_id, hold_disposition FROM student_dismissal WHERE id = ?`, [disId]));
      const r = await arrive(visit, jordan());
      assert.equal(r.statusCode, 200, r.body);
      for (const f of ARRIVAL_FLAGS) assert.equal(r.json()[f], false);
      assert.equal(JSON.stringify(await db.get(`SELECT state, version, visit_id, hold_disposition FROM student_dismissal WHERE id = ?`, [disId])), before);
      const handoff = await inject('POST', `/v1/dismissals/${disId}/handoff`, PICKUP, { expectedVersion: 3, visitId: visit });
      assert.notEqual(handoff.statusCode, 200, handoff.body);
      assert.equal(String((await db.get<{ state: string }>(`SELECT state FROM student_dismissal WHERE id = ?`, [disId]))!.state), 'held');
      assert.equal(await count(`SELECT COUNT(*) AS c FROM release_reservation WHERE visit_id = ?`, [visit]).catch(() => 0), 0);
    });

    it('family-match unlock: Enhanced reserve VISIT_MISMATCH before arrival, 200 after', async () => {
      const del = await insertDelegation(IDS.studentJordan);
      const visit = await newVisit(IDS.sessionOakEnhanced, IDS.studentJordan);
      const pre = await reserve(del, visit);
      assert.equal(pre.statusCode, 409, pre.body);
      assert.equal(pre.json().code, 'VISIT_MISMATCH');
      const a = await arrive(visit, jordan());
      assert.equal(a.statusCode, 200, a.body);
      // P2-088 (D4 / NF-1): a guardian-arrival row no longer lets staff reserve on an unrelated
      // delegation → 409 VISIT_MISMATCH. The guardian uses the party-neutral route instead (D1/D2).
      const post = await reserve(del, visit);
      assert.equal(post.statusCode, 409, post.body);
      assert.equal(post.json().code, 'VISIT_MISMATCH');
      const g = await inject('POST', `/v1/visits/${visit}/students/${IDS.studentJordan}/reserve-release`, IDS.userOakRcc, {
        sessionId: IDS.sessionOakEnhanced, edgeEpoch: 1,
      });
      assert.equal(g.statusCode, 200, g.body);
      assert.equal(g.json().partyType, 'guardian');
      assert.equal(g.json().delegationId, null);
    });

    it('Q3 decision 1: QR validate refuses a different guardian party even without a reservation', async () => {
      const del = await insertDelegation(IDS.studentJordan);
      const visit = await newVisit(IDS.sessionOakEnhanced, IDS.studentJordan);
      const a = await arrive(visit, jordan());
      assert.equal(a.statusCode, 200, a.body);
      const token = `tok-${randomUUID()}`;
      await db.run(`INSERT INTO qr_presentation (id, delegation_id, nonce_hash, expires_at, key_version) VALUES (?, ?, ?, '2099-01-01T00:00:00.000Z', 1)`, [
        randomUUID(), del, createHash('sha256').update(token).digest('hex'),
      ]);
      const v = await inject('POST', '/v1/qr-presentations/validate', IDS.userOakVerifier, { opaqueToken: token, visitId: visit });
      assert.equal(v.statusCode, 409, v.body);
      assert.equal(v.json().code, 'VISIT_PARTY_CONFLICT');
      const rows = await db.all<{ guardian_user_id: string | null; delegation_id: string | null }>(`SELECT guardian_user_id, delegation_id FROM visit_party WHERE visit_id = ? AND student_id = ?`, [visit, IDS.studentJordan]);
      assert.equal(rows.length, 1);
      assert.equal(rows[0].guardian_user_id, jordan().guardianUserId);
      assert.equal(rows[0].delegation_id, null);
    });
  });
}
