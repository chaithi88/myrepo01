// @vitest-environment node
/**
 * TASK-P2-131r real-API tests for contract P2-131a (ADR-014, main d15d9b75) whose Backend work
 * (P2-131b/c) has NOT landed on this base. Each block is gated by a live capability probe, never
 * skipped silently (p2096pending / p2124pending pattern):
 *
 *  (A) POST /v1/visits/{visitId}/exit                      probe HAS_VISIT_EXIT
 *  (B) POST /v1/batches/{batchId}/begin-clearing + /close  probe HAS_BATCH_ROUTES
 *  (C) roster provisioning at start + classroom mark-absent / dismiss-other-method (bus) rows shown
 *      by the RCC as dispositions; STUDENT_UNAVAILABLE on car pickup     probe HAS_DISPOSITIONS
 *
 * Without the feature and without RCC_EXPECT_P2131BC=1: a "PENDING Backend P2-131b/c ..." line is
 * printed and the block reports it.todo (vitest counts todo, not passed). With the flag the real
 * tests run and fail hard if the routes are missing.
 *
 * In-process cloud-api on 127.0.0.1, OS-assigned port (never 4000 / 5173 / 5432). Synthetic seed.
 * userOakRcc keeps rcc_operator + pickup_staff only. Test-local rows are inserted directly (setup
 * only). The RCC never records a disposition; the classroom_staff calls below are TEST-ONLY setup
 * through the contract route, as Teacher would. No server code is changed. Dates: unusedSchoolDate.
 */
import { afterAll, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { openCloudDb } from '../../../services/cloud-api/src/db/client.js';
import { seedSyntheticFixture } from '../../../services/cloud-api/src/db/seed.js';
import { IDS } from '../../../services/cloud-api/src/db/ids.js';
import { buildApp } from '../../../services/cloud-api/src/app.js';
import { CloudApiClient, CloudApiError } from '../src/api/client.js';
import type { DismissalDto } from '../src/api/types.js';
import {
  classifyReconError,
  explainReconError,
  planBatchBeginClearing,
  planBatchClose,
  planVisitExit,
  summarizeReconciliation,
} from '../src/lib/reconciliation.js';
import { canRecordDispositionInRcc, dispositionKind, dispositionLabel } from '../src/lib/dispositions.js';
import { isAvailableForCarPickup } from '../src/lib/releaseAccounting.js';
import { classifyLiveError } from '../src/lib/liveErrorClass.js';
import { planSessionClose } from '../src/lib/sessionClose.js';
import { unusedSchoolDate } from './unusedSchoolDate.js';
import { settleProvisionedRoster } from './rosterSetup.js';
import { standardPartyFixture } from '../../../services/cloud-api/test/helpers/standardPartyFixture.js';

const db = await openCloudDb({ filePath: null, seed: seedSyntheticFixture });
const app = await buildApp(db);
await app.listen({ host: '127.0.0.1', port: 0 });
const port = (app.server.address() as AddressInfo).port;
if ([4000, 5173, 5432].includes(port)) throw new Error(`refusing reserved port ${port}`);
const baseUrl = `http://127.0.0.1:${port}`;
const as = (actorId: string) => new CloudApiClient({ baseUrl, actorId, schoolId: IDS.schoolOak });
const rcc = as(IDS.userOakRcc);
const admin = as(IDS.userOakAdmin);
const teacher = as(IDS.userOakTeacher);
const key = (p: string) => `${p}-${randomUUID()}`;

afterAll(async () => {
  await app.close();
  await db.close();
});

async function apiError(p: Promise<unknown>): Promise<CloudApiError> {
  const err = await p.then(
    () => null,
    (e: unknown) => e,
  );
  expect(err).toBeInstanceOf(CloudApiError);
  return err as CloudApiError;
}

/** A route exists when an unknown id gets the contract's own not-found code (not a framework 404). */
async function routePresent(p: Promise<unknown>, notFoundCode: string): Promise<boolean> {
  const err = await p.then(
    () => null,
    (e: unknown) => e,
  );
  if (!(err instanceof CloudApiError)) return true;
  if (err.status !== 404) return true;
  return err.code === notFoundCode;
}

async function startedSession(): Promise<string> {
  const created = await admin.createSession({
    schoolId: IDS.schoolOak,
    schoolDate: unusedSchoolDate(),
    mode: 'STANDARD',
    policyRevision: 1,
  });
  await admin.startSession(created.sessionId, created.version);
  return created.sessionId;
}

async function insertVisit(sessionId: string, state: string, studentIds: string[]): Promise<string> {
  const id = randomUUID();
  await db.run(
    `INSERT INTO vehicle_visit (id, tenant_id, school_id, session_id, lane_id, vehicle_id, family_id, state, version)
     VALUES (?, ?, ?, ?, 'lane-1', ?, ?, ?, 1)`,
    [id, IDS.tenant, IDS.schoolOak, sessionId, IDS.vehicleOak, IDS.familyOak, state],
  );
  for (const sid of studentIds) {
    await db.run(`INSERT INTO visit_student (visit_id, student_id) VALUES (?, ?)`, [id, sid]);
  }
  return id;
}

async function insertBatch(sessionId: string, state: string, visitIds: string[]): Promise<string> {
  const id = randomUUID();
  await db.run(
    `INSERT INTO batch (id, tenant_id, school_id, session_id, lane_id, state, version) VALUES (?, ?, ?, ?, 'lane-1', ?, 1)`,
    [id, IDS.tenant, IDS.schoolOak, sessionId, state],
  );
  let ordinal = 1;
  for (const v of visitIds) {
    await db.run(`INSERT INTO batch_visit (batch_id, visit_id, ordinal) VALUES (?, ?, ?)`, [id, v, ordinal++]);
  }
  return id;
}

/** Bind a student's row (provisioned or not) to a visit in a given state. Setup only. */
async function setDismissal(sessionId: string, studentId: string, state: string, visitId: string | null): Promise<string> {
  const existing = await db.all<{ id: string }>(
    `SELECT id FROM student_dismissal WHERE session_id = ? AND student_id = ?`,
    [sessionId, studentId],
  );
  if (existing[0]) {
    await db.run(`UPDATE student_dismissal SET state = ?, visit_id = ? WHERE id = ?`, [state, visitId, existing[0].id]);
    return existing[0].id;
  }
  const id = randomUUID();
  await db.run(
    `INSERT INTO student_dismissal (id, tenant_id, school_id, session_id, student_id, visit_id, state, version)
     VALUES (?, ?, ?, ?, ?, ?, ?, 1)`,
    [id, IDS.tenant, IDS.schoolOak, sessionId, studentId, visitId, state],
  );
  return id;
}

async function snapshot(sessionId: string) {
  const snap = await rcc.getSessionSnapshot(sessionId);
  if (!snap) throw new Error('snapshot 304 without etag');
  return snap;
}

// ---- capability probes (unknown ids; nothing is written) ----
const ZERO = '00000000-0000-4000-8000-0000000131f0';
const HAS_VISIT_EXIT = await routePresent(
  rcc.exitVisit(ZERO, { expectedVersion: 1, physicalExitConfirmed: true }, key('probe-visit-exit')),
  'VISIT_NOT_FOUND',
);
const HAS_BATCH_ROUTES =
  (await routePresent(rcc.beginBatchClearing(ZERO, { expectedVersion: 1 }, key('probe-bc')), 'BATCH_NOT_FOUND')) &&
  (await routePresent(rcc.closeBatch(ZERO, { expectedVersion: 1, physicalExitConfirmed: true }, key('probe-bclose')), 'BATCH_NOT_FOUND'));
const HAS_DISPOSITIONS =
  (await routePresent(teacher.markDismissalAbsent(ZERO, { expectedVersion: 1 }, key('probe-absent')), 'DISMISSAL_NOT_FOUND')) &&
  (await routePresent(
    teacher.dismissOtherMethod(ZERO, { expectedVersion: 1, method: 'bus' }, key('probe-other')),
    'DISMISSAL_NOT_FOUND',
  ));

// Provisioning probe: a freshly started session already carries its roster rows (ADR-014 R2).
const probeStart = await startedSession();
const HAS_PROVISIONING = ((await rcc.getSessionSnapshot(probeStart))?.dismissals.length ?? 0) > 0;

const FORCE = process.env.RCC_EXPECT_P2131BC === '1';
const RUN_A = HAS_VISIT_EXIT || FORCE;
const RUN_B = HAS_BATCH_ROUTES || FORCE;
const RUN_C = (HAS_DISPOSITIONS && HAS_PROVISIONING) || FORCE;
const PENDING_A =
  'PENDING Backend P2-131b/c: POST /v1/visits/{visitId}/exit (P2-131a §2.3) not served by this server; set RCC_EXPECT_P2131BC=1 to force';
const PENDING_B =
  'PENDING Backend P2-131b/c: POST /v1/batches/{batchId}/begin-clearing and /close (P2-131a §2.4-2.5) not served by this server; set RCC_EXPECT_P2131BC=1 to force';
const PENDING_C =
  'PENDING Backend P2-131b/c: mark-absent / dismiss-other-method + roster provisioning (P2-131a §2.1-2.2, R2) not served by this server; set RCC_EXPECT_P2131BC=1 to force';
console.log(
  `[p2131rpending] probe port=${port} driver=${process.env.CLOUD_DB_DRIVER ?? 'sqljs'} visitExit=${HAS_VISIT_EXIT ? 'present' : 'absent'} ` +
    `batchRoutes=${HAS_BATCH_ROUTES ? 'present' : 'absent'} dispositions=${HAS_DISPOSITIONS ? 'present' : 'absent'} provisioning=${HAS_PROVISIONING ? 'present' : 'absent'}${FORCE ? ' FORCED' : ''}`,
);
if (!RUN_A) console.log(`[p2131rpending] ${PENDING_A}`);
if (!RUN_B) console.log(`[p2131rpending] ${PENDING_B}`);
if (!RUN_C) console.log(`[p2131rpending] ${PENDING_C}`);

describe('P2-131r harness (always runs)', () => {
  it('ephemeral port; userOakRcc roles unchanged; RCC renders no recording control', async () => {
    expect([4000, 5173, 5432]).not.toContain(port);
    const me = await rcc.me();
    const roles = me.memberships.find((m) => m.schoolId === IDS.schoolOak)!.roles.slice().sort();
    expect(roles).toEqual(['pickup_staff', 'rcc_operator']);
    expect(canRecordDispositionInRcc(roles)).toBe(false);
  });
});

// ---------------------------------------------------------------------------------------------
// Live helpers (Backend P2-131b/c, verified against 1902b424). Setup that the contract has no RCC
// route for goes through the product routes the Teacher/RCC would use; plans are test rows.

async function putPlan(studentId: string, planDate: string, method: 'car' | 'bus' | 'walker'): Promise<void> {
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

async function rowOf(sessionId: string, studentId: string): Promise<DismissalDto> {
  const r = (await snapshot(sessionId)).dismissals.find((d) => d.studentId === studentId);
  if (!r) throw new Error(`no dismissal row for ${studentId} (ADR-014 R2 provisioning)`);
  return r;
}

async function signalCount(): Promise<number> {
  return Number((await db.get<{ c: number }>(`SELECT COUNT(*) AS c FROM signal_command`))?.c ?? 0);
}

/** Existing product routes only: car visit -> batch -> lock -> stage -> ack -> ready -> handoff -> confirm -> authorize-exit. */
async function carToExitAuthorized(sessionId: string, studentId: string) {
  const visit = await rcc.createVisit({
    sessionId,
    laneId: 'lane-1',
    vehicleId: IDS.vehicleOak,
    studentIds: [studentId],
    queueImmediately: true,
  } as never);
  const visitId = (visit as { visitId: string }).visitId;
  const batch = await rcc.request<{ batchId: string }>('POST', '/v1/batches', {
    body: { sessionId, laneId: 'lane-1', visitIds: [visitId] },
    idempotencyKey: key('batch-create'),
  });
  const batchId = batch.batchId;
  await rcc.request('POST', `/v1/batches/${batchId}/lock`, {
    body: { expectedVersion: 1, physicalOrderConfirmed: true },
    idempotencyKey: key('batch-lock'),
  });
  const stage = await rcc.request<{ dismissals: Array<{ dismissalId: string; version: number }> }>(
    'POST',
    `/v1/batches/${batchId}/stage`,
    { body: { expectedVersion: 2, studentIds: [studentId] }, idempotencyKey: key('batch-stage') },
  );
  const dismissalId = stage.dismissals[0]!.dismissalId;
  const v0 = Number(stage.dismissals[0]!.version);
  await teacher.request('POST', `/v1/dismissals/${dismissalId}/acknowledge-staging`, {
    body: { expectedVersion: v0 },
    idempotencyKey: key('ack'),
  });
  await teacher.request('POST', `/v1/dismissals/${dismissalId}/ready`, {
    body: { expectedVersion: v0 + 1 },
    idempotencyKey: key('ready'),
  });
  await standardPartyFixture(db, visitId, studentId);
  const handoff = await rcc.request<{ releaseCommitId: string }>('POST', `/v1/dismissals/${dismissalId}/handoff`, {
    body: { expectedVersion: v0 + 2, visitId },
    idempotencyKey: key('handoff'),
  });
  await rcc.request('POST', `/v1/dismissals/${dismissalId}/confirm-physical-handoff`, {
    body: { expectedVersion: v0 + 3, releaseCommitId: handoff.releaseCommitId },
    idempotencyKey: key('confirm'),
  });
  const auth = await rcc.request<{ batch: { state: string; version: number } }>('POST', `/v1/batches/${batchId}/authorize-exit`, {
    body: { expectedVersion: 3, staffMovementConfirmation: true },
    idempotencyKey: key('authorize-exit'),
  });
  expect(auth.batch.state).toBe('exit_authorized');
  return { visitId, batchId, dismissalId, batchVersion: Number(auth.batch.version) };
}

const RCC_ROLES = ['rcc_operator', 'pickup_staff'];

describe('P2-131r (A) visit exit — hard assertions against the live server', () => {
  if (!RUN_A) {
    it.todo(PENDING_A);
    return;
  }

  it('rcc_operator exits a pickup_resolved visit through the RCC plan; replay with the same key is the stored response; the student and signals are untouched', async () => {
    const sid = await startedSession();
    const car = await carToExitAuthorized(sid, IDS.studentJordan);
    const before = await rowOf(sid, IDS.studentJordan);
    expect(before.state).toBe('handed_over');
    const signalsBefore = await signalCount();

    const snap = await snapshot(sid);
    const visit = snap.visits.find((v) => v.visitId === car.visitId)!;
    expect(visit.state).toBe('pickup_resolved');
    const plan = planVisitExit({
      roles: RCC_ROLES,
      sessionStatus: snap.session.status,
      visit,
      batches: snap.batches,
      dismissals: snap.dismissals,
      physicalExitConfirmed: true,
    });
    if (!plan.send) throw new Error(plan.message);
    expect(plan.body).toEqual({ expectedVersion: visit.version, physicalExitConfirmed: true });
    const k = key('visit-exit');
    const res = await rcc.exitVisit(car.visitId, plan.body, k);
    expect(res.visitId).toBe(car.visitId);
    expect(res.state).toBe('exited');
    expect(res.version).toBe(plan.body.expectedVersion + 1);
    const replay = await rcc.exitVisit(car.visitId, plan.body, k);
    expect({ state: replay.state, version: replay.version }).toEqual({ state: 'exited', version: res.version });

    const after = await rowOf(sid, IDS.studentJordan);
    expect({ state: after.state, version: after.version }).toEqual({ state: before.state, version: before.version });
    expect(await signalCount()).toBe(signalsBefore); // exit writes no signal command
    // The snapshot now shows the visit exited; the RCC plan refuses a second exit locally.
    const snap2 = await snapshot(sid);
    expect(snap2.visits.find((v) => v.visitId === car.visitId)!.state).toBe('exited');
    expect(
      planVisitExit({
        roles: RCC_ROLES,
        sessionStatus: snap2.session.status,
        visit: snap2.visits.find((v) => v.visitId === car.visitId)!,
        batches: snap2.batches,
        dismissals: snap2.dismissals,
        physicalExitConfirmed: true,
      }).send,
    ).toBe(false);
  });

  it('refusal codes on exit: ROLE_DENIED (admin, teacher), VALIDATION (missing / extra key), EXIT_NOT_CONFIRMED, VERSION_CONFLICT, IDEMPOTENCY_KEY_REUSE, INVALID_TRANSITION after exit, VISIT_NOT_FOUND', async () => {
    const sid = await startedSession();
    const car = await carToExitAuthorized(sid, IDS.studentJordan);
    const v = (await snapshot(sid)).visits.find((x) => x.visitId === car.visitId)!;
    const good = { expectedVersion: v.version, physicalExitConfirmed: true as const };

    for (const [who, c] of [['school_admin', admin], ['classroom_staff', teacher]] as const) {
      const denied = await apiError(c.exitVisit(car.visitId, good, key('ve')));
      expect([denied.status, denied.code], who).toEqual([403, 'ROLE_DENIED']);
      expect(classifyReconError(denied)).toBe('denied');
    }

    const raw = (body: unknown, idem = key('ve-raw')) =>
      apiError(rcc.request('POST', `/v1/visits/${car.visitId}/exit`, { body, idempotencyKey: idem }));
    const missing = await raw({ expectedVersion: v.version });
    expect([missing.status, missing.code]).toEqual([422, 'VALIDATION']);
    expect(classifyReconError(missing)).toBe('refusal');
    const notBool = await raw({ expectedVersion: v.version, physicalExitConfirmed: 'yes' });
    expect([notBool.status, notBool.code]).toEqual([422, 'VALIDATION']);
    const extra = await raw({ ...good, plate: 'SYN123' });
    expect([extra.status, extra.code]).toEqual([422, 'VALIDATION']);
    const notConfirmed = await raw({ expectedVersion: v.version, physicalExitConfirmed: false });
    expect([notConfirmed.status, notConfirmed.code]).toEqual([400, 'EXIT_NOT_CONFIRMED']);
    expect(explainReconError(notConfirmed)).toMatch(/^EXIT_NOT_CONFIRMED: Physical exit was not confirmed\./);

    const stale = await apiError(rcc.exitVisit(car.visitId, { expectedVersion: v.version + 40, physicalExitConfirmed: true }, key('ve')));
    expect([stale.status, stale.code]).toEqual([409, 'VERSION_CONFLICT']);
    expect(classifyReconError(stale)).toBe('conflict');
    expect(explainReconError(stale)).toMatch(/Refresh before trying again\.$/);

    const nf = await apiError(rcc.exitVisit(ZERO, good, key('ve')));
    expect([nf.status, nf.code]).toEqual([404, 'VISIT_NOT_FOUND']);

    // Nothing was written by any refusal above.
    expect((await snapshot(sid)).visits.find((x) => x.visitId === car.visitId)!.state).toBe('pickup_resolved');

    const k = key('ve-reuse');
    await rcc.exitVisit(car.visitId, good, k);
    const reuse = await apiError(rcc.exitVisit(car.visitId, { expectedVersion: v.version + 1, physicalExitConfirmed: true }, k));
    expect([reuse.status, reuse.code]).toEqual([409, 'IDEMPOTENCY_KEY_REUSE']);
    expect(classifyReconError(reuse)).toBe('refusal'); // not a stale-version conflict
    const again = await apiError(rcc.exitVisit(car.visitId, { expectedVersion: v.version + 1, physicalExitConfirmed: true }, key('ve')));
    expect(again.status).toBe(409);
    expect(['INVALID_TRANSITION', 'VERSION_CONFLICT']).toContain(again.code);
  });

  it('BATCH_UNRESOLVED (refusal) when a bound student is not terminal; INVALID_STATE (refusal) when the batch is not exit_authorized/clearing', async () => {
    const sid = await startedSession();
    const vid = await insertVisit(sid, 'pickup_resolved', [IDS.studentJordan]);
    await insertBatch(sid, 'exit_authorized', [vid]);
    await setDismissal(sid, IDS.studentJordan, 'ready_for_pickup', vid);
    const unresolved = await apiError(rcc.exitVisit(vid, { expectedVersion: 1, physicalExitConfirmed: true }, key('ve')));
    expect([unresolved.status, unresolved.code]).toEqual([409, 'BATCH_UNRESOLVED']);
    expect(classifyReconError(unresolved)).toBe('refusal');
    expect(explainReconError(unresolved).startsWith('BATCH_UNRESOLVED: ')).toBe(true);
    expect((await snapshot(sid)).visits.find((x) => x.visitId === vid)!.state).toBe('pickup_resolved');

    const vid2 = await insertVisit(sid, 'pickup_resolved', [IDS.studentBob]);
    await insertBatch(sid, 'locked', [vid2]);
    await setDismissal(sid, IDS.studentBob, 'handed_over', vid2);
    const wrongBatch = await apiError(rcc.exitVisit(vid2, { expectedVersion: 1, physicalExitConfirmed: true }, key('ve')));
    expect([wrongBatch.status, wrongBatch.code]).toEqual([409, 'INVALID_STATE']);
    expect(classifyReconError(wrongBatch)).toBe('refusal');
  });
});

describe('P2-131r (B) batch begin-clearing and close — hard assertions against the live server', () => {
  if (!RUN_B) {
    it.todo(PENDING_B);
    return;
  }

  it('begin-clearing -> close refused while a visit is open (RECONCILIATION_INCOMPLETE) -> exit -> close; replays are stored; no signals; the session stays active and RCC cannot close it', async () => {
    const sid = await startedSession();
    const car = await carToExitAuthorized(sid, IDS.studentJordan);
    const signalsBefore = await signalCount();

    let snap = await snapshot(sid);
    const clearPlan = planBatchBeginClearing({
      roles: RCC_ROLES,
      sessionStatus: snap.session.status,
      batch: snap.batches.find((b) => b.batchId === car.batchId)!,
      visits: snap.visits,
    });
    if (!clearPlan.send) throw new Error(clearPlan.message);
    expect(clearPlan.body).toEqual({ expectedVersion: car.batchVersion });
    const k = key('batch-begin-clearing');
    const cleared = await rcc.beginBatchClearing(car.batchId, clearPlan.body, k);
    expect(cleared.state).toBe('clearing');
    expect(cleared.version).toBe(car.batchVersion + 1);
    const clrReplay = await rcc.beginBatchClearing(car.batchId, clearPlan.body, k);
    expect({ state: clrReplay.state, version: clrReplay.version }).toEqual({ state: 'clearing', version: cleared.version });

    const early = await apiError(rcc.closeBatch(car.batchId, { expectedVersion: cleared.version, physicalExitConfirmed: true }, key('bclose')));
    expect([early.status, early.code]).toEqual([409, 'RECONCILIATION_INCOMPLETE']);
    expect(classifyReconError(early)).toBe('refusal');
    snap = await snapshot(sid);
    expect(snap.batches.find((b) => b.batchId === car.batchId)!.state).toBe('clearing'); // refusal wrote nothing

    const exitPlan = planVisitExit({
      roles: RCC_ROLES,
      sessionStatus: snap.session.status,
      visit: snap.visits.find((x) => x.visitId === car.visitId)!,
      batches: snap.batches,
      dismissals: snap.dismissals,
      physicalExitConfirmed: true,
    });
    if (!exitPlan.send) throw new Error(exitPlan.message);
    await rcc.exitVisit(car.visitId, exitPlan.body, key('visit-exit'));

    snap = await snapshot(sid);
    const closePlan = planBatchClose({
      roles: RCC_ROLES,
      sessionStatus: snap.session.status,
      batch: snap.batches.find((b) => b.batchId === car.batchId)!,
      visits: snap.visits,
      physicalExitConfirmed: true,
    });
    if (!closePlan.send) throw new Error(closePlan.message);
    expect(closePlan.body).toEqual({ expectedVersion: cleared.version, physicalExitConfirmed: true });
    const kc = key('batch-close');
    const closed = await rcc.closeBatch(car.batchId, closePlan.body, kc);
    expect(closed.state).toBe('closed');
    expect(closed.visitIds).toEqual([car.visitId]);
    const closeReplay = await rcc.closeBatch(car.batchId, closePlan.body, kc);
    expect({ state: closeReplay.state, version: closeReplay.version }).toEqual({ state: 'closed', version: closed.version });

    snap = await snapshot(sid);
    expect(snap.session.status).toBe('active'); // batch close is not the session close
    expect(snap.dismissals.find((d) => d.studentId === IDS.studentJordan)!.state).toBe('handed_over');
    expect(await signalCount()).toBe(signalsBefore);
    const sessionPlan = planSessionClose({
      roles: RCC_ROLES,
      sessionId: sid,
      sessionStatus: snap.session.status,
      serverVersion: snap.session.version,
      reconciliationReportId: randomUUID(),
      unresolvedCaseIds: [],
      acknowledgements: [],
    });
    expect(sessionPlan.send).toBe(false);

    // A closed batch cannot clear or close again (refusal, not a stale-version conflict).
    const reclear = await apiError(rcc.beginBatchClearing(car.batchId, { expectedVersion: closed.version }, key('bc')));
    expect([reclear.status, reclear.code]).toEqual([409, 'INVALID_TRANSITION']);
    expect(classifyReconError(reclear)).toBe('refusal');
    const reclose = await apiError(rcc.closeBatch(car.batchId, { expectedVersion: closed.version, physicalExitConfirmed: true }, key('bclose')));
    expect([reclose.status, reclose.code]).toEqual([409, 'INVALID_TRANSITION']);
  });

  it('refusal codes on begin-clearing / close: ROLE_DENIED, VALIDATION, EXIT_NOT_CONFIRMED, VERSION_CONFLICT, IDEMPOTENCY_KEY_REUSE, BATCH_NOT_FOUND, close before clearing', async () => {
    const sid = await startedSession();
    const vid = await insertVisit(sid, 'exited', []);
    const bid = await insertBatch(sid, 'exit_authorized', [vid]);

    for (const [who, c] of [['school_admin', admin], ['classroom_staff', teacher]] as const) {
      const d1 = await apiError(c.beginBatchClearing(bid, { expectedVersion: 1 }, key('bc')));
      expect([d1.status, d1.code], who).toEqual([403, 'ROLE_DENIED']);
    }
    const rawClear = (body: unknown) => apiError(rcc.request('POST', `/v1/batches/${bid}/begin-clearing`, { body, idempotencyKey: key('bc-raw') }));
    const extraClear = await rawClear({ expectedVersion: 1, physicalExitConfirmed: true });
    expect([extraClear.status, extraClear.code]).toEqual([422, 'VALIDATION']);

    const closeBeforeClearing = await apiError(rcc.closeBatch(bid, { expectedVersion: 1, physicalExitConfirmed: true }, key('bclose')));
    expect([closeBeforeClearing.status, closeBeforeClearing.code]).toEqual([409, 'INVALID_TRANSITION']);
    const staleClear = await apiError(rcc.beginBatchClearing(bid, { expectedVersion: 77 }, key('bc')));
    expect([staleClear.status, staleClear.code]).toEqual([409, 'VERSION_CONFLICT']);
    expect(classifyReconError(staleClear)).toBe('conflict');

    const k = key('bc-reuse');
    const cleared = await rcc.beginBatchClearing(bid, { expectedVersion: 1 }, k);
    expect(cleared.state).toBe('clearing');
    const reuse = await apiError(rcc.beginBatchClearing(bid, { expectedVersion: 2 }, k));
    expect([reuse.status, reuse.code]).toEqual([409, 'IDEMPOTENCY_KEY_REUSE']);
    expect(classifyReconError(reuse)).toBe('refusal');

    const d2 = await apiError(admin.closeBatch(bid, { expectedVersion: cleared.version, physicalExitConfirmed: true }, key('bclose')));
    expect([d2.status, d2.code]).toEqual([403, 'ROLE_DENIED']);
    const rawClose = (body: unknown) => apiError(rcc.request('POST', `/v1/batches/${bid}/close`, { body, idempotencyKey: key('bclose-raw') }));
    const falseConfirm = await rawClose({ expectedVersion: cleared.version, physicalExitConfirmed: false });
    expect([falseConfirm.status, falseConfirm.code]).toEqual([400, 'EXIT_NOT_CONFIRMED']);
    const noConfirm = await rawClose({ expectedVersion: cleared.version });
    expect([noConfirm.status, noConfirm.code]).toEqual([422, 'VALIDATION']);
    const nf = await apiError(rcc.beginBatchClearing(ZERO, { expectedVersion: 1 }, key('bc')));
    expect([nf.status, nf.code]).toEqual([404, 'BATCH_NOT_FOUND']);
    const nf2 = await apiError(rcc.closeBatch(ZERO, { expectedVersion: 1, physicalExitConfirmed: true }, key('bclose')));
    expect([nf2.status, nf2.code]).toEqual([404, 'BATCH_NOT_FOUND']);
    // Still clearing: none of the refusals wrote.
    expect((await snapshot(sid)).batches.find((b) => b.batchId === bid)!.state).toBe('clearing');
  });
});

describe('P2-131r (C) provisioning, absent / bus / walker rows, STUDENT_UNAVAILABLE — hard assertions against the live server', () => {
  if (!RUN_C) {
    it.todo(PENDING_C);
    return;
  }

  it('session start provisions one `expected` row per active Oak student (visit null, otherMethod null); the RCC lists them as awaiting a disposition; a second start is refused', async () => {
    const sid = await startedSession();
    const snap = await snapshot(sid);
    const students = [IDS.studentAlice, IDS.studentBob, IDS.studentJordan, IDS.studentRiley];
    for (const st of students) {
      const rows = snap.dismissals.filter((d) => d.studentId === st);
      expect(rows.length, st).toBe(1);
      expect(rows[0]!.state).toBe('expected');
      expect(rows[0]!.version).toBe(1);
      expect(rows[0]!.visitId ?? null).toBeNull();
      expect(rows[0]!.otherMethod ?? null).toBeNull();
    }
    expect(snap.dismissals.length).toBe(students.length);
    const summary = summarizeReconciliation(snap);
    expect(summary.needingDisposition.length).toBe(students.length);
    expect(summary.looksReconciled).toBe(false);
    const s = (await admin.listSessions()).sessions.find((x) => x.sessionId === sid)!;
    const again = await apiError(admin.startSession(sid, s.version));
    expect(again.status).toBe(409);
  });

  it('classroom_staff records absent, bus (Bob) and walker (Riley) through the contract routes; the RCC reads them as dispositions; none is a release or clears a hold', async () => {
    const sid = await startedSession();
    const date = (await snapshot(sid)).session.schoolDate;
    await putPlan(IDS.studentBob, date, 'bus');
    await putPlan(IDS.studentRiley, date, 'walker');
    const alice = await rowOf(sid, IDS.studentAlice);
    const bob = await rowOf(sid, IDS.studentBob);
    const riley = await rowOf(sid, IDS.studentRiley);

    // rcc_operator may not record (contract: 403 ROLE_DENIED). Q1 (approved; P2-131a4, main d3c97391) lets
    // school_admin record, but only with a closed reasonCode: without one the server answers 422 VALIDATION.
    {
      const denied = await apiError(rcc.markDismissalAbsent(alice.dismissalId, { expectedVersion: alice.version }, key('ma')));
      expect([denied.status, denied.code], 'rcc_operator').toEqual([403, 'ROLE_DENIED']);
      const denied2 = await apiError(rcc.dismissOtherMethod(bob.dismissalId, { expectedVersion: bob.version, method: 'bus' }, key('dm')));
      expect([denied2.status, denied2.code], 'rcc_operator').toEqual([403, 'ROLE_DENIED']);
      const noReason = await apiError(admin.markDismissalAbsent(alice.dismissalId, { expectedVersion: alice.version }, key('ma')));
      expect([noReason.status, noReason.code], 'school_admin without reasonCode').toEqual([422, 'VALIDATION']);
      const noReason2 = await apiError(admin.dismissOtherMethod(bob.dismissalId, { expectedVersion: bob.version, method: 'bus' }, key('dm')));
      expect([noReason2.status, noReason2.code], 'school_admin without reasonCode').toEqual([422, 'VALIDATION']);
    }

    const ka = key('mark-absent');
    const absent = await teacher.markDismissalAbsent(alice.dismissalId, { expectedVersion: alice.version }, ka);
    expect(absent.state).toBe('absent');
    expect(absent.version).toBe(alice.version + 1);
    const replay = await teacher.markDismissalAbsent(alice.dismissalId, { expectedVersion: alice.version }, ka);
    expect({ state: replay.state, version: replay.version }).toEqual({ state: 'absent', version: absent.version });
    const kb = key('dismiss-bus');
    const busRow = await teacher.dismissOtherMethod(bob.dismissalId, { expectedVersion: bob.version, method: 'bus' }, kb);
    expect(busRow.state).toBe('dismissed_other_method');
    expect(busRow.otherMethod).toBe('bus');
    const busReplay = await teacher.dismissOtherMethod(bob.dismissalId, { expectedVersion: bob.version, method: 'bus' }, kb);
    expect({ state: busReplay.state, otherMethod: busReplay.otherMethod, version: busReplay.version }).toEqual({
      state: 'dismissed_other_method',
      otherMethod: 'bus',
      version: busRow.version,
    });
    const walkerRow = await teacher.dismissOtherMethod(riley.dismissalId, { expectedVersion: riley.version, method: 'walker' }, key('dismiss-walker'));
    expect(walkerRow.otherMethod).toBe('walker');

    const snap = await snapshot(sid);
    const [a2, b2, r2] = [IDS.studentAlice, IDS.studentBob, IDS.studentRiley].map((st) => snap.dismissals.find((d) => d.studentId === st)!);
    expect([dispositionKind(a2!), dispositionKind(b2!), dispositionKind(r2!)]).toEqual(['absent', 'bus', 'walker']);
    expect(dispositionLabel(b2!)).toBe('Bus (disposition; not a vehicle pickup release; not collected)');
    expect(dispositionLabel(r2!)).toMatch(/^Walker \(disposition; not a vehicle pickup release/);
    for (const d of [a2!, b2!, r2!]) {
      expect(isAvailableForCarPickup(d.state)).toBe(false);
      expect(d.visitId ?? null).toBeNull();
    }
    const summary = summarizeReconciliation(snap);
    expect(summary.vehiclePickupReleases).toBe(0); // dispositions are not vehicle pickups
    expect(summary.dispositions.absent).toBe(1);
    expect(summary.dispositions.bus).toBe(1);
    expect(summary.dispositions.walker).toBe(1);
    expect(summary.needingDisposition.map((d) => d.studentId)).toEqual([IDS.studentJordan]);

    // The car-pickup guard refuses a disposition student with the contract code (class: refusal).
    for (const st of [IDS.studentAlice, IDS.studentBob, IDS.studentRiley]) {
      const carErr = await apiError(
        rcc.createVisit({ sessionId: sid, laneId: 'lane-1', vehicleId: IDS.vehicleOak, studentIds: [st], queueImmediately: true } as never),
      );
      expect([carErr.status, carErr.code], st).toEqual([409, 'STUDENT_UNAVAILABLE']);
      expect(classifyLiveError(carErr)).toBe('refusal');
    }
  });

  it('refusals: METHOD_MISMATCH (no plan / wrong plan / car plan), INVALID_TRANSITION (already recorded, held), VALIDATION (vehicle fields, bad method), VERSION_CONFLICT, IDEMPOTENCY_KEY_REUSE, IDEMPOTENCY_KEY_MISSING', async () => {
    const sid = await startedSession();
    const date = (await snapshot(sid)).session.schoolDate;
    await putPlan(IDS.studentBob, date, 'bus');
    await putPlan(IDS.studentRiley, date, 'walker');
    await putPlan(IDS.studentJordan, date, 'car');
    const alice = await rowOf(sid, IDS.studentAlice);
    const bob = await rowOf(sid, IDS.studentBob);
    const riley = await rowOf(sid, IDS.studentRiley);
    const jordan = await rowOf(sid, IDS.studentJordan);

    const noPlan = await apiError(teacher.dismissOtherMethod(alice.dismissalId, { expectedVersion: 1, method: 'bus' }, key('dm')));
    expect([noPlan.status, noPlan.code]).toEqual([409, 'METHOD_MISMATCH']);
    expect(noPlan.serverMessage ?? noPlan.message).toMatch(/does not match the live pickup plan/);
    expect(classifyReconError(noPlan)).toBe('refusal');
    expect(classifyLiveError(noPlan)).toBe('refusal');
    expect(explainReconError(noPlan).startsWith('METHOD_MISMATCH: ')).toBe(true);
    const wrong = await apiError(teacher.dismissOtherMethod(riley.dismissalId, { expectedVersion: 1, method: 'bus' }, key('dm')));
    expect([wrong.status, wrong.code]).toEqual([409, 'METHOD_MISMATCH']);
    const carPlan = await apiError(teacher.dismissOtherMethod(jordan.dismissalId, { expectedVersion: 1, method: 'walker' }, key('dm')));
    expect([carPlan.status, carPlan.code]).toEqual([409, 'METHOD_MISMATCH']);
    expect((await rowOf(sid, IDS.studentRiley)).state).toBe('expected'); // refusals wrote nothing

    const raw = (id: string, path: string, body: unknown, idem: string | null) =>
      apiError(teacher.request('POST', `/v1/dismissals/${id}/${path}`, { body, idempotencyKey: idem ?? undefined }));
    const vehicle = await raw(bob.dismissalId, 'dismiss-other-method', { expectedVersion: 1, method: 'bus', vehicleId: IDS.vehicleOak }, key('dm-raw'));
    expect([vehicle.status, vehicle.code]).toEqual([422, 'VALIDATION']);
    const badMethod = await raw(bob.dismissalId, 'dismiss-other-method', { expectedVersion: 1, method: 'car' }, key('dm-raw'));
    expect([badMethod.status, badMethod.code]).toEqual([422, 'VALIDATION']);
    const extraAbsent = await raw(alice.dismissalId, 'mark-absent', { expectedVersion: 1, method: 'bus' }, key('ma-raw'));
    expect([extraAbsent.status, extraAbsent.code]).toEqual([422, 'VALIDATION']);
    const noKey = await raw(alice.dismissalId, 'mark-absent', { expectedVersion: 1 }, null);
    expect([noKey.status, noKey.code]).toEqual([400, 'IDEMPOTENCY_KEY_MISSING']);

    const stale = await apiError(teacher.markDismissalAbsent(alice.dismissalId, { expectedVersion: 9 }, key('ma')));
    expect([stale.status, stale.code]).toEqual([409, 'VERSION_CONFLICT']);
    expect(classifyReconError(stale)).toBe('conflict');

    const k = key('dm-reuse');
    await teacher.dismissOtherMethod(bob.dismissalId, { expectedVersion: 1, method: 'bus' }, k);
    // Same key + same target + a different body is a reuse refusal (a different target is simply a new request).
    const reuse = await apiError(teacher.dismissOtherMethod(bob.dismissalId, { expectedVersion: 1, method: 'walker' }, k));
    expect([reuse.status, reuse.code]).toEqual([409, 'IDEMPOTENCY_KEY_REUSE']);
    expect(classifyReconError(reuse)).toBe('refusal');

    const again = await apiError(teacher.markDismissalAbsent(bob.dismissalId, { expectedVersion: 2 }, key('ma')));
    expect([again.status, again.code]).toEqual([409, 'INVALID_TRANSITION']);

    // A held student cannot be recorded; retain is the only exit (hold is never cleared by a disposition).
    const hold = await rcc.holdDismissal(alice.dismissalId, { expectedVersion: 1, reason: 'RCC operator hold', responsibleStaffId: IDS.userOakTeacher });
    expect(hold.state).toBe('held');
    const fromHeld = await apiError(teacher.markDismissalAbsent(alice.dismissalId, { expectedVersion: hold.version }, key('ma')));
    expect([fromHeld.status, fromHeld.code]).toEqual([409, 'INVALID_TRANSITION']);
    expect(fromHeld.serverMessage ?? fromHeld.message).toMatch(/retain is the only exit from held/i);
    const held = await rowOf(sid, IDS.studentAlice);
    expect(held.state).toBe('held');
    expect(dispositionKind(held)).toBeNull(); // held is not a disposition; the hold stays effective
  });

  it('a row bound to a queued car visit: bus is METHOD_MISMATCH (visit_id not null); absent is allowed ("absent unaffected") and the RCC still reads it as a disposition, not a release', async () => {
    const sid = await startedSession();
    const date = (await snapshot(sid)).session.schoolDate;
    await putPlan(IDS.studentAlice, date, 'bus');
    await rcc.createVisit({ sessionId: sid, laneId: 'lane-1', vehicleId: IDS.vehicleOak, studentIds: [IDS.studentAlice], queueImmediately: true } as never);
    const bound = await rowOf(sid, IDS.studentAlice);
    expect(bound.state).toBe('expected');
    expect(bound.visitId ?? null).not.toBeNull(); // car visit binds the provisioned row (version 2)
    expect(bound.version).toBe(2);
    const bus = await apiError(teacher.dismissOtherMethod(bound.dismissalId, { expectedVersion: bound.version, method: 'bus' }, key('dm')));
    expect([bus.status, bus.code]).toEqual([409, 'METHOD_MISMATCH']);
    expect((await rowOf(sid, IDS.studentAlice)).state).toBe('expected');
    const absent = await teacher.markDismissalAbsent(bound.dismissalId, { expectedVersion: bound.version }, key('ma'));
    expect(absent.state).toBe('absent');
    expect(absent.visitId).toBe(bound.visitId); // server keeps the binding; the RCC must not call this a release
    const after = await rowOf(sid, IDS.studentAlice);
    expect(dispositionKind(after)).toBe('absent');
    expect(isAvailableForCarPickup(after.state)).toBe(false);
    expect(summarizeReconciliation(await snapshot(sid)).vehiclePickupReleases).toBe(0);
  });

  it('seeded plans on the seeded school date: Bob bus and Riley walker succeed, Alice (no plan) and Jordan (car) are METHOD_MISMATCH; Riley is no longer a car student', async () => {
    const seeded = (await admin.listSessions()).sessions.find((x) => x.sessionId === IDS.sessionOakEnhanced);
    expect(seeded, 'seeded Oak session').toBeDefined();
    const snap = await snapshot(IDS.sessionOakEnhanced);
    const plans = await db.all<{ student_id: string; method: string }>(
      `SELECT student_id, method FROM pickup_plan WHERE school_id = ? AND plan_date = ?`,
      [IDS.schoolOak, snap.session.schoolDate],
    );
    const planOf = (st: string) => plans.find((p) => p.student_id === st)?.method ?? null;
    expect([planOf(IDS.studentAlice), planOf(IDS.studentBob), planOf(IDS.studentJordan), planOf(IDS.studentRiley)]).toEqual([null, 'bus', 'car', 'walker']);

    const [alice, bob, riley, jordan] = [IDS.studentAlice, IDS.studentBob, IDS.studentRiley, IDS.studentJordan].map((st) => snap.dismissals.find((d) => d.studentId === st)!);
    expect(alice && bob && riley && jordan, 'seed provisions a row per Oak student').toBeTruthy();
    const e1 = await apiError(teacher.dismissOtherMethod(alice!.dismissalId, { expectedVersion: alice!.version, method: 'bus' }, key('dm')));
    expect([e1.status, e1.code]).toEqual([409, 'METHOD_MISMATCH']);
    const e2 = await apiError(teacher.dismissOtherMethod(riley!.dismissalId, { expectedVersion: riley!.version, method: 'bus' }, key('dm')));
    expect([e2.status, e2.code]).toEqual([409, 'METHOD_MISMATCH']);
    // Jordan's seeded row is already bound to a car visit (ready_for_pickup): the source-state check (contract item 11)
    // refuses first with INVALID_TRANSITION; METHOD_MISMATCH for a car plan is covered on a fresh session above.
    expect([jordan!.state, (jordan!.visitId ?? null) !== null]).toEqual(['ready_for_pickup', true]);
    const e3 = await apiError(teacher.dismissOtherMethod(jordan!.dismissalId, { expectedVersion: jordan!.version, method: 'bus' }, key('dm')));
    expect([e3.status, e3.code]).toEqual([409, 'INVALID_TRANSITION']);

    const busRow = await teacher.dismissOtherMethod(bob!.dismissalId, { expectedVersion: bob!.version, method: 'bus' }, key('dm'));
    expect([busRow.state, busRow.otherMethod]).toEqual(['dismissed_other_method', 'bus']);
    const walkerRow = await teacher.dismissOtherMethod(riley!.dismissalId, { expectedVersion: riley!.version, method: 'walker' }, key('dm'));
    expect([walkerRow.state, walkerRow.otherMethod]).toEqual(['dismissed_other_method', 'walker']);
    const after = await snapshot(IDS.sessionOakEnhanced);
    expect(dispositionKind(after.dismissals.find((d) => d.studentId === IDS.studentBob)!)).toBe('bus');
    expect(dispositionKind(after.dismissals.find((d) => d.studentId === IDS.studentRiley)!)).toBe('walker');
  });
});

describe('P2-131r (E) full lifecycle through product routes; RCC reconciliation view agrees with the server at each step', () => {
  if (!(RUN_A && RUN_B && RUN_C)) {
    it.todo(`${PENDING_A.replace('PENDING', 'PENDING (lifecycle)')}`);
    return;
  }

  it('start -> absent / bus / walker / car -> exit -> clear -> batch close -> admin session close -> SESSION_CLOSED on late writes -> reopen leaves rows', async () => {
    const sid = await startedSession();
    const date = (await snapshot(sid)).session.schoolDate;
    await putPlan(IDS.studentBob, date, 'bus');
    await putPlan(IDS.studentRiley, date, 'walker');
    const alice = await rowOf(sid, IDS.studentAlice);
    const bob = await rowOf(sid, IDS.studentBob);
    const riley = await rowOf(sid, IDS.studentRiley);
    await teacher.markDismissalAbsent(alice.dismissalId, { expectedVersion: alice.version }, key('ma'));
    await teacher.dismissOtherMethod(bob.dismissalId, { expectedVersion: bob.version, method: 'bus' }, key('dm'));
    await teacher.dismissOtherMethod(riley.dismissalId, { expectedVersion: riley.version, method: 'walker' }, key('dm'));
    const car = await carToExitAuthorized(sid, IDS.studentJordan);

    let snap = await snapshot(sid);
    let summary = summarizeReconciliation(snap);
    expect(summary.needingDisposition).toEqual([]);
    expect(summary.openVisits.map((v) => v.visitId)).toEqual([car.visitId]);
    expect(summary.openBatches.map((b) => b.batchId)).toEqual([car.batchId]);
    expect(summary.vehiclePickupReleases).toBe(1); // only the car student counts as a vehicle pickup
    expect(summary.dispositions).toMatchObject({ absent: 1, bus: 1, walker: 1 });
    expect(summary.looksReconciled).toBe(false);

    const adminPlan = (s: typeof snap) =>
      planSessionClose({
        roles: ['school_admin'],
        sessionId: sid,
        sessionStatus: s.session.status,
        serverVersion: s.session.version,
        reconciliationReportId: randomUUID(),
        unresolvedCaseIds: [],
        acknowledgements: [],
      });
    let plan = adminPlan(snap);
    if (!plan.send) throw new Error(plan.message);
    const blocked = await apiError(admin.closeSession(sid, plan.body));
    expect([blocked.status, blocked.code]).toEqual([409, 'RECONCILIATION_INCOMPLETE']); // server agrees with the summary
    expect(classifyReconError(blocked)).toBe('refusal');

    const exitPlan = planVisitExit({ roles: RCC_ROLES, sessionStatus: snap.session.status, visit: snap.visits.find((v) => v.visitId === car.visitId)!, batches: snap.batches, dismissals: snap.dismissals, physicalExitConfirmed: true });
    if (!exitPlan.send) throw new Error(exitPlan.message);
    await rcc.exitVisit(car.visitId, exitPlan.body, key('visit-exit'));
    snap = await snapshot(sid);
    const clearPlan = planBatchBeginClearing({ roles: RCC_ROLES, sessionStatus: snap.session.status, batch: snap.batches.find((b) => b.batchId === car.batchId)!, visits: snap.visits });
    if (!clearPlan.send) throw new Error(clearPlan.message);
    await rcc.beginBatchClearing(car.batchId, clearPlan.body, key('batch-begin-clearing'));
    snap = await snapshot(sid);
    const closePlan = planBatchClose({ roles: RCC_ROLES, sessionStatus: snap.session.status, batch: snap.batches.find((b) => b.batchId === car.batchId)!, visits: snap.visits, physicalExitConfirmed: true });
    if (!closePlan.send) throw new Error(closePlan.message);
    await rcc.closeBatch(car.batchId, closePlan.body, key('batch-close'));

    snap = await snapshot(sid);
    summary = summarizeReconciliation(snap);
    expect(summary.looksReconciled).toBe(true);
    plan = adminPlan(snap);
    if (!plan.send) throw new Error(plan.message);
    const closed = await admin.closeSession(sid, plan.body);
    expect(closed.session.status).toBe('closed');

    // Closed session: every write route refuses with SESSION_CLOSED (a refusal, not a stale conflict).
    const late = await apiError(teacher.markDismissalAbsent(alice.dismissalId, { expectedVersion: alice.version + 1 }, key('ma')));
    expect([late.status, late.code]).toEqual([409, 'SESSION_CLOSED']);
    expect(classifyReconError(late)).toBe('refusal');
    const lateExit = await apiError(rcc.exitVisit(car.visitId, { expectedVersion: 99, physicalExitConfirmed: true }, key('ve')));
    expect([lateExit.status, lateExit.code]).toEqual([409, 'SESSION_CLOSED']);
    const lateClear = await apiError(rcc.beginBatchClearing(car.batchId, { expectedVersion: 99 }, key('bc')));
    expect([lateClear.status, lateClear.code]).toEqual([409, 'SESSION_CLOSED']);

    // Reopen leaves the dispositions as they were (no revert, no re-provision).
    await admin.reopenSession(sid, { expectedVersion: closed.session.version, reason: 'Reconciliation found a late correction' });
    const reopened = await snapshot(sid);
    expect(reopened.dismissals.length).toBe(4);
    expect(dispositionKind(reopened.dismissals.find((d) => d.studentId === IDS.studentBob)!)).toBe('bus');
    expect(dispositionKind(reopened.dismissals.find((d) => d.studentId === IDS.studentRiley)!)).toBe('walker');
    expect(reopened.dismissals.find((d) => d.studentId === IDS.studentAlice)!.state).toBe('absent');
  });
});

describe('P2-131r (D) reconciliation summary agrees with the real session close (runs now)', () => {
  it('open visit + open batch in the snapshot -> summary blocks; school_admin close is 409 RECONCILIATION_INCOMPLETE (refusal); rcc_operator gets no close', async () => {
    const sid = await startedSession();
    const vid = await insertVisit(sid, 'pickup_resolved', [IDS.studentAlice]);
    await insertBatch(sid, 'exit_authorized', [vid]);
    await setDismissal(sid, IDS.studentAlice, 'handed_over', vid);
    const snap = await snapshot(sid);
    const summary = summarizeReconciliation(snap);
    expect(summary.openVisits.map((v) => v.visitId)).toContain(vid);
    expect(summary.openBatches.length).toBeGreaterThan(0);
    expect(summary.vehiclePickupReleases).toBeGreaterThanOrEqual(1);
    expect(summary.looksReconciled).toBe(false);

    const rccPlan = planSessionClose({
      roles: ['rcc_operator', 'pickup_staff'],
      sessionId: sid,
      sessionStatus: snap.session.status,
      serverVersion: snap.session.version,
      reconciliationReportId: randomUUID(),
      unresolvedCaseIds: [],
      acknowledgements: [],
    });
    expect(rccPlan.send).toBe(false);
    const adminPlan = planSessionClose({
      roles: ['school_admin'],
      sessionId: sid,
      sessionStatus: snap.session.status,
      serverVersion: snap.session.version,
      reconciliationReportId: randomUUID(),
      unresolvedCaseIds: [],
      acknowledgements: [],
    });
    if (!adminPlan.send) throw new Error(adminPlan.message);
    const err = await apiError(admin.closeSession(sid, adminPlan.body));
    expect(err.status).toBe(409);
    if (HAS_PROVISIONING) {
      // ADR-014 R2: the other provisioned roster students are still `expected`, so DISPOSITION_INCOMPLETE comes first.
      expect(summary.needingDisposition.length).toBeGreaterThan(0);
      expect(err.code).toBe('DISPOSITION_INCOMPLETE');
      // Settle the rest of the roster (setup only); the open visit / batch then block with RECONCILIATION_INCOMPLETE.
      await settleProvisionedRoster(db, sid);
      const snap2 = await snapshot(sid);
      expect(summarizeReconciliation(snap2).needingDisposition).toEqual([]);
      const plan2 = planSessionClose({
        roles: ['school_admin'],
        sessionId: sid,
        sessionStatus: snap2.session.status,
        serverVersion: snap2.session.version,
        reconciliationReportId: randomUUID(),
        unresolvedCaseIds: [],
        acknowledgements: [],
      });
      if (!plan2.send) throw new Error(plan2.message);
      const err2 = await apiError(admin.closeSession(sid, plan2.body));
      expect([err2.status, err2.code]).toEqual([409, 'RECONCILIATION_INCOMPLETE']);
      expect(classifyReconError(err2)).toBe('refusal');
    } else {
      expect(['RECONCILIATION_INCOMPLETE', 'DISPOSITION_INCOMPLETE']).toContain(err.code);
    }
    expect(classifyReconError(err)).toBe('refusal');
  });
});
