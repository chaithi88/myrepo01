/**
 * P2-131c5 (Backend): P2-131a10 §17.3 — confirmPhysicalHandoff terminal check keys on the bound visit
 * (student_dismissal.visit_id), not on a matching releaseCommitId. sql.js, PGlite, TCP pg. Synthetic only.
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

function schoolDateOffset(days: number): string {
  const [y, m, d] = SEED_SCHOOL_DATE.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}
const J = IDS.studentJordan;
const GUARDIAN = IDS.userOakGuardianAvery;
const WRITE_TABLES = [
  'student_dismissal', 'vehicle_visit', 'visit_student', 'visit_party', 'release_reservation',
  'driver_verification', 'audit_event', 'outbox_event', 'qr_presentation', 'idempotency_record', 'batch',
] as const;
type Inject = Awaited<ReturnType<FastifyInstance['inject']>>;
type Mode = 'STANDARD' | 'ENHANCED_SECURITY';

for (const driver of TEST_DRIVERS) {
  describe('P2-131c5 confirm-physical terminal bound visit (' + driver + ')', { concurrency: 1 }, () => {
    let db: DbClient;
    let app: FastifyInstance;
    let dateSeq = 900;
    const nextDate = () => schoolDateOffset(dateSeq++);
    const post = (url: string, actor: string, body?: unknown, idem = randomUUID()) =>
      app.inject({ method: 'POST', url, headers: authHeaders(actor, IDS.schoolOak, idem), payload: body as object | undefined });
    const must = (r: Inject, status: number, what: string) => { assert.equal(r.statusCode, status, what + ': ' + r.body); return r.json(); };
    async function snap() {
      const out: Record<string, string> = {};
      for (const tb of WRITE_TABLES) {
        const rows = await db.all<Record<string, unknown>>('SELECT * FROM ' + tb);
        out[tb] = rows.map((r) => JSON.stringify(r)).sort().join('\n');
      }
      return out;
    }
    async function refuses(what: string, fn: () => Promise<Inject>, status: number, code?: string, message?: string) {
      const before = await snap();
      const r = await fn();
      assert.equal(r.statusCode, status, what + ': ' + r.body);
      if (code) assert.equal(r.json().code, code, what + ': ' + r.body);
      if (message) assert.equal(r.json().message, message, what + ': ' + r.body);
      assert.deepEqual(await snap(), before, what + ': refusal must write nothing');
      return r;
    }
    const newSession = async (mode: Mode) => {
      const schoolDate = nextDate();
      const c = must(await post('/v1/sessions', IDS.userOakAdmin, { schoolId: IDS.schoolOak, schoolDate, mode, policyRevision: 1 }), 201, 'session');
      const sessionId = c.sessionId as string;
      must(await post('/v1/sessions/' + sessionId + '/start', IDS.userOakAdmin, { expectedVersion: 1 }), 200, 'start');
      return { sessionId, schoolDate };
    };
    const dis = async (sessionId: string) => {
      const r = await db.get<{ id: string; version: number; state: string; visit_id: string | null; release_commit_id: string | null }>(
        'SELECT id, version, state, visit_id, release_commit_id FROM student_dismissal WHERE session_id = ? AND student_id = ?', [sessionId, J]);
      assert.ok(r);
      return { id: String(r!.id), version: Number(r!.version), state: String(r!.state), visitId: r!.visit_id ? String(r!.visit_id) : null, releaseCommitId: r!.release_commit_id ? String(r!.release_commit_id) : null };
    };
    const visitRow = async (visitId: string) => {
      const r = await db.get<{ state: string; version: number }>('SELECT state, version FROM vehicle_visit WHERE id = ?', [visitId]);
      assert.ok(r);
      return { state: String(r!.state), version: Number(r!.version) };
    };
    const makeVisit = async (sessionId: string) =>
      must(await post('/v1/visits', IDS.userOakRcc, { sessionId, laneId: 'lane-1', vehicleId: IDS.vehicleOak, studentIds: [J], queueImmediately: true }), 201, 'visit').visitId as string;
    const confirm = (dismissalId: string, version: number, releaseCommitId: string) =>
      post('/v1/dismissals/' + dismissalId + '/confirm-physical-handoff', IDS.userOakRcc, { expectedVersion: version, releaseCommitId });
    async function putPlan(planDate: string, method: 'bus' | 'walker') {
      const existing = await db.get<{ id: string }>('SELECT id FROM pickup_plan WHERE school_id = ? AND student_id = ? AND plan_date = ?', [IDS.schoolOak, J, planDate]);
      if (existing) { await db.run('UPDATE pickup_plan SET method = ? WHERE id = ?', [method, existing.id]); return; }
      await db.run('INSERT INTO pickup_plan (id, tenant_id, school_id, student_id, plan_date, method, version) VALUES (?, ?, ?, ?, ?, ?, 1)', [randomUUID(), IDS.tenant, IDS.schoolOak, J, planDate, method]);
    }

    /** Product routes: bound visit -> disposition (absent | bus | walker) -> cancel(all_students_non_car). Row stays bound. */
    async function cancelledBound(mode: Mode, disposition: 'absent' | 'bus' | 'walker') {
      const { sessionId, schoolDate } = await newSession(mode);
      const visitId = await makeVisit(sessionId);
      let d = await dis(sessionId);
      assert.equal(d.visitId, visitId, 'student bound to visit');
      if (disposition === 'absent') {
        must(await post('/v1/dismissals/' + d.id + '/mark-absent', IDS.userOakTeacher, { expectedVersion: d.version }), 200, 'mark-absent');
      } else {
        // Unreachable: the schema CHECK forbids other_method with visit_id.
        // dismiss-other-method refuses a bound row (409 METHOD_MISMATCH, visit_id set), and a visit cannot be
        // created for a dismissed_other_method student (STUDENT_UNAVAILABLE). So the bound bus/walker row is a
        // fixture: state + other_method set directly, keeping the product-created visit binding.
        await putPlan(schoolDate, disposition);
        await db.run("UPDATE student_dismissal SET state = 'dismissed_other_method', other_method = ?, version = version + 1 WHERE id = ?", [disposition, d.id]);
        d = await dis(sessionId);
        assert.equal(d.state, 'dismissed_other_method');
      }
      must(await post('/v1/visits/' + visitId + '/cancel', IDS.userOakRcc, { expectedVersion: (await visitRow(visitId)).version, reasonCode: 'all_students_non_car' }), 200, 'cancel');
      assert.equal((await visitRow(visitId)).state, 'cancelled');
      d = await dis(sessionId);
      assert.equal(d.visitId, visitId, 'bound row keeps visit_id after cancel');
      assert.equal(d.releaseCommitId, null, 'no commit on a cancelled visit');
      return { sessionId, visitId, d };
    }

    before(async () => { db = await openTestDb(driver); app = await buildApp(db); await app.ready(); });
    after(async () => { await app?.close(); await db?.close(); });

    for (const mode of ['STANDARD', 'ENHANCED_SECURITY'] as const) {
      for (const disposition of ['absent', 'bus', 'walker'] as const) {
        // bus/walker: schema CHECK (other_method IS NULL OR visit_id IS NULL) (0020, Q-A5) forbids a bound
        // dismissed_other_method row, so a cancelled visit bound to a bus/walker student cannot exist. Declared skipped.
        const runner = disposition === 'absent' ? it : it.skip;
        runner(mode + ' cancelled via ' + disposition + ': confirm-physical with a random or non-matching releaseCommitId -> 409 INVALID_TRANSITION "Visit is cancelled", zero writes', async () => {
          const { d } = await cancelledBound(mode, disposition);
          await refuses('random commit', () => confirm(d.id, d.version, randomUUID()), 409, 'INVALID_TRANSITION', 'Visit is cancelled');
          // a non-matching commit id that exists elsewhere is still a mismatch; terminal wins
          await refuses('other uuid commit', () => confirm(d.id, d.version, '00000000-0000-4000-8000-000000000001'), 409, 'INVALID_TRANSITION', 'Visit is cancelled');
          // stale expectedVersion: terminal refusal still first
          await refuses('stale version', () => confirm(d.id, d.version + 5, randomUUID()), 409, 'INVALID_TRANSITION', 'Visit is cancelled');
        });
      }
    }

    it('§17.4.3 fixture: bound to cancelled visit, student not absent, no commit -> 409 INVALID_TRANSITION, not RELEASE_COMMIT_MISMATCH', async () => {
      const { sessionId, visitId } = await cancelledBound('STANDARD', 'absent');
      const d0 = await dis(sessionId);
      await db.run("UPDATE student_dismissal SET state = 'ready_for_pickup' WHERE id = ?", [d0.id]);
      const d = await dis(sessionId);
      assert.equal(d.visitId, visitId);
      await refuses('fixture ready/cancelled', () => confirm(d.id, d.version, randomUUID()), 409, 'INVALID_TRANSITION', 'Visit is cancelled');
    });

    it('§17.4.5 unbound row: absent student keeps STUDENT_UNAVAILABLE; available unbound row keeps RELEASE_COMMIT_MISMATCH', async () => {
      const { sessionId } = await newSession('STANDARD');
      let d = await dis(sessionId);
      assert.equal(d.visitId, null);
      await refuses('unbound available, random commit', () => confirm(d.id, d.version, randomUUID()), 409, 'RELEASE_COMMIT_MISMATCH');
      must(await post('/v1/dismissals/' + d.id + '/mark-absent', IDS.userOakTeacher, { expectedVersion: d.version }), 200, 'mark-absent');
      d = await dis(sessionId);
      assert.equal(d.visitId, null);
      await refuses('unbound absent', () => confirm(d.id, d.version, randomUUID()), 409, 'STUDENT_UNAVAILABLE');
    });

    it('§17.4.6 unknown dismissal -> 404; live Standard flow: confirm-physical 200, replay 200', async () => {
      await refuses('unknown dismissal', () => confirm(randomUUID(), 1, randomUUID()), 404);
      const { sessionId } = await newSession('STANDARD');
      const visitId = await makeVisit(sessionId);
      const batchId = must(await post('/v1/batches', IDS.userOakRcc, { sessionId, laneId: 'lane-1', visitIds: [visitId] }), 201, 'batch').batchId as string;
      must(await post('/v1/batches/' + batchId + '/lock', IDS.userOakRcc, { expectedVersion: 1, physicalOrderConfirmed: true }), 200, 'lock');
      const stage = must(await post('/v1/batches/' + batchId + '/stage', IDS.userOakRcc, { expectedVersion: 2, studentIds: [J] }), 200, 'stage');
      const dv = Number(stage.dismissals[0].version);
      must(await post('/v1/dismissals/' + stage.dismissals[0].dismissalId + '/acknowledge-staging', IDS.userOakTeacher, { expectedVersion: dv }), 200, 'ack');
      must(await post('/v1/dismissals/' + stage.dismissals[0].dismissalId + '/ready', IDS.userOakTeacher, { expectedVersion: (await dis(sessionId)).version }), 200, 'ready');
      must(await post('/v1/visits/' + visitId + '/guardian-arrival', IDS.userOakVerifier, { studentId: J, guardianUserId: GUARDIAN }), 200, 'arrival');
      let d = await dis(sessionId);
      const ho = must(await post('/v1/dismissals/' + d.id + '/handoff', IDS.userOakRcc, { expectedVersion: d.version, visitId }), 200, 'handoff');
      d = await dis(sessionId);
      await refuses('live visit, non-matching commit', () => confirm(d.id, d.version, randomUUID()), 409, 'RELEASE_COMMIT_MISMATCH');
      const key = randomUUID();
      const ok = must(await post('/v1/dismissals/' + d.id + '/confirm-physical-handoff', IDS.userOakRcc, { expectedVersion: d.version, releaseCommitId: String(ho.releaseCommitId) }, key), 200, 'confirm');
      const rp = must(await post('/v1/dismissals/' + d.id + '/confirm-physical-handoff', IDS.userOakRcc, { expectedVersion: d.version, releaseCommitId: String(ho.releaseCommitId) }, key), 200, 'replay');
      assert.deepEqual(rp, ok);
    });
  });
}
