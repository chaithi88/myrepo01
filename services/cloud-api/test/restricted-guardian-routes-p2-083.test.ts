/**
 * TASK-P2-083 — Security RF-1 / RF-2 / RF-3 (P2-082s). Guardian-facing routes use the shared
 * guardianEligibility helper (all rows, deterministic):
 * - RF-1 GET /v1/relationships: never returns a raw restrictionRef; a restricted link is not listed
 *   (contract status enum has no restricted value) — fail closed.
 * - RF-2 pickup-plan change request by a restricted guardian → 409 PICKUP_RESTRICTED, nothing written;
 *   pickup-plan reads → 403 RELATIONSHIP_REQUIRED (same as no link; P2-084b, was RELATIONSHIP_DENIED).
 * - RF-3 delegation create by a restricted guardian → 409 PICKUP_RESTRICTED, nothing written;
 *   expired + active rows → allowed; missing create_delegation → 403 PERMISSION_DENIED.
 * Local synthetic only. RG-016 / SEC-004 stay open.
 */
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { openCloudDb, type DbClient } from '../src/db/client.js';
import { seedSyntheticFixture, SEED_SCHOOL_DATE } from '../src/db/seed.js';
import { IDS } from '../src/db/ids.js';
import { buildApp } from '../src/app.js';
import { authHeaders } from './helpers/authHeaders.js';

const FULL = ['view_today', 'request_plan_change', 'create_delegation'];
let seq = 0x10;
const newId = () => `33333333-3333-4333-8333-3333330830${(seq++).toString(16).padStart(2, '0')}`;
const REF = 'synthetic-p2083-restriction';

for (const driver of ['sqljs', 'pglite'] as const) {
  describe(`P2-083 restricted guardian routes (${driver})`, { concurrency: 1 }, () => {
    let db: DbClient;
    let app: FastifyInstance;
    const inject = (method: 'GET' | 'POST', url: string, actor: string, body?: unknown) =>
      app.inject({ method, url, headers: authHeaders(actor, IDS.schoolOak, randomUUID()), payload: body as object | undefined });
    const permsCol = () => (driver === 'sqljs' ? 'permissions_json' : 'permissions');
    const permVal = (p: string[]) => (driver === 'sqljs' ? JSON.stringify(p) : p);
    const count = async (sql: string) => Number((await db.get<{ c: number }>(sql))?.c ?? 0);
    const snapshot = async () => JSON.stringify({
      cr: await count(`SELECT COUNT(*) AS c FROM pickup_plan_change_request`),
      plans: await db.all(`SELECT id, method, version FROM pickup_plan ORDER BY id`),
      delegations: await db.all(`SELECT id, state, version FROM delegation ORDER BY id`),
      audit: await count(`SELECT COUNT(*) AS c FROM audit_event`),
      outbox: await count(`SELECT COUNT(*) AS c FROM outbox_event`),
      idem: await count(`SELECT COUNT(*) AS c FROM idempotency_record`),
      rels: await db.all(`SELECT id, restriction_ref, effective_to FROM guardian_student_relationship ORDER BY id`),
    });
    type Rel = { student?: string; from?: string; to?: string | null; restriction?: string | null; perms?: string[] };
    async function guardian(rels: Rel[]) {
      const id = newId();
      await db.run(`INSERT INTO app_user (id, display_name, email) VALUES (?, 'P2-083 guardian', ?)`, [id, `${id.slice(-8)}@synthetic.invalid`]);
      await db.run(`INSERT INTO membership (id, tenant_id, school_id, user_id, roles_json, version) VALUES (?, ?, ?, ?, ?, 1)`, [randomUUID(), IDS.tenant, IDS.schoolOak, id, JSON.stringify(['guardian'])]);
      let i = 0;
      for (const r of rels) {
        await db.run(
          `INSERT INTO guardian_student_relationship (id, tenant_id, school_id, guardian_user_id, student_id, source, ${permsCol()}, effective_from, effective_to, restriction_ref)
           VALUES (?, ?, ?, ?, ?, 'school_roster', ?, ?, ?, ?)`,
          [randomUUID(), IDS.tenant, IDS.schoolOak, id, r.student ?? IDS.studentJordan, permVal(r.perms ?? FULL), r.from ?? `2026-09-0${1 + i++}T00:00:00.000Z`, r.to ?? null, r.restriction ?? null],
        );
      }
      return id;
    }
    const relationships = (g: string) => inject('GET', '/v1/relationships', g);
    const changeRequest = (g: string, student = IDS.studentJordan) => inject('POST', `/v1/pickup-plans/${student}/change-requests`, g, {
      schoolDate: SEED_SCHOOL_DATE, toMethod: 'bus', reason: 'P2-083 synthetic', forceCutoffClass: 'within-cutoff',
    });
    const createDelegation = (g: string) => {
      const now = Date.now();
      return inject('POST', '/v1/delegations', g, {
        studentId: IDS.studentJordan, schoolDate: SEED_SCHOOL_DATE,
        windowStart: new Date(now - 60_000).toISOString(), windowEnd: new Date(now + 3_600_000).toISOString(),
        delegateName: 'P2-083 synthetic', delegateContact: '+15555550830', consentAcknowledged: true,
      });
    };
    async function denied(res: Awaited<ReturnType<typeof inject>>, status: number, code: string, before: string) {
      assert.equal(res.statusCode, status, res.body);
      assert.equal(res.json().code, code);
      assert.doesNotMatch(res.body, /synthetic-p2083|restriction_ref|restrictionRef/i);
      assert.equal(await snapshot(), before, `${code} wrote something`);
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

    // ---- RF-1
    it('RF-1: unrestricted active link listed as active with restrictionRef null', async () => {
      const g = await guardian([{}]);
      const r = await relationships(g);
      assert.equal(r.statusCode, 200, r.body);
      const rels = r.json().relationships;
      assert.equal(rels.length, 1);
      assert.equal(rels[0].studentId, IDS.studentJordan);
      assert.equal(rels[0].status, 'active');
      assert.equal(rels[0].restrictionRef, null);
    });
    it('RF-1: restricted link is not listed (not presented as active); raw ref never returned', async () => {
      const g = await guardian([{ restriction: REF }, { student: IDS.studentRiley }]);
      const r = await relationships(g);
      assert.equal(r.statusCode, 200, r.body);
      const rels = r.json().relationships as Array<{ studentId: string; restrictionRef: unknown }>;
      assert.deepEqual(rels.map((x) => x.studentId), [IDS.studentRiley]);
      assert.ok(rels.every((x) => x.restrictionRef === null));
      assert.doesNotMatch(r.body, /synthetic-p2083/);
    });
    it('RF-1: expired link not listed; expired + active → one active entry; seed restricted guardian (Casey) sees no raw ref', async () => {
      const gExp = await guardian([{ from: '2026-01-01T00:00:00.000Z', to: '2026-02-01T00:00:00.000Z' }]);
      assert.deepEqual((await relationships(gExp)).json().relationships, []);
      const gMix = await guardian([{ from: '2026-01-01T00:00:00.000Z', to: '2026-02-01T00:00:00.000Z' }, { from: '2026-09-01T00:00:00.000Z' }]);
      const mix = (await relationships(gMix)).json().relationships;
      assert.equal(mix.length, 1);
      assert.equal(mix[0].effectiveTo, null);
      const casey = await relationships(IDS.userOakGuardianCasey);
      assert.equal(casey.statusCode, 200, casey.body);
      assert.doesNotMatch(casey.body, /synthetic-restricted|restrictionRef":"/);
      assert.ok(!casey.json().relationships.some((x: { studentId: string }) => x.studentId === IDS.studentJordan));
    });
    it('RF-1: staff pending view unchanged (still 200 for school_admin)', async () => {
      const r = await inject('GET', '/v1/relationships/pending', IDS.userOakAdmin);
      assert.equal(r.statusCode, 200, r.body);
    });

    // ---- RF-2
    it('RF-2: restricted guardian change request → 409 PICKUP_RESTRICTED, nothing written', async () => {
      const g = await guardian([{ restriction: REF }]);
      const before = await snapshot();
      await denied(await changeRequest(g), 409, 'PICKUP_RESTRICTED', before);
    });
    it('RF-2: restricted (multi-row: active unrestricted + active restricted) → 409; reads → 403 RELATIONSHIP_REQUIRED (P2-084b)', async () => {
      const g = await guardian([{}, { restriction: REF }]);
      const before = await snapshot();
      await denied(await changeRequest(g), 409, 'PICKUP_RESTRICTED', before);
      await denied(await inject('GET', `/v1/pickup-plans/${IDS.studentJordan}`, g), 403, 'RELATIONSHIP_REQUIRED', before);
      await denied(await inject('GET', `/v1/pickup-plans/${IDS.studentJordan}/change-requests`, g), 403, 'RELATIONSHIP_REQUIRED', before);
    });
    it('RF-2: unrestricted control (expired + active rows) → 201 and plan read 200', async () => {
      const g = await guardian([{ from: '2026-01-01T00:00:00.000Z', to: '2026-02-01T00:00:00.000Z', perms: ['view_today'] }, { from: '2026-09-01T00:00:00.000Z' }]);
      const r = await changeRequest(g);
      assert.equal(r.statusCode, 201, r.body);
      assert.equal((await inject('GET', `/v1/pickup-plans/${IDS.studentJordan}`, g)).statusCode, 200);
    });

    // ---- RF-3
    it('RF-3: restricted guardian delegation create → 409 PICKUP_RESTRICTED, nothing written, existing delegations untouched', async () => {
      const g = await guardian([{}]);
      const ok = await createDelegation(g);
      assert.equal(ok.statusCode, 201, ok.body);
      await db.run(`UPDATE guardian_student_relationship SET restriction_ref = ? WHERE guardian_user_id = ?`, [REF, g]);
      const before = await snapshot();
      await denied(await createDelegation(g), 409, 'PICKUP_RESTRICTED', before);
      // existing delegation (created before the restriction) is untouched: not voided, same version
      const mine = await db.all<{ state: string; version: number }>(`SELECT state, version FROM delegation WHERE creator_user_id = ?`, [g]);
      assert.equal(mine.length, 1);
      assert.equal(String(mine[0].state), 'active');
      assert.equal(Number(mine[0].version), 1);
    });
    it('RF-3: one expired + one active row → allowed (no false 403), either insertion order', async () => {
      const g1 = await guardian([{ from: '2026-01-01T00:00:00.000Z', to: '2026-02-01T00:00:00.000Z' }, { from: '2026-09-01T00:00:00.000Z' }]);
      assert.equal((await createDelegation(g1)).statusCode, 201);
      const g2 = await guardian([{ from: '2026-09-01T00:00:00.000Z' }, { from: '2026-01-01T00:00:00.000Z', to: '2026-02-01T00:00:00.000Z' }]);
      assert.equal((await createDelegation(g2)).statusCode, 201);
    });
    it('RF-3: create_delegation only on the expired row → 403 PERMISSION_DENIED; no active row → 403 RELATIONSHIP_REQUIRED', async () => {
      const g = await guardian([{ from: '2026-01-01T00:00:00.000Z', to: '2026-02-01T00:00:00.000Z' }, { from: '2026-09-01T00:00:00.000Z', perms: ['view_today'] }]);
      const before = await snapshot();
      await denied(await createDelegation(g), 403, 'PERMISSION_DENIED', before);
      const gx = await guardian([{ from: '2026-01-01T00:00:00.000Z', to: '2026-02-01T00:00:00.000Z' }]);
      const b2 = await snapshot();
      await denied(await createDelegation(gx), 403, 'RELATIONSHIP_REQUIRED', b2);
    });
  });
}
