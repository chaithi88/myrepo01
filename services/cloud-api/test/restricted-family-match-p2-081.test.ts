/**
 * TASK-P2-081 — Security F-1 (P2-079s, medium, custody): the Enhanced family match (c1) must use the
 * SAME guardianEligibility helper as POST guardian-arrival / GET list-guardians. A guardian
 * visit_party row whose guardian became restricted, unlinked or expired AFTER arrival fails closed
 * with 409 VISIT_MISMATCH on reserve-release AND on commit-consumption (in-tx re-check); nothing is
 * written and the reservation/grant lock is untouched. Delegate rows (c2) are unchanged.
 * Local synthetic only. RG-016 / SEC-004 stay open.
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

const PICKUP = '33333333-3333-4333-8333-333333081001';
let gSeq = 0x10;
const newGuardianId = () => `33333333-3333-4333-8333-3333330810${(gSeq++).toString(16).padStart(2, '0')}`;

for (const driver of ['sqljs', 'pglite'] as const) {
  describe(`P2-081 restricted/expired/unlinked guardian fails family match (${driver})`, { concurrency: 1 }, () => {
    let db: DbClient;
    let app: FastifyInstance;
    const inject = (url: string, actor: string, body: unknown) =>
      app.inject({ method: 'POST', url, headers: authHeaders(actor, IDS.schoolOak, randomUUID()), payload: body as object });
    const permsCol = () => (driver === 'sqljs' ? 'permissions_json' : 'permissions');
    const permVal = (p: string[]) => (driver === 'sqljs' ? JSON.stringify(p) : p);
    const count = async (sql: string) => Number((await db.get<{ c: number }>(sql))?.c ?? 0);
    const snapshot = async () => JSON.stringify({
      party: await db.all(`SELECT id, guardian_user_id, delegation_id, actor_role, source FROM visit_party ORDER BY id`),
      audit: await count(`SELECT COUNT(*) AS c FROM audit_event`),
      outbox: await count(`SELECT COUNT(*) AS c FROM outbox_event`),
      idem: await count(`SELECT COUNT(*) AS c FROM idempotency_record`),
      reservations: await db.all(`SELECT id, delegation_id, visit_id, release_commit_id FROM release_reservation ORDER BY id`),
      delegations: await db.all(`SELECT id, state, version FROM delegation ORDER BY id`),
      dismissals: await db.all(`SELECT id, state, version, visit_id FROM student_dismissal ORDER BY id`),
    });

    async function linkedGuardian() {
      const id = newGuardianId();
      await db.run(`INSERT INTO app_user (id, display_name, email) VALUES (?, 'P2-081 guardian', ?)`, [id, `${id.slice(-8)}@synthetic.invalid`]);
      await db.run(
        `INSERT INTO guardian_student_relationship (id, tenant_id, school_id, guardian_user_id, student_id, source, ${permsCol()}, effective_from, effective_to, restriction_ref)
         VALUES (?, ?, ?, ?, ?, 'school_roster', ?, '2026-09-01T00:00:00.000Z', NULL, NULL)`,
        [randomUUID(), IDS.tenant, IDS.schoolOak, id, IDS.studentJordan, permVal(['view_today'])],
      );
      return id;
    }
    const mutate = {
      restricted: (g: string) => db.run(`UPDATE guardian_student_relationship SET restriction_ref = 'synthetic-p2081-restriction' WHERE guardian_user_id = ?`, [g]),
      expired: (g: string) => db.run(`UPDATE guardian_student_relationship SET effective_to = '2026-09-02T00:00:00.000Z' WHERE guardian_user_id = ?`, [g]),
      unlinked: (g: string) => db.run(`DELETE FROM guardian_student_relationship WHERE guardian_user_id = ?`, [g]),
    } as const;
    async function newVisit() {
      const id = randomUUID();
      await db.run(`INSERT INTO vehicle_visit (id, tenant_id, school_id, session_id, lane_id, vehicle_id, family_id, state, version) VALUES (?, ?, ?, ?, 'L1', NULL, NULL, 'queued', 1)`, [id, IDS.tenant, IDS.schoolOak, IDS.sessionOakEnhanced]);
      await db.run(`INSERT INTO visit_student (visit_id, student_id) VALUES (?, ?)`, [id, IDS.studentJordan]);
      await db.run(`UPDATE student_dismissal SET visit_id = ? WHERE session_id = ? AND student_id = ?`, [id, IDS.sessionOakEnhanced, IDS.studentJordan]);
      return id;
    }
    async function newDelegation() {
      const id = randomUUID();
      const now = Date.now();
      await db.run(
        `INSERT INTO delegation (id, tenant_id, school_id, student_id, delegate_name, delegate_contact, school_date, window_start, window_end, creator_user_id, authorization_revision, state, version)
         VALUES (?, ?, ?, ?, 'P2081 Delegate', '+15555550810', ?, ?, ?, ?, 1, 'active', 1)`,
        [id, IDS.tenant, IDS.schoolOak, IDS.studentJordan, SEED_SCHOOL_DATE, new Date(now - 3600_000).toISOString(), new Date(now + 86400_000).toISOString(), IDS.userOakGuardianAvery],
      );
      return id;
    }
    const arrive = (visit: string, g: string) => inject(`/v1/visits/${visit}/guardian-arrival`, PICKUP, { studentId: IDS.studentJordan, guardianUserId: g });
    // P2-088 (D1/D2, D4): a guardian-arrival party reserves/commits on the party-neutral routes; the
    // delegation routes now require the delegation itself to be the recorded party (NF-1). `del` is
    // kept in the signature (unused) so the cases below read the same as before.
    const reserve = (_del: string, visit: string) => inject(`/v1/visits/${visit}/students/${IDS.studentJordan}/reserve-release`, IDS.userOakRcc, {
      sessionId: IDS.sessionOakEnhanced, edgeEpoch: 1,
    });
    const commit = (_del: string, reservationId: string) => inject(`/v1/release-reservations/${reservationId}/commit-consumption`, IDS.userOakRcc, {});
    async function denied(res: Awaited<ReturnType<typeof inject>>, before: string, what: string) {
      assert.equal(res.statusCode, 409, `${what}: ${res.body}`);
      assert.equal(res.json().code, 'VISIT_MISMATCH', what);
      assert.doesNotMatch(res.body, /restriction|synthetic-p2081/i);
      assert.equal(await snapshot(), before, `${what} wrote something`);
    }
    /** Guardian arrives (eligible) → returns visit + delegation; reserve optionally done first. */
    async function arrived() {
      const g = await linkedGuardian();
      const visit = await newVisit();
      const del = await newDelegation();
      const a = await arrive(visit, g);
      assert.equal(a.statusCode, 200, a.body);
      return { g, visit, del };
    }

    before(async () => {
      db = driver === 'sqljs'
        ? await openCloudDb({ driver: 'sqljs', filePath: null, seed: seedSyntheticFixture })
        : await openCloudDb({ driver: 'pglite', pgliteMemory: true, seed: seedSyntheticFixture });
      await db.run(`INSERT INTO app_user (id, display_name, email) VALUES (?, 'P2-081 pickup', 'p2081pk@synthetic.invalid')`, [PICKUP]);
      await db.run(`INSERT INTO membership (id, tenant_id, school_id, user_id, roles_json, version) VALUES (?, ?, ?, ?, ?, 1)`, [randomUUID(), IDS.tenant, IDS.schoolOak, PICKUP, JSON.stringify(['pickup_staff'])]);
      app = await buildApp(db);
      await app.ready();
    });
    after(async () => {
      await app.close();
      await db.close();
    });

    for (const kind of ['restricted', 'expired', 'unlinked'] as const) {
      it(`${kind} after arrival → reserve-release 409 VISIT_MISMATCH, nothing written`, async () => {
        const { g, visit, del } = await arrived();
        await mutate[kind](g);
        const before = await snapshot();
        await denied(await reserve(del, visit), before, `reserve/${kind}`);
      });

      it(`${kind} between reserve and commit → commit-consumption 409 VISIT_MISMATCH (in-tx), reservation lock untouched`, async () => {
        const { g, visit, del } = await arrived();
        const r = await reserve(del, visit);
        assert.equal(r.statusCode, 200, r.body);
        await mutate[kind](g);
        const before = await snapshot();
        await denied(await commit(del, String(r.json().reservationId)), before, `commit/${kind}`);
      });
    }

    it('delegate path unchanged: QR-validated delegate row → reserve 200 (c2); inactive delegation → VISIT_MISMATCH', async () => {
      const visit = await newVisit();
      const del = await newDelegation();
      const token = `tok-${randomUUID()}`;
      await db.run(`INSERT INTO qr_presentation (id, delegation_id, nonce_hash, expires_at, key_version) VALUES (?, ?, ?, '2099-01-01T00:00:00.000Z', 1)`, [randomUUID(), del, createHash('sha256').update(token).digest('hex')]);
      const v = await app.inject({ method: 'POST', url: '/v1/qr-presentations/validate', headers: authHeaders(IDS.userOakVerifier, IDS.schoolOak, randomUUID()), payload: { opaqueToken: token, visitId: visit } });
      assert.equal(v.statusCode, 200, v.body);
      const r = await reserve(del, visit);
      assert.equal(r.statusCode, 200, r.body);
      // same delegate row, delegation no longer active → c2 fails closed (pre-existing behaviour)
      const visit2 = await newVisit();
      const del2 = await newDelegation();
      await db.run(`INSERT INTO visit_party (id, tenant_id, school_id, visit_id, student_id, guardian_user_id, delegation_id, recorded_at, actor_id) VALUES (?, ?, ?, ?, ?, NULL, ?, ?, ?)`, [randomUUID(), IDS.tenant, IDS.schoolOak, visit2, IDS.studentJordan, del2, new Date().toISOString(), IDS.userOakVerifier]);
      await db.run(`UPDATE delegation SET state = 'revoked' WHERE id = ?`, [del2]);
      const del3 = await newDelegation();
      const before = await snapshot();
      await denied(await reserve(del3, visit2), before, 'reserve/inactive-delegate-row');
    });

    it('unrestricted control: arrival → reserve 200 → commit 200', async () => {
      const { visit, del } = await arrived();
      const r = await reserve(del, visit);
      assert.equal(r.statusCode, 200, r.body);
      const c = await commit(del, String(r.json().reservationId));
      assert.equal(c.statusCode, 200, c.body);
    });
  });
}
