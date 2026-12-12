/**
 * P2-131c3 (Backend): NF-33 / INV-TERMINAL-VISIT-NO-AUTH (P2-131a6, handoff §13.1, design §15),
 * NF-30 canonical ids on the P2-131 writers, and NF-31 batch.closed reason + payload (Architect ruling:
 * Backend moves, contract unchanged).
 * Three drivers when RG_TEST_TCP_PG=1 (sql.js, PGlite, throwaway TCP pg). Synthetic identities only.
 */
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { FastifyInstance } from 'fastify';
import type { DbClient } from '../src/db/client.js';
import { SEED_SCHOOL_DATE } from '../src/db/seed.js';
import { IDS } from '../src/db/ids.js';
import { buildApp } from '../src/app.js';
import { authHeaders } from './helpers/authHeaders.js';
import { TEST_DRIVERS, openTestDb } from './helpers/testDrivers.js';
import { outboxPayloads } from './helpers/dbNeutral.js';
import { contractErrors } from './helpers/contractSchema.js';
import { standardPartyFixture } from './helpers/standardPartyFixture.js';
import { RAW_AUDIT_EMITTER_ALLOWED_KEYS } from '../src/util/rawAudit.js';

const contractsDir = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', 'packages', 'contracts');
const req = createRequire(join(contractsDir, 'package.json'));
const Ajv2020 = req('ajv/dist/2020');
const addFormats = req('ajv-formats');
const ajv = new (Ajv2020.default ?? Ajv2020)({ allErrors: true, strict: false });
(addFormats.default ?? addFormats)(ajv);
const batchClosedSchema = ajv.compile(
  JSON.parse(readFileSync(join(contractsDir, 'events', 'batch-closed.payload.schema.json'), 'utf8')),
);
const batchClosedFixture = JSON.parse(
  readFileSync(join(contractsDir, 'fixtures', 'events', 'batch-closed.event.json'), 'utf8'),
) as { payload: Record<string, unknown> };
const auditCatalog = JSON.parse(readFileSync(join(contractsDir, 'audit', 'audit-events.p2-131a.json'), 'utf8')) as {
  events: { action: string; reason: string; afterStateKeys: string[] }[];
};

function schoolDateOffset(days: number): string {
  const [y, m, d] = SEED_SCHOOL_DATE.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

const J = IDS.studentJordan;
const GUARDIAN = IDS.userOakGuardianAvery;
const WRITE_TABLES = [
  'student_dismissal',
  'vehicle_visit',
  'visit_student',
  'visit_party',
  'release_reservation',
  'driver_verification',
  'audit_event',
  'outbox_event',
  'qr_presentation',
  'idempotency_record',
  'delegation',
  'batch',
] as const;
type Terminal = 'cancelled' | 'exited' | 'pickup_resolved';
type Inject = Awaited<ReturnType<FastifyInstance['inject']>>;

for (const driver of TEST_DRIVERS) {
  describe(`P2-131c3 NF-33 / NF-30 / NF-31 (${driver})`, { concurrency: 1 }, () => {
    let db: DbClient;
    let app: FastifyInstance;
    let dateSeq = 300;
    const nextDate = () => schoolDateOffset(dateSeq++);
    const post = (url: string, actor: string, body?: unknown, idem = randomUUID()) =>
      app.inject({ method: 'POST', url, headers: authHeaders(actor, IDS.schoolOak, idem), payload: body as object | undefined });
    const code = (r: Inject) => {
      try {
        return `${r.statusCode}/${r.json().code ?? 'ok'}`;
      } catch {
        return `${r.statusCode}/non-json`;
      }
    };
    const must = (r: Inject, status: number, what: string) => {
      assert.equal(r.statusCode, status, `${what}: ${r.body}`);
      return r.json();
    };

    async function snap(): Promise<Record<string, string>> {
      const out: Record<string, string> = {};
      for (const t of WRITE_TABLES) {
        const rows = await db.all<Record<string, unknown>>(`SELECT * FROM ${t}`);
        out[t] = rows.map((r) => JSON.stringify(r)).sort().join('\n');
      }
      return out;
    }
    const changed = (a: Record<string, string>, b: Record<string, string>) => WRITE_TABLES.filter((t) => a[t] !== b[t]);

    async function newSession(mode: 'STANDARD' | 'ENHANCED_SECURITY', schoolDate = nextDate()) {
      const c = must(await post('/v1/sessions', IDS.userOakAdmin, { schoolId: IDS.schoolOak, schoolDate, mode, policyRevision: 1 }), 201, 'session');
      const sessionId = c.sessionId as string;
      must(await post(`/v1/sessions/${sessionId}/start`, IDS.userOakAdmin, { expectedVersion: 1 }), 200, 'start');
      return { sessionId, schoolDate };
    }
    async function dis(sessionId: string, studentId = J) {
      const r = await db.get<{ id: string; version: number; state: string; visit_id: string | null }>(
        'SELECT id, version, state, visit_id FROM student_dismissal WHERE session_id = ? AND student_id = ?',
        [sessionId, studentId],
      );
      assert.ok(r);
      return { id: String(r!.id), version: Number(r!.version), state: String(r!.state), visitId: r!.visit_id ? String(r!.visit_id) : null };
    }
    async function visitRow(visitId: string) {
      const r = await db.get<{ state: string; version: number }>('SELECT state, version FROM vehicle_visit WHERE id = ?', [visitId]);
      assert.ok(r);
      return { state: String(r!.state), version: Number(r!.version) };
    }
    async function makeVisit(sessionId: string, studentIds = [J]) {
      const v = must(
        await post('/v1/visits', IDS.userOakRcc, { sessionId, laneId: 'lane-1', vehicleId: IDS.vehicleOak, studentIds, queueImmediately: true }),
        201,
        'visit',
      );
      return v.visitId as string;
    }
    async function arrival(visitId: string, studentId = J) {
      return post(`/v1/visits/${visitId}/guardian-arrival`, IDS.userOakVerifier, { studentId, guardianUserId: GUARDIAN });
    }
    async function cancelNonCar(visitId: string) {
      return post(`/v1/visits/${visitId}/cancel`, IDS.userOakRcc, { expectedVersion: (await visitRow(visitId)).version, reasonCode: 'all_students_non_car' });
    }
    async function markAbsent(sessionId: string, studentId = J) {
      const d = await dis(sessionId, studentId);
      return post(`/v1/dismissals/${d.id}/mark-absent`, IDS.userOakTeacher, { expectedVersion: d.version });
    }
    async function revert(sessionId: string, studentId = J) {
      const d = await dis(sessionId, studentId);
      return post(`/v1/dismissals/${d.id}/revert`, IDS.userOakAdmin, { expectedVersion: d.version, reasonCode: 'recorded_in_error' });
    }

    type Ctx = {
      state: Terminal;
      sessionId: string;
      visitId: string;
      visitVersion: number;
      dismissalId: string;
      dismissalVersion: number;
      reservationId?: string;
      releaseCommitId?: string;
      batchId?: string;
    };

    /** Enhanced: visit for Jordan -> mark-absent -> cancel(all_students_non_car). Product routes only. */
    async function cancelledCtx(): Promise<Ctx> {
      const { sessionId } = await newSession('ENHANCED_SECURITY');
      const visitId = await makeVisit(sessionId);
      must(await markAbsent(sessionId), 200, 'mark-absent');
      must(await cancelNonCar(visitId), 200, 'cancel');
      const v = await visitRow(visitId);
      assert.equal(v.state, 'cancelled');
      const d = await dis(sessionId);
      return { state: 'cancelled', sessionId, visitId, visitVersion: v.version, dismissalId: d.id, dismissalVersion: d.version };
    }

    /** Enhanced full product flow to pickup_resolved, optionally exit. */
    async function resolvedCtx(thenExit: boolean): Promise<Ctx> {
      const { sessionId } = await newSession('ENHANCED_SECURITY');
      const visitId = await makeVisit(sessionId);
      const batchId = must(await post('/v1/batches', IDS.userOakRcc, { sessionId, laneId: 'lane-1', visitIds: [visitId] }), 201, 'batch').batchId as string;
      must(await post(`/v1/batches/${batchId}/lock`, IDS.userOakRcc, { expectedVersion: 1, physicalOrderConfirmed: true }), 200, 'lock');
      const stage = must(await post(`/v1/batches/${batchId}/stage`, IDS.userOakRcc, { expectedVersion: 2, studentIds: [J] }), 200, 'stage');
      const dismissalId = stage.dismissals[0].dismissalId as string;
      const dV = Number(stage.dismissals[0].version);
      must(await post(`/v1/dismissals/${dismissalId}/acknowledge-staging`, IDS.userOakTeacher, { expectedVersion: dV }), 200, 'ack');
      must(await post(`/v1/dismissals/${dismissalId}/ready`, IDS.userOakTeacher, { expectedVersion: dV + 1 }), 200, 'ready');
      must(await arrival(visitId), 200, 'arrival');
      const rsv = must(await post(`/v1/visits/${visitId}/students/${J}/reserve-release`, IDS.userOakRcc, { sessionId, edgeEpoch: 1 }), 200, 'reserve');
      const reservationId = String(rsv.reservationId);
      must(await post(`/v1/release-reservations/${reservationId}/commit-consumption`, IDS.userOakRcc, {}), 200, 'commit');
      const ver = must(
        await post(`/v1/visits/${visitId}/driver-verifications`, IDS.userOakVerifier, {
          driverPersonId: GUARDIAN,
          approvedMethod: 'visual_match',
          expectedVersion: (await visitRow(visitId)).version,
        }),
        201,
        'verification',
      );
      const ho = must(
        await post(`/v1/dismissals/${dismissalId}/handoff`, IDS.userOakRcc, {
          expectedVersion: (await dis(sessionId)).version,
          visitId,
          verificationId: ver.verificationId,
        }),
        200,
        'handoff',
      );
      const releaseCommitId = String(ho.releaseCommitId);
      must(
        await post(`/v1/dismissals/${dismissalId}/confirm-physical-handoff`, IDS.userOakRcc, {
          expectedVersion: (await dis(sessionId)).version,
          releaseCommitId,
        }),
        200,
        'confirm-physical',
      );
      const bv = Number((await db.get<{ version: number }>('SELECT version FROM batch WHERE id = ?', [batchId]))!.version);
      must(await post(`/v1/batches/${batchId}/authorize-exit`, IDS.userOakRcc, { expectedVersion: bv, staffMovementConfirmation: true }), 200, 'authorize-exit');
      let v = await visitRow(visitId);
      assert.equal(v.state, 'pickup_resolved');
      if (thenExit) {
        must(await post(`/v1/visits/${visitId}/exit`, IDS.userOakRcc, { expectedVersion: v.version, physicalExitConfirmed: true }), 200, 'exit');
        v = await visitRow(visitId);
        assert.equal(v.state, 'exited');
      }
      const d = await dis(sessionId);
      return {
        state: thenExit ? 'exited' : 'pickup_resolved',
        sessionId,
        visitId,
        visitVersion: v.version,
        dismissalId,
        dismissalVersion: d.version,
        reservationId,
        releaseCommitId,
        batchId,
      };
    }

    /** Fixture-only reservation row (no product path reaches a reservation on a cancelled visit). */
    async function fixtureReservation(ctx: Ctx, delegationId: string | null): Promise<string> {
      const id = randomUUID();
      await db.run(
        `INSERT INTO release_reservation
          (id, tenant_id, school_id, session_id, delegation_id, guardian_user_id, student_id, visit_id, authorization_revision, edge_epoch, idempotency_key, expires_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, 1, ?, ?)`,
        [
          id,
          IDS.tenant,
          IDS.schoolOak,
          ctx.sessionId,
          delegationId,
          delegationId ? null : GUARDIAN,
          J,
          ctx.visitId,
          `c3-fixture-${id}`,
          new Date(Date.now() + 600_000).toISOString(),
        ],
      );
      return id;
    }

    before(async () => {
      db = await openTestDb(driver);
      app = await buildApp(db);
      await app.ready();
    });
    after(async () => {
      await app?.close();
      await db?.close();
    });

    const OPS = [
      'reserveVisitRelease',
      'commitReservation',
      'reserveDelegationRelease',
      'commitDelegationConsumption',
      'recordDriverVerification',
      'validateQrPresentation',
      'confirmGuardianArrival',
      'guardianTakeover',
      'authorizeHandoff',
      'confirmPhysicalHandoff',
    ] as const;

    async function fire(op: (typeof OPS)[number], ctx: Ctx): Promise<Inject | null> {
      switch (op) {
        case 'reserveVisitRelease':
          return post(`/v1/visits/${ctx.visitId}/students/${J}/reserve-release`, IDS.userOakRcc, { sessionId: ctx.sessionId, edgeEpoch: 1 });
        case 'commitReservation': {
          // cancelled: a live reservation blocks cancel, so the row is a fixture written AFTER cancel.
          const rid = ctx.state === 'cancelled' ? await fixtureReservation(ctx, null) : ctx.reservationId!;
          return post(`/v1/release-reservations/${rid}/commit-consumption`, IDS.userOakRcc, {});
        }
        case 'reserveDelegationRelease':
          return post(`/v1/delegations/${IDS.delegationJordanActive}/reserve-release`, IDS.userOakRcc, {
            sessionId: ctx.sessionId,
            studentId: J,
            visitId: ctx.visitId,
            authorizationRevision: 1,
            edgeEpoch: 1,
          });
        case 'commitDelegationConsumption': {
          const rid = await fixtureReservation(ctx, IDS.delegationJordanActive);
          return post(`/v1/delegations/${IDS.delegationJordanActive}/commit-consumption`, IDS.userOakRcc, { reservationId: rid });
        }
        case 'recordDriverVerification':
          return post(`/v1/visits/${ctx.visitId}/driver-verifications`, IDS.userOakVerifier, {
            driverPersonId: GUARDIAN,
            approvedMethod: 'visual_match',
            expectedVersion: ctx.visitVersion,
          });
        case 'validateQrPresentation':
          return post('/v1/qr-presentations/validate', IDS.userOakVerifier, { opaqueToken: `c3-synth-${randomUUID()}`, visitId: ctx.visitId });
        case 'confirmGuardianArrival':
          return arrival(ctx.visitId);
        case 'guardianTakeover':
          return post(`/v1/visits/${ctx.visitId}/guardian-takeover`, IDS.userOakRcc, { studentId: J, guardianUserId: GUARDIAN });
        case 'authorizeHandoff':
          return post(`/v1/dismissals/${ctx.dismissalId}/handoff`, IDS.userOakRcc, { expectedVersion: ctx.dismissalVersion, visitId: ctx.visitId });
        case 'confirmPhysicalHandoff':
          if (!ctx.releaseCommitId) return null; // no product or fixture path to a commit on a cancelled visit
          return post(`/v1/dismissals/${ctx.dismissalId}/confirm-physical-handoff`, IDS.userOakRcc, {
            expectedVersion: ctx.dismissalVersion,
            releaseCommitId: ctx.releaseCommitId,
          });
      }
    }

    for (const state of ['cancelled', 'exited', 'pickup_resolved'] as const) {
      it(`INV-TERMINAL-VISIT-NO-AUTH: every Enhanced authorization write on a ${state} visit is 409 INVALID_TRANSITION with zero writes`, async () => {
        const ctx = state === 'cancelled' ? await cancelledCtx() : await resolvedCtx(state === 'exited');
        const results: string[] = [];
        for (const op of OPS) {
          // fixture rows (if any) are written by fire() before the request; snapshot after them.
          let before = await snap();
          let res: Inject | null;
          if (op === 'commitReservation' && state === 'cancelled') {
            const rid = await fixtureReservation(ctx, null);
            before = await snap();
            res = await post(`/v1/release-reservations/${rid}/commit-consumption`, IDS.userOakRcc, {});
          } else if (op === 'commitDelegationConsumption') {
            const rid = await fixtureReservation(ctx, IDS.delegationJordanActive);
            before = await snap();
            res = await post(`/v1/delegations/${IDS.delegationJordanActive}/commit-consumption`, IDS.userOakRcc, { reservationId: rid });
          } else {
            res = await fire(op, ctx);
          }
          if (!res) {
            results.push(`${op}=not-reachable`);
            continue;
          }
          const diff = changed(before, await snap());
          results.push(`${op}=${code(res)}`);
          assert.equal(code(res), '409/INVALID_TRANSITION', `${op} on ${state}: ${res.body}`);
          assert.equal(res.json().message, `Visit is ${state}`, `${op} message`);
          assert.deepEqual(diff, [], `${op} on ${state} wrote ${diff.join(',')}`);
        }
        assert.ok(results.length === OPS.length, results.join(' '));
      });
    }

    it('role check precedes the terminal-visit check (ROLE_DENIED), and WRONG_SCOPE stays for unknown visits', async () => {
      const ctx = await cancelledCtx();
      const before = await snap();
      const teacherHandoff = await post(`/v1/dismissals/${ctx.dismissalId}/handoff`, IDS.userOakTeacher, { expectedVersion: ctx.dismissalVersion, visitId: ctx.visitId });
      assert.equal(code(teacherHandoff), '403/ROLE_DENIED', teacherHandoff.body);
      const teacherReserve = await post(`/v1/visits/${ctx.visitId}/students/${J}/reserve-release`, IDS.userOakTeacher, { sessionId: ctx.sessionId, edgeEpoch: 1 });
      assert.equal(code(teacherReserve), '403/ROLE_DENIED', teacherReserve.body);
      const unknown = await post('/v1/qr-presentations/validate', IDS.userOakVerifier, { opaqueToken: 'c3-synth', visitId: randomUUID() });
      assert.equal(unknown.statusCode, 200, unknown.body);
      assert.equal(unknown.json().reasonCode, 'WRONG_SCOPE');
      assert.deepEqual(changed(before, await snap()).filter((t) => t !== 'idempotency_record'), []);
    });

    it('C2W-STALE-PARTY: arrival -> mark-absent -> cancel -> revert is 409 visit_party_on_cancelled_visit; the stale link never authorizes', async () => {
      const { sessionId } = await newSession('ENHANCED_SECURITY');
      const visitId = await makeVisit(sessionId);
      must(await arrival(visitId), 200, 'arrival');
      must(await markAbsent(sessionId), 200, 'mark-absent');
      must(await cancelNonCar(visitId), 200, 'cancel');
      const before = await snap();
      const rv = await revert(sessionId);
      assert.equal(code(rv), '409/INVALID_STATE', rv.body);
      assert.deepEqual(rv.json().details.blockers, [{ code: 'visit_party_on_cancelled_visit', studentId: J }]);
      const rs = await post(`/v1/visits/${visitId}/students/${J}/reserve-release`, IDS.userOakRcc, { sessionId, edgeEpoch: 1 });
      assert.equal(code(rs), '409/INVALID_TRANSITION', rs.body);
      const vf = await post(`/v1/visits/${visitId}/driver-verifications`, IDS.userOakVerifier, { driverPersonId: GUARDIAN, approvedMethod: 'visual_match' });
      assert.equal(code(vf), '409/INVALID_TRANSITION', vf.body);
      assert.deepEqual(changed(before, await snap()), []);
    });

    it('test S kept: revert after cancel with no party is 200 and clears visit_id; the stale visit_student then refuses reserve/verify/QR', async () => {
      const { sessionId } = await newSession('ENHANCED_SECURITY');
      const visitId = await makeVisit(sessionId);
      must(await markAbsent(sessionId), 200, 'mark-absent');
      must(await cancelNonCar(visitId), 200, 'cancel');
      const rv = await revert(sessionId);
      assert.equal(rv.statusCode, 200, rv.body);
      const d = await dis(sessionId);
      assert.equal(d.state, 'expected');
      assert.equal(d.visitId, null);
      const stale = await db.get<{ n: number }>('SELECT COUNT(*) AS n FROM visit_student WHERE visit_id = ? AND student_id = ?', [visitId, J]);
      assert.equal(Number(stale?.n), 1, 'S1 keeps the historical visit_student row');
      const before = await snap();
      for (const r of [
        await post(`/v1/visits/${visitId}/students/${J}/reserve-release`, IDS.userOakRcc, { sessionId, edgeEpoch: 1 }),
        await post(`/v1/visits/${visitId}/driver-verifications`, IDS.userOakVerifier, { driverPersonId: GUARDIAN, approvedMethod: 'visual_match' }),
        await post('/v1/qr-presentations/validate', IDS.userOakVerifier, { opaqueToken: 'c3-synth-s', visitId }),
        await arrival(visitId),
      ]) {
        assert.equal(code(r), '409/INVALID_TRANSITION', r.body);
      }
      assert.deepEqual(changed(before, await snap()), []);
    });

    it('revert blockers: checkpoint_confirm party on a cancelled visit -> visit_party_on_cancelled_visit only; qr_validate party -> both, in enum order', async () => {
      for (const source of ['checkpoint_confirm', 'qr_validate'] as const) {
        const { sessionId } = await newSession('ENHANCED_SECURITY');
        const visitId = await makeVisit(sessionId);
        must(await markAbsent(sessionId), 200, 'mark-absent');
        must(await cancelNonCar(visitId), 200, 'cancel');
        // Fixture: no product route records a party on a cancelled visit (that is the point of NF-33).
        await db.run(
          `INSERT INTO visit_party (id, tenant_id, school_id, visit_id, student_id, guardian_user_id, delegation_id, actor_id, actor_role, source)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            randomUUID(),
            IDS.tenant,
            IDS.schoolOak,
            visitId,
            J,
            source === 'checkpoint_confirm' ? GUARDIAN : null,
            source === 'qr_validate' ? IDS.delegationJordanActive : null,
            IDS.userOakVerifier,
            'enhanced_verifier',
            source,
          ],
        );
        const before = await snap();
        const rv = await revert(sessionId);
        assert.equal(code(rv), '409/INVALID_STATE', rv.body);
        const expected =
          source === 'qr_validate'
            ? [
                { code: 'qr_presentation_validated', studentId: J },
                { code: 'visit_party_on_cancelled_visit', studentId: J },
              ]
            : [{ code: 'visit_party_on_cancelled_visit', studentId: J }];
        assert.deepEqual(rv.json().details.blockers, expected, source);
        assert.equal(contractErrors('ErrorBody', rv.json()), null);
        assert.deepEqual(changed(before, await snap()), []);
      }
    });

    it('NF-30: UPPER-case path ids on exit, begin-clearing, close, cancel and discard store canonical lower-case ids and target', async () => {
      // exit / begin-clearing / close (Standard car flow)
      const { sessionId, schoolDate } = await newSession('STANDARD');
      const visitId = await makeVisit(sessionId);
      const batchId = must(await post('/v1/batches', IDS.userOakRcc, { sessionId, laneId: 'lane-1', visitIds: [visitId] }), 201, 'batch').batchId as string;
      must(await post(`/v1/batches/${batchId}/lock`, IDS.userOakRcc, { expectedVersion: 1, physicalOrderConfirmed: true }), 200, 'lock');
      const stage = must(await post(`/v1/batches/${batchId}/stage`, IDS.userOakRcc, { expectedVersion: 2, studentIds: [J] }), 200, 'stage');
      const dismissalId = stage.dismissals[0].dismissalId as string;
      const dV = Number(stage.dismissals[0].version);
      must(await post(`/v1/dismissals/${dismissalId}/acknowledge-staging`, IDS.userOakTeacher, { expectedVersion: dV }), 200, 'ack');
      must(await post(`/v1/dismissals/${dismissalId}/ready`, IDS.userOakTeacher, { expectedVersion: dV + 1 }), 200, 'ready');
      await standardPartyFixture(db, visitId, J);
      const ho = must(await post(`/v1/dismissals/${dismissalId}/handoff`, IDS.userOakRcc, { expectedVersion: dV + 2, visitId }), 200, 'handoff');
      must(await post(`/v1/dismissals/${dismissalId}/confirm-physical-handoff`, IDS.userOakRcc, { expectedVersion: dV + 3, releaseCommitId: ho.releaseCommitId }), 200, 'physical');
      const auth = must(await post(`/v1/batches/${batchId}/authorize-exit`, IDS.userOakRcc, { expectedVersion: 3, staffMovementConfirmation: true }), 200, 'auth');
      const V = visitId.toUpperCase();
      const B = batchId.toUpperCase();
      const vv = (await visitRow(visitId)).version;
      const exit = await post(`/v1/visits/${V}/exit`, IDS.userOakRcc, { expectedVersion: vv, physicalExitConfirmed: true }, 'c3-exit-upper');
      assert.equal(exit.statusCode, 200, exit.body);
      const exitReplay = await post(`/v1/visits/${visitId}/exit`, IDS.userOakRcc, { expectedVersion: vv, physicalExitConfirmed: true }, 'c3-exit-upper');
      assert.equal(exitReplay.statusCode, 200, `same key + lower-case id replays (one canonical target): ${exitReplay.body}`);
      const clr = await post(`/v1/batches/${B}/begin-clearing`, IDS.userOakRcc, { expectedVersion: Number(auth.batch.version) }, 'c3-clr-upper');
      assert.equal(clr.statusCode, 200, clr.body);
      const close = await post(`/v1/batches/${B}/close`, IDS.userOakRcc, { expectedVersion: Number(clr.json().version), physicalExitConfirmed: true }, 'c3-close-upper');
      assert.equal(close.statusCode, 200, close.body);
      void schoolDate;

      // cancel (all_students_non_car) and discard
      const s2 = await newSession('STANDARD');
      const v2 = await makeVisit(s2.sessionId);
      const b2 = must(await post('/v1/batches', IDS.userOakRcc, { sessionId: s2.sessionId, laneId: 'lane-1', visitIds: [v2] }), 201, 'batch2').batchId as string;
      must(await markAbsent(s2.sessionId), 200, 'mark-absent');
      const cx = await post(`/v1/visits/${v2.toUpperCase()}/cancel`, IDS.userOakRcc, { expectedVersion: (await visitRow(v2)).version, reasonCode: 'all_students_non_car' }, 'c3-cancel-upper');
      assert.equal(cx.statusCode, 200, cx.body);
      const bv2 = Number((await db.get<{ version: number }>('SELECT version FROM batch WHERE id = ?', [b2]))!.version);
      const dc = await post(`/v1/batches/${b2.toUpperCase()}/discard`, IDS.userOakRcc, { expectedVersion: bv2 }, 'c3-discard-upper');
      assert.equal(dc.statusCode, 200, dc.body);

      const expectEntity: Record<string, string> = {
        'visit.exited': visitId,
        'batch.clearing_started': batchId,
        'batch.closed': batchId,
        'visit.cancelled': v2,
        'batch.discarded': b2,
      };
      for (const [action, id] of Object.entries(expectEntity)) {
        const audits = await db.all<{ entity_id: string }>('SELECT entity_id FROM audit_event WHERE action = ? AND entity_id = ?', [action, id]);
        assert.equal(audits.length, 1, `${action} audit entity_id canonical`);
        const upperAudits = await db.all<{ entity_id: string }>('SELECT entity_id FROM audit_event WHERE action = ? AND entity_id = ?', [action, id.toUpperCase()]);
        assert.equal(upperAudits.length, 0, `${action} no upper-case audit entity_id`);
        const outbox = await db.all<{ aggregate_id: string }>('SELECT aggregate_id FROM outbox_event WHERE event_type = ? AND aggregate_id = ?', [action, id]);
        assert.equal(outbox.length, 1, `${action} outbox aggregate_id canonical`);
        const payload = (await outboxPayloads(db, action)).find((p) => p.visitId === id || p.batchId === id);
        assert.ok(payload, `${action} payload carries the canonical id`);
      }
      const targets = await db.all<{ target: string }>(
        `SELECT target FROM idempotency_record WHERE key IN ('c3-exit-upper','c3-clr-upper','c3-close-upper','c3-cancel-upper','c3-discard-upper')`,
      );
      assert.equal(targets.length, 5);
      for (const t of targets) assert.equal(String(t.target), String(t.target).toLowerCase(), `target ${t.target} lower-case`);
    });

    it('NF-31: batch.closed audit reason batch_closed_exit_confirmed; payload validates against the closed schema (visitIds sorted, no visitCount)', async () => {
      const closed = (await outboxPayloads(db, 'batch.closed')).at(-1);
      assert.ok(closed, 'run after the NF-30 close');
      assert.equal(batchClosedSchema(closed), true, JSON.stringify(batchClosedSchema.errors));
      assert.equal(batchClosedSchema(batchClosedFixture.payload), true, 'fixture oracle validates');
      assert.deepEqual(Object.keys(closed!).sort(), Object.keys(batchClosedFixture.payload).sort(), 'same key set as fixture oracle');
      assert.equal(closed!.reasonCode, 'batch_closed_exit_confirmed');
      assert.equal('visitCount' in closed!, false);
      const ids = closed!.visitIds as string[];
      const members = await db.all<{ visit_id: string }>('SELECT visit_id FROM batch_visit WHERE batch_id = ?', [closed!.batchId as string]);
      assert.deepEqual(ids, members.map((m) => String(m.visit_id)).sort());
      assert.deepEqual(ids, [...ids].sort());
      for (const f of ['releasesStudent', 'clearsHolds', 'resolvesCases', 'grantsGuardianAuthority', 'writesSignalState']) assert.equal(closed![f], false, f);
      assert.equal(closed!.physicalExitConfirmed, true);
      assert.equal(closed!.fromState, 'clearing');
      assert.equal(closed!.toState, 'closed');
      const cat = auditCatalog.events.find((e) => e.action === 'batch.closed')!;
      const audit = await db.get<{ reason: string; after_state: unknown; after_state_json?: unknown }>(
        'SELECT * FROM audit_event WHERE action = ? AND entity_id = ?',
        ['batch.closed', closed!.batchId as string],
      );
      assert.ok(audit);
      assert.equal(audit!.reason, cat.reason);
      assert.equal(audit!.reason, 'batch_closed_exit_confirmed');
      const rawAfter = (audit as Record<string, unknown>).after_state ?? (audit as Record<string, unknown>).after_state_json;
      const after = typeof rawAfter === 'string' ? JSON.parse(rawAfter) : rawAfter;
      assert.deepEqual(Object.keys(after as object).sort(), [...cat.afterStateKeys].sort());
      assert.deepEqual(RAW_AUDIT_EMITTER_ALLOWED_KEYS['batch.closed.after_state'], cat.afterStateKeys);
      assert.equal((after as { visitCount: number }).visitCount, ids.length);
    });

    if (driver === 'pg') {
      const ROUNDS = 8;
      it('pg races: revert vs reserve on the cancelled visit, revert vs guardian-arrival, cancel vs driver-verification: no write on a terminal visit, 0 5xx', async () => {
        const tally: Record<string, number> = {};
        const bump = (k: string) => (tally[k] = (tally[k] ?? 0) + 1);
        for (let i = 0; i < ROUNDS; i++) {
          // (a) revert vs reserve after a no-party cancel (stale visit_student, binding being cleared)
          const a = await newSession('ENHANCED_SECURITY');
          const va = await makeVisit(a.sessionId);
          must(await markAbsent(a.sessionId), 200, 'mark-absent a');
          must(await cancelNonCar(va), 200, 'cancel a');
          const [rv, rs] = await Promise.all([
            revert(a.sessionId),
            post(`/v1/visits/${va}/students/${J}/reserve-release`, IDS.userOakRcc, { sessionId: a.sessionId, edgeEpoch: 1 }),
          ]);
          bump(`a:revert=${code(rv)}|reserve=${code(rs)}`);
          assert.ok(rv.statusCode < 500 && rs.statusCode < 500);
          assert.equal(code(rs), '409/INVALID_TRANSITION', rs.body);
          const nRes = await db.get<{ n: number }>('SELECT COUNT(*) AS n FROM release_reservation WHERE visit_id = ?', [va]);
          assert.equal(Number(nRes?.n), 0);

          // (b) revert vs guardian-arrival on the cancelled visit
          const b = await newSession('ENHANCED_SECURITY');
          const vb = await makeVisit(b.sessionId);
          must(await markAbsent(b.sessionId), 200, 'mark-absent b');
          must(await cancelNonCar(vb), 200, 'cancel b');
          const [rv2, ar] = await Promise.all([revert(b.sessionId), arrival(vb)]);
          bump(`b:revert=${code(rv2)}|arrival=${code(ar)}`);
          assert.ok(rv2.statusCode < 500 && ar.statusCode < 500);
          assert.equal(code(ar), '409/INVALID_TRANSITION', ar.body);
          assert.equal(rv2.statusCode, 200, rv2.body);
          const nParty = await db.get<{ n: number }>('SELECT COUNT(*) AS n FROM visit_party WHERE visit_id = ?', [vb]);
          assert.equal(Number(nParty?.n), 0);

          // (c) cancel vs driver-verification (student absent; whichever runs, nothing is verified)
          const c = await newSession('ENHANCED_SECURITY');
          const vc = await makeVisit(c.sessionId);
          must(await markAbsent(c.sessionId), 200, 'mark-absent c');
          const [cx, vf] = await Promise.all([
            cancelNonCar(vc),
            post(`/v1/visits/${vc}/driver-verifications`, IDS.userOakVerifier, { driverPersonId: GUARDIAN, approvedMethod: 'visual_match' }),
          ]);
          bump(`c:cancel=${code(cx)}|verify=${code(vf)}`);
          assert.ok(cx.statusCode < 500 && vf.statusCode < 500);
          assert.equal(cx.statusCode, 200, cx.body);
          assert.ok(['409/INVALID_TRANSITION', '409/STUDENT_UNAVAILABLE'].includes(code(vf)), vf.body);
          const nVer = await db.get<{ n: number }>('SELECT COUNT(*) AS n FROM driver_verification WHERE visit_id = ?', [vc]);
          assert.equal(Number(nVer?.n), 0);
        }
        console.log('[P2-131c3 pg race tally]', JSON.stringify(tally));
      });
    }
  });
}
