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

const FORCE = process.env.RCC_EXPECT_P2131BC === '1';
const RUN_A = HAS_VISIT_EXIT || FORCE;
const RUN_B = HAS_BATCH_ROUTES || FORCE;
const RUN_C = HAS_DISPOSITIONS || FORCE;
const PENDING_A =
  'PENDING Backend P2-131b/c: POST /v1/visits/{visitId}/exit (P2-131a §2.3) not served by this server; set RCC_EXPECT_P2131BC=1 to force';
const PENDING_B =
  'PENDING Backend P2-131b/c: POST /v1/batches/{batchId}/begin-clearing and /close (P2-131a §2.4-2.5) not served by this server; set RCC_EXPECT_P2131BC=1 to force';
const PENDING_C =
  'PENDING Backend P2-131b/c: mark-absent / dismiss-other-method + roster provisioning (P2-131a §2.1-2.2, R2) not served by this server; set RCC_EXPECT_P2131BC=1 to force';
console.log(
  `[p2131rpending] probe port=${port} driver=${process.env.CLOUD_DB_DRIVER ?? 'sqljs'} visitExit=${HAS_VISIT_EXIT ? 'present' : 'absent'} ` +
    `batchRoutes=${HAS_BATCH_ROUTES ? 'present' : 'absent'} dispositions=${HAS_DISPOSITIONS ? 'present' : 'absent'}${FORCE ? ' FORCED' : ''}`,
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

describe('P2-131r (A) visit exit', () => {
  if (!RUN_A) {
    it.todo(PENDING_A);
    return;
  }

  it('rcc_operator exits a pickup_resolved visit via the RCC plan; the bound student is unchanged', async () => {
    const sid = await startedSession();
    const vid = await insertVisit(sid, 'pickup_resolved', [IDS.studentAlice]);
    await insertBatch(sid, 'exit_authorized', [vid]);
    const did = await setDismissal(sid, IDS.studentAlice, 'handed_over', vid);
    const snap = await snapshot(sid);
    const before = snap.dismissals.find((d) => d.dismissalId === did)!;
    const plan = planVisitExit({
      roles: ['rcc_operator', 'pickup_staff'],
      sessionStatus: snap.session.status,
      visit: snap.visits.find((v) => v.visitId === vid)!,
      batches: snap.batches,
      dismissals: snap.dismissals,
      physicalExitConfirmed: true,
    });
    if (!plan.send) throw new Error(plan.message);
    const k = key('visit-exit');
    const res = await rcc.exitVisit(vid, plan.body, k);
    expect(res.state).toBe('exited');
    expect(res.version).toBe(plan.body.expectedVersion + 1);
    // Same key + same body: stored response, no second transition.
    const replay = await rcc.exitVisit(vid, plan.body, k);
    expect(replay.version).toBe(res.version);
    const after = (await snapshot(sid)).dismissals.find((d) => d.dismissalId === did)!;
    expect({ state: after.state, version: after.version }).toEqual({ state: before.state, version: before.version });
  });

  it('refusals: school_admin ROLE_DENIED (denied), confirmation false EXIT_NOT_CONFIRMED, stale VERSION_CONFLICT (conflict), unresolved student BATCH_UNRESOLVED (refusal)', async () => {
    const sid = await startedSession();
    const vid = await insertVisit(sid, 'pickup_resolved', [IDS.studentBob]);
    await insertBatch(sid, 'exit_authorized', [vid]);
    await setDismissal(sid, IDS.studentBob, 'handed_over', vid);

    const denied = await apiError(admin.exitVisit(vid, { expectedVersion: 1, physicalExitConfirmed: true }, key('ve')));
    expect([denied.status, denied.code]).toEqual([403, 'ROLE_DENIED']);
    expect(classifyReconError(denied)).toBe('denied');

    // TEST-ONLY raw call: the RCC plan never sends false.
    const notConfirmed = await apiError(
      rcc.request('POST', `/v1/visits/${vid}/exit`, {
        body: { expectedVersion: 1, physicalExitConfirmed: false },
        idempotencyKey: key('ve-raw'),
      }),
    );
    expect([notConfirmed.status, notConfirmed.code]).toEqual([400, 'EXIT_NOT_CONFIRMED']);
    expect(explainReconError(notConfirmed)).toMatch(/^EXIT_NOT_CONFIRMED: Physical exit was not confirmed\./);

    const stale = await apiError(rcc.exitVisit(vid, { expectedVersion: 99, physicalExitConfirmed: true }, key('ve')));
    expect(stale.status).toBe(409);
    expect(['VERSION_CONFLICT', 'STALE_VERSION']).toContain(stale.code);
    expect(classifyReconError(stale)).toBe('conflict');

    const vid2 = await insertVisit(sid, 'pickup_resolved', [IDS.studentJordan]);
    await insertBatch(sid, 'exit_authorized', [vid2]);
    await setDismissal(sid, IDS.studentJordan, 'ready_for_pickup', vid2);
    const unresolved = await apiError(rcc.exitVisit(vid2, { expectedVersion: 1, physicalExitConfirmed: true }, key('ve')));
    expect([unresolved.status, unresolved.code]).toEqual([409, 'BATCH_UNRESOLVED']);
    expect(classifyReconError(unresolved)).toBe('refusal');
    expect(explainReconError(unresolved).startsWith('BATCH_UNRESOLVED: ')).toBe(true);
  });
});

describe('P2-131r (B) batch begin-clearing and close', () => {
  if (!RUN_B) {
    it.todo(PENDING_B);
    return;
  }

  it('begin-clearing -> close refused while a visit is open (RECONCILIATION_INCOMPLETE) -> exit visit -> close; session stays open and school_admin-only', async () => {
    const sid = await startedSession();
    const vid = await insertVisit(sid, 'pickup_resolved', [IDS.studentRiley]);
    const bid = await insertBatch(sid, 'exit_authorized', [vid]);
    await setDismissal(sid, IDS.studentRiley, 'handed_over', vid);
    const roles = ['rcc_operator', 'pickup_staff'];

    let snap = await snapshot(sid);
    const clearPlan = planBatchBeginClearing({
      roles,
      sessionStatus: snap.session.status,
      batch: snap.batches.find((b) => b.batchId === bid)!,
      visits: snap.visits,
    });
    if (!clearPlan.send) throw new Error(clearPlan.message);
    const cleared = await rcc.beginBatchClearing(bid, clearPlan.body, key('batch-begin-clearing'));
    expect(cleared.state).toBe('clearing');

    const early = await apiError(rcc.closeBatch(bid, { expectedVersion: cleared.version, physicalExitConfirmed: true }, key('bclose')));
    expect([early.status, early.code]).toEqual([409, 'RECONCILIATION_INCOMPLETE']);
    expect(classifyReconError(early)).toBe('refusal');

    snap = await snapshot(sid);
    const exitPlan = planVisitExit({
      roles,
      sessionStatus: snap.session.status,
      visit: snap.visits.find((v) => v.visitId === vid)!,
      batches: snap.batches,
      dismissals: snap.dismissals,
      physicalExitConfirmed: true,
    });
    if (!exitPlan.send) throw new Error(exitPlan.message);
    await rcc.exitVisit(vid, exitPlan.body, key('visit-exit'));

    snap = await snapshot(sid);
    const closePlan = planBatchClose({
      roles,
      sessionStatus: snap.session.status,
      batch: snap.batches.find((b) => b.batchId === bid)!,
      visits: snap.visits,
      physicalExitConfirmed: true,
    });
    if (!closePlan.send) throw new Error(closePlan.message);
    const closed = await rcc.closeBatch(bid, closePlan.body, key('batch-close'));
    expect(closed.state).toBe('closed');
    expect(closed.visitIds).toEqual([vid]);

    snap = await snapshot(sid);
    expect(snap.session.status).toBe('active'); // batch close is not the session close
    expect(snap.dismissals.find((d) => d.studentId === IDS.studentRiley)!.state).toBe('handed_over');
    const sessionPlan = planSessionClose({
      roles,
      sessionId: sid,
      sessionStatus: snap.session.status,
      serverVersion: snap.session.version,
      reconciliationReportId: randomUUID(),
      unresolvedCaseIds: [],
      acknowledgements: [],
    });
    expect(sessionPlan.send).toBe(false);
  });

  it('begin-clearing / close by school_admin is 403 ROLE_DENIED; close with confirmation false is 400 EXIT_NOT_CONFIRMED', async () => {
    const sid = await startedSession();
    const vid = await insertVisit(sid, 'exited', []);
    const bid = await insertBatch(sid, 'exit_authorized', [vid]);
    const d1 = await apiError(admin.beginBatchClearing(bid, { expectedVersion: 1 }, key('bc')));
    expect([d1.status, d1.code]).toEqual([403, 'ROLE_DENIED']);
    const cleared = await rcc.beginBatchClearing(bid, { expectedVersion: 1 }, key('bc'));
    const d2 = await apiError(admin.closeBatch(bid, { expectedVersion: cleared.version, physicalExitConfirmed: true }, key('bclose')));
    expect([d2.status, d2.code]).toEqual([403, 'ROLE_DENIED']);
    const raw = await apiError(
      rcc.request('POST', `/v1/batches/${bid}/close`, {
        body: { expectedVersion: cleared.version, physicalExitConfirmed: false },
        idempotencyKey: key('bclose-raw'),
      }),
    );
    expect([raw.status, raw.code]).toEqual([400, 'EXIT_NOT_CONFIRMED']);
  });
});

describe('P2-131r (C) absent / bus dispositions shown by the RCC', () => {
  if (!RUN_C) {
    it.todo(PENDING_C);
    return;
  }

  it('provisioned rows; classroom records absent + bus (TEST-ONLY setup); RCC labels them as dispositions; car pickup refused STUDENT_UNAVAILABLE', async () => {
    const sid = await startedSession();
    let snap = await snapshot(sid);
    const row = (studentId: string): DismissalDto => {
      const r = snap.dismissals.find((d) => d.studentId === studentId);
      if (!r) throw new Error(`no provisioned row for ${studentId} (ADR-014 R2)`);
      return r;
    };
    const alice = row(IDS.studentAlice);
    const bob = row(IDS.studentBob);
    expect(alice.state).toBe('expected');
    expect(alice.visitId).toBeNull();

    // rcc_operator may not record (Q1 fail-closed default).
    const rccDenied = await apiError(rcc.markDismissalAbsent(alice.dismissalId, { expectedVersion: alice.version }, key('ma')));
    expect([rccDenied.status, rccDenied.code]).toEqual([403, 'ROLE_DENIED']);

    await teacher.markDismissalAbsent(alice.dismissalId, { expectedVersion: alice.version }, key('mark-absent'));
    const planDate = snap.session.schoolDate;
    await db.run(
      `INSERT INTO pickup_plan (id, tenant_id, school_id, student_id, plan_date, method, version) VALUES (?, ?, ?, ?, ?, 'bus', 1)`,
      [randomUUID(), IDS.tenant, IDS.schoolOak, IDS.studentBob, planDate],
    );
    await teacher.dismissOtherMethod(bob.dismissalId, { expectedVersion: bob.version, method: 'bus' }, key('dismiss-other'));

    snap = await snapshot(sid);
    const a2 = row(IDS.studentAlice);
    const b2 = row(IDS.studentBob);
    expect(a2.state).toBe('absent');
    expect(b2.state).toBe('dismissed_other_method');
    expect(b2.otherMethod).toBe('bus');
    expect(dispositionKind(a2)).toBe('absent');
    expect(dispositionKind(b2)).toBe('bus');
    expect(dispositionLabel(b2)).toBe('Bus (disposition; not a vehicle pickup release; not collected)');
    expect(isAvailableForCarPickup(a2.state)).toBe(false);
    expect(isAvailableForCarPickup(b2.state)).toBe(false);

    const carErr = await apiError(
      rcc.createVisit({ sessionId: sid, laneId: 'lane-1', vehicleId: IDS.vehicleOak, studentIds: [IDS.studentAlice] }),
    );
    expect([carErr.status, carErr.code]).toEqual([409, 'STUDENT_UNAVAILABLE']);
    expect(classifyLiveError(carErr)).toBe('refusal');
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
    // DISPOSITION_INCOMPLETE can come first once roster provisioning lands (other roster students).
    expect(['RECONCILIATION_INCOMPLETE', 'DISPOSITION_INCOMPLETE']).toContain(err.code);
    expect(classifyReconError(err)).toBe('refusal');
  });
});
