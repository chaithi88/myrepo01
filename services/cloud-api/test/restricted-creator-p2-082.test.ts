/**
 * TASK-P2-082 — Security N-1 (P2-081s, medium, custody) + N-2 (low): the Enhanced family match (c2)
 * checks the delegation CREATOR with the shared guardianEligibility helper (same as c1 / POST
 * guardian-arrival / GET list-guardians). A QR delegate visit_party row whose creator became
 * restricted, unlinked or expired fails closed with 409 VISIT_MISMATCH on reserve-release and on
 * commit-consumption (in-tx); nothing written, delegation rows untouched. N-2: multiple relationship
 * rows are evaluated deterministically (eligible only if ≥1 active row and no active row restricted).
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

let gSeq = 0x10;
const newUserId = () => `33333333-3333-4333-8333-3333330820${(gSeq++).toString(16).padStart(2, '0')}`;

for (const driver of ['sqljs', 'pglite'] as const) {
  describe(`P2-082 restricted/expired/unlinked delegation creator fails family match (${driver})`, { concurrency: 1 }, () => {
    let db: DbClient;
    let app: FastifyInstance;
    const inject = (url: string, actor: string, body: unknown) =>
      app.inject({ method: 'POST', url, headers: authHeaders(actor, IDS.schoolOak, randomUUID()), payload: body as object });
    const permsCol = () => (driver === 'sqljs' ? 'permissions_json' : 'permissions');
    const permVal = (p: string[]) => (driver === 'sqljs' ? JSON.stringify(p) : p);
    const count = async (sql: string) => Number((await db.get<{ c: number }>(sql))?.c ?? 0);
    const snapshot = async () => JSON.stringify({
      party: await db.all(`SELECT id, guardian_user_id, delegation_id, actor_id FROM visit_party ORDER BY id`),
      audit: await count(`SELECT COUNT(*) AS c FROM audit_event`),
      outbox: await count(`SELECT COUNT(*) AS c FROM outbox_event`),
      idem: await count(`SELECT COUNT(*) AS c FROM idempotency_record`),
      reservations: await db.all(`SELECT id, delegation_id, visit_id, release_commit_id FROM release_reservation ORDER BY id`),
      delegations: await db.all(`SELECT id, state, version, creator_user_id FROM delegation ORDER BY id`),
      dismissals: await db.all(`SELECT id, state, version, visit_id FROM student_dismissal ORDER BY id`),
    });
    async function addRel(g: string, opts: { from?: string; to?: string | null; restriction?: string | null } = {}) {
      await db.run(
        `INSERT INTO guardian_student_relationship (id, tenant_id, school_id, guardian_user_id, student_id, source, ${permsCol()}, effective_from, effective_to, restriction_ref)
         VALUES (?, ?, ?, ?, ?, 'school_roster', ?, ?, ?, ?)`,
        [randomUUID(), IDS.tenant, IDS.schoolOak, g, IDS.studentJordan, permVal(['view_today', 'create_delegation']), opts.from ?? '2026-09-01T00:00:00.000Z', opts.to ?? null, opts.restriction ?? null],
      );
    }
    async function newCreator(rels: Array<Parameters<typeof addRel>[1]> = [{}]) {
      const id = newUserId();
      await db.run(`INSERT INTO app_user (id, display_name, email) VALUES (?, 'P2-082 creator', ?)`, [id, `${id.slice(-8)}@synthetic.invalid`]);
      for (const r of rels) await addRel(id, r);
      return id;
    }
    const mutate = {
      restricted: (g: string) => db.run(`UPDATE guardian_student_relationship SET restriction_ref = 'synthetic-p2082-restriction' WHERE guardian_user_id = ?`, [g]),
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
    async function newDelegation(creator: string) {
      const id = randomUUID();
      const now = Date.now();
      await db.run(
        `INSERT INTO delegation (id, tenant_id, school_id, student_id, delegate_name, delegate_contact, school_date, window_start, window_end, creator_user_id, authorization_revision, state, version)
         VALUES (?, ?, ?, ?, 'P2082 Delegate', '+15555550820', ?, ?, ?, ?, 1, 'active', 1)`,
        [id, IDS.tenant, IDS.schoolOak, IDS.studentJordan, SEED_SCHOOL_DATE, new Date(now - 3600_000).toISOString(), new Date(now + 86400_000).toISOString(), creator],
      );
      return id;
    }
    /** Delegate party recorded the normal way (QR validate) while the creator is eligible. */
    async function qrArrived(creator: string) {
      const visit = await newVisit();
      const del = await newDelegation(creator);
      const token = `tok-${randomUUID()}`;
      await db.run(`INSERT INTO qr_presentation (id, delegation_id, nonce_hash, expires_at, key_version) VALUES (?, ?, ?, '2099-01-01T00:00:00.000Z', 1)`, [randomUUID(), del, createHash('sha256').update(token).digest('hex')]);
      const v = await inject('/v1/qr-presentations/validate', IDS.userOakVerifier, { opaqueToken: token, visitId: visit });
      assert.equal(v.statusCode, 200, v.body);
      return { visit, del };
    }
    const reserve = (del: string, visit: string) => inject(`/v1/delegations/${del}/reserve-release`, IDS.userOakRcc, {
      studentId: IDS.studentJordan, sessionId: IDS.sessionOakEnhanced, visitId: visit, authorizationRevision: 1, edgeEpoch: 1,
    });
    const commit = (del: string, reservationId: string) => inject(`/v1/delegations/${del}/commit-consumption`, IDS.userOakRcc, { reservationId });
    async function denied(res: Awaited<ReturnType<typeof inject>>, before: string, what: string) {
      assert.equal(res.statusCode, 409, `${what}: ${res.body}`);
      assert.equal(res.json().code, 'VISIT_MISMATCH', what);
      assert.doesNotMatch(res.body, /restriction|synthetic-p2082/i);
      assert.equal(await snapshot(), before, `${what} wrote something`);
    }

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

    for (const kind of ['restricted', 'expired', 'unlinked'] as const) {
      it(`creator ${kind} after QR validate → reserve-release 409 VISIT_MISMATCH, nothing written, delegation unchanged`, async () => {
        const creator = await newCreator();
        const { visit, del } = await qrArrived(creator);
        await mutate[kind](creator);
        const before = await snapshot();
        await denied(await reserve(del, visit), before, `reserve/${kind}`);
      });
      it(`creator ${kind} between reserve and commit → commit-consumption 409 VISIT_MISMATCH (in-tx), lock untouched`, async () => {
        const creator = await newCreator();
        const { visit, del } = await qrArrived(creator);
        const r = await reserve(del, visit);
        assert.equal(r.statusCode, 200, r.body);
        await mutate[kind](creator);
        const before = await snapshot();
        await denied(await commit(del, String(r.json().reservationId)), before, `commit/${kind}`);
      });
    }

    // N-2: multiple relationship rows → deterministic (any active restricted row → not eligible).
    for (const order of ['unrestricted-first', 'restricted-first'] as const) {
      it(`N-2 multi-row creator (active unrestricted + active restricted, ${order}) → reserve 409 VISIT_MISMATCH`, async () => {
        const creator = await newCreator([{}]);
        const { visit, del } = await qrArrived(creator);
        if (order === 'restricted-first') {
          await mutate.unlinked(creator);
          await addRel(creator, { from: '2026-09-02T00:00:00.000Z', restriction: 'synthetic-p2082-restriction' });
          await addRel(creator, { from: '2026-09-03T00:00:00.000Z' });
        } else {
          await addRel(creator, { from: '2026-09-02T00:00:00.000Z', restriction: 'synthetic-p2082-restriction' });
        }
        const before = await snapshot();
        await denied(await reserve(del, visit), before, `reserve/multi-${order}`);
      });
    }
    it('N-2 multi-row creator (expired restricted row + active unrestricted row) → eligible, reserve 200', async () => {
      const creator = await newCreator([{ from: '2026-01-01T00:00:00.000Z', to: '2026-02-01T00:00:00.000Z', restriction: 'synthetic-p2082-old' }, {}]);
      const { visit, del } = await qrArrived(creator);
      const r = await reserve(del, visit);
      assert.equal(r.statusCode, 200, r.body);
    });

    it('unrestricted creator control: QR validate → reserve 200 → commit 200', async () => {
      const creator = await newCreator();
      const { visit, del } = await qrArrived(creator);
      const r = await reserve(del, visit);
      assert.equal(r.statusCode, 200, r.body);
      const c = await commit(del, String(r.json().reservationId));
      assert.equal(c.statusCode, 200, c.body);
    });
  });
}
