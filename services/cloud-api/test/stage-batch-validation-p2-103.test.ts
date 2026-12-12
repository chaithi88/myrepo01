/**
 * TASK-P2-103 PF-3 (QA P2-091 dry run J7.02; Architect P2-097 Part 8 findings; Coordinator: defect fix).
 * POST /v1/batches/{batchId}/stage validates `studentIds` before anything else touches the batch:
 * missing, null, not an array, empty [], a non-uuid / non-string element, or duplicates → 422 VALIDATION
 * (existing ErrorBody shape). Before: missing/null → 500 TypeError (batchService for..of); [] → 200
 * staging a batch with nobody; "ab" → 403 CROSS_SCHOOL_DENIED per character.
 * Order (contract P2-097g 11e0899, route description "Order of refusals"; Architect refinement):
 *   1. 401 UNAUTHENTICATED  2. caller checks: 400 SCHOOL_SCOPE_REQUIRED, 403 CROSS_SCHOOL_DENIED (membership),
 *   403 ROLE_DENIED, 400 IDEMPOTENCY_KEY_MISSING (route-level, unchanged)  3. 422 VALIDATION (body)
 *   4. 404 BATCH_NOT_FOUND, 409 VISIT_DISASSOCIATED, 404 SESSION_NOT_FOUND  5. 409 version/state
 *   6. per-student 403 CROSS_SCHOOL_DENIED / 409 inside the transaction (whole request rolled back).
 * Every refusal writes nothing (batch row, dismissals, audit, signal, outbox, idempotency record);
 * a same-key retry is refused the same way.
 * Roles unchanged (RCC_OPS_ROLES). Drivers: sqljs + PGlite; RG_TEST_TCP_PG=1 adds throwaway TCP pg. Synthetic only.
 */
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import type { DbClient } from '../src/db/client.js';
import { IDS } from '../src/db/ids.js';
import { buildApp } from '../src/app.js';
import { authHeaders } from './helpers/authHeaders.js';
import { TEST_DRIVERS, openTestDb } from './helpers/testDrivers.js';
import { contractErrors } from './helpers/contractSchema.js';
import { SEED_SCHOOL_DATE } from '../src/db/seed.js';
import { reuseOrInsertDismissal } from './helpers/startProvisionedRows.js';

/** Days after the seeded school-local date. UTC date-only math so DST cannot skip or duplicate a day. */
function schoolDateOffset(days: number): string {
  const [y, m, d] = SEED_SCHOOL_DATE.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

const ADMIN = '33333333-3333-4333-8333-33333334f103'; // test-local school_admin (creates/starts sessions)
const RCC = IDS.userOakRcc;
const STUDENT = IDS.studentAlice;
/** Synthetic uuid with no dismissal anywhere (stands in for another school's student). */
const FOREIGN = '44444444-4444-4444-8444-44444444f103';
/** Same-school student inserted after start, so they have no session dismissal row. */
const SAME_SCHOOL_NO_ROW = '44444444-4444-4444-8444-44444444f104';
/** Synthetic uuid with hex letters, so its upper-case form is a different string (case-only duplicate). */
const MIXED = 'abcdef01-2345-4678-9abc-def01234f103';

const INVALID: Array<[string, Record<string, unknown>]> = [
  ['missing', {}],
  ['null', { studentIds: null }],
  ['string "ab"', { studentIds: 'ab' }],
  ['number', { studentIds: 7 }],
  ['object', { studentIds: { 0: STUDENT } }],
  ['empty []', { studentIds: [] }],
  ['non-uuid element', { studentIds: ['not-a-uuid'] }],
  ['non-string element', { studentIds: [123] }],
  ['null element', { studentIds: [null] }],
  ['valid + non-uuid element', { studentIds: [STUDENT, 'x'] }],
  ['duplicates', { studentIds: [STUDENT, STUDENT] }],
  ['duplicates differing only in case', { studentIds: [MIXED, MIXED.toUpperCase()] }],
];

for (const driver of TEST_DRIVERS) {
  describe(`P2-103 PF-3 stageBatch studentIds validation (${driver})`, { concurrency: 1 }, () => {
    let db: DbClient;
    let app: FastifyInstance;
    let dateSeq = 0;

    const stage = (bid: string, body: unknown, o: { actor?: string; school?: string; key?: string | null; auth?: boolean } = {}) => {
      const headers: Record<string, string> = o.auth === false
        ? { 'x-school-id': o.school ?? IDS.schoolOak, 'idempotency-key': o.key ?? randomUUID() }
        : authHeaders(o.actor ?? RCC, o.school ?? IDS.schoolOak, o.key === null ? undefined : (o.key ?? randomUUID()));
      return app.inject({ method: 'POST', url: `/v1/batches/${bid}/stage`, headers, payload: body as object });
    };
    const post = (url: string, actorId: string, body: unknown) =>
      app.inject({ method: 'POST', url, headers: authHeaders(actorId, IDS.schoolOak, randomUUID()), payload: body as object });
    const count = async (sql: string, params: string[] = []) => Number((await db.get<{ c: number }>(sql, params))?.c ?? 0);

    async function lockedBatch(opts: { disassociated?: boolean } = {}): Promise<{ bid: string; sid: string }> {
      dateSeq += 1;
      const c = await post('/v1/sessions', ADMIN, { schoolId: IDS.schoolOak, schoolDate: schoolDateOffset(dateSeq), mode: 'STANDARD', policyRevision: 1 });
      assert.equal(c.statusCode, 201, c.body);
      const sid = c.json().sessionId as string;
      const s = await post(`/v1/sessions/${sid}/start`, ADMIN, { expectedVersion: 1 });
      assert.equal(s.statusCode, 200, s.body);
      const visitId = randomUUID();
      await db.run(
        `INSERT INTO vehicle_visit (id, tenant_id, school_id, session_id, lane_id, vehicle_id, family_id, state, version)
         VALUES (?, ?, ?, ?, 'lane-1', NULL, NULL, 'queued', 2)`,
        [visitId, IDS.tenant, IDS.schoolOak, sid],
      );
      await reuseOrInsertDismissal(db, { sessionId: sid, studentId: STUDENT, state: 'expected', visitId });
      if (opts.disassociated) {
        await db.run(
          `INSERT INTO visit_disassociation (id, tenant_id, school_id, session_id, visit_id, actor_id, prior_vehicle_id, prior_family_id, visit_version)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, 2)`,
          [randomUUID(), IDS.tenant, IDS.schoolOak, sid, visitId, RCC, IDS.vehicleOak, IDS.familyOak],
        );
      }
      const bid = randomUUID();
      await db.run(`INSERT INTO batch (id, tenant_id, school_id, session_id, lane_id, state, version) VALUES (?, ?, ?, ?, 'lane-1', 'locked', 2)`, [bid, IDS.tenant, IDS.schoolOak, sid]);
      await db.run(`INSERT INTO batch_visit (batch_id, visit_id, ordinal) VALUES (?, ?, 1)`, [bid, visitId]);
      return { bid, sid };
    }
    async function snapshot(bid: string, sid: string) {
      const b = await db.get<{ state: string; version: number }>(`SELECT state, version FROM batch WHERE id = ?`, [bid]);
      const ds = await db.all<{ id: string; state: string; version: number }>(`SELECT id, state, version FROM student_dismissal WHERE session_id = ? ORDER BY id`, [sid]);
      return {
        batch: b ? { state: String(b.state), version: Number(b.version) } : null,
        dismissals: ds.map((d) => `${String(d.id)}:${String(d.state)}:${Number(d.version)}`),
        audits: await count(`SELECT COUNT(*) AS c FROM audit_event`),
        signals: await count(`SELECT COUNT(*) AS c FROM signal_command`),
        outbox: await count(`SELECT COUNT(*) AS c FROM outbox_event`),
        idem: await count(`SELECT COUNT(*) AS c FROM idempotency_record`),
      };
    }
    function assert422(r: { statusCode: number; body: string; json: () => any }, what: string) {
      assert.equal(r.statusCode, 422, `${what}: ${r.body}`);
      const b = r.json();
      assert.equal(b.code, 'VALIDATION', what);
      assert.equal(typeof b.message, 'string', what);
      assert.equal(typeof b.requestId, 'string', what);
      assert.match(b.message, /studentIds/, what);
      assert.equal(contractErrors('ErrorBody', b), null, `${what}: ErrorBody`);
    }
    function assertCode(r: { statusCode: number; body: string; json: () => any }, status: number, code: string, what: string) {
      assert.equal(r.statusCode, status, `${what}: ${r.body}`);
      assert.equal(r.json().code, code, what);
    }

    before(async () => {
      db = await openTestDb(driver);
      await db.run(`INSERT INTO app_user (id, display_name, email) VALUES (?, 'P2-103 admin', ?)`, [ADMIN, `${ADMIN.slice(-8)}@synthetic.invalid`]);
      await db.run(`INSERT INTO membership (id, tenant_id, school_id, user_id, roles_json, version) VALUES (?, ?, ?, ?, ?, 1)`, [randomUUID(), IDS.tenant, IDS.schoolOak, ADMIN, JSON.stringify(['school_admin'])]);
      app = await buildApp(db);
      await app.ready();
    });
    after(async () => {
      await app.close();
      await db.close();
    });

    it('control: a valid studentIds stages the batch (200) and requests staging for that student', async () => {
      const { bid } = await lockedBatch();
      const r = await stage(bid, { expectedVersion: 2, studentIds: [STUDENT] });
      assert.equal(r.statusCode, 200, r.body);
      assert.equal(r.json().batch.state, 'staging');
      assert.deepEqual((r.json().dismissals as Array<{ studentId: string }>).map((d) => d.studentId), [STUDENT]);
    });

    for (const [name, extra] of INVALID) {
      it(`studentIds ${name} → 422 VALIDATION, nothing written; same-key retry also 422`, async () => {
        const { bid, sid } = await lockedBatch();
        const before = await snapshot(bid, sid);
        const key = randomUUID();
        for (const attempt of [1, 2]) {
          const r = await stage(bid, { expectedVersion: 2, ...extra }, { key });
          assert422(r, `${name} attempt ${attempt}`);
          assert.deepEqual(await snapshot(bid, sid), before, `${name} attempt ${attempt}: refusal wrote something`);
        }
      });
    }

    it('order: 401 (no bearer) comes before 422', async () => {
      const { bid, sid } = await lockedBatch();
      const before = await snapshot(bid, sid);
      const r = await stage(bid, { expectedVersion: 2 }, { auth: false });
      assert.equal(r.statusCode, 401, r.body);
      assert.equal(r.json().code, 'UNAUTHENTICATED');
      assert.deepEqual(await snapshot(bid, sid), before);
    });

    it('contract (StageBatchRequest, 11e0899): the valid body passes; every refused body except case-only duplicates fails the schema', () => {
      assert.equal(contractErrors('StageBatchRequest', { expectedVersion: 2, studentIds: [STUDENT] }), null);
      for (const [name, extra] of INVALID) {
        const errs = contractErrors('StageBatchRequest', { expectedVersion: 2, ...extra });
        if (name === 'duplicates differing only in case') assert.equal(errs, null, 'server is stricter than uniqueItems here (pg uuid equality)');
        else assert.notEqual(errs, null, `${name} should violate StageBatchRequest`);
      }
    });

    it('order: caller checks first: no X-School-Id 400 SCHOOL_SCOPE_REQUIRED and no membership 403 CROSS_SCHOOL_DENIED, valid or invalid body', async () => {
      const { bid, sid } = await lockedBatch();
      const before = await snapshot(bid, sid);
      for (const body of [{ expectedVersion: 2 }, { expectedVersion: 2, studentIds: [STUDENT] }]) {
        const noScope = await app.inject({ method: 'POST', url: `/v1/batches/${bid}/stage`, headers: { ...authHeaders(RCC, IDS.schoolOak, randomUUID()), 'x-school-id': '' }, payload: body });
        assertCode(noScope, 400, 'SCHOOL_SCOPE_REQUIRED', 'no scope');
        assertCode(await stage(bid, body, { actor: IDS.userPineRcc, school: IDS.schoolOak }), 403, 'CROSS_SCHOOL_DENIED', 'no membership');
      }
      assert.deepEqual(await snapshot(bid, sid), before);
    });

    it('order: role 403 ROLE_DENIED before 422 (route-level gate unchanged), valid or invalid body', async () => {
      const { bid, sid } = await lockedBatch();
      const before = await snapshot(bid, sid);
      for (const body of [{ expectedVersion: 2 }, { expectedVersion: 2, studentIds: [] }, { expectedVersion: 2, studentIds: [STUDENT] }]) {
        assertCode(await stage(bid, body, { actor: IDS.userOakGuardianAvery }), 403, 'ROLE_DENIED', 'guardian');
      }
      assert.deepEqual(await snapshot(bid, sid), before);
    });

    it('order: 400 IDEMPOTENCY_KEY_MISSING before 422, valid or invalid body', async () => {
      const { bid, sid } = await lockedBatch();
      const before = await snapshot(bid, sid);
      for (const body of [{ expectedVersion: 2 }, { expectedVersion: 2, studentIds: [STUDENT] }]) {
        assertCode(await stage(bid, body, { key: null }), 400, 'IDEMPOTENCY_KEY_MISSING', 'no key');
      }
      assert.deepEqual(await snapshot(bid, sid), before);
    });

    it('order: 422 before the batch lookup; a valid body then gets 404 BATCH_NOT_FOUND (another school\'s / unknown batch)', async () => {
      const { bid, sid } = await lockedBatch();
      const before = await snapshot(bid, sid);
      for (const target of [bid, randomUUID()]) {
        assert422(await stage(target, { expectedVersion: 2, studentIds: [] }, { actor: IDS.userPineRcc, school: IDS.schoolPine }), 'pine invalid');
        for (const ids of [[STUDENT], [FOREIGN]]) {
          assertCode(await stage(target, { expectedVersion: 2, studentIds: ids }, { actor: IDS.userPineRcc, school: IDS.schoolPine }), 404, 'BATCH_NOT_FOUND', 'pine valid');
        }
      }
      assertCode(await stage(randomUUID(), { expectedVersion: 2, studentIds: [FOREIGN] }), 404, 'BATCH_NOT_FOUND', '404 before per-student 403');
      assert.deepEqual(await snapshot(bid, sid), before);
    });

    it('order: 422 before disassociation 409; a valid body (even a foreign student) gets 409 VISIT_DISASSOCIATED', async () => {
      const { bid, sid } = await lockedBatch({ disassociated: true });
      const before = await snapshot(bid, sid);
      assert422(await stage(bid, { expectedVersion: 2, studentIds: [] }), 'disassociated invalid');
      for (const ids of [[STUDENT], [FOREIGN]]) {
        assertCode(await stage(bid, { expectedVersion: 2, studentIds: ids }), 409, 'VISIT_DISASSOCIATED', 'disassociated valid');
      }
      assert.deepEqual(await snapshot(bid, sid), before);
    });

    it('order: 422 before version/state 409s; batch version/state 409 before the per-student 403', async () => {
      const { bid, sid } = await lockedBatch();
      const before = await snapshot(bid, sid);
      assert422(await stage(bid, { expectedVersion: 1 }), 'stale invalid');
      for (const ids of [[STUDENT], [FOREIGN]]) {
        const stale = await stage(bid, { expectedVersion: 1, studentIds: ids });
        assert.equal(stale.statusCode, 409, stale.body);
      }
      assert.deepEqual(await snapshot(bid, sid), before);
    });

    it('per-student 403 CROSS_SCHOOL_DENIED last (inside the transaction): whole request rolled back, nothing written', async () => {
      const { bid, sid } = await lockedBatch();
      // Bob used to stand in for "same school, no dismissal row"; start now provisions Bob.
      await db.run(
        `INSERT INTO student (id, tenant_id, school_id, external_id, display_name, version) VALUES (?, ?, ?, NULL, ?, 1)`,
        [SAME_SCHOOL_NO_ROW, IDS.tenant, IDS.schoolOak, 'No Row Synth'],
      );
      const before = await snapshot(bid, sid);
      const key = randomUUID();
      for (const ids of [[FOREIGN], [SAME_SCHOOL_NO_ROW], [STUDENT, FOREIGN]]) {
        assertCode(await stage(bid, { expectedVersion: 2, studentIds: ids }, { key: ids.length === 1 ? randomUUID() : key }), 403, 'CROSS_SCHOOL_DENIED', `per-student ${ids.join(',')}`);
        assert.deepEqual(await snapshot(bid, sid), before, `per-student ${ids.join(',')}: rolled back`);
      }
      assertCode(await stage(bid, { expectedVersion: 2, studentIds: [STUDENT, FOREIGN] }, { key }), 403, 'CROSS_SCHOOL_DENIED', 'same-key retry');
      assert.deepEqual(await snapshot(bid, sid), before);
      const ok = await stage(bid, { expectedVersion: 2, studentIds: [STUDENT] });
      assert.equal(ok.statusCode, 200, ok.body);
    });
  });
}
