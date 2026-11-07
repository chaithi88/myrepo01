import {standardPartyFixture} from './helpers/standardPartyFixture.js';
/**
 * TASK-P2-048b — RG-016 rules approved by Chandra 2026-10-09 2:34 PM CT (local synthetic build only),
 * implemented to the P2-048a contract on main 488df15.
 *  1) VISIT_DISASSOCIATED (409) at POST /v1/dismissals/{id}/handoff, POST /v1/delegations/{id}/reserve-release
 *     and POST /v1/delegations/{id}/commit-consumption, keyed on the visit_disassociation record and
 *     re-checked inside the state-changing transaction. A rejection writes nothing.
 *     confirm-physical-handoff is NOT in the contract list and is left unchanged (open question 6).
 *  2) POST /v1/exceptions/{id}/owner (assignExceptionOwner): roles, eligibility, versions, reason,
 *     idempotency, audit, event, and owner/approver separation.
 * Synthetic, test-local identities only. Nothing added to the Oak seed; userOakRcc is not used or changed.
 */
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { FastifyInstance } from 'fastify';
import { openCloudDb, type DbClient } from '../src/db/client.js';
import { seedSyntheticFixture, SEED_SCHOOL_DATE } from '../src/db/seed.js';
import { IDS } from '../src/db/ids.js';
import { buildApp } from '../src/app.js';
import { authHeaders } from './helpers/authHeaders.js';
import { TEST_DRIVERS, openTestDb } from './helpers/testDrivers.js';

const require = createRequire(import.meta.url);
// eslint-disable-next-line @typescript-eslint/no-require-imports
const Ajv2020 = require('ajv/dist/2020') as new (opts: Record<string, unknown>) => {
  compile: (schema: unknown) => ((data: unknown) => boolean) & { errors?: unknown[] | null };
  errorsText: (errors?: unknown[] | null) => string;
  addSchema: (s: unknown) => void;
  getSchema: (ref: string) => (((data: unknown) => boolean) & { errors?: unknown[] | null }) | undefined;
};
// eslint-disable-next-line @typescript-eslint/no-require-imports
const addFormats = require('ajv-formats') as (ajv: unknown) => void;
// eslint-disable-next-line @typescript-eslint/no-require-imports
const yaml = require('js-yaml') as { load: (text: string) => any };

const here = dirname(fileURLToPath(import.meta.url));
const contractsDir = resolve(here, '../../../packages/contracts');
const ownerEventSchemaPath = join(contractsDir, 'events', 'exception-owner-assigned.payload.schema.json');
const ajv = new Ajv2020({ allErrors: true, strict: false });
addFormats(ajv);
function toJsonSchema(node: unknown): unknown {
  if (Array.isArray(node)) return node.map(toJsonSchema);
  if (!node || typeof node !== 'object') return node;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(node as Record<string, unknown>)) {
    if (k === 'nullable') continue;
    out[k] = toJsonSchema(v);
  }
  return (node as Record<string, unknown>).nullable === true ? { anyOf: [out, { type: 'null' }] } : out;
}
const openapi = yaml.load(readFileSync(join(contractsDir, 'openapi', 'openapi.yaml'), 'utf8'));
ajv.addSchema({ $id: 'rideguard-openapi-p2048b', components: { schemas: toJsonSchema(openapi.components.schemas) } });
function validateComponent(name: string, data: unknown): string | null {
  const v = ajv.getSchema(`rideguard-openapi-p2048b#/components/schemas/${name}`);
  assert.ok(v, `OpenAPI schema ${name} missing (P2-048a contract not on this base?)`);
  return v(data) ? null : ajv.errorsText(v.errors);
}
assert.ok(existsSync(ownerEventSchemaPath), 'P2-048a exception-owner-assigned payload schema must exist');
const validateOwnerEvent = ajv.compile(JSON.parse(readFileSync(ownerEventSchemaPath, 'utf8')));

const ADMIN = '33333333-3333-4333-8333-33333348b201'; // school_admin (Oak)
const CREATOR = '33333333-3333-4333-8333-33333348b202'; // exception_operator: creates cases
const OWNER = '33333333-3333-4333-8333-33333348b203'; // exception_operator: first owner
const PROPOSER = '33333333-3333-4333-8333-33333348b204'; // exception_operator: proposals
const REVIEWER = '33333333-3333-4333-8333-33333348b205'; // exception_operator: approver
const RESOLVER = '33333333-3333-4333-8333-33333348b206'; // exception_operator: resolver
const RCC_T = '33333333-3333-4333-8333-33333348b207'; // rcc_operator (test-local, not userOakRcc)
const PICKUP = '33333333-3333-4333-8333-33333348b208'; // pickup_staff (handoff, reserve, commit)
const GUARDIAN = '33333333-3333-4333-8333-33333348b209'; // guardian-only membership at Oak
const INACTIVE = '33333333-3333-4333-8333-33333348b20a'; // exception_operator, membership deactivated
const PINE_STAFF = '33333333-3333-4333-8333-33333348b20b'; // exception_operator at Pine only
const PINE_OP = '33333333-3333-4333-8333-33333348b20c'; // exception_operator at Pine (other-school caller)
const CLASSROOM = '33333333-3333-4333-8333-33333348b20d'; // classroom_staff (P2-059a: not eligible owner)

for (const driver of TEST_DRIVERS) {
  describe(`P2-048b (${driver})`, { concurrency: 1 }, () => {
    let db: DbClient;
    let app: FastifyInstance;
    let dateSeq = 0;

    const inject = (method: 'GET' | 'POST', url: string, actorId: string, body?: unknown, opts: { idem?: string | null; school?: string } = {}) =>
      app.inject({
        method,
        url,
        headers: authHeaders(actorId, opts.school ?? IDS.schoolOak, opts.idem === null ? undefined : (opts.idem ?? randomUUID())),
        payload: body as object | undefined,
      });

    async function insertUser(id: string, roles: string[], school: string = IDS.schoolOak, deactivated = false) {
      await db.run(`INSERT INTO app_user (id, display_name, email) VALUES (?, ?, ?)`, [
        id,
        `P2-048b ${roles.join('+')}`,
        `${id.slice(-8)}@synthetic.invalid`,
      ]);
      await db.run(
        `INSERT INTO membership (id, tenant_id, school_id, user_id, roles_json, version, deactivated_at) VALUES (?, ?, ?, ?, ?, 1, ?)`,
        [randomUUID(), IDS.tenant, school, id, JSON.stringify(roles), deactivated ? new Date().toISOString() : null],
      );
    }
    async function count(sql: string, params: string[] = []): Promise<number> {
      return Number((await db.get<{ c: number }>(sql, params))?.c ?? 0);
    }
    /** P2-115b: a student is released at most once per school date across sessions. Every session in this file
     * shares SEED_SCHOOL_DATE and reuses the same students, so a test that needs a fresh release first clears the
     * release artefacts earlier tests left for that student (test-local fixture reset; product rule unchanged). */
    async function clearStudentReleasesToday(studentId: string) {
      await db.run(`DELETE FROM release_reservation WHERE student_id = ? AND release_commit_id IS NOT NULL`, [studentId]);
      await db.run(`UPDATE student_dismissal SET state = 'expected', release_commit_id = NULL WHERE student_id = ? AND state IN ('release_authorized', 'handed_over')`, [studentId]);
    }
    async function newSession(mode: 'STANDARD' | 'ENHANCED_SECURITY' = 'STANDARD'): Promise<string> {
      // P2-123d: each independent fixture retires the prior synthetic operational session.
      await db.run(`UPDATE dismissal_session SET status = 'closed' WHERE school_id = ? AND school_date = ? AND status IN ('active','reopened')`,[IDS.schoolOak,SEED_SCHOOL_DATE]);
      dateSeq += 1;
      const create = await inject('POST', '/v1/sessions', ADMIN, {
        schoolId: IDS.schoolOak,
        schoolDate: SEED_SCHOOL_DATE,
        mode,
        policyRevision: 1,
      });
      assert.equal(create.statusCode, 201, create.body);
      const sessionId = create.json().sessionId as string;
      // Independent legacy authorization/owner fixture, not a session-start test. P2-123d forbids
      // starting a replacement after closing the earlier dated session; construct its historical state.
      await db.run(`UPDATE dismissal_session SET status = 'active', version = 2 WHERE id = ?`,[sessionId]);
      return sessionId;
    }
    async function insertVisit(
      sessionId: string,
      state: string,
      withVehicle = true,
      studentId: string | null = IDS.studentJordan,
      delegationId: string | null = null,
    ): Promise<string> {
      const id = randomUUID();
      await db.run(
        `INSERT INTO vehicle_visit (id, tenant_id, school_id, session_id, lane_id, vehicle_id, family_id, state, version)
         VALUES (?, ?, ?, ?, 'lane-1', ?, ?, ?, 1)`,
        [id, IDS.tenant, IDS.schoolOak, sessionId, withVehicle ? IDS.vehicleOak : null, withVehicle ? IDS.familyOak : null, state],
      );
      // P2-059a: visit_student required for Enhanced reserve/commit match.
      if (studentId) {
        await db.run(`INSERT INTO visit_student (visit_id, student_id) VALUES (?, ?)`, [id, studentId]);
      }
      // P2-059c: visit_party (delegate path) required for family match; simulates prior QR validate.
      if (studentId && delegationId) {
        await db.run(
          `INSERT INTO visit_party
            (id, tenant_id, school_id, visit_id, student_id, guardian_user_id, delegation_id, recorded_at, actor_id)
           VALUES (?, ?, ?, ?, ?, NULL, ?, ?, ?)`,
          [randomUUID(), IDS.tenant, IDS.schoolOak, id, studentId, delegationId, new Date().toISOString(), IDS.userOakVerifier],
        );
      }
      if(studentId && !delegationId)await standardPartyFixture(db,id,studentId);
      return id;
    }
    /** Record a real disassociation through POST /v1/visits/{id}/resolve (unknown:true). */
    async function disassociate(visitId: string, expectedVersion = 1) {
      const d = await inject('POST', `/v1/visits/${visitId}/resolve`, RCC_T, { expectedVersion, unknown: true });
      assert.equal(d.statusCode, 200, d.body);
      assert.equal(await count(`SELECT COUNT(*) AS c FROM visit_disassociation WHERE visit_id = ?`, [visitId]), 1);
    }
    async function insertDismissal(sessionId: string, studentId: string, state: string): Promise<string> {
      const id = randomUUID();
      await db.run(
        `INSERT INTO student_dismissal (id, tenant_id, school_id, session_id, student_id, visit_id, state, version)
         VALUES (?, ?, ?, ?, ?, NULL, ?, 1)`,
        [id, IDS.tenant, IDS.schoolOak, sessionId, studentId, state],
      );
      return id;
    }
    async function insertDelegation(studentId = IDS.studentJordan, schoolDate = SEED_SCHOOL_DATE): Promise<string> {
      const id = randomUUID();
      const now = Date.now();
      await db.run(
        `INSERT INTO delegation
          (id, tenant_id, school_id, student_id, delegate_name, delegate_contact, school_date, window_start, window_end,
           creator_user_id, authorization_revision, state, version)
         VALUES (?, ?, ?, ?, 'P2-048b Delegate', '+15555550148', ?, ?, ?, ?, 1, 'active', 1)`,
        [
          id,
          IDS.tenant,
          IDS.schoolOak,
          studentId,
          schoolDate,
          new Date(now - 3600_000).toISOString(),
          new Date(now + 24 * 3600_000).toISOString(),
          IDS.userOakGuardianAvery,
        ],
      );
      return id;
    }
    /** Every table a rejected handoff/reserve/commit could touch. */
    async function globalSnapshot() {
      return {
        audit: await count(`SELECT COUNT(*) AS c FROM audit_event`),
        outbox: await count(`SELECT COUNT(*) AS c FROM outbox_event`),
        idem: await count(`SELECT COUNT(*) AS c FROM idempotency_record`),
        signals: await count(`SELECT COUNT(*) AS c FROM signal_command`),
        reservations: await count(`SELECT COUNT(*) AS c FROM release_reservation`),
        disassociations: await count(`SELECT COUNT(*) AS c FROM visit_disassociation`),
      };
    }
    async function dismissalRow(id: string) {
      const r = await db.get<{ state: string; version: number; visit_id: string | null; release_commit_id: string | null }>(
        `SELECT state, version, visit_id, release_commit_id FROM student_dismissal WHERE id = ?`,
        [id],
      );
      return { state: String(r!.state), version: Number(r!.version), visit: r!.visit_id ?? null, commit: r!.release_commit_id ?? null };
    }
    async function delegationRow(id: string) {
      const r = await db.get<{ state: string; version: number; consumption_release_commit_id: string | null }>(
        `SELECT state, version, consumption_release_commit_id FROM delegation WHERE id = ?`,
        [id],
      );
      return { state: String(r!.state), version: Number(r!.version), commit: r!.consumption_release_commit_id ?? null };
    }
    async function reservationRow(id: string) {
      const r = await db.get<{ release_commit_id: string | null; expires_at: unknown; visit_id: string | null }>(
        `SELECT release_commit_id, expires_at, visit_id FROM release_reservation WHERE id = ?`,
        [id],
      );
      return { commit: r!.release_commit_id ?? null, expires: String(r!.expires_at), visit: r!.visit_id ?? null };
    }
    async function visitRow(id: string) {
      const r = await db.get<{ state: string; version: number }>(`SELECT state, version FROM vehicle_visit WHERE id = ?`, [id]);
      return { state: String(r!.state), version: Number(r!.version) };
    }
    const reserveBody = (sessionId: string, visitId: string | null) => ({
      studentId: IDS.studentJordan,
      sessionId,
      visitId,
      authorizationRevision: 1,
      edgeEpoch: 1,
    });

    before(async () => {
      db =
        await openTestDb(driver);
      await insertUser(ADMIN, ['school_admin']);
      for (const id of [CREATOR, OWNER, PROPOSER, REVIEWER, RESOLVER]) await insertUser(id, ['exception_operator']);
      await insertUser(RCC_T, ['rcc_operator']);
      await insertUser(PICKUP, ['pickup_staff']);
      await insertUser(GUARDIAN, ['guardian']);
      await insertUser(INACTIVE, ['exception_operator'], IDS.schoolOak, true);
      await insertUser(PINE_STAFF, ['exception_operator'], IDS.schoolPine);
      await insertUser(PINE_OP, ['exception_operator'], IDS.schoolPine);
      await insertUser(CLASSROOM, ['classroom_staff']);
      app = await buildApp(db);
      await app.ready();
    });
    after(async () => {
      await app.close();
      await db.close();
    });

    // ================================================================ 1. disassociated visits

    async function ensureDelegateParty(visitId: string, delegationId: string, studentId = IDS.studentJordan) {
      const existing = await db.get<{ id: string }>(
        `SELECT id FROM visit_party WHERE visit_id = ? AND student_id = ?`,
        [visitId, studentId],
      );
      if (existing) {
        await db.run(
          `UPDATE visit_party SET delegation_id = ?, guardian_user_id = NULL, recorded_at = ? WHERE id = ?`,
          [delegationId, new Date().toISOString(), String(existing.id)],
        );
        return;
      }
      await db.run(
        `INSERT INTO visit_party
          (id, tenant_id, school_id, visit_id, student_id, guardian_user_id, delegation_id, recorded_at, actor_id)
         VALUES (?, ?, ?, ?, ?, NULL, ?, ?, ?)`,
        [randomUUID(), IDS.tenant, IDS.schoolOak, visitId, studentId, delegationId, new Date().toISOString(), IDS.userOakVerifier],
      );
    }

    describe('1. VISIT_DISASSOCIATED at handoff / reserve-release / commit-consumption', { concurrency: 1 }, () => {
      it('handoff of a disassociated visit → 409 VISIT_DISASSOCIATED; dismissal, visit, audit, outbox, idempotency, signals unchanged', async () => {
        const sid = await newSession();
        const v = await insertVisit(sid, 'needs_resolution', true, IDS.studentAlice) /* P2-086 R-2: carry the student so the disassociation guard is what refuses */;
        await disassociate(v);
        const dis = await insertDismissal(sid, IDS.studentAlice, 'ready_for_pickup');
        const g0 = await globalSnapshot();
        const d0 = await dismissalRow(dis);
        const v0 = await visitRow(v);
        const r = await inject('POST', `/v1/dismissals/${dis}/handoff`, PICKUP, { expectedVersion: 1, visitId: v });
        assert.equal(r.statusCode, 409, r.body);
        assert.equal(r.json().code, 'VISIT_DISASSOCIATED');
        assert.deepEqual(await dismissalRow(dis), d0);
        assert.deepEqual(await visitRow(v), v0);
        assert.deepEqual(await globalSnapshot(), g0);
      });

      it('handoff guard runs inside the write transaction (disassociation recorded between fail-fast check and write → still 409, nothing written)', async () => {
        const sid = await newSession();
        const v = await insertVisit(sid, 'needs_resolution', true, IDS.studentBob) /* P2-086 R-2: visit must carry the student */;
        const dis = await insertDismissal(sid, IDS.studentBob, 'ready_for_pickup');
        // Record the disassociation the moment the transition passes its pre-transaction checks:
        // a BEFORE UPDATE trigger cannot be used for ordering, so wrap db.transaction for this call.
        const realTx = db.transaction.bind(db);
        let injected = false;
        (db as { transaction: DbClient['transaction'] }).transaction = async (fn) => {
          if (!injected) {
            injected = true;
            await realTx(async () => {
              await db.run(
                `INSERT INTO visit_disassociation (id, tenant_id, school_id, session_id, visit_id, actor_id, prior_vehicle_id, prior_family_id, visit_version, created_at)
                 VALUES (?, ?, ?, ?, ?, ?, NULL, NULL, 1, ?)`,
                [randomUUID(), IDS.tenant, IDS.schoolOak, sid, v, RCC_T, new Date().toISOString()],
              );
            });
          }
          return realTx(fn);
        };
        try {
          const g0 = await globalSnapshot();
          const d0 = await dismissalRow(dis);
          const r = await inject('POST', `/v1/dismissals/${dis}/handoff`, PICKUP, { expectedVersion: 1, visitId: v });
          assert.equal(r.statusCode, 409, r.body);
          assert.equal(r.json().code, 'VISIT_DISASSOCIATED');
          assert.deepEqual(await dismissalRow(dis), d0);
          const g1 = await globalSnapshot();
          assert.deepEqual({ ...g1, disassociations: g0.disassociations + 1 }, { ...g0, disassociations: g0.disassociations + 1 });
        } finally {
          (db as { transaction: DbClient['transaction'] }).transaction = realTx;
        }
      });

      it('reserve-release for a disassociated visit → 409 VISIT_DISASSOCIATED; no reservation, grant unchanged', async () => {
        const sid = await newSession('ENHANCED_SECURITY');
        const v = await insertVisit(sid, 'needs_resolution');
        await disassociate(v);
        const del = await insertDelegation();
        const g0 = await globalSnapshot();
        const del0 = await delegationRow(del);
        await ensureDelegateParty(v, del);
        const r = await inject('POST', `/v1/delegations/${del}/reserve-release`, PICKUP, reserveBody(sid, v));
        assert.equal(r.statusCode, 409, r.body);
        assert.equal(r.json().code, 'VISIT_DISASSOCIATED');
        assert.deepEqual(await delegationRow(del), del0);
        assert.deepEqual(await globalSnapshot(), g0);
      });

      it('reserve OK → disassociate → commit → 409 VISIT_DISASSOCIATED; reservation lock and grant untouched; retry with same key still 409', async () => {
        const sid = await newSession('ENHANCED_SECURITY');
        const v = await insertVisit(sid, 'needs_resolution');
        const del = await insertDelegation();
        const key = randomUUID();
        await ensureDelegateParty(v, del);
        const res = await inject('POST', `/v1/delegations/${del}/reserve-release`, PICKUP, reserveBody(sid, v), { idem: key });
        assert.equal(res.statusCode, 200, res.body);
        const reservationId = res.json().reservationId as string;
        await disassociate(v);
        const g0 = await globalSnapshot();
        const del0 = await delegationRow(del);
        const r0 = await reservationRow(reservationId);
        assert.equal(r0.commit, null);
        const c = await inject('POST', `/v1/delegations/${del}/commit-consumption`, PICKUP, { reservationId }, { idem: key });
        assert.equal(c.statusCode, 409, c.body);
        assert.equal(c.json().code, 'VISIT_DISASSOCIATED');
        assert.deepEqual(await delegationRow(del), del0, 'grant not consumed, version unchanged');
        assert.equal(del0.state, 'active');
        assert.deepEqual(await reservationRow(reservationId), r0, 'reservation not released/consumed/altered');
        assert.deepEqual(await globalSnapshot(), g0, 'no audit/outbox/idempotency/signal/reservation write');
        const again = await inject('POST', `/v1/delegations/${del}/commit-consumption`, PICKUP, { reservationId }, { idem: key });
        assert.equal(again.statusCode, 409, again.body);
        assert.equal(again.json().code, 'VISIT_DISASSOCIATED');
        assert.deepEqual(await globalSnapshot(), g0);
      });

      it('commit check runs inside the commit transaction (spy: disassociation read and the consume UPDATE share one tx)', async () => {
        const sid = await newSession('ENHANCED_SECURITY');
        const v = await insertVisit(sid, 'needs_resolution');
        const del = await insertDelegation();
        const key = randomUUID();
        await ensureDelegateParty(v, del);
        const res = await inject('POST', `/v1/delegations/${del}/reserve-release`, PICKUP, reserveBody(sid, v), { idem: key });
        assert.equal(res.statusCode, 200, res.body);
        const { commitConsumption } = await import('../src/services/authorizationProtocolService.js');
        let depth = 0;
        let txs = 0;
        const log: Array<{ sql: string; tx: number }> = [];
        const spy: DbClient = {
          driver: db.driver,
          exec: (sql) => db.exec(sql),
          run: (sql, p) => (log.push({ sql, tx: depth > 0 ? txs : 0 }), db.run(sql, p)),
          get: (sql, p) => (log.push({ sql, tx: depth > 0 ? txs : 0 }), db.get(sql, p)),
          all: (sql, p) => (log.push({ sql, tx: depth > 0 ? txs : 0 }), db.all(sql, p)),
          transaction: async (fn) => {
            if (depth === 0) txs += 1;
            depth += 1;
            try {
              return await db.transaction(fn);
            } finally {
              depth -= 1;
            }
          },
          close: () => db.close(),
        };
        const actor = { actorId: PICKUP, tenantId: IDS.tenant, schoolId: IDS.schoolOak, roles: ['pickup_staff'], displayName: 'synthetic', membershipVersion: 1 };
        const out = await commitConsumption(spy, actor, del, { reservationId: res.json().reservationId }, key);
        assert.equal(out.delegationState, 'consumed');
        const check = log.filter((l) => /FROM visit_disassociation/.test(l.sql));
        const write = log.filter((l) => /UPDATE delegation/.test(l.sql));
        assert.ok(check.length === 1 && write.length === 1);
        assert.notEqual(check[0].tx, 0, 'disassociation check ran outside a transaction');
        assert.equal(check[0].tx, write[0].tx);
        assert.ok(log.indexOf(check[0]) < log.indexOf(write[0]), 'check precedes the consume write');
      });

      it('normal (non-disassociated) visit still flows: reserve → commit, and handoff → confirm-physical-handoff', async () => {
        await clearStudentReleasesToday(IDS.studentJordan); // P2-115b
        await clearStudentReleasesToday(IDS.studentCarol); // P2-115b
        const esid = await newSession('ENHANCED_SECURITY');
        const ev = await insertVisit(esid, 'queued');
        const del = await insertDelegation();
        const key = randomUUID();
        await ensureDelegateParty(ev, del);
        const res = await inject('POST', `/v1/delegations/${del}/reserve-release`, PICKUP, reserveBody(esid, ev), { idem: key });
        assert.equal(res.statusCode, 200, res.body);
        const c = await inject('POST', `/v1/delegations/${del}/commit-consumption`, PICKUP, { reservationId: res.json().reservationId }, { idem: key });
        assert.equal(c.statusCode, 200, c.body);
        assert.equal(c.json().delegationState, 'consumed');
        assert.ok(c.json().releaseCommitId);

        const sid = await newSession();
        const v = await insertVisit(sid, 'queued', true, IDS.studentCarol) /* P2-086 R-2 */;
        const dis = await insertDismissal(sid, IDS.studentCarol, 'ready_for_pickup');
        const h = await inject('POST', `/v1/dismissals/${dis}/handoff`, PICKUP, { expectedVersion: 1, visitId: v });
        assert.equal(h.statusCode, 200, h.body);
        assert.equal(h.json().state, 'release_authorized');
        const p = await inject('POST', `/v1/dismissals/${dis}/confirm-physical-handoff`, PICKUP, {
          expectedVersion: 2,
          releaseCommitId: h.json().releaseCommitId,
        });
        assert.equal(p.statusCode, 200, p.body);
        assert.equal(p.json().state, 'handed_over');
      });

      it('a queued visit with no vehicle/family and no disassociation record is not misclassified at handoff', async () => {
        const sid = await newSession();
        const v = await insertVisit(sid, 'queued', false, IDS.studentRiley) /* P2-086 R-2 */;
        const dis = await insertDismissal(sid, IDS.studentRiley, 'ready_for_pickup');
        const h = await inject('POST', `/v1/dismissals/${dis}/handoff`, PICKUP, { expectedVersion: 1, visitId: v });
        assert.equal(h.statusCode, 200, h.body);
      });

      it('scope: confirm-physical-handoff rejects a disassociated visit with 409 VISIT_DISASSOCIATED (P2-059a)', async () => {
        await clearStudentReleasesToday(IDS.studentJordan); // P2-115b
        const sid = await newSession();
        const v = await insertVisit(sid, 'needs_resolution');
        const dis = await insertDismissal(sid, IDS.studentJordan, 'ready_for_pickup');
        const r = await inject('POST', `/v1/visits/${v}/resolve`, RCC_T, { expectedVersion: 1, selectedVehicleId: IDS.vehicleOak });
        assert.equal(r.statusCode, 200, r.body);
        const h = await inject('POST', `/v1/dismissals/${dis}/handoff`, PICKUP, { expectedVersion: 1, visitId: v });
        assert.equal(h.statusCode, 200, h.body);
        await db.run(
          `INSERT INTO visit_disassociation (id, tenant_id, school_id, session_id, visit_id, actor_id, prior_vehicle_id, prior_family_id, visit_version, created_at)
           VALUES (?, ?, ?, ?, ?, ?, NULL, NULL, 2, ?)`,
          [randomUUID(), IDS.tenant, IDS.schoolOak, sid, v, RCC_T, new Date().toISOString()],
        );
        const before = await dismissalRow(dis);
        const p = await inject('POST', `/v1/dismissals/${dis}/confirm-physical-handoff`, PICKUP, {
          expectedVersion: 2,
          releaseCommitId: h.json().releaseCommitId,
        });
        assert.equal(p.statusCode, 409, p.body);
        assert.equal(p.json().code, 'VISIT_DISASSOCIATED');
        assert.deepEqual(await dismissalRow(dis), before);
      });

      it('no re-link workflow: a disassociated visit cannot be re-resolved, and stays blocked at handoff and reserve', async () => {
        const sid = await newSession('ENHANCED_SECURITY');
        const v = await insertVisit(sid, 'needs_resolution');
        await disassociate(v);
        const rb = await inject('POST', `/v1/visits/${v}/resolve`, RCC_T, { expectedVersion: 2, selectedVehicleId: IDS.vehicleOak });
        assert.equal(rb.statusCode, 409, rb.body);
        assert.equal(rb.json().code, 'INVALID_TRANSITION');
        const del = await insertDelegation();
        await ensureDelegateParty(v, del);
        const r = await inject('POST', `/v1/delegations/${del}/reserve-release`, PICKUP, reserveBody(sid, v));
        assert.equal(r.json().code, 'VISIT_DISASSOCIATED');
      });
    });

    // ================================================================ 2. owner assignment
    describe('2. POST /v1/exceptions/{id}/owner (assignExceptionOwner)', { concurrency: 1 }, () => {
      async function newCase(sid: string, opts: { type?: string; owner?: string | null } = {}) {
        const c = await inject('POST', '/v1/exceptions', CREATOR, {
          sessionId: sid,
          type: opts.type ?? 'stalled_vehicle',
          severity: 'medium',
          reason: 'Synthetic P2-048b case.',
          ...(opts.owner ? { ownerUserId: opts.owner } : {}),
        });
        assert.equal(c.statusCode, 201, c.body);
        return c.json() as { exceptionId: string; version: number; status: string };
      }
      async function caseSnapshot(id: string) {
        const c = await db.get<{ owner_user_id: string | null; version: number; state: string }>(
          `SELECT owner_user_id, version, state FROM exception_case WHERE id = ?`,
          [id],
        );
        return {
          owner: c!.owner_user_id ?? null,
          version: Number(c!.version),
          state: String(c!.state),
          audit: await count(`SELECT COUNT(*) AS c FROM audit_event WHERE entity_id = ?`, [id]),
          outbox: await count(`SELECT COUNT(*) AS c FROM outbox_event WHERE aggregate_id = ?`, [id]),
          idem: await count(`SELECT COUNT(*) AS c FROM idempotency_record WHERE target = ?`, [id]),
        };
      }
      const assign = (id: string, actor: string, body: Record<string, unknown>, opts: { idem?: string | null; school?: string } = {}) =>
        inject('POST', `/v1/exceptions/${id}/owner`, actor, body, opts);
      async function ownerEvents(id: string) {
        const rows = await db.all<Record<string, unknown>>(
          `SELECT * FROM outbox_event WHERE aggregate_id = ? AND event_type = 'exception.owner_assigned' ORDER BY aggregate_version`,
          [id],
        );
        return rows.map((r) => {
          const raw = r.payload_json ?? r.payload;
          return { version: Number(r.aggregate_version), session: r.session_id ?? null, payload: (typeof raw === 'string' ? JSON.parse(raw) : raw) as Record<string, unknown> };
        });
      }

      it('school_admin assigns a first owner, then exception_operator reassigns: version bump, audit, event; response and event match the P2-048a schemas', async () => {
        const sid = await newSession();
        const c = await newCase(sid);
        assert.equal(c.status, 'open');
        const r1 = await assign(c.exceptionId, ADMIN, { expectedVersion: 1, ownerUserId: OWNER, reason: 'Initial owner for follow-up.' });
        assert.equal(r1.statusCode, 200, r1.body);
        const b1 = r1.json();
        assert.equal(validateComponent('AssignExceptionOwnerResponse', b1), null);
        assert.equal(b1.exception.ownerUserId, OWNER);
        assert.equal(b1.exception.version, 2);
        assert.equal(b1.exception.status, 'open', 'status not changed by assignment (no behavior added)');
        assert.deepEqual(
          { ...b1.assignment, assignedAt: 'x' },
          {
            previousOwnerUserId: null,
            newOwnerUserId: OWNER,
            actorId: ADMIN,
            assignedAt: 'x',
            reason: 'Initial owner for follow-up.',
            grantsRoles: false,
            grantsReleaseAuthority: false,
            permitsSelfSecondaryApproval: false,
          },
        );
        assert.equal(b1.audit.action, 'exception_owner_assign');
        assert.equal(b1.audit.entityType, 'exception_case');
        assert.equal(b1.audit.beforeState, null);
        assert.equal(b1.audit.afterState, OWNER);

        // P2-059a: classroom_staff alone is not eligible.
        const deniedClassroom = await assign(c.exceptionId, CREATOR, {
          expectedVersion: 2,
          ownerUserId: CLASSROOM,
          reason: 'Hand to classroom staff.',
        });
        assert.equal(deniedClassroom.statusCode, 422, deniedClassroom.body);
        assert.equal(deniedClassroom.json().code, 'OWNER_NOT_ELIGIBLE');

        // Reassign to school_admin (eligible) for the rest of the flow.
        const r2 = await assign(c.exceptionId, CREATOR, {
          expectedVersion: 2,
          ownerUserId: ADMIN,
          reason: 'Hand to school admin.',
        });
        assert.equal(r2.statusCode, 200, r2.body);
        const b2 = r2.json();
        assert.equal(validateComponent('AssignExceptionOwnerResponse', b2), null);
        assert.equal(b2.assignment.previousOwnerUserId, OWNER);
        assert.equal(b2.assignment.newOwnerUserId, ADMIN);
        assert.equal(b2.assignment.actorId, CREATOR);
        assert.equal(b2.exception.version, 3);

        const audits = await db.all<{ actor_id: string; before_state: string | null; after_state: string; reason: string; state_version: number; recorded_at: unknown }>(
          `SELECT actor_id, before_state, after_state, reason, state_version, recorded_at FROM audit_event
           WHERE entity_id = ? AND action = 'exception_owner_assign' ORDER BY state_version`,
          [c.exceptionId],
        );
        assert.deepEqual(
          audits.map((a) => [a.actor_id, a.before_state ?? null, a.after_state, a.reason, Number(a.state_version)]),
          [
            [ADMIN, null, OWNER, 'Initial owner for follow-up.', 2],
            [CREATOR, OWNER, ADMIN, 'Hand to school admin.', 3],
          ],
        );
        assert.ok(audits.every((a) => a.recorded_at != null));

        const events = await ownerEvents(c.exceptionId);
        assert.equal(events.length, 2);
        for (const e of events) {
          assert.equal(validateOwnerEvent(e.payload), true, ajv.errorsText(validateOwnerEvent.errors));
          assert.equal(e.payload.sessionId, sid);
        }
        assert.equal(events[0].payload.actorRole, 'school_admin');
        assert.equal(events[1].payload.actorRole, 'exception_operator');
        assert.equal(events[1].payload.previousOwnerUserId, OWNER);
      });

      it('a case with no session emits sessionId null (never \'\') and validates', async () => {
        const id = randomUUID();
        await db.run(
          `INSERT INTO exception_case (id, tenant_id, school_id, session_id, exception_type, severity, state, reason, version, opened_at, actor_id, actor_role)
           VALUES (?, ?, ?, NULL, 'stalled_vehicle', 'low', 'open', 'Synthetic no-session case.', 1, ?, ?, 'exception_operator')`,
          [id, IDS.tenant, IDS.schoolOak, new Date().toISOString(), CREATOR],
        );
        const r = await assign(id, ADMIN, { expectedVersion: 1, ownerUserId: OWNER, reason: 'No-session owner.' });
        assert.equal(r.statusCode, 200, r.body);
        assert.equal(validateComponent('AssignExceptionOwnerResponse', r.json()), null);
        assert.equal(r.json().exception.sessionId, null);
        const [e] = await ownerEvents(id);
        assert.equal(e.payload.sessionId, null);
        assert.equal(validateOwnerEvent(e.payload), true, ajv.errorsText(validateOwnerEvent.errors));
      });

      it('rcc_operator, pickup_staff, guardian → 403 ROLE_DENIED; other-school caller → 404; nothing written', async () => {
        const sid = await newSession();
        const c = await newCase(sid);
        const before = await caseSnapshot(c.exceptionId);
        for (const actor of [RCC_T, PICKUP, GUARDIAN]) {
          const r = await assign(c.exceptionId, actor, { expectedVersion: 1, ownerUserId: OWNER, reason: 'x' });
          assert.equal(r.statusCode, 403, `${actor}: ${r.body}`);
          assert.equal(r.json().code, 'ROLE_DENIED');
        }
        const pine = await assign(c.exceptionId, PINE_OP, { expectedVersion: 1, ownerUserId: PINE_STAFF, reason: 'x' }, { school: IDS.schoolPine });
        assert.equal(pine.statusCode, 404, pine.body);
        assert.equal(pine.json().code, 'NOT_FOUND');
        const unknown = await assign(randomUUID(), ADMIN, { expectedVersion: 1, ownerUserId: OWNER, reason: 'x' });
        assert.equal(unknown.statusCode, 404, unknown.body);
        assert.equal(unknown.json().code, 'NOT_FOUND');
        assert.deepEqual(await caseSnapshot(c.exceptionId), before);
      });

      it('ineligible owners → 422 OWNER_NOT_ELIGIBLE: other-school staff, inactive membership, guardian-only, unknown user; nothing written', async () => {
        const sid = await newSession();
        const c = await newCase(sid);
        const before = await caseSnapshot(c.exceptionId);
        for (const owner of [PINE_STAFF, INACTIVE, GUARDIAN, randomUUID()]) {
          const r = await assign(c.exceptionId, ADMIN, { expectedVersion: 1, ownerUserId: owner, reason: 'x' });
          assert.equal(r.statusCode, 422, `${owner}: ${r.body}`);
          assert.equal(r.json().code, 'OWNER_NOT_ELIGIBLE');
        }
        assert.deepEqual(await caseSnapshot(c.exceptionId), before);
      });

      it('versions, reason, malformed fields: VERSION_REQUIRED, STALE_VERSION, REASON_REQUIRED, VALIDATION; nothing written', async () => {
        const sid = await newSession();
        const c = await newCase(sid);
        const before = await caseSnapshot(c.exceptionId);
        const cases: Array<[Record<string, unknown>, number, string]> = [
          [{ ownerUserId: OWNER, reason: 'x' }, 409, 'VERSION_REQUIRED'],
          [{ expectedVersion: null, ownerUserId: OWNER, reason: 'x' }, 409, 'VERSION_REQUIRED'],
          [{ expectedVersion: 7, ownerUserId: OWNER, reason: 'x' }, 409, 'STALE_VERSION'],
          [{ expectedVersion: 1, ownerUserId: OWNER }, 422, 'REASON_REQUIRED'],
          [{ expectedVersion: 1, ownerUserId: OWNER, reason: '   ' }, 422, 'REASON_REQUIRED'],
          [{ expectedVersion: 1, ownerUserId: OWNER, reason: 5 }, 422, 'REASON_REQUIRED'],
          [{ expectedVersion: 1, ownerUserId: 'not-a-uuid', reason: 'x' }, 422, 'VALIDATION'],
          [{ expectedVersion: 1, reason: 'x' }, 422, 'VALIDATION'],
          [{ expectedVersion: 1.5, ownerUserId: OWNER, reason: 'x' }, 422, 'VALIDATION'],
          [{ expectedVersion: 1, ownerUserId: OWNER, reason: 'x', grantsReleaseAuthority: true }, 422, 'VALIDATION'],
          [{ expectedVersion: 1, ownerUserId: OWNER, reason: 'x', note: 'extra' }, 422, 'VALIDATION'],
        ];
        for (const [body, status, code] of cases) {
          const r = await assign(c.exceptionId, ADMIN, body);
          assert.equal(r.statusCode, status, `${JSON.stringify(body)}: ${r.body}`);
          assert.equal(r.json().code, code, JSON.stringify(body));
        }
        assert.deepEqual(await caseSnapshot(c.exceptionId), before);
      });

      it('Idempotency-Key: required; replay returns the same response without a second write; different body → 409 IDEMPOTENCY_CONFLICT', async () => {
        const sid = await newSession();
        const c = await newCase(sid);
        const missing = await assign(c.exceptionId, ADMIN, { expectedVersion: 1, ownerUserId: OWNER, reason: 'x' }, { idem: null });
        assert.equal(missing.statusCode, 400, missing.body);
        const key = randomUUID();
        const body = { expectedVersion: 1, ownerUserId: OWNER, reason: 'Idempotent assign.' };
        const first = await assign(c.exceptionId, ADMIN, body, { idem: key });
        assert.equal(first.statusCode, 200, first.body);
        const snap = await caseSnapshot(c.exceptionId);
        const replay = await assign(c.exceptionId, ADMIN, body, { idem: key });
        assert.equal(replay.statusCode, 200, replay.body);
        assert.deepEqual(replay.json(), first.json());
        assert.deepEqual(await caseSnapshot(c.exceptionId), snap, 'replay wrote nothing');
        const conflict = await assign(c.exceptionId, ADMIN, { ...body, ownerUserId: REVIEWER }, { idem: key });
        assert.equal(conflict.statusCode, 409, conflict.body);
        assert.equal(conflict.json().code, 'IDEMPOTENCY_CONFLICT');
        assert.deepEqual(await caseSnapshot(c.exceptionId), snap);
      });

      it('a forced failure inside the assignment transaction rolls back owner, version, audit, and outbox', async () => {
        const sid = await newSession();
        const c = await newCase(sid);
        const before = await caseSnapshot(c.exceptionId);
        const name = `p2048b_${randomUUID().replace(/-/g, '').slice(0, 10)}`;
        if (db.driver === 'sqljs') {
          await db.exec(`CREATE TRIGGER ${name} BEFORE INSERT ON outbox_event WHEN NEW.event_type = 'exception.owner_assigned' BEGIN SELECT RAISE(ABORT, 'p2048b forced'); END;`);
        } else {
          await db.exec(`CREATE FUNCTION ${name}_fn() RETURNS trigger AS $$ BEGIN RAISE EXCEPTION 'p2048b forced'; RETURN NEW; END $$ LANGUAGE plpgsql;`);
          await db.exec(`CREATE TRIGGER ${name} BEFORE INSERT ON outbox_event FOR EACH ROW WHEN (NEW.event_type = 'exception.owner_assigned') EXECUTE FUNCTION ${name}_fn();`);
        }
        try {
          const r = await assign(c.exceptionId, ADMIN, { expectedVersion: 1, ownerUserId: OWNER, reason: 'x' });
          assert.equal(r.statusCode, 500, r.body);
        } finally {
          await db.exec(db.driver === 'sqljs' ? `DROP TRIGGER ${name};` : `DROP TRIGGER ${name} ON outbox_event; DROP FUNCTION ${name}_fn();`);
        }
        assert.deepEqual(await caseSnapshot(c.exceptionId), before);
      });

      it('owner/approver separation holds after reassignment: new owner cannot approve (SELF_APPROVAL_FORBIDDEN)', async () => {
        const sid = await newSession();
        const c = await newCase(sid, { type: 'custody_restriction' });
        const p = await inject('POST', `/v1/exceptions/${c.exceptionId}/resolution-proposals`, PROPOSER, {
          expectedVersion: 1,
          proposedResolution: 'disassociate_false_observation',
        });
        assert.equal(p.statusCode, 201, p.body);
        const a = await assign(c.exceptionId, ADMIN, { expectedVersion: 2, ownerUserId: REVIEWER, reason: 'Reassign to reviewer.' });
        assert.equal(a.statusCode, 200, a.body);
        assert.equal(a.json().assignment.permitsSelfSecondaryApproval, false);
        const approve = await inject('POST', `/v1/exceptions/${c.exceptionId}/secondary-approvals`, REVIEWER, {
          expectedVersion: 3,
          proposalId: p.json().proposal.proposalId,
        });
        assert.equal(approve.statusCode, 403, approve.body);
        assert.equal(approve.json().code, 'SELF_APPROVAL_FORBIDDEN');
      });

      it('an approval is invalidated by ownership change (P2-059c); resolve gets SECONDARY_APPROVAL_STALE; RESOLVER_IS_APPROVER intact', async () => {
        const sid = await newSession();
        const visitId = await insertVisit(sid, 'needs_resolution');
        const c = await newCase(sid, { type: 'custody_restriction', owner: OWNER });
        const p = await inject('POST', `/v1/exceptions/${c.exceptionId}/resolution-proposals`, PROPOSER, {
          expectedVersion: 1,
          proposedResolution: 'disassociate_false_observation',
        });
        assert.equal(p.statusCode, 201, p.body);
        const ap = await inject('POST', `/v1/exceptions/${c.exceptionId}/secondary-approvals`, REVIEWER, {
          expectedVersion: 2,
          proposalId: p.json().proposal.proposalId,
        });
        assert.equal(ap.statusCode, 201, ap.body);
        const re = await assign(c.exceptionId, ADMIN, { expectedVersion: 3, ownerUserId: REVIEWER, reason: 'Reviewer takes ownership.' });
        assert.equal(re.statusCode, 200, re.body);
        assert.equal(
          await count(`SELECT COUNT(*) AS c FROM exception_secondary_approval WHERE exception_id = ? AND valid = 1`, [c.exceptionId]),
          0,
          'P2-059c: ownership change invalidates approvals',
        );
        await db.run(
          `UPDATE exception_case SET exception_type = 'mismatched_tag_plate', visit_id = ?, secondary_reviewer_required = 1 WHERE id = ?`,
          [visitId, c.exceptionId],
        );
        const body = (v: number) => ({ expectedVersion: v, resolution: 'disassociate_false_observation', reason: 'Synthetic P2-048b.' });
        const blocked = await inject('POST', `/v1/exceptions/${c.exceptionId}/resolve`, RESOLVER, body(4));
        assert.equal(blocked.statusCode, 409, blocked.body);
        assert.equal(blocked.json().code, 'SECONDARY_APPROVAL_STALE');
        const self = await inject('POST', `/v1/exceptions/${c.exceptionId}/resolve`, REVIEWER, body(4));
        assert.equal(self.statusCode, 409, self.body);
        assert.ok(['SECONDARY_APPROVAL_STALE', 'RESOLVER_IS_APPROVER', 'SECONDARY_APPROVAL_INVALID'].includes(self.json().code));
        const back = await assign(c.exceptionId, ADMIN, { expectedVersion: 4, ownerUserId: OWNER, reason: 'Back to original owner.' });
        assert.equal(back.statusCode, 200, back.body);
        for (const resolver of [RESOLVER, REVIEWER]) {
          const still = await inject('POST', `/v1/exceptions/${c.exceptionId}/resolve`, resolver, body(5));
          assert.equal(still.statusCode, 409, still.body);
          assert.equal(still.json().code, 'SECONDARY_APPROVAL_STALE');
        }
        // A fresh independent approval is needed; RESOLVER_IS_APPROVER stays intact. Approvals only
        // accept B1 types, so re-type back to custody_restriction while approving.
        const retype = (t: string) => db.run(`UPDATE exception_case SET exception_type = ? WHERE id = ?`, [t, c.exceptionId]);
        await retype('custody_restriction');
        const ap2 = await inject('POST', `/v1/exceptions/${c.exceptionId}/secondary-approvals`, RESOLVER, {
          expectedVersion: 5,
          proposalId: p.json().proposal.proposalId,
        });
        assert.equal(ap2.statusCode, 201, ap2.body);
        await retype('mismatched_tag_plate');
        const selfResolve = await inject('POST', `/v1/exceptions/${c.exceptionId}/resolve`, RESOLVER, body(6));
        assert.equal(selfResolve.statusCode, 403, selfResolve.body);
        assert.equal(selfResolve.json().code, 'RESOLVER_IS_APPROVER');
        await retype('custody_restriction');
        const ap3 = await inject('POST', `/v1/exceptions/${c.exceptionId}/secondary-approvals`, ADMIN, {
          expectedVersion: 6,
          proposalId: p.json().proposal.proposalId,
        });
        assert.equal(ap3.statusCode, 201, ap3.body);
        await retype('mismatched_tag_plate');
        const ok = await inject('POST', `/v1/exceptions/${c.exceptionId}/resolve`, RESOLVER, body(7));
        assert.equal(ok.statusCode, 200, ok.body);
      });

      it('A2: an unowned unresolved case blocks close; assigning an owner through this route satisfies the owner check', async () => {
        const sid = await newSession();
        const c = await newCase(sid);
        const closeBody = {
          expectedVersion: 2,
          reconciliationReportId: randomUUID(),
          unresolvedCaseAcknowledgements: [
            { caseId: c.exceptionId, reasonForRemainingOpen: 'Awaiting follow-up.', nextFollowUp: 'Next school day.' },
          ],
        };
        const blocked = await inject('POST', `/v1/sessions/${sid}/close`, ADMIN, closeBody);
        assert.equal(blocked.statusCode, 409, blocked.body);
        assert.equal(blocked.json().code, 'ACKNOWLEDGEMENT_INCOMPLETE');
        assert.match(blocked.json().message, /owner/);
        const a = await assign(c.exceptionId, CREATOR, { expectedVersion: 1, ownerUserId: OWNER, reason: 'Owner before close.' });
        assert.equal(a.statusCode, 200, a.body);
        const closed = await inject('POST', `/v1/sessions/${sid}/close`, ADMIN, closeBody);
        assert.equal(closed.statusCode, 200, closed.body);
        const row = await db.get<{ state: string }>(`SELECT state FROM exception_case WHERE id = ?`, [c.exceptionId]);
        assert.notEqual(row?.state, 'resolved', 'close does not resolve the case');
      });

      it('ownership grants no roles: classroom_staff (not eligible as owner) still cannot resolve, propose, or approve', async () => {
        const sid = await newSession();
        const c = await newCase(sid, { type: 'custody_restriction' });
        const a = await assign(c.exceptionId, ADMIN, { expectedVersion: 1, ownerUserId: OWNER, reason: 'Operator owner.' });
        assert.equal(a.statusCode, 200, a.body);
        const roles = await db.get<{ roles_json: unknown }>(`SELECT roles_json FROM membership WHERE user_id = ?`, [CLASSROOM]);
        const raw = roles?.roles_json;
        const list = Array.isArray(raw) ? raw.map(String) : String(raw).replace(/[[\]{}"\s]/g, '').split(',');
        assert.deepEqual(list, ['classroom_staff'], 'membership roles unchanged by ownership');
        for (const url of ['resolve', 'resolution-proposals', 'secondary-approvals', 'owner']) {
          const r = await inject('POST', `/v1/exceptions/${c.exceptionId}/${url}`, CLASSROOM, { expectedVersion: 2 });
          assert.equal(r.statusCode, 403, `${url}: ${r.body}`);
          assert.equal(r.json().code, 'ROLE_DENIED');
        }
      });
    });
  });
}
