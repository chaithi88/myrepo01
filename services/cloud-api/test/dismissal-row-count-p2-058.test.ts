import {standardPartyFixture} from './helpers/standardPartyFixture.js';
/**
 * TASK-P2-058 — Security P2-057s findings D-1..D-4 (defect fixes, no new policy).
 *  D-1 (MEDIUM): hold/retain (and every dismissal transition via applyTransition) and batch
 *      lock/stage (+ authorize-exit, hold) check the guarded UPDATE's affected-row count. 0 rows →
 *      409 STALE_VERSION (version moved, state still allows the command) or INVALID_TRANSITION
 *      (state moved to one that refuses it), decided on an in-transaction re-read. The whole
 *      transaction rolls back: no field write, no audit, no staging, no signal command, no
 *      idempotency success. Responses come from the row actually written, never forced.
 *  D-2 (LOW): listDismissals itself enforces LIVE_SESSION_READ_ROLES (service-level).
 *  D-3 (LOW): hold/retain reject a responsibleStaffId whose app_user is deactivated (422), also
 *      re-checked inside the write transaction.
 *  D-4 (LOW): non-uuid responsibleStaffId → 422 RESPONSIBLE_STAFF_INVALID on every driver.
 * Security's P2-057s 5c/5d race repros are reproduced with the same "run a competing request just
 * before the target's transaction opens" hook, plus true parallel races. Synthetic, test-local
 * identities only; the Oak seed and userOakRcc are untouched. RG-016 open, SEC-004 open.
 */
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { openCloudDb, type DbClient } from '../src/db/client.js';
import {seedSyntheticFixture, SEED_SCHOOL_DATE} from '../src/db/seed.js';
import { IDS } from '../src/db/ids.js';
import { buildApp } from '../src/app.js';
import type { ActorContext } from '../src/auth/actor.js';
import { listDismissals } from '../src/services/dismissalService.js';
import { authHeaders } from './helpers/authHeaders.js';

/** Days after the seeded school-local date. UTC date-only math so DST cannot skip or duplicate a day. */
function schoolDateOffset(days: number): string {
  const [y, m, d] = SEED_SCHOOL_DATE.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

const U = (n: string) => `33333333-3333-4333-8333-3333335058${n}`;
const ADMIN = U('01'); // school_admin
const PICKUP = U('02'); // pickup_staff (hold/retain/handoff actor)
const PICKUP2 = U('03'); // pickup_staff (competing hold/retain actor)
const RCC = U('04'); // rcc_operator (batch ops, competing hold)
const RCC2 = U('05'); // rcc_operator (competing batch ops)
const STAFF = U('06'); // classroom_staff (responsible staff)
const DEACT_STAFF = U('07'); // classroom_staff, app_user deactivated, membership active
const LATE_DEACT = U('08'); // classroom_staff, deactivated mid-request
const GUARDIAN = U('09'); // guardian only
const DEVICE = U('0a'); // device_adapter only

type Inject = Awaited<ReturnType<FastifyInstance['inject']>>;

for (const driver of ['sqljs', 'pglite'] as const) {
  describe(`P2-058 dismissal/batch row-count + responsible staff (${driver})`, { concurrency: 1 }, () => {
    let db: DbClient;
    let app: FastifyInstance;
    let dateSeq = 0;

    const inject = (method: 'GET' | 'POST', url: string, actorId: string, body?: unknown, idem: string | null = randomUUID()) =>
      app.inject({ method, url, headers: authHeaders(actorId, IDS.schoolOak, idem ?? undefined), payload: body as object | undefined });
    const code = (r: Inject) => {
      try {
        return `${r.statusCode}/${r.json().code ?? 'ok'}`;
      } catch {
        return `${r.statusCode}/non-json`;
      }
    };

    async function insertUser(id: string, roles: string[]) {
      await db.run(`INSERT INTO app_user (id, display_name, email) VALUES (?, ?, ?)`, [id, `P2-058 ${roles.join('+')}`, `${id.slice(-8)}@synthetic.invalid`]);
      await db.run(`INSERT INTO membership (id, tenant_id, school_id, user_id, roles_json, version) VALUES (?, ?, ?, ?, ?, 1)`, [
        randomUUID(), IDS.tenant, IDS.schoolOak, id, JSON.stringify(roles),
      ]);
    }
    const count = async (sql: string, params: string[] = []) => Number((await db.get<{ c: number }>(sql, params))?.c ?? 0);
    const globals = async () =>
      JSON.stringify({
        audit: await count(`SELECT COUNT(*) AS c FROM audit_event`),
        outbox: await count(`SELECT COUNT(*) AS c FROM outbox_event`),
        idem: await count(`SELECT COUNT(*) AS c FROM idempotency_record`),
        signals: await count(`SELECT COUNT(*) AS c FROM signal_command`),
      });
    async function newSession(): Promise<string> {
      dateSeq += 1;
      const create = await inject('POST', '/v1/sessions', ADMIN, { schoolId: IDS.schoolOak, schoolDate: schoolDateOffset(dateSeq), mode: 'STANDARD', policyRevision: 1 });
      assert.equal(create.statusCode, 201, create.body);
      const sid = create.json().sessionId as string;
      const start = await inject('POST', `/v1/sessions/${sid}/start`, ADMIN, { expectedVersion: 1 });
      assert.equal(start.statusCode, 200, start.body);
      return sid;
    }
    async function insertDismissal(sid: string, studentId: string, state: string, visitId: string | null = null): Promise<string> {
      const id = randomUUID();
      await db.run(`DELETE FROM student_dismissal WHERE session_id = ? AND student_id = ?`, [sid, studentId]);
      await db.run(
        `INSERT INTO student_dismissal (id, tenant_id, school_id, session_id, student_id, visit_id, state, version) VALUES (?, ?, ?, ?, ?, ?, ?, 1)`,
        [id, IDS.tenant, IDS.schoolOak, sid, studentId, visitId, state],
      );
      return id;
    }
    async function insertVisit(sid: string, state: string, studentIds: string[] = []): Promise<string> {
      const id = randomUUID();
      await db.run(
        `INSERT INTO vehicle_visit (id, tenant_id, school_id, session_id, lane_id, vehicle_id, family_id, state, version) VALUES (?, ?, ?, ?, 'lane-1', ?, ?, ?, 1)`,
        [id, IDS.tenant, IDS.schoolOak, sid, IDS.vehicleOak, IDS.familyOak, state],
      );
      // P2-086 (R-2): handoff of a visit-less dismissal now requires the visit to carry the student.
      for (const st of studentIds) await db.run(`INSERT INTO visit_student (visit_id, student_id) VALUES (?, ?)`, [id, st]);
      for(const student of studentIds)await standardPartyFixture(db,id,student);
      return id;
    }
    async function insertBatch(sid: string, state: string, version: number, visitIds: string[]): Promise<string> {
      const id = randomUUID();
      await db.run(`INSERT INTO batch (id, tenant_id, school_id, session_id, lane_id, state, version) VALUES (?, ?, ?, ?, 'lane-1', ?, ?)`, [
        id, IDS.tenant, IDS.schoolOak, sid, state, version,
      ]);
      for (const [i, v] of visitIds.entries()) await db.run(`INSERT INTO batch_visit (batch_id, visit_id, ordinal) VALUES (?, ?, ?)`, [id, v, i + 1]);
      return id;
    }
    const dismissalRow = async (id: string) =>
      (await db.get<Record<string, unknown>>(
        `SELECT state, version, visit_id, release_commit_id, hold_disposition, hold_reason, held_responsible_staff_id, retain_safe_disposition, retain_responsible_staff_id
         FROM student_dismissal WHERE id = ?`,
        [id],
      ))!;
    const batchRow = async (id: string) => (await db.get<{ state: string; version: number }>(`SELECT state, version FROM batch WHERE id = ?`, [id]))!;
    const audits = async (entityId: string) =>
      (await db.all<{ action: string; state_version: number; reason: string | null }>(
        `SELECT action, state_version, reason FROM audit_event WHERE entity_id = ? ORDER BY state_version, recorded_at, id`,
        [entityId],
      )).map((a) => ({ action: String(a.action), sv: Number(a.state_version), reason: a.reason == null ? null : String(a.reason) }));
    const idemFor = (key: string) => count(`SELECT COUNT(*) AS c FROM idempotency_record WHERE key = ?`, [key]);

    const hold = (d: string, body: Record<string, unknown>, actor = PICKUP, key = randomUUID()) =>
      inject('POST', `/v1/dismissals/${d}/hold`, actor, { expectedVersion: 1, ...body }, key);
    const retain = (d: string, body: Record<string, unknown>, actor = PICKUP, key = randomUUID()) =>
      inject('POST', `/v1/dismissals/${d}/retain`, actor, {
        expectedVersion: 1, reason: 'Synthetic retain', responsibleStaffId: STAFF, safeDisposition: 'office', ...body,
      }, key);

    /**
     * Security's P2-057s hook: run `during` once, just before the transaction opened by the service
     * function whose name matches fnRe (i.e. after its pre-checks), then let that transaction run.
     */
    async function inTxRace<T>(fnRe: RegExp, during: () => Promise<unknown>, run: () => Promise<T>) {
      const target = db as unknown as { transaction: DbClient['transaction'] };
      const orig = db.transaction.bind(db);
      let fired = false;
      let mid: unknown = null;
      target.transaction = (async (fn: () => Promise<unknown>) => {
        if (!fired && fnRe.test(new Error().stack ?? '')) {
          fired = true;
          target.transaction = orig;
          mid = await during();
        }
        return orig(fn);
      }) as DbClient['transaction'];
      try {
        const r = await run();
        return { fired, mid: mid as Inject, r };
      } finally {
        target.transaction = orig;
      }
    }

    before(async () => {
      db = driver === 'sqljs'
        ? await openCloudDb({ driver: 'sqljs', filePath: null, seed: seedSyntheticFixture })
        : await openCloudDb({ driver: 'pglite', pgliteMemory: true, seed: seedSyntheticFixture });
      await insertUser(ADMIN, ['school_admin']);
      await insertUser(PICKUP, ['pickup_staff']);
      await insertUser(PICKUP2, ['pickup_staff']);
      await insertUser(RCC, ['rcc_operator']);
      await insertUser(RCC2, ['rcc_operator']);
      await insertUser(STAFF, ['classroom_staff']);
      await insertUser(DEACT_STAFF, ['classroom_staff']);
      await insertUser(LATE_DEACT, ['classroom_staff']);
      await insertUser(GUARDIAN, ['guardian']);
      await insertUser(DEVICE, ['device_adapter']);
      await db.run(`UPDATE app_user SET deactivated_at = ? WHERE id = ?`, [new Date().toISOString(), DEACT_STAFF]);
      app = await buildApp(db);
      await app.ready();
    });
    after(async () => {
      await app.close();
      await db.close();
    });

    // ------------------------------------------------------------------ D-1 hold/retain
    describe('D-1 hold/retain guarded update', { concurrency: 1 }, () => {
      it('5d repro: handoff commits between hold pre-check and its tx → hold 409, state stays release_authorized, nothing written', async () => {
        const sid = await newSession();
        const v = await insertVisit(sid, 'queued', [IDS.studentAlice]);
        const d = await insertDismissal(sid, IDS.studentAlice, 'ready_for_pickup');
        const key = randomUUID();
        const x = await inTxRace(
          /holdDismissal/,
          () => inject('POST', `/v1/dismissals/${d}/handoff`, PICKUP2, { expectedVersion: 1, visitId: v }),
          () => hold(d, { reason: 'HOLD-FOR-SAFETY', responsibleStaffId: STAFF }, RCC, key),
        );
        assert.ok(x.fired, 'race hook fired');
        assert.equal(code(x.mid), '200/ok', x.mid.body);
        assert.equal(code(x.r), '409/STALE_VERSION', x.r.body);
        assert.notEqual(x.r.json().disposition, 'held');
        const row = await dismissalRow(d);
        assert.equal(row.state, 'release_authorized');
        assert.equal(Number(row.version), 2);
        assert.equal(row.hold_disposition, null);
        assert.equal(row.hold_reason, null);
        assert.equal(row.held_responsible_staff_id, null);
        assert.deepEqual((await audits(d)).filter((a) => a.action === 'hold_dismissal'), [], 'no hold audit');
        assert.equal(await idemFor(key), 0, 'no idempotency success record for the rejected hold');
      });

      it('5d reverse: hold commits between handoff pre-check and its tx → handoff 409, no release commit/visit written', async () => {
        const sid = await newSession();
        const v = await insertVisit(sid, 'queued', [IDS.studentAlice]);
        const d = await insertDismissal(sid, IDS.studentAlice, 'ready_for_pickup');
        const key = randomUUID();
        const x = await inTxRace(
          /authorizeRelease/,
          () => hold(d, { reason: 'MID-HOLD' }, RCC),
          () => inject('POST', `/v1/dismissals/${d}/handoff`, PICKUP2, { expectedVersion: 1, visitId: v }, key),
        );
        assert.ok(x.fired);
        assert.equal(code(x.mid), '200/ok', x.mid.body);
        assert.equal(code(x.r), '409/INVALID_TRANSITION', x.r.body);
        const row = await dismissalRow(d);
        assert.equal(row.state, 'held');
        assert.equal(Number(row.version), 2);
        assert.equal(row.release_commit_id, null, 'no release commit id on a held row');
        assert.equal(row.visit_id, null);
        assert.equal(await idemFor(key), 0);
      });

      for (const [label, outer, mid, expected] of [
        ['5c hold vs hold', (d: string) => hold(d, { reason: 'OUTER-STALE', responsibleStaffId: STAFF }), (d: string) => hold(d, { reason: 'MID-WINNER' }, RCC), '409/INVALID_TRANSITION'],
        ['5c retain vs hold', (d: string) => retain(d, { reason: 'OUTER-STALE' }), (d: string) => hold(d, { reason: 'MID-WINNER' }, RCC), '409/STALE_VERSION'],
        ['5c hold vs retain', (d: string) => hold(d, { reason: 'OUTER-STALE' }), (d: string) => retain(d, { reason: 'MID-WINNER' }, RCC), '409/INVALID_TRANSITION'],
        ['retain vs retain', (d: string) => retain(d, { reason: 'OUTER-STALE' }), (d: string) => retain(d, { reason: 'MID-WINNER' }, RCC), '409/INVALID_TRANSITION'],
      ] as const) {
        it(`${label}: winner kept, loser ${expected}, one audit, no duplicate state_version, no overwrite`, async () => {
          const sid = await newSession();
          const d = await insertDismissal(sid, IDS.studentAlice, 'ready_for_pickup');
          const x = await inTxRace(/holdDismissal|retainDismissal/, () => mid(d), () => outer(d));
          assert.ok(x.fired);
          assert.equal(code(x.mid), '200/ok', x.mid.body);
          assert.equal(code(x.r), expected, x.r.body);
          const row = await dismissalRow(d);
          assert.equal(Number(row.version), 2);
          assert.equal(row.hold_reason, 'MID-WINNER', 'loser did not overwrite the reason');
          assert.equal(row.hold_disposition, row.state === 'held' ? 'held' : 'retained', 'disposition matches state');
          const a = await audits(d);
          assert.equal(a.length, 1, JSON.stringify(a));
          assert.equal(a[0].sv, 2);
          assert.ok(String(a[0].reason).startsWith('MID-WINNER'));
        });
      }

      it('parallel holds/retains on one row: exactly one 200, others 409, one audit', async () => {
        for (let round = 0; round < 6; round++) {
          const sid = await newSession();
          const d = await insertDismissal(sid, IDS.studentAlice, 'ready_for_pickup');
          const res = await Promise.all([
            hold(d, { reason: `P-H1-${round}` }, PICKUP),
            hold(d, { reason: `P-H2-${round}`, responsibleStaffId: STAFF }, RCC),
            retain(d, { reason: `P-R1-${round}` }, PICKUP2),
            retain(d, { reason: `P-R2-${round}` }, RCC2),
          ]);
          const ok = res.filter((r) => r.statusCode === 200);
          assert.equal(ok.length, 1, res.map(code).join(','));
          for (const r of res.filter((x) => x.statusCode !== 200)) {
            assert.ok(['409/STALE_VERSION', '409/INVALID_TRANSITION', '409/VERSION_CONFLICT'].includes(code(r)), code(r));
          }
          const row = await dismissalRow(d);
          const winner = ok[0].json();
          assert.equal(winner.state, row.state);
          assert.equal(winner.reason, row.hold_reason);
          assert.equal(winner.disposition, row.state === 'held' ? 'held' : 'retained');
          const a = await audits(d);
          assert.equal(a.length, 1, JSON.stringify(a));
          assert.equal(new Set(a.map((x) => x.sv)).size, a.length, 'no duplicate state_version');
        }
      });

      it('success response is the row as written (matches the list)', async () => {
        const sid = await newSession();
        const d = await insertDismissal(sid, IDS.studentAlice, 'ready_for_pickup');
        const h = await hold(d, { reason: 'Synthetic hold', responsibleStaffId: STAFF });
        assert.equal(h.statusCode, 200, h.body);
        const listed = (await inject('GET', `/v1/dismissals?sessionId=${sid}`, ADMIN, undefined, null)).json().dismissals.find((x: { dismissalId: string }) => x.dismissalId === d);
        assert.deepEqual(h.json(), listed);
        assert.equal(h.json().disposition, 'held');
        assert.equal(h.json().responsibleStaffId, STAFF);
        const r = await inject('POST', `/v1/dismissals/${d}/retain`, PICKUP, { expectedVersion: 2, reason: 'Synthetic retain', responsibleStaffId: STAFF, safeDisposition: 'office' });
        assert.equal(r.statusCode, 200, r.body);
        const listed2 = (await inject('GET', `/v1/dismissals?sessionId=${sid}`, ADMIN, undefined, null)).json().dismissals.find((x: { dismissalId: string }) => x.dismissalId === d);
        assert.deepEqual(r.json(), listed2);
        assert.equal(r.json().disposition, 'retained');
        assert.equal(r.json().safeDisposition, 'office');
      });
    });

    // ------------------------------------------------------------------ D-1 batches
    describe('D-1 batch lock/stage/exit guarded update', { concurrency: 1 }, () => {
      it('lock: competing lock commits first → 409 INVALID_TRANSITION, one version bump, no idempotency success', async () => {
        const sid = await newSession();
        const b = await insertBatch(sid, 'forming', 1, [await insertVisit(sid, 'assigned_to_batch')]);
        const key = randomUUID();
        const x = await inTxRace(
          /lockBatch/,
          () => inject('POST', `/v1/batches/${b}/lock`, RCC2, { expectedVersion: 1, physicalOrderConfirmed: true }),
          () => inject('POST', `/v1/batches/${b}/lock`, RCC, { expectedVersion: 1, physicalOrderConfirmed: true }, key),
        );
        assert.ok(x.fired);
        assert.equal(code(x.mid), '200/ok', x.mid.body);
        assert.equal(code(x.r), '409/INVALID_TRANSITION', x.r.body);
        assert.deepEqual({ ...(await batchRow(b)), version: Number((await batchRow(b)).version) }, { state: 'locked', version: 2 });
        assert.equal(await idemFor(key), 0);
      });

      it('lock: version moved, same state → 409 STALE_VERSION, state unchanged', async () => {
        const sid = await newSession();
        const b = await insertBatch(sid, 'forming', 1, [await insertVisit(sid, 'assigned_to_batch')]);
        const x = await inTxRace(
          /lockBatch/,
          () => db.run(`UPDATE batch SET version = version + 1 WHERE id = ?`, [b]),
          () => inject('POST', `/v1/batches/${b}/lock`, RCC, { expectedVersion: 1, physicalOrderConfirmed: true }),
        );
        assert.ok(x.fired);
        assert.equal(code(x.r), '409/STALE_VERSION', x.r.body);
        const row = await batchRow(b);
        assert.equal(row.state, 'forming');
        assert.equal(Number(row.version), 2);
      });

      it('stage: competing stage commits first → 409, student staged once, no signal command', async () => {
        const sid = await newSession();
        const v = await insertVisit(sid, 'assigned_to_batch');
        const b = await insertBatch(sid, 'locked', 2, [v]);
        const d = await insertDismissal(sid, IDS.studentAlice, 'expected', v);
        const g0 = JSON.parse(await globals());
        const key = randomUUID();
        const x = await inTxRace(
          /stageBatch/,
          () => inject('POST', `/v1/batches/${b}/stage`, RCC2, { expectedVersion: 2, studentIds: [IDS.studentAlice] }),
          () => inject('POST', `/v1/batches/${b}/stage`, RCC, { expectedVersion: 2, studentIds: [IDS.studentAlice] }, key),
        );
        assert.ok(x.fired);
        assert.equal(code(x.mid), '200/ok', x.mid.body);
        assert.equal(code(x.r), '409/INVALID_TRANSITION', x.r.body);
        const row = await batchRow(b);
        assert.equal(row.state, 'staging');
        assert.equal(Number(row.version), 3);
        const dr = await dismissalRow(d);
        assert.equal(dr.state, 'staging_requested');
        assert.equal(Number(dr.version), 2, 'student staged exactly once');
        const g1 = JSON.parse(await globals());
        assert.equal(g1.signals, g0.signals, 'no signal command');
        assert.equal(await idemFor(key), 0);
      });

      it('stage: version moved → 409 STALE_VERSION, no student staged (rollback)', async () => {
        const sid = await newSession();
        const v = await insertVisit(sid, 'assigned_to_batch');
        const b = await insertBatch(sid, 'locked', 2, [v]);
        const d = await insertDismissal(sid, IDS.studentAlice, 'expected', v);
        const x = await inTxRace(
          /stageBatch/,
          () => db.run(`UPDATE batch SET version = version + 1 WHERE id = ?`, [b]),
          () => inject('POST', `/v1/batches/${b}/stage`, RCC, { expectedVersion: 2, studentIds: [IDS.studentAlice] }),
        );
        assert.ok(x.fired);
        assert.equal(code(x.r), '409/STALE_VERSION', x.r.body);
        assert.equal((await batchRow(b)).state, 'locked');
        const dr = await dismissalRow(d);
        assert.equal(dr.state, 'expected');
        assert.equal(Number(dr.version), 1);
      });

      it('authorize-exit: control succeeds with one signal command; version moved in window → 409, no signal command, visit unchanged', async () => {
        const sid = await newSession();
        const v0 = await insertVisit(sid, 'assigned_to_batch');
        const b0 = await insertBatch(sid, 'staging', 3, [v0]);
        const ctl = await inject('POST', `/v1/batches/${b0}/authorize-exit`, RCC, { expectedVersion: 3, staffMovementConfirmation: true });
        assert.equal(ctl.statusCode, 200, ctl.body);
        assert.equal(await count(`SELECT COUNT(*) AS c FROM signal_command WHERE batch_id = ?`, [b0]), 1);

        const v = await insertVisit(sid, 'assigned_to_batch');
        const b = await insertBatch(sid, 'staging', 3, [v]);
        const signals0 = await count(`SELECT COUNT(*) AS c FROM signal_command`);
        const x = await inTxRace(
          /authorizeBatchExit/,
          () => db.run(`UPDATE batch SET version = version + 1 WHERE id = ?`, [b]),
          () => inject('POST', `/v1/batches/${b}/authorize-exit`, RCC, { expectedVersion: 3, staffMovementConfirmation: true }),
        );
        assert.ok(x.fired);
        assert.equal(code(x.r), '409/STALE_VERSION', x.r.body);
        assert.equal(await count(`SELECT COUNT(*) AS c FROM signal_command`), signals0, 'no signal command');
        assert.equal(await count(`SELECT COUNT(*) AS c FROM signal_command WHERE batch_id = ?`, [b]), 0);
        const vr = await db.get<{ state: string; version: number }>(`SELECT state, version FROM vehicle_visit WHERE id = ?`, [v]);
        assert.equal(vr?.state, 'assigned_to_batch', 'visit transitions rolled back');
        assert.equal((await batchRow(b)).state, 'staging');
      });

      it('parallel locks: exactly one 200', async () => {
        for (let round = 0; round < 6; round++) {
          const sid = await newSession();
          const b = await insertBatch(sid, 'forming', 1, [await insertVisit(sid, 'assigned_to_batch')]);
          const res = await Promise.all([RCC, RCC2, RCC, RCC2].map((a) => inject('POST', `/v1/batches/${b}/lock`, a, { expectedVersion: 1, physicalOrderConfirmed: true })));
          assert.equal(res.filter((r) => r.statusCode === 200).length, 1, res.map(code).join(','));
          assert.equal(Number((await batchRow(b)).version), 2);
        }
      });
    });

    // ------------------------------------------------------------------ D-2
    describe('D-2 listDismissals service-level role gate', { concurrency: 1 }, () => {
      const actorOf = (actorId: string, roles: string[]): ActorContext => ({
        actorId, tenantId: IDS.tenant, schoolId: IDS.schoolOak, roles, displayName: 'P2-058', membershipVersion: 1,
      });
      it('guardian / device_adapter / no-role actor called directly → 403 ROLE_DENIED; staff ok; snapshot still works', async () => {
        const sid = await newSession();
        const d = await insertDismissal(sid, IDS.studentAlice, 'ready_for_pickup');
        assert.equal((await hold(d, { reason: 'SENTINEL-58', responsibleStaffId: STAFF })).statusCode, 200);
        for (const [id, roles] of [[GUARDIAN, ['guardian']], [DEVICE, ['device_adapter']], [GUARDIAN, []]] as const) {
          await assert.rejects(listDismissals(db, actorOf(id, [...roles]), sid), (e: { statusCode?: number; code?: string }) => e.statusCode === 403 && e.code === 'ROLE_DENIED');
        }
        const rows = await listDismissals(db, actorOf(PICKUP, ['pickup_staff']), sid);
        assert.ok(rows.some((r) => r.dismissalId === d));
        const snap = await inject('GET', `/v1/sessions/${sid}/snapshot`, PICKUP, undefined, null);
        assert.equal(snap.statusCode, 200, snap.body);
        assert.ok(snap.body.includes('SENTINEL-58'));
        const g = await inject('GET', `/v1/dismissals?sessionId=${sid}`, GUARDIAN, undefined, null);
        assert.equal(code(g), '403/ROLE_DENIED');
      });
    });

    // ------------------------------------------------------------------ D-3 / D-4
    describe('D-3/D-4 responsible staff', { concurrency: 1 }, () => {
      it('deactivated app_user (membership active) → 422 on hold and retain, nothing written', async () => {
        const sid = await newSession();
        const d = await insertDismissal(sid, IDS.studentAlice, 'ready_for_pickup');
        const before = [await globals(), JSON.stringify(await dismissalRow(d))];
        const h = await hold(d, { reason: 'x', responsibleStaffId: DEACT_STAFF });
        const r = await retain(d, { responsibleStaffId: DEACT_STAFF });
        assert.equal(code(h), '422/RESPONSIBLE_STAFF_INVALID', h.body);
        assert.equal(code(r), '422/RESPONSIBLE_STAFF_INVALID', r.body);
        assert.deepEqual([await globals(), JSON.stringify(await dismissalRow(d))], before);
      });

      it('responsible staff deactivated between pre-check and tx → 422, nothing written (in-tx re-check)', async () => {
        for (const which of ['hold', 'retain'] as const) {
          const sid = await newSession();
          const d = await insertDismissal(sid, IDS.studentAlice, 'ready_for_pickup');
          const before = [JSON.stringify(await dismissalRow(d)), (await audits(d)).length];
          const x = await inTxRace(
            /holdDismissal|retainDismissal/,
            () => db.run(`UPDATE app_user SET deactivated_at = ? WHERE id = ?`, [new Date().toISOString(), LATE_DEACT]),
            () => (which === 'hold' ? hold(d, { reason: 'x', responsibleStaffId: LATE_DEACT }) : retain(d, { responsibleStaffId: LATE_DEACT })),
          );
          await db.run(`UPDATE app_user SET deactivated_at = NULL WHERE id = ?`, [LATE_DEACT]);
          assert.ok(x.fired);
          assert.equal(code(x.r), '422/RESPONSIBLE_STAFF_INVALID', `${which}: ${x.r.body}`);
          assert.deepEqual([JSON.stringify(await dismissalRow(d)), (await audits(d)).length], before);
        }
      });

      it('non-uuid responsibleStaffId → 422 RESPONSIBLE_STAFF_INVALID (not 500) on hold and retain, nothing written', async () => {
        const sid = await newSession();
        const d = await insertDismissal(sid, IDS.studentAlice, 'ready_for_pickup');
        const before = [await globals(), JSON.stringify(await dismissalRow(d))];
        for (const bad of ['not-a-uuid', '12345', `${STAFF}x`, 'zzzzzzzz-zzzz-zzzz-zzzz-zzzzzzzzzzzz', "'; DROP TABLE x;--"]) {
          const h = await hold(d, { reason: 'x', responsibleStaffId: bad });
          const r = await retain(d, { responsibleStaffId: bad });
          assert.equal(code(h), '422/RESPONSIBLE_STAFF_INVALID', `hold ${bad}: ${h.body}`);
          assert.equal(code(r), '422/RESPONSIBLE_STAFF_INVALID', `retain ${bad}: ${r.body}`);
        }
        assert.deepEqual([await globals(), JSON.stringify(await dismissalRow(d))], before);
        // active staff still accepted
        assert.equal((await hold(d, { reason: 'ok', responsibleStaffId: STAFF })).statusCode, 200);
      });
    });
  });
}
