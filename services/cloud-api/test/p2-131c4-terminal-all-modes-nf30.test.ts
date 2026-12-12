/**
 * P2-131c4 (Backend): P2-131a8 §15.4 — Standard-mode terminal-visit refusal on authorizeHandoff /
 * confirmPhysicalHandoff (every mode), and NF-30 canonical lower-case idempotency targets on
 * mark-absent, dismiss-other-method and revert. Three drivers when RG_TEST_TCP_PG=1. Synthetic only.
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

for (const driver of TEST_DRIVERS) {
  describe('P2-131c4 Standard terminal handoff + NF-30 disposition ids (' + driver + ')', { concurrency: 1 }, () => {
    let db: DbClient;
    let app: FastifyInstance;
    let dateSeq = 800;
    const nextDate = () => schoolDateOffset(dateSeq++);
    const post = (url: string, actor: string, body?: unknown, idem = randomUUID()) =>
      app.inject({ method: 'POST', url, headers: authHeaders(actor, IDS.schoolOak, idem), payload: body as object | undefined });
    const code = (r: Inject) => { try { return r.statusCode + '/' + (r.json().code ?? 'ok'); } catch { return r.statusCode + '/non-json'; } };
    const must = (r: Inject, status: number, what: string) => { assert.equal(r.statusCode, status, what + ': ' + r.body); return r.json(); };
    async function snap() {
      const out: Record<string, string> = {};
      for (const t of WRITE_TABLES) {
        const rows = await db.all<Record<string, unknown>>('SELECT * FROM ' + t);
        out[t] = rows.map((r) => JSON.stringify(r)).sort().join('\n');
      }
      return out;
    }
    async function noWrite(what: string, fn: () => Promise<Inject>, status: number, errCode?: string) {
      const before = await snap();
      const r = await fn();
      assert.equal(r.statusCode, status, what + ': ' + r.body);
      if (errCode) assert.equal(r.json().code, errCode, what + ': ' + r.body);
      assert.deepEqual(await snap(), before, what + ': refusal must write nothing');
      return r;
    }
    const newSession = async (mode: 'STANDARD' | 'ENHANCED_SECURITY') => {
      const c = must(await post('/v1/sessions', IDS.userOakAdmin, { schoolId: IDS.schoolOak, schoolDate: nextDate(), mode, policyRevision: 1 }), 201, 'session');
      const sessionId = c.sessionId as string;
      must(await post('/v1/sessions/' + sessionId + '/start', IDS.userOakAdmin, { expectedVersion: 1 }), 200, 'start');
      return sessionId;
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
    async function stageReady(sessionId: string, visitId: string) {
      const batchId = must(await post('/v1/batches', IDS.userOakRcc, { sessionId, laneId: 'lane-1', visitIds: [visitId] }), 201, 'batch').batchId as string;
      must(await post('/v1/batches/' + batchId + '/lock', IDS.userOakRcc, { expectedVersion: 1, physicalOrderConfirmed: true }), 200, 'lock');
      const stage = must(await post('/v1/batches/' + batchId + '/stage', IDS.userOakRcc, { expectedVersion: 2, studentIds: [J] }), 200, 'stage');
      const dismissalId = stage.dismissals[0].dismissalId as string;
      const dV = Number(stage.dismissals[0].version);
      must(await post('/v1/dismissals/' + dismissalId + '/acknowledge-staging', IDS.userOakTeacher, { expectedVersion: dV }), 200, 'ack');
      must(await post('/v1/dismissals/' + dismissalId + '/ready', IDS.userOakTeacher, { expectedVersion: (await dis(sessionId)).version }), 200, 'ready');
      return batchId;
    }
    const markAbsent = async (sessionId: string) => { const d = await dis(sessionId); return post('/v1/dismissals/' + d.id + '/mark-absent', IDS.userOakTeacher, { expectedVersion: d.version }); };
    const revert = async (sessionId: string) => { const d = await dis(sessionId); return post('/v1/dismissals/' + d.id + '/revert', IDS.userOakAdmin, { expectedVersion: d.version, reasonCode: 'recorded_in_error' }); };
    const handoff = async (dismissalId: string, version: number, visitId: string) =>
      post('/v1/dismissals/' + dismissalId + '/handoff', IDS.userOakRcc, { expectedVersion: version, visitId });
    const confirm = async (dismissalId: string, version: number, releaseCommitId: string) =>
      post('/v1/dismissals/' + dismissalId + '/confirm-physical-handoff', IDS.userOakRcc, { expectedVersion: version, releaseCommitId });

    /** Standard: visit -> mark-absent -> cancel(all_students_non_car) -> Q2 revert (NF-33 window). */
    async function stdCancelWindow() {
      const sessionId = await newSession('STANDARD');
      const visitId = await makeVisit(sessionId);
      must(await markAbsent(sessionId), 200, 'mark-absent');
      must(await post('/v1/visits/' + visitId + '/cancel', IDS.userOakRcc, { expectedVersion: (await visitRow(visitId)).version, reasonCode: 'all_students_non_car' }), 200, 'cancel');
      assert.equal((await visitRow(visitId)).state, 'cancelled');
      must(await revert(sessionId), 200, 'revert');
      const d = await dis(sessionId);
      assert.equal(d.state, 'expected');
      assert.equal(d.visitId, null);
      return { sessionId, visitId };
    }

    /** Standard full flow to pickup_resolved, optionally exit. Product routes only. */
    async function stdResolved(thenExit: boolean) {
      const sessionId = await newSession('STANDARD');
      const visitId = await makeVisit(sessionId);
      const batchId = await stageReady(sessionId, visitId);
      must(await post('/v1/visits/' + visitId + '/guardian-arrival', IDS.userOakVerifier, { studentId: J, guardianUserId: GUARDIAN }), 200, 'arrival');
      let d = await dis(sessionId);
      must(await handoff(d.id, d.version, visitId), 200, 'handoff');
      d = await dis(sessionId);
      assert.ok(d.releaseCommitId);
      must(await confirm(d.id, d.version, d.releaseCommitId!), 200, 'confirm-physical');
      const bv = Number((await db.get<{ version: number }>('SELECT version FROM batch WHERE id = ?', [batchId]))!.version);
      must(await post('/v1/batches/' + batchId + '/authorize-exit', IDS.userOakRcc, { expectedVersion: bv, staffMovementConfirmation: true }), 200, 'authorize-exit');
      assert.equal((await visitRow(visitId)).state, 'pickup_resolved');
      if (thenExit) {
        must(await post('/v1/visits/' + visitId + '/exit', IDS.userOakRcc, { expectedVersion: (await visitRow(visitId)).version, physicalExitConfirmed: true }), 200, 'exit');
        assert.equal((await visitRow(visitId)).state, 'exited');
      }
      d = await dis(sessionId);
      return { sessionId, visitId, dismissalId: d.id, releaseCommitId: d.releaseCommitId! };
    }

    before(async () => { db = await openTestDb(driver); app = await buildApp(db); await app.ready(); });
    after(async () => { await app?.close(); await db?.close(); });

    it('Standard cancel->revert window: handoff on the cancelled visit while absent -> 409 INVALID_TRANSITION before STUDENT_UNAVAILABLE, zero writes', async () => {
      const { sessionId, visitId } = await stdCancelWindow();
      must(await markAbsent(sessionId), 200, 'mark-absent again');
      assert.equal((await dis(sessionId)).state, 'absent');
      const d = await dis(sessionId);
      const r = await noWrite('handoff absent/cancelled', () => handoff(d.id, d.version, visitId), 409, 'INVALID_TRANSITION');
      assert.equal(r.json().message, 'Visit is cancelled');
    });

    it('Standard cancel->revert window: dismissal ready on a later visit, handoff citing the cancelled visit -> 409 INVALID_TRANSITION before NOT_ASSOCIATED, zero writes', async () => {
      const { sessionId, visitId: cancelled } = await stdCancelWindow();
      const v2 = await makeVisit(sessionId);
      await stageReady(sessionId, v2);
      const d = await dis(sessionId);
      assert.equal(d.state, 'ready_for_pickup');
      const r = await noWrite('handoff ready/cancelled', () => handoff(d.id, d.version, cancelled), 409, 'INVALID_TRANSITION');
      assert.equal(r.json().message, 'Visit is cancelled');
    });

    it('Standard cancel->revert window: confirm-physical with a fixture commit on the cancelled visit -> 409 INVALID_TRANSITION, zero writes', async () => {
      // Not reachable via product routes (a live commit blocks cancel); fixture as QA declares for the Enhanced cell.
      const { sessionId, visitId } = await stdCancelWindow();
      const rc = randomUUID();
      const d0 = await dis(sessionId);
      await db.run("UPDATE student_dismissal SET state = 'release_authorized', visit_id = ?, release_commit_id = ? WHERE id = ?", [visitId, rc, d0.id]);
      const d = await dis(sessionId);
      const r = await noWrite('confirm cancelled', () => confirm(d.id, d.version, rc), 409, 'INVALID_TRANSITION');
      assert.equal(r.json().message, 'Visit is cancelled');
    });

    for (const state of ['exited', 'pickup_resolved'] as const) {
      it('Standard ' + state + ': handoff and confirm-physical -> 409 INVALID_TRANSITION, zero writes', async () => {
        const c = await stdResolved(state === 'exited');
        const d = await dis(c.sessionId);
        const h = await noWrite('handoff ' + state, () => handoff(d.id, d.version, c.visitId), 409, 'INVALID_TRANSITION');
        assert.equal(h.json().message, 'Visit is ' + state);
        const p = await noWrite('confirm ' + state, () => confirm(d.id, d.version, c.releaseCommitId), 409, 'INVALID_TRANSITION');
        assert.equal(p.json().message, 'Visit is ' + state);
      });
    }

    it('Standard: not-found still wins over the terminal check (unknown visit -> 404); live Standard handoff still 200', async () => {
      const { sessionId } = await stdCancelWindow();
      const d = await dis(sessionId);
      const r = await handoff(d.id, d.version, randomUUID());
      assert.equal(r.statusCode, 404, r.body);
    });

    // ---- NF-30 on mark-absent / dismiss-other-method / revert (§15.2, §15.4.2, §15.5.4) ----
    const mixed = (id: string) => id.split('').map((ch, i) => (i % 2 ? ch.toUpperCase() : ch)).join('');
    const cased = (id: string, variant: 'upper' | 'mixed') => (variant === 'upper' ? id.toUpperCase() : mixed(id));
    async function putBusPlan(planDate: string) {
      const existing = await db.get<{ id: string }>('SELECT id FROM pickup_plan WHERE school_id = ? AND student_id = ? AND plan_date = ?', [IDS.schoolOak, J, planDate]);
      if (existing) { await db.run("UPDATE pickup_plan SET method = 'bus' WHERE id = ?", [existing.id]); return; }
      await db.run("INSERT INTO pickup_plan (id, tenant_id, school_id, student_id, plan_date, method, version) VALUES (?, ?, ?, ?, ?, 'bus', 1)", [randomUUID(), IDS.tenant, IDS.schoolOak, J, planDate]);
    }
    /** Fresh Standard session with Jordan's dismissal prepared for the route; returns id, actor, body. */
    async function prep(route: 'mark-absent' | 'dismiss-other-method' | 'revert') {
      const schoolDate = nextDate();
      const c = must(await post('/v1/sessions', IDS.userOakAdmin, { schoolId: IDS.schoolOak, schoolDate, mode: 'STANDARD', policyRevision: 1 }), 201, 'session');
      const sessionId = c.sessionId as string;
      must(await post('/v1/sessions/' + sessionId + '/start', IDS.userOakAdmin, { expectedVersion: 1 }), 200, 'start');
      if (route === 'dismiss-other-method') await putBusPlan(schoolDate);
      if (route === 'revert') must(await markAbsent(sessionId), 200, 'setup absent');
      const d = await dis(sessionId);
      const body: Record<string, unknown> = route === 'revert'
        ? { expectedVersion: d.version, reasonCode: 'recorded_in_error' }
        : route === 'dismiss-other-method' ? { expectedVersion: d.version, method: 'bus' } : { expectedVersion: d.version };
      return { id: d.id, actor: route === 'revert' ? IDS.userOakAdmin : IDS.userOakTeacher, body };
    }
    async function idemFor(routeName: string, key: string) {
      return db.all<{ target: string }>('SELECT target FROM idempotency_record WHERE route = ? AND key = ?', [routeName, key]);
    }
    async function auditRowsFor(entityId: string) {
      return Number((await db.get<{ n: number }>('SELECT COUNT(*) AS n FROM audit_event WHERE LOWER(entity_id) = ?', [entityId]))?.n ?? 0);
    }

    for (const route of ['mark-absent', 'dismiss-other-method', 'revert'] as const) {
      for (const variant of ['upper', 'mixed'] as const) {
        const routeName = 'POST /v1/dismissals/:dismissalId/' + route;
        it('NF-30 ' + route + ' ' + variant + '-case id: fresh write stores lower-case target; lower->cased same key replays same response, one record, no duplicate audit', async () => {
          // (1) fresh write with the cased id
          const f = await prep(route);
          const kf = randomUUID();
          const fresh = await post('/v1/dismissals/' + cased(f.id, variant) + '/' + route, f.actor, f.body, kf);
          // Canonicalizing at entry also makes sql.js accept a cased id (200, same as lower-case); see handoff note on §15.5.4.
          assert.equal(fresh.statusCode, 200, 'fresh cased write: ' + fresh.body);
          const rf = await idemFor(routeName, kf);
          assert.equal(rf.length, 1);
          assert.equal(String(rf[0]!.target), f.id, 'fresh cased write stores canonical lower-case target');
          // (2) lower-case write, then replay with the cased id and the same key + body
          const g = await prep(route);
          const key = randomUUID();
          const first = await post('/v1/dismissals/' + g.id + '/' + route, g.actor, g.body, key);
          assert.equal(first.statusCode, 200, first.body);
          const auditsAfterFirst = await auditRowsFor(g.id);
          const replay = await post('/v1/dismissals/' + cased(g.id, variant) + '/' + route, g.actor, g.body, key);
          const rows = await idemFor(routeName, key);
          assert.equal(replay.statusCode, 200, 'replay with cased id: ' + replay.body);
          assert.deepEqual(replay.json(), first.json(), 'replay returns the same response');
          assert.equal(rows.length, 1, 'one idempotency record for the key');
          assert.equal(String(rows[0]!.target), g.id, 'target is canonical lower-case');
          assert.equal(await auditRowsFor(g.id), auditsAfterFirst, 'replay writes no second audit row');
          // (3) cased id first, then lower-case with the same key: same record, same response
          const h = await prep(route);
          const k3 = randomUUID();
          const c3 = await post('/v1/dismissals/' + cased(h.id, variant) + '/' + route, h.actor, h.body, k3);
          assert.equal(c3.statusCode, 200, c3.body);
          const back = await post('/v1/dismissals/' + h.id + '/' + route, h.actor, h.body, k3);
          assert.equal(back.statusCode, 200, back.body);
          assert.deepEqual(back.json(), c3.json());
          const rows3 = await idemFor(routeName, k3);
          assert.equal(rows3.length, 1);
          assert.equal(String(rows3[0]!.target), h.id);
          const nonCanon = Number((await db.get<{ n: number }>("SELECT COUNT(*) AS n FROM idempotency_record WHERE route = ? AND target <> LOWER(target)", [routeName]))?.n ?? 0);
          assert.equal(nonCanon, 0, 'no non-canonical idempotency target on ' + routeName);
        });
      }
    }
  });
}
