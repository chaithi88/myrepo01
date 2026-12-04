/**
 * P2-131b + P2-131c: mark-absent, dismiss-other-method, visit exit,
 * batch begin-clearing, batch close; start-time expected-row provisioning;
 * Q1/Q2/Q3 fail-closed defaults. Three drivers when RG_TEST_TCP_PG=1.
 *
 * Synthetic identities only. No NF-28 / hold-retain policy changes.
 */
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import type { DbClient } from '../src/db/client.js';
import { SEED_SCHOOL_DATE } from '../src/db/seed.js';
import { IDS } from '../src/db/ids.js';
import { buildApp } from '../src/app.js';
import { authHeaders } from './helpers/authHeaders.js';
import { TEST_DRIVERS, openTestDb } from './helpers/testDrivers.js';
import { outboxPayloads, tableColumns } from './helpers/dbNeutral.js';
import { standardPartyFixture } from './helpers/standardPartyFixture.js';
import { contractErrors } from './helpers/contractSchema.js';
import { RAW_AUDIT_EMITTER_ALLOWED_KEYS } from '../src/util/rawAudit.js';

function schoolDateOffset(days: number): string {
  const [y, m, d] = SEED_SCHOOL_DATE.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

const EFFECT_FALSE = {
  releasesStudent: false,
  clearsHolds: false,
  resolvesCases: false,
  grantsGuardianAuthority: false,
  writesSignalState: false,
};

const PINE_TEACHER = '33333333-3333-4333-8333-333333331311';
const ROOM102_STUDENT = '44444444-4444-4444-8444-444444441311';
const RECON_ID = '0f0f0f0f-0000-4000-8000-000000001311';

type Inject = Awaited<ReturnType<FastifyInstance['inject']>>;

for (const driver of TEST_DRIVERS) {
  describe(`P2-131b/c dispositions, visit exit, batch close (${driver})`, { concurrency: 1 }, () => {
    let db: DbClient;
    let app: FastifyInstance;
    let dateSeq = 40;

    const nextDate = () => schoolDateOffset(dateSeq++);
    const post = (url: string, actor: string, body?: unknown, idem = randomUUID(), schoolId = IDS.schoolOak) =>
      app.inject({
        method: 'POST',
        url,
        headers: authHeaders(actor, schoolId, idem),
        payload: body as object | undefined,
      });
    const get = (url: string, actor: string, schoolId = IDS.schoolOak) =>
      app.inject({ method: 'GET', url, headers: authHeaders(actor, schoolId) });
    const code = (r: Inject) => {
      try {
        return `${r.statusCode}/${r.json().code ?? 'ok'}`;
      } catch {
        return `${r.statusCode}/non-json`;
      }
    };
    const count = async (sql: string, params: unknown[] = []) =>
      Number((await db.get<{ c: number }>(sql, params as never))?.c ?? 0);

    async function newSession(schoolDate = nextDate(), mode: 'STANDARD' | 'ENHANCED' = 'STANDARD') {
      const create = await post('/v1/sessions', IDS.userOakAdmin, {
        schoolId: IDS.schoolOak,
        schoolDate,
        mode,
        policyRevision: 1,
      });
      assert.equal(create.statusCode, 201, create.body);
      const sessionId = create.json().sessionId as string;
      const start = await post(`/v1/sessions/${sessionId}/start`, IDS.userOakAdmin, { expectedVersion: 1 });
      assert.equal(start.statusCode, 200, start.body);
      return { sessionId, version: 2, schoolDate, start };
    }

    async function rowsFor(sessionId: string) {
      return db.all<{ id: string; student_id: string; state: string; version: number; visit_id: string | null; other_method: string | null }>(
        `SELECT id, student_id, state, version, visit_id, other_method FROM student_dismissal WHERE session_id = ? ORDER BY student_id`,
        [sessionId],
      );
    }

    async function rowFor(sessionId: string, studentId: string) {
      const row = (await rowsFor(sessionId)).find((r) => r.student_id === studentId);
      assert.ok(row, `missing dismissal for ${studentId}`);
      return row!;
    }

    async function putPlan(studentId: string, planDate: string, method: 'car' | 'bus' | 'walker') {
      const existing = await db.get<{ id: string }>(
        `SELECT id FROM pickup_plan WHERE school_id = ? AND student_id = ? AND plan_date = ?`,
        [IDS.schoolOak, studentId, planDate],
      );
      if (existing) {
        await db.run(`UPDATE pickup_plan SET method = ? WHERE id = ?`, [method, existing.id]);
        return;
      }
      await db.run(
        `INSERT INTO pickup_plan (id, tenant_id, school_id, student_id, plan_date, method, version) VALUES (?, ?, ?, ?, ?, ?, 1)`,
        [randomUUID(), IDS.tenant, IDS.schoolOak, studentId, planDate, method],
      );
    }

    async function markAbsent(dismissalId: string, expectedVersion: number, idem?: string, actor = IDS.userOakTeacher) {
      return post(`/v1/dismissals/${dismissalId}/mark-absent`, actor, { expectedVersion }, idem);
    }
    async function dismissMethod(
      dismissalId: string,
      expectedVersion: number,
      method: 'bus' | 'walker',
      idem?: string,
      actor = IDS.userOakTeacher,
    ) {
      return post(`/v1/dismissals/${dismissalId}/dismiss-other-method`, actor, { expectedVersion, method }, idem);
    }

    async function auditActions(action: string) {
      return db.all<{ action: string; after_state: unknown; reason: string | null }>(
        `SELECT action, after_state, reason FROM audit_event WHERE action = ?`,
        [action],
      );
    }
    function parseState(raw: unknown): Record<string, unknown> {
      if (typeof raw === 'string') return JSON.parse(raw) as Record<string, unknown>;
      return (raw ?? {}) as Record<string, unknown>;
    }

    before(async () => {
      db = await openTestDb(driver);
      await db.run(`INSERT INTO app_user (id, display_name, email) VALUES (?, ?, ?)`, [
        PINE_TEACHER,
        'Pine Classroom Staff',
        'pine-teacher-131@synthetic.invalid',
      ]);
      await db.run(
        `INSERT INTO membership (id, tenant_id, school_id, user_id, roles_json, version) VALUES (?, ?, ?, ?, ?, 1)`,
        [randomUUID(), IDS.tenant, IDS.schoolPine, PINE_TEACHER, JSON.stringify(['classroom_staff'])],
      );
      // Carol is the only Pine student; assign the Pine teacher to her classroom if set.
      const carol = await db.get<{ classroom_id: string | null }>(`SELECT classroom_id FROM student WHERE id = ?`, [
        IDS.studentCarol,
      ]);
      if (carol?.classroom_id) {
        await db.run(
          `INSERT INTO staff_classroom_assignment (id, tenant_id, school_id, user_id, classroom_id) VALUES (?, ?, ?, ?, ?)`,
          [randomUUID(), IDS.tenant, IDS.schoolPine, PINE_TEACHER, carol.classroom_id],
        );
      }
      app = await buildApp(db);
      await app.ready();
    });

    after(async () => {
      await app.close();
      await db.close();
    });

    it('0020 adds nullable other_method used only for dismissed_other_method', async () => {
      const cols = await tableColumns(db, 'student_dismissal');
      assert.ok(cols.includes('other_method'), cols.join(','));
      const { sessionId } = await newSession();
      const alice = await rowFor(sessionId, IDS.studentAlice);
      assert.equal(alice.other_method, null);
      assert.equal(alice.state, 'expected');
      await assert.rejects(
        db.run(`UPDATE student_dismissal SET other_method = 'bus' WHERE id = ?`, [alice.id]),
        /other_method|CHECK|constraint|23514/i,
      );
      await assert.rejects(
        db.run(`UPDATE student_dismissal SET state = 'dismissed_other_method', other_method = 'van' WHERE id = ?`, [
          alice.id,
        ]),
        /other_method|CHECK|constraint|23514/i,
      );
    });

    it('GET /v1/parent/today matches ParentTodayChild; seed plans cover bus, walker, car, and no plan', async () => {
      const plans = await db.all<{ student_id: string; method: string }>(
        `SELECT student_id, method FROM pickup_plan WHERE school_id = ? AND plan_date = ?`,
        [IDS.schoolOak, SEED_SCHOOL_DATE],
      );
      const byStudent = Object.fromEntries(plans.map((p) => [p.student_id, p.method]));
      assert.equal(byStudent[IDS.studentAlice], undefined, 'Alice has no plan (METHOD_MISMATCH / no-plan refusals)');
      assert.equal(byStudent[IDS.studentBob], 'bus');
      assert.equal(byStudent[IDS.studentJordan], 'car');
      assert.equal(byStudent[IDS.studentRiley], 'walker');

      const today = await get(`/v1/parent/today?schoolDate=${SEED_SCHOOL_DATE}`, IDS.userOakGuardianAvery);
      assert.equal(today.statusCode, 200, today.body);
      const children = today.json().children as Array<Record<string, unknown>>;
      assert.ok(children.length >= 1, today.body);
      for (const child of children) {
        assert.equal('accessGranted' in child, false, JSON.stringify(child));
        assert.equal(contractErrors('ParentTodayChild', child), null, JSON.stringify(child));
      }
      const jordan = children.find((c) => c.studentId === IDS.studentJordan);
      const riley = children.find((c) => c.studentId === IDS.studentRiley);
      assert.equal(jordan?.pickupMethod, 'car');
      assert.equal(jordan?.relationshipStatus, 'active');
      assert.equal(riley?.pickupMethod, 'walker');

      const pending = await get(`/v1/parent/today?schoolDate=${SEED_SCHOOL_DATE}`, IDS.userOakGuardianCasey);
      assert.equal(pending.statusCode, 200, pending.body);
      for (const child of pending.json().children as Array<Record<string, unknown>>) {
        assert.equal('accessGranted' in child, false, JSON.stringify(child));
        assert.equal(contractErrors('ParentTodayChild', child), null, JSON.stringify(child));
      }
      const caseyRiley = (pending.json().children as Array<Record<string, unknown>>).find(
        (c) => c.studentId === IDS.studentRiley,
      );
      assert.equal(caseyRiley?.relationshipStatus, 'pending-school-approval');

      // Existing Avery Quinn visibility is unchanged: still Jordan/Riley only.
      const averyIds = children.map((c) => c.studentId);
      assert.ok(!averyIds.includes(IDS.studentAlice));
      assert.ok(!averyIds.includes(IDS.studentBob));

      const synth = await get(`/v1/parent/today?schoolDate=${SEED_SCHOOL_DATE}`, IDS.userOakGuardianAverySynth);
      assert.equal(synth.statusCode, 200, synth.body);
      const synthChildren = synth.json().children as Array<Record<string, unknown>>;
      for (const child of synthChildren) {
        assert.equal('accessGranted' in child, false, JSON.stringify(child));
        assert.equal(contractErrors('ParentTodayChild', child), null, JSON.stringify(child));
      }
      const synthIds = synthChildren.map((c) => c.studentId);
      assert.ok(synthIds.includes(IDS.studentAlice));
      assert.ok(synthIds.includes(IDS.studentBob));
      assert.ok(!synthIds.includes(IDS.studentJordan));
      assert.ok(!synthIds.includes(IDS.studentRiley));
      assert.ok(!synthIds.includes(IDS.studentCarol));
      const alice = synthChildren.find((c) => c.studentId === IDS.studentAlice);
      const bob = synthChildren.find((c) => c.studentId === IDS.studentBob);
      assert.equal(alice?.relationshipStatus, 'active');
      assert.equal(alice?.pickupMethod ?? null, null);
      assert.equal(bob?.relationshipStatus, 'active');
      assert.equal(bob?.pickupMethod, 'bus');
    });

    it('plan-change request after a final disposition never reverts or clears holds', async () => {
      const snap = async (sessionId: string, studentId: string) =>
        (await db.get<Record<string, unknown>>(
          `SELECT state, version, other_method, visit_id, held_responsible_staff_id, hold_disposition, hold_reason,
                  retain_safe_disposition, retain_responsible_staff_id, release_commit_id
           FROM student_dismissal WHERE session_id = ? AND student_id = ?`,
          [sessionId, studentId],
        ))!;

      const schoolDate = nextDate();
      const { sessionId } = await newSession(schoolDate);
      await putPlan(IDS.studentBob, schoolDate, 'bus');
      await putPlan(IDS.studentAlice, schoolDate, 'walker');
      assert.equal((await dismissMethod((await rowFor(sessionId, IDS.studentBob)).id, 1, 'bus')).statusCode, 200);
      assert.equal((await markAbsent((await rowFor(sessionId, IDS.studentAlice)).id, 1)).statusCode, 200);
      const bobBefore = await snap(sessionId, IDS.studentBob);
      const aliceBefore = await snap(sessionId, IDS.studentAlice);
      assert.equal(String(bobBefore.state), 'dismissed_other_method');
      assert.equal(String(bobBefore.other_method), 'bus');
      assert.equal(String(aliceBefore.state), 'absent');

      // Car/walker within cutoff auto-applies today; that must still leave the final row alone.
      const applied = await post(`/v1/pickup-plans/${IDS.studentBob}/change-requests`, IDS.userOakGuardianAverySynth, {
        schoolDate,
        toMethod: 'walker',
        reason: 'synthetic auto-apply after final bus disposition',
        forceCutoffClass: 'within-cutoff',
      });
      assert.equal(applied.statusCode, 201, applied.body);
      assert.equal(applied.json().changeRequest.disposition, 'applied');
      assert.equal(applied.json().plan?.method, 'walker');
      assert.deepEqual(await snap(sessionId, IDS.studentBob), bobBefore);
      assert.equal((await snap(sessionId, IDS.studentBob)).held_responsible_staff_id ?? null, null);
      assert.equal((await snap(sessionId, IDS.studentBob)).release_commit_id ?? null, null);

      // Bus, or cutoff-passed, stays pending_school_review until school decide.
      const pending = await post(`/v1/pickup-plans/${IDS.studentBob}/change-requests`, IDS.userOakGuardianAverySynth, {
        schoolDate,
        toMethod: 'car',
        reason: 'synthetic pending after final bus disposition',
        forceCutoffClass: 'cutoff-passed-school-review',
      });
      assert.equal(pending.statusCode, 201, pending.body);
      assert.equal(pending.json().changeRequest.disposition, 'pending_school_review');
      assert.deepEqual(await snap(sessionId, IDS.studentBob), bobBefore);
      const approve = await post(
        `/v1/pickup-plan-change-requests/${pending.json().changeRequest.changeRequestId}/decide`,
        IDS.userOakAdmin,
        { decision: 'approve', expectedVersion: 1 },
      );
      assert.equal(approve.statusCode, 200, approve.body);
      assert.equal(approve.json().changeRequest.disposition, 'approved');
      const planAfter = await get(
        `/v1/pickup-plans/${IDS.studentBob}?schoolDate=${schoolDate}`,
        IDS.userOakGuardianAverySynth,
      );
      assert.equal(planAfter.statusCode, 200, planAfter.body);
      assert.equal(planAfter.json().plan?.method, 'car');
      assert.deepEqual(await snap(sessionId, IDS.studentBob), bobBefore);

      const reqAlice = await post(`/v1/pickup-plans/${IDS.studentAlice}/change-requests`, IDS.userOakGuardianAverySynth, {
        schoolDate,
        toMethod: 'car',
        reason: 'synthetic deny after absent',
        forceCutoffClass: 'cutoff-passed-school-review',
      });
      assert.equal(reqAlice.statusCode, 201, reqAlice.body);
      assert.equal(reqAlice.json().changeRequest.disposition, 'pending_school_review');
      assert.deepEqual(await snap(sessionId, IDS.studentAlice), aliceBefore);
      const reject = await post(
        `/v1/pickup-plan-change-requests/${reqAlice.json().changeRequest.changeRequestId}/decide`,
        IDS.userOakAdmin,
        { decision: 'reject', reason: 'synthetic deny after absent', expectedVersion: 1 },
      );
      assert.equal(reject.statusCode, 200, reject.body);
      assert.equal(reject.json().changeRequest.disposition, 'rejected');
      assert.deepEqual(await snap(sessionId, IDS.studentAlice), aliceBefore);
      const alicePlan = await get(
        `/v1/pickup-plans/${IDS.studentAlice}?schoolDate=${schoolDate}`,
        IDS.userOakGuardianAverySynth,
      );
      assert.equal(alicePlan.json().plan?.method, 'walker');
    });

    it('session start provisions expected rows once; reopen and draft do not', async () => {
      const schoolDate = nextDate();
      const create = await post('/v1/sessions', IDS.userOakAdmin, {
        schoolId: IDS.schoolOak,
        schoolDate,
        mode: 'STANDARD',
        policyRevision: 1,
      });
      assert.equal(create.statusCode, 201, create.body);
      const sessionId = create.json().sessionId as string;
      assert.equal(await count(`SELECT COUNT(*) AS c FROM student_dismissal WHERE session_id = ?`, [sessionId]), 0);
      const start = await post(`/v1/sessions/${sessionId}/start`, IDS.userOakAdmin, { expectedVersion: 1 });
      assert.equal(start.statusCode, 200, start.body);
      const after = parseState(
        (await db.get<{ after_state: unknown }>(
          `SELECT after_state FROM audit_event WHERE action = 'session.started' AND entity_id = ?`,
          [sessionId],
        ))?.after_state,
      );
      assert.equal(after.rosterRowsProvisioned, 4);
      const rows = await rowsFor(sessionId);
      assert.equal(rows.length, 4);
      for (const r of rows) {
        assert.equal(r.state, 'expected');
        assert.equal(r.version, 1);
        assert.equal(r.visit_id, null);
        assert.equal(r.other_method, null);
      }
      const startAgain = await post(`/v1/sessions/${sessionId}/start`, IDS.userOakAdmin, { expectedVersion: 2 });
      assert.notEqual(startAgain.statusCode, 200, startAgain.body);
      // Terminalize so we can close and reopen; reopen must not add rows or revert.
      await putPlan(IDS.studentBob, schoolDate, 'bus');
      await putPlan(IDS.studentRiley, schoolDate, 'walker');
      const alice = await rowFor(sessionId, IDS.studentAlice);
      const bob = await rowFor(sessionId, IDS.studentBob);
      const jordan = await rowFor(sessionId, IDS.studentJordan);
      const riley = await rowFor(sessionId, IDS.studentRiley);
      assert.equal((await markAbsent(alice.id, 1)).statusCode, 200);
      assert.equal((await dismissMethod(bob.id, 1, 'bus')).statusCode, 200);
      assert.equal((await markAbsent(jordan.id, 1)).statusCode, 200);
      assert.equal((await dismissMethod(riley.id, 1, 'walker')).statusCode, 200);
      const close = await post(`/v1/sessions/${sessionId}/close`, IDS.userOakAdmin, {
        expectedVersion: 2,
        reconciliationReportId: RECON_ID,
        unresolvedCaseAcknowledgements: [],
      });
      assert.equal(close.statusCode, 200, close.body);
      const reopen = await post(`/v1/sessions/${sessionId}/reopen`, IDS.userOakAdmin, {
        expectedVersion: 3,
        reason: 'Reconciliation found a late correction',
      });
      assert.equal(reopen.statusCode, 200, reopen.body);
      const afterReopen = await rowsFor(sessionId);
      assert.equal(afterReopen.length, 4);
      assert.equal(afterReopen.find((r) => r.student_id === IDS.studentAlice)?.state, 'absent');
      assert.equal(afterReopen.find((r) => r.student_id === IDS.studentBob)?.state, 'dismissed_other_method');
      assert.equal(afterReopen.find((r) => r.student_id === IDS.studentBob)?.other_method, 'bus');
      // Q2: no correction route; dispositions stay final after reopen.
      const correct = await post(`/v1/dismissals/${alice.id}/correct-disposition`, IDS.userOakTeacher, {
        expectedVersion: 2,
      });
      assert.equal(correct.statusCode, 404, correct.body);
      const again = await markAbsent(alice.id, 2);
      assert.equal(again.statusCode, 409, again.body);
      assert.equal(again.json().code, 'INVALID_TRANSITION');
    });

    it('Q1 role isolation, school isolation, classroom scope, held refusal, vehicle 422, method mismatch', async () => {
      const { sessionId, schoolDate } = await newSession();
      const alice = await rowFor(sessionId, IDS.studentAlice);
      const bob = await rowFor(sessionId, IDS.studentBob);
      // Q1 approved: school_admin may record (required reasonCode). Missing reason is 422, not 403.
      const adminMissing = await markAbsent(alice.id, 1, randomUUID(), IDS.userOakAdmin);
      assert.equal(code(adminMissing), '422/VALIDATION', adminMissing.body);
      for (const actor of [IDS.userOakRcc, IDS.userOakGuardianAvery, IDS.userOakVerifier]) {
        const r = await markAbsent(alice.id, 1, randomUUID(), actor);
        assert.equal(code(r), '403/ROLE_DENIED', `${actor} ${r.body}`);
        const d = await dismissMethod(alice.id, 1, 'bus', randomUUID(), actor);
        assert.equal(code(d), '403/ROLE_DENIED', `${actor} ${d.body}`);
      }
      const pine = await markAbsent(alice.id, 1, randomUUID(), PINE_TEACHER);
      assert.ok(
        ['404/DISMISSAL_NOT_FOUND', '403/ROLE_DENIED', '403/CROSS_SCHOOL_DENIED'].includes(code(pine)),
        pine.body,
      );
      const pineHeader = await app.inject({
        method: 'POST',
        url: `/v1/dismissals/${alice.id}/mark-absent`,
        headers: authHeaders(PINE_TEACHER, IDS.schoolPine, randomUUID()),
        payload: { expectedVersion: 1 },
      });
      assert.equal(pineHeader.statusCode, 404, pineHeader.body);

      const noKey = await app.inject({
        method: 'POST',
        url: `/v1/dismissals/${alice.id}/mark-absent`,
        headers: authHeaders(IDS.userOakTeacher, IDS.schoolOak),
        payload: { expectedVersion: 1 },
      });
      assert.equal(code(noKey), '400/IDEMPOTENCY_KEY_MISSING', noKey.body);

      const vehicle = await post(`/v1/dismissals/${alice.id}/dismiss-other-method`, IDS.userOakTeacher, {
        expectedVersion: 1,
        method: 'bus',
        vehicleId: IDS.vehicleOak,
      });
      assert.equal(code(vehicle), '422/VALIDATION', vehicle.body);
      assert.match(String(vehicle.json().message ?? vehicle.body), /vehicle fields present/i);

      const noPlan = await dismissMethod(alice.id, 1, 'bus');
      assert.equal(code(noPlan), '409/METHOD_MISMATCH', noPlan.body);
      assert.equal(noPlan.json().message, 'Method does not match the live pickup plan for this date');
      // refusal stores no idempotency success
      assert.equal(
        await count(`SELECT COUNT(*) AS c FROM idempotency_record WHERE target = ? AND route LIKE '%dismiss-other-method'`, [
          alice.id,
        ]),
        0,
      );

      await putPlan(IDS.studentAlice, schoolDate, 'walker');
      const wrong = await dismissMethod(alice.id, 1, 'bus');
      assert.equal(code(wrong), '409/METHOD_MISMATCH', wrong.body);

      const held = await post(`/v1/dismissals/${bob.id}/hold`, IDS.userOakRcc, {
        expectedVersion: 1,
        reason: 'synthetic hold',
        responsibleStaffId: IDS.userOakTeacher,
      });
      assert.equal(held.statusCode, 200, held.body);
      const fromHeld = await markAbsent(bob.id, 2);
      assert.equal(code(fromHeld), '409/INVALID_TRANSITION', fromHeld.body);
      assert.match(String(fromHeld.json().message ?? ''), /retain is the only exit from held/i);
      const fromHeldBus = await (async () => {
        await putPlan(IDS.studentBob, schoolDate, 'bus');
        return dismissMethod(bob.id, 2, 'bus');
      })();
      assert.equal(code(fromHeldBus), '409/INVALID_TRANSITION', fromHeldBus.body);
      const bobNow = await rowFor(sessionId, IDS.studentBob);
      assert.equal(bobNow.state, 'held');
      assert.equal(bobNow.other_method, null);
    });

    it('mark-absent and bus/walker succeed from expected and staging_requested; audit/outbox flags stay false', async () => {
      const { sessionId, schoolDate } = await newSession();
      await putPlan(IDS.studentBob, schoolDate, 'bus');
      await putPlan(IDS.studentRiley, schoolDate, 'walker');
      const alice = await rowFor(sessionId, IDS.studentAlice);
      const bob = await rowFor(sessionId, IDS.studentBob);
      const riley = await rowFor(sessionId, IDS.studentRiley);
      const jordan = await rowFor(sessionId, IDS.studentJordan);

      const absent = await markAbsent(alice.id, 1, 'abs-1');
      assert.equal(absent.statusCode, 200, absent.body);
      assert.equal(absent.json().state, 'absent');
      assert.equal(absent.json().version, 2);
      assert.equal(absent.json().otherMethod, null);
      assert.equal(absent.json().releaseCommitId ?? null, null);
      const replay = await markAbsent(alice.id, 1, 'abs-1');
      assert.equal(replay.statusCode, 200, replay.body);
      assert.equal(replay.json().state, 'absent');
      assert.equal(replay.json().version, 2);
      const reuse = await post(
        `/v1/dismissals/${alice.id}/mark-absent`,
        IDS.userOakTeacher,
        { expectedVersion: 2 },
        'abs-1',
      );
      assert.equal(code(reuse), '409/IDEMPOTENCY_KEY_REUSE', reuse.body);
      const stale = await markAbsent(alice.id, 1, randomUUID());
      assert.equal(code(stale), '409/VERSION_CONFLICT', stale.body);

      const bus = await dismissMethod(bob.id, 1, 'bus', 'bus-1');
      assert.equal(bus.statusCode, 200, bus.body);
      assert.equal(bus.json().state, 'dismissed_other_method');
      assert.equal(bus.json().otherMethod, 'bus');
      assert.equal(bus.json().visitId, null);
      const busReplay = await dismissMethod(bob.id, 1, 'bus', 'bus-1');
      assert.equal(busReplay.statusCode, 200, busReplay.body);
      assert.equal(busReplay.json().otherMethod, 'bus');

      // staging_requested → walker
      const visitRes = await post('/v1/visits', IDS.userOakRcc, {
        sessionId,
        laneId: 'lane-1',
        vehicleId: IDS.vehicleOak,
        studentIds: [IDS.studentJordan],
        queueImmediately: true,
      });
      assert.equal(visitRes.statusCode, 201, visitRes.body);
      const batchRes = await post('/v1/batches', IDS.userOakRcc, {
        sessionId,
        laneId: 'lane-1',
        visitIds: [visitRes.json().visitId],
      });
      assert.equal(batchRes.statusCode, 201, batchRes.body);
      assert.equal(
        (await post(`/v1/batches/${batchRes.json().batchId}/lock`, IDS.userOakRcc, {
          expectedVersion: 1,
          physicalOrderConfirmed: true,
        })).statusCode,
        200,
      );
      const stage = await post(`/v1/batches/${batchRes.json().batchId}/stage`, IDS.userOakRcc, {
        expectedVersion: 2,
        studentIds: [IDS.studentJordan],
      });
      assert.equal(stage.statusCode, 200, stage.body);
      const j = await rowFor(sessionId, IDS.studentJordan);
      assert.equal(j.state, 'staging_requested');
      // bound visit → METHOD_MISMATCH for bus/walker
      await putPlan(IDS.studentJordan, schoolDate, 'bus');
      const bound = await dismissMethod(j.id, j.version, 'bus');
      assert.equal(code(bound), '409/METHOD_MISMATCH', bound.body);
      const fromStaging = await markAbsent(j.id, j.version);
      assert.equal(fromStaging.statusCode, 200, fromStaging.body);
      assert.equal(fromStaging.json().state, 'absent');

      const walker = await dismissMethod(riley.id, 1, 'walker');
      assert.equal(walker.statusCode, 200, walker.body);
      assert.equal(walker.json().otherMethod, 'walker');

      for (const action of [
        'dismissal.marked_absent',
        'dismissal.dismissed_other_method',
      ]) {
        const payloads = await outboxPayloads(db, action);
        assert.ok(payloads.length >= 1, action);
        const last = payloads[payloads.length - 1];
        for (const [k, v] of Object.entries(EFFECT_FALSE)) {
          assert.equal(last[k], v, `${action}.${k}`);
        }
        assert.equal(last.actorRole, 'classroom_staff');
      }
      const today = await get(`/v1/parent/today?schoolDate=${schoolDate}`, IDS.userOakGuardianAvery);
      assert.equal(today.statusCode, 200, today.body);
      const children = today.json().children as Array<{ studentId: string; otherMethod: string | null; dismissalState: string | null }>;
      const rileyChild = children.find((c) => c.studentId === IDS.studentRiley);
      assert.equal(rileyChild?.dismissalState, 'dismissed_other_method');
      assert.equal(rileyChild?.otherMethod, 'walker');

      // no release, no hold clear, car pickup blocked
      assert.equal(
        await count(
          `SELECT COUNT(*) AS c FROM student_dismissal WHERE session_id = ? AND release_commit_id IS NOT NULL`,
          [sessionId],
        ),
        0,
      );
      const blocked = await post('/v1/visits', IDS.userOakRcc, {
        sessionId,
        laneId: 'lane-1',
        vehicleId: IDS.vehicleOak,
        studentIds: [IDS.studentAlice],
        queueImmediately: true,
      });
      assert.equal(code(blocked), '409/STUDENT_UNAVAILABLE', blocked.body);
    });

    it('car visit binds the start-time row; already-final is STUDENT_UNAVAILABLE', async () => {
      const { sessionId, schoolDate } = await newSession();
      const alice = await rowFor(sessionId, IDS.studentAlice);
      const bob = await rowFor(sessionId, IDS.studentBob);
      await putPlan(IDS.studentBob, schoolDate, 'bus');
      assert.equal((await dismissMethod(bob.id, 1, 'bus')).statusCode, 200);
      const visit = await post('/v1/visits', IDS.userOakRcc, {
        sessionId,
        laneId: 'lane-1',
        vehicleId: IDS.vehicleOak,
        studentIds: [IDS.studentAlice],
        queueImmediately: true,
      });
      assert.equal(visit.statusCode, 201, visit.body);
      const bound = await rowFor(sessionId, IDS.studentAlice);
      assert.equal(bound.id, alice.id);
      assert.equal(bound.state, 'expected');
      assert.equal(bound.version, 2);
      assert.equal(bound.visit_id, visit.json().visitId);
      const taken = await post('/v1/visits', IDS.userOakRcc, {
        sessionId,
        laneId: 'lane-1',
        vehicleId: IDS.vehicleOak,
        studentIds: [IDS.studentBob],
        queueImmediately: true,
      });
      assert.equal(code(taken), '409/STUDENT_UNAVAILABLE', taken.body);
    });

    async function carToExitAuthorized(sessionId: string, studentId: string) {
      const visitRes = await post('/v1/visits', IDS.userOakRcc, {
        sessionId,
        laneId: 'lane-1',
        vehicleId: IDS.vehicleOak,
        studentIds: [studentId],
        queueImmediately: true,
      });
      assert.equal(visitRes.statusCode, 201, visitRes.body);
      const visitId = visitRes.json().visitId as string;
      const batchRes = await post('/v1/batches', IDS.userOakRcc, {
        sessionId,
        laneId: 'lane-1',
        visitIds: [visitId],
      });
      assert.equal(batchRes.statusCode, 201, batchRes.body);
      const batchId = batchRes.json().batchId as string;
      assert.equal(
        (await post(`/v1/batches/${batchId}/lock`, IDS.userOakRcc, { expectedVersion: 1, physicalOrderConfirmed: true }))
          .statusCode,
        200,
      );
      const stage = await post(`/v1/batches/${batchId}/stage`, IDS.userOakRcc, {
        expectedVersion: 2,
        studentIds: [studentId],
      });
      assert.equal(stage.statusCode, 200, stage.body);
      const dismissalId = stage.json().dismissals[0].dismissalId as string;
      const dVers = Number(stage.json().dismissals[0].version);
      const ack = await post(`/v1/dismissals/${dismissalId}/acknowledge-staging`, IDS.userOakTeacher, {
        expectedVersion: dVers,
      });
      assert.equal(ack.statusCode, 200, ack.body);
      const ready = await post(`/v1/dismissals/${dismissalId}/ready`, IDS.userOakTeacher, {
        expectedVersion: dVers + 1,
      });
      assert.equal(ready.statusCode, 200, ready.body);
      await standardPartyFixture(db, visitId, studentId);
      const handoff = await post(`/v1/dismissals/${dismissalId}/handoff`, IDS.userOakRcc, {
        expectedVersion: dVers + 2,
        visitId,
      });
      assert.equal(handoff.statusCode, 200, handoff.body);
      const physical = await post(`/v1/dismissals/${dismissalId}/confirm-physical-handoff`, IDS.userOakRcc, {
        expectedVersion: dVers + 3,
        releaseCommitId: handoff.json().releaseCommitId,
      });
      assert.equal(physical.statusCode, 200, physical.body);
      const auth = await post(`/v1/batches/${batchId}/authorize-exit`, IDS.userOakRcc, {
        expectedVersion: 3,
        staffMovementConfirmation: true,
      });
      assert.equal(auth.statusCode, 200, auth.body);
      assert.equal(auth.json().batch.state, 'exit_authorized');
      const batchVersion = Number(auth.json().batch.version);
      return { visitId, batchId, dismissalId, batchVersion, visitVersion: Number(visitRes.json().version) };
    }

    it('visit exit, begin-clearing, batch close; no signal writes; refusals', async () => {
      const { sessionId, schoolDate } = await newSession();
      await putPlan(IDS.studentAlice, schoolDate, 'bus');
      await putPlan(IDS.studentBob, schoolDate, 'walker');
      await putPlan(IDS.studentRiley, schoolDate, 'bus');
      const alice = await rowFor(sessionId, IDS.studentAlice);
      const bob = await rowFor(sessionId, IDS.studentBob);
      const riley = await rowFor(sessionId, IDS.studentRiley);
      assert.equal((await dismissMethod(alice.id, 1, 'bus')).statusCode, 200);
      assert.equal((await dismissMethod(bob.id, 1, 'walker')).statusCode, 200);
      assert.equal((await dismissMethod(riley.id, 1, 'bus')).statusCode, 200);

      const signalsBefore = await count(`SELECT COUNT(*) AS c FROM signal_command`);
      const car = await carToExitAuthorized(sessionId, IDS.studentJordan);
      const visitAfterAuth = await db.get<{ state: string; version: number }>(
        `SELECT state, version FROM vehicle_visit WHERE id = ?`,
        [car.visitId],
      );
      assert.equal(visitAfterAuth?.state, 'pickup_resolved');

      const teacherExit = await post(`/v1/visits/${car.visitId}/exit`, IDS.userOakTeacher, {
        expectedVersion: Number(visitAfterAuth?.version),
        physicalExitConfirmed: true,
      });
      assert.equal(code(teacherExit), '403/ROLE_DENIED', teacherExit.body);

      const noConfirm = await post(`/v1/visits/${car.visitId}/exit`, IDS.userOakRcc, {
        expectedVersion: Number(visitAfterAuth?.version),
      });
      assert.equal(code(noConfirm), '422/VALIDATION', noConfirm.body);
      const falseConfirm = await post(`/v1/visits/${car.visitId}/exit`, IDS.userOakRcc, {
        expectedVersion: Number(visitAfterAuth?.version),
        physicalExitConfirmed: false,
      });
      assert.equal(code(falseConfirm), '400/EXIT_NOT_CONFIRMED', falseConfirm.body);

      const closeEarly = await post(`/v1/batches/${car.batchId}/close`, IDS.userOakRcc, {
        expectedVersion: car.batchVersion,
        physicalExitConfirmed: true,
      });
      assert.equal(closeEarly.statusCode, 409, closeEarly.body);
      assert.ok(
        ['INVALID_TRANSITION', 'RECONCILIATION_INCOMPLETE'].includes(String(closeEarly.json().code)),
        closeEarly.body,
      );

      const exit = await post(`/v1/visits/${car.visitId}/exit`, IDS.userOakRcc, {
        expectedVersion: Number(visitAfterAuth?.version),
        physicalExitConfirmed: true,
      }, 'exit-1');
      assert.equal(exit.statusCode, 200, exit.body);
      assert.equal(exit.json().state, 'exited');
      const exitReplay = await post(`/v1/visits/${car.visitId}/exit`, IDS.userOakRcc, {
        expectedVersion: Number(visitAfterAuth?.version),
        physicalExitConfirmed: true,
      }, 'exit-1');
      assert.equal(exitReplay.statusCode, 200, exitReplay.body);
      const double = await post(`/v1/visits/${car.visitId}/exit`, IDS.userOakRcc, {
        expectedVersion: Number(exit.json().version),
        physicalExitConfirmed: true,
      });
      assert.equal(double.statusCode, 409, double.body);
      assert.ok(['INVALID_TRANSITION', 'VERSION_CONFLICT'].includes(String(double.json().code)), double.body);

      const jordanState = await rowFor(sessionId, IDS.studentJordan);
      assert.equal(jordanState.state, 'handed_over');

      const clearing = await post(`/v1/batches/${car.batchId}/begin-clearing`, IDS.userOakRcc, {
        expectedVersion: car.batchVersion,
      }, 'clr-1');
      assert.equal(clearing.statusCode, 200, clearing.body);
      assert.equal(clearing.json().state, 'clearing');
      const clrReplay = await post(`/v1/batches/${car.batchId}/begin-clearing`, IDS.userOakRcc, {
        expectedVersion: car.batchVersion,
      }, 'clr-1');
      assert.equal(clrReplay.statusCode, 200, clrReplay.body);

      const closeFalse = await post(`/v1/batches/${car.batchId}/close`, IDS.userOakRcc, {
        expectedVersion: Number(clearing.json().version),
        physicalExitConfirmed: false,
      });
      assert.equal(code(closeFalse), '400/EXIT_NOT_CONFIRMED', closeFalse.body);

      const closed = await post(`/v1/batches/${car.batchId}/close`, IDS.userOakRcc, {
        expectedVersion: Number(clearing.json().version),
        physicalExitConfirmed: true,
      }, 'bclose-1');
      assert.equal(closed.statusCode, 200, closed.body);
      assert.equal(closed.json().state, 'closed');

      const signalsAfter = await count(`SELECT COUNT(*) AS c FROM signal_command`);
      // authorize-exit writes one signal; exit/clearing/close must add none.
      const authSignals = await count(
        `SELECT COUNT(*) AS c FROM signal_command WHERE batch_id = ?`,
        [car.batchId],
      );
      assert.equal(authSignals, 1);
      assert.equal(signalsAfter, signalsBefore + 1);

      for (const action of ['visit.exited', 'batch.clearing_started', 'batch.closed']) {
        const payloads = await outboxPayloads(db, action);
        assert.ok(payloads.length >= 1, action);
        const last = payloads[payloads.length - 1];
        for (const [k, v] of Object.entries(EFFECT_FALSE)) assert.equal(last[k], v, `${action}.${k}`);
        assert.equal(last.actorRole, 'rcc_operator');
        assert.equal(last.writesSignalState, false);
      }
      assert.equal(
        (await rowFor(sessionId, IDS.studentJordan)).state,
        'handed_over',
        'batch/visit routes must not change student state',
      );
    });

    it('full session lifecycle through APIs only: start, mix of car/absent/bus/walker, batch close, session close', async () => {
      const { sessionId, schoolDate } = await newSession();
      await putPlan(IDS.studentBob, schoolDate, 'bus');
      await putPlan(IDS.studentRiley, schoolDate, 'walker');
      const alice = await rowFor(sessionId, IDS.studentAlice);
      const bob = await rowFor(sessionId, IDS.studentBob);
      const riley = await rowFor(sessionId, IDS.studentRiley);
      assert.equal((await markAbsent(alice.id, 1)).json().state, 'absent');
      assert.equal((await dismissMethod(bob.id, 1, 'bus')).json().otherMethod, 'bus');
      assert.equal((await dismissMethod(riley.id, 1, 'walker')).json().otherMethod, 'walker');

      const car = await carToExitAuthorized(sessionId, IDS.studentJordan);
      const visit = await db.get<{ version: number }>(`SELECT version FROM vehicle_visit WHERE id = ?`, [car.visitId]);
      const exited = await post(`/v1/visits/${car.visitId}/exit`, IDS.userOakRcc, {
        expectedVersion: Number(visit?.version),
        physicalExitConfirmed: true,
      });
      assert.equal(exited.statusCode, 200, exited.body);
      const clearing = await post(`/v1/batches/${car.batchId}/begin-clearing`, IDS.userOakRcc, {
        expectedVersion: car.batchVersion,
      });
      assert.equal(clearing.statusCode, 200, clearing.body);
      const closed = await post(`/v1/batches/${car.batchId}/close`, IDS.userOakRcc, {
        expectedVersion: Number(clearing.json().version),
        physicalExitConfirmed: true,
      });
      assert.equal(closed.statusCode, 200, closed.body);

      const sess = await db.get<{ version: number }>(`SELECT version FROM dismissal_session WHERE id = ?`, [sessionId]);
      const close = await post(`/v1/sessions/${sessionId}/close`, IDS.userOakAdmin, {
        expectedVersion: Number(sess?.version),
        reconciliationReportId: RECON_ID,
        unresolvedCaseAcknowledgements: [],
      });
      assert.equal(close.statusCode, 200, close.body);
      assert.equal(close.json().session.status, 'closed');
      const late = await markAbsent(alice.id, 2);
      assert.equal(code(late), '409/SESSION_CLOSED', late.body);
    });

    it('131c: BATCH_UNRESOLVED, unexited visit, R-RAW-2 pins, session close still admin-only', async () => {
      const requiredPins: Record<string, string[]> = {
        'session.started.after_state': ['status', 'version', 'schoolDate', 'mode', 'policyRevision', 'actorRole', 'rosterRowsProvisioned'],
        'dismissal.marked_absent.after_state': ['state', 'version', 'studentId', 'visitId', 'actorRole'],
        'dismissal.dismissed_other_method.after_state': ['state', 'version', 'studentId', 'otherMethod', 'actorRole'],
        'visit.exited.after_state': ['state', 'version', 'batchId', 'physicalExitConfirmed', 'actorRole'],
        'batch.clearing_started.after_state': ['state', 'version', 'actorRole'],
        'batch.closed.after_state': ['state', 'version', 'visitCount', 'physicalExitConfirmed', 'actorRole'],
      };
      for (const [key, want] of Object.entries(requiredPins)) {
        const pin = RAW_AUDIT_EMITTER_ALLOWED_KEYS[key];
        assert.ok(pin, `R-RAW-2 missing pin ${key}`);
        for (const k of want) assert.ok(pin.includes(k), `${key} missing ${k}`);
      }

      const { sessionId, schoolDate } = await newSession();
      await putPlan(IDS.studentAlice, schoolDate, 'bus');
      await putPlan(IDS.studentBob, schoolDate, 'walker');
      await putPlan(IDS.studentRiley, schoolDate, 'bus');
      assert.equal((await dismissMethod((await rowFor(sessionId, IDS.studentAlice)).id, 1, 'bus')).statusCode, 200);
      assert.equal((await dismissMethod((await rowFor(sessionId, IDS.studentBob)).id, 1, 'walker')).statusCode, 200);
      assert.equal((await dismissMethod((await rowFor(sessionId, IDS.studentRiley)).id, 1, 'bus')).statusCode, 200);
      const car = await carToExitAuthorized(sessionId, IDS.studentJordan);
      const jordan = await rowFor(sessionId, IDS.studentJordan);
      assert.equal(jordan.state, 'handed_over');
      const handedVersion = jordan.version;
      const handedVisit = jordan.visit_id;
      await db.run(`UPDATE student_dismissal SET state = 'expected' WHERE id = ?`, [jordan.id]);
      const vrow = await db.get<{ version: number }>(`SELECT version FROM vehicle_visit WHERE id = ?`, [car.visitId]);
      const blockedExit = await post(`/v1/visits/${car.visitId}/exit`, IDS.userOakRcc, {
        expectedVersion: Number(vrow?.version),
        physicalExitConfirmed: true,
      });
      assert.equal(code(blockedExit), '409/BATCH_UNRESOLVED', blockedExit.body);
      const blockedClear = await post(`/v1/batches/${car.batchId}/begin-clearing`, IDS.userOakRcc, {
        expectedVersion: car.batchVersion,
      });
      assert.equal(code(blockedClear), '409/BATCH_UNRESOLVED', blockedClear.body);
      await db.run(`UPDATE student_dismissal SET state = 'handed_over', version = ?, visit_id = ? WHERE id = ?`, [
        handedVersion,
        handedVisit,
        jordan.id,
      ]);
      const exit = await post(`/v1/visits/${car.visitId}/exit`, IDS.userOakRcc, {
        expectedVersion: Number(vrow?.version),
        physicalExitConfirmed: true,
      });
      assert.equal(exit.statusCode, 200, exit.body);
      const clearing = await post(`/v1/batches/${car.batchId}/begin-clearing`, IDS.userOakRcc, {
        expectedVersion: car.batchVersion,
      });
      assert.equal(clearing.statusCode, 200, clearing.body);
      await db.run(`UPDATE vehicle_visit SET state = 'pickup_resolved' WHERE id = ?`, [car.visitId]);
      const openClose = await post(`/v1/batches/${car.batchId}/close`, IDS.userOakRcc, {
        expectedVersion: Number(clearing.json().version),
        physicalExitConfirmed: true,
      });
      assert.equal(code(openClose), '409/RECONCILIATION_INCOMPLETE', openClose.body);
      await db.run(`UPDATE vehicle_visit SET state = 'exited' WHERE id = ?`, [car.visitId]);
      const signalsBefore = await count(`SELECT COUNT(*) AS c FROM signal_command WHERE batch_id = ?`, [car.batchId]);
      const closed = await post(`/v1/batches/${car.batchId}/close`, IDS.userOakRcc, {
        expectedVersion: Number(clearing.json().version),
        physicalExitConfirmed: true,
      });
      assert.equal(closed.statusCode, 200, closed.body);
      assert.equal(
        await count(`SELECT COUNT(*) AS c FROM signal_command WHERE batch_id = ?`, [car.batchId]),
        signalsBefore,
      );
      assert.equal((await rowFor(sessionId, IDS.studentJordan)).state, 'handed_over');

      const rccClose = await post(`/v1/sessions/${sessionId}/close`, IDS.userOakRcc, {
        expectedVersion: 2,
        reconciliationReportId: RECON_ID,
        unresolvedCaseAcknowledgements: [],
      });
      assert.equal(code(rccClose), '403/ROLE_DENIED', rccClose.body);

      const extras: string[] = [];
      const auditRows = await db.all<{ action: string; after_state: unknown }>(
        `SELECT action, after_state FROM audit_event WHERE action IN (?, ?, ?, ?, ?, ?)`,
        [
          'session.started',
          'dismissal.marked_absent',
          'dismissal.dismissed_other_method',
          'visit.exited',
          'batch.clearing_started',
          'batch.closed',
        ],
      );
      const seen = new Set(auditRows.map((r) => r.action));
      for (const action of [
        'dismissal.dismissed_other_method',
        'visit.exited',
        'batch.clearing_started',
        'batch.closed',
      ]) {
        assert.ok(seen.has(action), `missing audit ${action}`);
      }
      for (const r of auditRows) {
        const raw = r.after_state;
        const o = typeof raw === 'string' ? (JSON.parse(raw) as Record<string, unknown>) : ((raw ?? {}) as Record<string, unknown>);
        const pin = RAW_AUDIT_EMITTER_ALLOWED_KEYS[`${r.action}.after_state`];
        if (!pin) continue;
        const extra = Object.keys(o).filter((k) => !pin.includes(k));
        if (extra.length) extras.push(`${r.action}.after_state: ${extra.join(',')}`);
      }
      assert.equal(extras.length, 0, extras.join(' ; '));
    });

    it('pg races: concurrent dispositions, disposition vs visit, double exit, close vs late write', async () => {
      if (driver !== 'pg') {
        assert.ok(true, 'race assertions are pg-only');
        return;
      }
      const { sessionId, schoolDate } = await newSession();
      await putPlan(IDS.studentAlice, schoolDate, 'bus');
      const alice = await rowFor(sessionId, IDS.studentAlice);
      const races: Record<string, { ok: number; conflict: number }> = {};
      const tally = (name: string, rs: Inject[]) => {
        const ok = rs.filter((r) => r.statusCode === 200).length;
        const conflict = rs.filter((r) => r.statusCode === 409).length;
        races[name] = { ok, conflict };
        assert.equal(ok, 1, `${name} winners ${rs.map(code).join(',')}`);
        assert.equal(conflict, 1, `${name} losers ${rs.map(code).join(',')}`);
      };

      const a1 = markAbsent(alice.id, 1, randomUUID());
      const a2 = markAbsent(alice.id, 1, randomUUID());
      const abs = await Promise.all([a1, a2]);
      tally('same-student-mark-absent', abs);

      const bob = await rowFor(sessionId, IDS.studentBob);
      const d1 = dismissMethod(bob.id, 1, 'bus', randomUUID());
      const v1 = post('/v1/visits', IDS.userOakRcc, {
        sessionId,
        laneId: 'lane-1',
        vehicleId: IDS.vehicleOak,
        studentIds: [IDS.studentBob],
        queueImmediately: true,
      });
      const vs = await Promise.all([d1, v1]);
      // One write wins: bus 200 and visit 409 STUDENT_UNAVAILABLE, or visit 201 and bus 409 METHOD_MISMATCH/VERSION/INVALID
      const bobOk = vs.filter((r) => r.statusCode === 200 || r.statusCode === 201).length;
      const bobConflict = vs.filter((r) => r.statusCode === 409).length;
      races['disposition-vs-visit'] = { ok: bobOk, conflict: bobConflict };
      assert.equal(bobOk, 1, `disposition-vs-visit ${vs.map(code).join(',')}`);
      assert.equal(bobConflict, 1, `disposition-vs-visit ${vs.map(code).join(',')}`);

      // Fresh session for exit/close races: Jordan car, others terminal.
      const s2 = await newSession();
      await putPlan(IDS.studentAlice, s2.schoolDate, 'bus');
      await putPlan(IDS.studentBob, s2.schoolDate, 'walker');
      await putPlan(IDS.studentRiley, s2.schoolDate, 'bus');
      assert.equal((await dismissMethod((await rowFor(s2.sessionId, IDS.studentAlice)).id, 1, 'bus')).statusCode, 200);
      assert.equal((await dismissMethod((await rowFor(s2.sessionId, IDS.studentBob)).id, 1, 'walker')).statusCode, 200);
      assert.equal((await dismissMethod((await rowFor(s2.sessionId, IDS.studentRiley)).id, 1, 'bus')).statusCode, 200);
      const car = await carToExitAuthorized(s2.sessionId, IDS.studentJordan);
      const vrow = await db.get<{ version: number }>(`SELECT version FROM vehicle_visit WHERE id = ?`, [car.visitId]);
      const e1 = post(`/v1/visits/${car.visitId}/exit`, IDS.userOakRcc, {
        expectedVersion: Number(vrow?.version),
        physicalExitConfirmed: true,
      });
      const e2 = post(`/v1/visits/${car.visitId}/exit`, IDS.userOakRcc, {
        expectedVersion: Number(vrow?.version),
        physicalExitConfirmed: true,
      });
      tally('double-visit-exit', await Promise.all([e1, e2]));

      const clearing = await post(`/v1/batches/${car.batchId}/begin-clearing`, IDS.userOakRcc, {
        expectedVersion: car.batchVersion,
      });
      assert.equal(clearing.statusCode, 200, clearing.body);
      const c1 = post(`/v1/batches/${car.batchId}/close`, IDS.userOakRcc, {
        expectedVersion: Number(clearing.json().version),
        physicalExitConfirmed: true,
      });
      const c2 = post(`/v1/batches/${car.batchId}/close`, IDS.userOakRcc, {
        expectedVersion: Number(clearing.json().version),
        physicalExitConfirmed: true,
      });
      tally('double-batch-close', await Promise.all([c1, c2]));

      // Late disposition vs begin-clearing: leave Riley expected in a third session, Jordan car not yet finalized.
      const s3 = await newSession();
      const riley = await rowFor(s3.sessionId, IDS.studentRiley);
      // put two students in one visit so one can still be non-final? Use Jordan only in the batch;
      // "late disposition" races mark-absent on Alice (not in batch — won't block close) isn't interesting.
      // Race begin-clearing (BATCH_UNRESOLVED while Jordan still expected after bind+stage) vs mark-absent on Jordan.
      const visitRes = await post('/v1/visits', IDS.userOakRcc, {
        sessionId: s3.sessionId,
        laneId: 'lane-1',
        vehicleId: IDS.vehicleOak,
        studentIds: [IDS.studentJordan],
        queueImmediately: true,
      });
      assert.equal(visitRes.statusCode, 201, visitRes.body);
      const batchRes = await post('/v1/batches', IDS.userOakRcc, {
        sessionId: s3.sessionId,
        laneId: 'lane-1',
        visitIds: [visitRes.json().visitId],
      });
      const bid = batchRes.json().batchId as string;
      assert.equal(
        (await post(`/v1/batches/${bid}/lock`, IDS.userOakRcc, { expectedVersion: 1, physicalOrderConfirmed: true }))
          .statusCode,
        200,
      );
      const stage = await post(`/v1/batches/${bid}/stage`, IDS.userOakRcc, {
        expectedVersion: 2,
        studentIds: [IDS.studentJordan],
      });
      assert.equal(stage.statusCode, 200, stage.body);
      // skip loading path; batch is staging so begin-clearing is INVALID_TRANSITION. Advance to exit_authorized is blocked by BATCH_UNRESOLVED.
      const j = await rowFor(s3.sessionId, IDS.studentJordan);
      const lateAbs = markAbsent(j.id, j.version);
      const earlyClear = post(`/v1/batches/${bid}/begin-clearing`, IDS.userOakRcc, { expectedVersion: 3 });
      const late = await Promise.all([lateAbs, earlyClear]);
      const lateOk = late.filter((r) => r.statusCode === 200).length;
      const lateConflict = late.filter((r) => r.statusCode === 409).length;
      races['batch-clearing-vs-late-disposition'] = { ok: lateOk, conflict: lateConflict };
      assert.ok(lateOk >= 1, `late ${late.map(code).join(',')}`);
      assert.ok(lateConflict >= 1, `late ${late.map(code).join(',')}`);
      void riley;
      console.log(`P2-131 ${driver} race tallies ${JSON.stringify(races)}`);
    });
  });
}
