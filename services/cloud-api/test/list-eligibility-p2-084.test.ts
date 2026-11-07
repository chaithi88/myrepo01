/**
 * TASK-P2-084 — Security RF-4 (P2-083s): GET /v1/pickup-plans and GET /v1/delegations scope by the
 * shared guardianEligibility (active AND unrestricted), not "any relationship row".
 * - list: non-eligible students silently omitted; ?studentId for one → existing opaque 403
 *   RELATIONSHIP_REQUIRED (restricted indistinguishable from no link).
 * - delegations list: rows for non-eligible students omitted (visibility only; nothing voided/changed).
 *   GET-by-id and revoke now fail closed per P2-123c (Q-RF5-A pending).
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
const REF = 'synthetic-p2084-restriction';
const EXPIRED = { from: '2026-01-01T00:00:00.000Z', to: '2026-02-01T00:00:00.000Z' };
let seq = 0x10;
const newId = () => `33333333-3333-4333-8333-3333330840${(seq++).toString(16).padStart(2, '0')}`;

for (const driver of ['sqljs', 'pglite'] as const) {
  describe(`P2-084 list reads scoped by eligibility (${driver})`, { concurrency: 1 }, () => {
    let db: DbClient;
    let app: FastifyInstance;
    const inject = (method: 'GET' | 'POST', url: string, actor: string, body?: unknown) =>
      app.inject({ method, url, headers: authHeaders(actor, IDS.schoolOak, randomUUID()), payload: body as object | undefined });
    const permsCol = () => (driver === 'sqljs' ? 'permissions_json' : 'permissions');
    const permVal = (p: string[]) => (driver === 'sqljs' ? JSON.stringify(p) : p);
    const count = async (sql: string) => Number((await db.get<{ c: number }>(sql))?.c ?? 0);
    const snapshot = async () => JSON.stringify({
      plans: await db.all(`SELECT id, method, version FROM pickup_plan ORDER BY id`),
      delegations: await db.all(`SELECT id, state, version FROM delegation ORDER BY id`),
      audit: await count(`SELECT COUNT(*) AS c FROM audit_event`),
      outbox: await count(`SELECT COUNT(*) AS c FROM outbox_event`),
      idem: await count(`SELECT COUNT(*) AS c FROM idempotency_record`),
      rels: await db.all(`SELECT id, restriction_ref, effective_to FROM guardian_student_relationship ORDER BY id`),
    });
    type Rel = { student?: string; from?: string; to?: string | null; restriction?: string | null };
    async function guardian(rels: Rel[]) {
      const id = newId();
      await db.run(`INSERT INTO app_user (id, display_name, email) VALUES (?, 'P2-084 guardian', ?)`, [id, `${id.slice(-8)}@synthetic.invalid`]);
      await db.run(`INSERT INTO membership (id, tenant_id, school_id, user_id, roles_json, version) VALUES (?, ?, ?, ?, ?, 1)`, [randomUUID(), IDS.tenant, IDS.schoolOak, id, JSON.stringify(['guardian'])]);
      let i = 0;
      for (const r of rels) {
        await db.run(
          `INSERT INTO guardian_student_relationship (id, tenant_id, school_id, guardian_user_id, student_id, source, ${permsCol()}, effective_from, effective_to, restriction_ref)
           VALUES (?, ?, ?, ?, ?, 'school_roster', ?, ?, ?, ?)`,
          [randomUUID(), IDS.tenant, IDS.schoolOak, id, r.student ?? IDS.studentJordan, permVal(FULL), r.from ?? `2026-09-0${1 + i++}T00:00:00.000Z`, r.to ?? null, r.restriction ?? null],
        );
      }
      return id;
    }
    const plans = (g: string, studentId?: string) =>
      inject('GET', `/v1/pickup-plans?schoolDate=${SEED_SCHOOL_DATE}${studentId ? `&studentId=${studentId}` : ''}`, g);
    const planStudents = (r: Awaited<ReturnType<typeof inject>>) =>
      (r.json().plans as Array<{ studentId: string }>).map((p) => p.studentId).sort();
    async function delegationFor(g: string, student: string) {
      const id = randomUUID();
      const now = Date.now();
      await db.run(
        `INSERT INTO delegation (id, tenant_id, school_id, student_id, delegate_name, delegate_contact, school_date, window_start, window_end, creator_user_id, authorization_revision, state, version)
         VALUES (?, ?, ?, ?, 'P2084 Delegate', '+15555550840', ?, ?, ?, ?, 1, 'active', 1)`,
        [id, IDS.tenant, IDS.schoolOak, student, SEED_SCHOOL_DATE, new Date(now - 3600_000).toISOString(), new Date(now + 86400_000).toISOString(), g],
      );
      return id;
    }
    const delegationIds = async (g: string) =>
      ((await inject('GET', '/v1/delegations', g)).json().delegations as Array<{ id?: string; delegationId?: string }>).map((d) => String(d.id ?? d.delegationId)).sort();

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

    it('unrestricted control: both children listed; ?studentId 200', async () => {
      const g = await guardian([{}, { student: IDS.studentRiley }]);
      const r = await plans(g);
      assert.equal(r.statusCode, 200, r.body);
      assert.deepEqual(planStudents(r), [IDS.studentJordan, IDS.studentRiley].sort());
      assert.equal((await plans(g, IDS.studentJordan)).statusCode, 200);
    });

    it('multi-student: restricted Jordan hidden, Riley still listed; ?studentId=Jordan → 403 opaque; nothing written', async () => {
      const g = await guardian([{ restriction: REF }, { student: IDS.studentRiley }]);
      const before = await snapshot();
      const r = await plans(g);
      assert.equal(r.statusCode, 200, r.body);
      assert.deepEqual(planStudents(r), [IDS.studentRiley]);
      const one = await plans(g, IDS.studentJordan);
      assert.equal(one.statusCode, 403, one.body);
      assert.equal(one.json().code, 'RELATIONSHIP_REQUIRED');
      assert.doesNotMatch(r.body + one.body, /synthetic-p2084|restriction/i);
      assert.equal((await plans(g, IDS.studentRiley)).statusCode, 200);
      assert.equal(await snapshot(), before);
    });

    it('restricted via a second active row (active unrestricted + active restricted) → hidden', async () => {
      const g = await guardian([{}, { restriction: REF }]);
      assert.deepEqual(planStudents(await plans(g)), []);
      assert.equal((await plans(g, IDS.studentJordan)).statusCode, 403);
    });

    it('expired-only → no plans; ?studentId → 403; expired + active → listed', async () => {
      const gx = await guardian([EXPIRED]);
      assert.deepEqual(planStudents(await plans(gx)), []);
      const x1 = await plans(gx, IDS.studentJordan);
      assert.equal(x1.statusCode, 403);
      assert.equal(x1.json().code, 'RELATIONSHIP_REQUIRED');
      const gm = await guardian([EXPIRED, { from: '2026-09-01T00:00:00.000Z' }]);
      assert.deepEqual(planStudents(await plans(gm)), [IDS.studentJordan]);
      assert.equal((await plans(gm, IDS.studentJordan)).statusCode, 200);
    });

    it('delegations list: restricted child omitted, other child kept; nothing voided/changed; GET-by-id and revoke now fail closed per P2-123c', async () => {
      const g = await guardian([{}, { student: IDS.studentRiley }]);
      const dJ = await delegationFor(g, IDS.studentJordan);
      const dR = await delegationFor(g, IDS.studentRiley);
      assert.deepEqual(await delegationIds(g), [dJ, dR].sort());
      await db.run(`UPDATE guardian_student_relationship SET restriction_ref = ? WHERE guardian_user_id = ? AND student_id = ?`, [REF, g, IDS.studentJordan]);
      const before = await snapshot();
      assert.deepEqual(await delegationIds(g), [dR]);
      assert.equal(await snapshot(), before, 'list wrote something');
      const row = await db.get<{ state: string; version: number }>(`SELECT state, version FROM delegation WHERE id = ?`, [dJ]);
      assert.equal(String(row!.state), 'active');
      assert.equal(Number(row!.version), 1);
      // Q-RF5-A pending: fail closed, without changing history.
      assert.equal((await inject('GET', `/v1/delegations/${dJ}`, g)).statusCode, 404);
      const rv = await inject('POST', `/v1/delegations/${dJ}/revoke`, g, { expectedVersion: 1, reason: 'P2-084 synthetic' });
      assert.equal(rv.statusCode, 404, rv.body);
      assert.equal(rv.json().code,'NOT_FOUND');
      assert.equal(await snapshot(),before);
      assert.equal((await inject('GET',`/v1/delegations/${dR}`,g)).statusCode,200);
    });

    it('delegations list: expired-only → empty; expired + active → visible', async () => {
      const gx = await guardian([EXPIRED]);
      await delegationFor(gx, IDS.studentJordan);
      assert.deepEqual(await delegationIds(gx), []);
      const gm = await guardian([EXPIRED, { from: '2026-09-01T00:00:00.000Z' }]);
      const d = await delegationFor(gm, IDS.studentJordan);
      assert.deepEqual(await delegationIds(gm), [d]);
    });
  });
}
