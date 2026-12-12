// @vitest-environment node
/**
 * TASK-P2-131r round 3 real-API tests for contract P2-131a3 / a4 / a4b (main d3c97391; Q1–Q3
 * approved 2026-12-03 7:47 PM CT, as reported by RG Coordinator) whose Backend work has NOT landed
 * on this base (Backend's follow-up branch is pending). Each block is gated by a live capability
 * probe, never skipped silently (p2131rpending pattern):
 *
 *  (Q1) school_admin mark-absent / dismiss-other-method with reasonCode   probe HAS_ADMIN_RECORD
 *  (Q2) POST /v1/dismissals/{dismissalId}/revert                          probe HAS_REVERT
 *  (VC) POST /v1/visits/{visitId}/cancel                                  probe HAS_VISIT_CANCEL
 *  (BD) POST /v1/batches/{batchId}/discard                                probe HAS_BATCH_DISCARD
 *
 * Without the feature and without RCC_EXPECT_P2131Q12=1: a "PENDING Backend ..." line is printed and
 * the block reports it.todo (vitest counts todo, not passed). With the flag the real tests run and
 * fail hard if the routes are missing.
 *
 * In-process cloud-api on 127.0.0.1, OS-assigned port (never 4000 / 5173 / 5432). Synthetic seed.
 * userOakRcc keeps rcc_operator + pickup_staff only. Test-local rows are written directly (setup
 * only; never an oracle). No server code is changed. Dates: unusedSchoolDate; roster: rosterSetup.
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
import { classifyReconError, explainReconError } from '../src/lib/reconciliation.js';
import { canRecordDispositionInRcc } from '../src/lib/dispositions.js';
import { planRecordDisposition, planRevertDisposition } from '../src/lib/dispositionActions.js';
import { planBatchDiscard, planVisitCancel } from '../src/lib/visitCancel.js';
import {
  REVERT_BLOCKER_CODES,
  VISIT_CANCEL_BLOCKER_CODES,
  blockersFromError,
  reconDetailsFromError,
} from '../src/lib/reconBlockers.js';
import { unusedSchoolDate } from './unusedSchoolDate.js';
import { replaceDismissalRow, settleProvisionedRoster } from './rosterSetup.js';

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
const RCC_ROLES = ['rcc_operator', 'pickup_staff'];
const ADMIN_ROLES = ['school_admin'];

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

/** Stricter probe: only the contract's own not-found code counts (old servers answer 403 ROLE_DENIED / 422). */
async function notFoundOnly(p: Promise<unknown>, notFoundCode: string): Promise<boolean> {
  const err = await p.then(
    () => null,
    (e: unknown) => e,
  );
  return err instanceof CloudApiError && err.status === 404 && err.code === notFoundCode;
}

async function createdSession(): Promise<{ sessionId: string; version: number }> {
  const created = await admin.createSession({ schoolId: IDS.schoolOak, schoolDate: unusedSchoolDate(), mode: 'STANDARD', policyRevision: 1 });
  return { sessionId: created.sessionId, version: created.version };
}
async function startedSession(): Promise<string> {
  const c = await createdSession();
  await admin.startSession(c.sessionId, c.version);
  return c.sessionId;
}

async function insertVisit(sessionId: string, state: string, studentIds: string[]): Promise<string> {
  const id = randomUUID();
  await db.run(
    `INSERT INTO vehicle_visit (id, tenant_id, school_id, session_id, lane_id, vehicle_id, family_id, state, version)
     VALUES (?, ?, ?, ?, 'lane-1', ?, ?, ?, 1)`,
    [id, IDS.tenant, IDS.schoolOak, sessionId, IDS.vehicleOak, IDS.familyOak, state],
  );
  for (const sid of studentIds) await db.run(`INSERT INTO visit_student (visit_id, student_id) VALUES (?, ?)`, [id, sid]);
  return id;
}

async function insertBatch(sessionId: string, state: string, visitIds: string[]): Promise<string> {
  const id = randomUUID();
  await db.run(`INSERT INTO batch (id, tenant_id, school_id, session_id, lane_id, state, version) VALUES (?, ?, ?, ?, 'lane-1', ?, 1)`, [
    id,
    IDS.tenant,
    IDS.schoolOak,
    sessionId,
    state,
  ]);
  let ordinal = 1;
  for (const v of visitIds) await db.run(`INSERT INTO batch_visit (batch_id, visit_id, ordinal) VALUES (?, ?, ?)`, [id, v, ordinal++]);
  return id;
}

/** Put one (session, student) row in an exact state (setup only; UNIQUE (session_id, student_id)). */
async function setDismissal(sessionId: string, studentId: string, state: string, visitId: string | null): Promise<string> {
  await replaceDismissalRow(db, sessionId, studentId);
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
async function rowOf(sessionId: string, studentId: string): Promise<DismissalDto> {
  const r = (await snapshot(sessionId)).dismissals.find((d) => d.studentId === studentId);
  if (!r) throw new Error(`no dismissal row for ${studentId}`);
  return r;
}
async function putPlan(studentId: string, planDate: string, method: 'car' | 'bus' | 'walker'): Promise<void> {
  const existing = await db.get<{ id: string }>(`SELECT id FROM pickup_plan WHERE school_id = ? AND student_id = ? AND plan_date = ?`, [
    IDS.schoolOak,
    studentId,
    planDate,
  ]);
  if (existing) {
    await db.run(`UPDATE pickup_plan SET method = ? WHERE id = ?`, [method, existing.id]);
    return;
  }
  await db.run(`INSERT INTO pickup_plan (id, tenant_id, school_id, student_id, plan_date, method, version) VALUES (?, ?, ?, ?, ?, ?, 1)`, [
    randomUUID(),
    IDS.tenant,
    IDS.schoolOak,
    studentId,
    planDate,
    method,
  ]);
}

// ---- capability probes (unknown ids; nothing is written) ----
const ZERO = '00000000-0000-4000-8000-0000000131f2';
const HAS_ADMIN_RECORD =
  (await notFoundOnly(admin.markDismissalAbsent(ZERO, { expectedVersion: 1, reasonCode: 'school_record' }, key('probe-admin-absent')), 'DISMISSAL_NOT_FOUND')) &&
  (await notFoundOnly(
    admin.dismissOtherMethod(ZERO, { expectedVersion: 1, method: 'bus', reasonCode: 'school_record' }, key('probe-admin-other')),
    'DISMISSAL_NOT_FOUND',
  ));
const HAS_REVERT = await notFoundOnly(admin.revertDismissal(ZERO, { expectedVersion: 1, reasonCode: 'recorded_in_error' }, key('probe-revert')), 'DISMISSAL_NOT_FOUND');
const HAS_VISIT_CANCEL = await routePresent(rcc.cancelVisit(ZERO, { expectedVersion: 1, reasonCode: 'all_students_non_car' }, key('probe-cancel')), 'VISIT_NOT_FOUND');
const HAS_BATCH_DISCARD = await routePresent(rcc.discardBatch(ZERO, { expectedVersion: 1 }, key('probe-discard')), 'BATCH_NOT_FOUND');

const FORCE = process.env.RCC_EXPECT_P2131Q12 === '1';
const RUN_Q1 = HAS_ADMIN_RECORD || FORCE;
const RUN_Q2 = HAS_REVERT || FORCE;
const RUN_VC = HAS_VISIT_CANCEL || FORCE;
const RUN_BD = HAS_BATCH_DISCARD || FORCE;
const PEND = (what: string) => `PENDING Backend P2-131a4 follow-up: ${what} not served by this server; set RCC_EXPECT_P2131Q12=1 to force`;
const PENDING_Q1 = PEND('school_admin mark-absent / dismiss-other-method with reasonCode (Q1, P2-131a4)');
const PENDING_Q2 = PEND('POST /v1/dismissals/{dismissalId}/revert (Q2, P2-131a4b)');
const PENDING_VC = PEND('POST /v1/visits/{visitId}/cancel (P2-131a3)');
const PENDING_BD = PEND('POST /v1/batches/{batchId}/discard (P2-131a3)');
console.log(
  `[p2131rq12pending] probe port=${port} driver=${process.env.CLOUD_DB_DRIVER ?? 'sqljs'} adminRecord=${HAS_ADMIN_RECORD ? 'present' : 'absent'} ` +
    `revert=${HAS_REVERT ? 'present' : 'absent'} visitCancel=${HAS_VISIT_CANCEL ? 'present' : 'absent'} batchDiscard=${HAS_BATCH_DISCARD ? 'present' : 'absent'}${FORCE ? ' FORCED' : ''}`,
);
for (const [run, msg] of [[RUN_Q1, PENDING_Q1], [RUN_Q2, PENDING_Q2], [RUN_VC, PENDING_VC], [RUN_BD, PENDING_BD]] as const) {
  if (!run) console.log(`[p2131rq12pending] ${msg}`);
}

describe('P2-131r round 3 harness (always runs)', () => {
  it('ephemeral port; userOakRcc keeps rcc_operator + pickup_staff and gets no RCC record control', async () => {
    expect([4000, 5173, 5432]).not.toContain(port);
    const me = await rcc.me();
    const roles = me.memberships.find((m) => m.schoolId === IDS.schoolOak)!.roles.slice().sort();
    expect(roles).toEqual(['pickup_staff', 'rcc_operator']);
    expect(canRecordDispositionInRcc(roles)).toBe(false);
    const adminMe = await admin.me();
    expect(canRecordDispositionInRcc(adminMe.memberships.find((m) => m.schoolId === IDS.schoolOak)!.roles)).toBe(true);
  });
});

describe('P2-131r (Q1) school_admin records from RCC — hard assertions against the live server', () => {
  if (!RUN_Q1) {
    it.todo(PENDING_Q1);
    return;
  }

  it('absent with a reasonCode via the RCC plan; replay is stored; rcc_operator 403; missing / unknown reason 422; held INVALID_TRANSITION', async () => {
    const sid = await startedSession();
    const before = await rowOf(sid, IDS.studentAlice);
    expect(before.state).toBe('expected');
    const plan = planRecordDisposition({ roles: ADMIN_ROLES, sessionStatus: 'active', row: before, kind: 'absent', reasonCode: 'parent_contacted_school' });
    if (!plan.send || plan.route !== 'mark-absent') throw new Error(plan.message);
    const k = key('admin-absent');
    const res = await admin.markDismissalAbsent(before.dismissalId, plan.body, k);
    expect([res.state, res.version]).toEqual(['absent', before.version + 1]);
    const replay = await admin.markDismissalAbsent(before.dismissalId, plan.body, k);
    expect([replay.state, replay.version]).toEqual(['absent', res.version]);

    const bob = await rowOf(sid, IDS.studentBob);
    const denied = await apiError(rcc.markDismissalAbsent(bob.dismissalId, { expectedVersion: bob.version, reasonCode: 'school_record' }, key('rcc-absent')));
    expect([denied.status, denied.code]).toEqual([403, 'ROLE_DENIED']);
    expect(classifyReconError(denied)).toBe('denied');
    const noReason = await apiError(admin.markDismissalAbsent(bob.dismissalId, { expectedVersion: bob.version }, key('admin-absent')));
    expect([noReason.status, noReason.code]).toEqual([422, 'VALIDATION']);
    const unknown = await apiError(
      admin.request('POST', `/v1/dismissals/${bob.dismissalId}/mark-absent`, { body: { expectedVersion: bob.version, reasonCode: 'parent_called' }, idempotencyKey: key('admin-absent') }),
    );
    expect([unknown.status, unknown.code]).toEqual([422, 'VALIDATION']);
    expect((await rowOf(sid, IDS.studentBob)).state).toBe('expected');

    const heldId = await setDismissal(sid, IDS.studentCarol, 'held', null);
    const held = await apiError(admin.markDismissalAbsent(heldId, { expectedVersion: 1, reasonCode: 'school_record' }, key('admin-absent')));
    expect([held.status, held.code]).toEqual([409, 'INVALID_TRANSITION']);
    expect(classifyReconError(held)).toBe('refusal');
  });

  it('bus with a matching plan records dismissed_other_method/bus; no plan -> METHOD_MISMATCH (Q3); classroom_staff still records without reasonCode', async () => {
    const sid = await startedSession();
    const date = (await snapshot(sid)).session.schoolDate;
    await putPlan(IDS.studentRiley, date, 'bus');
    const riley = await rowOf(sid, IDS.studentRiley);
    const plan = planRecordDisposition({ roles: ADMIN_ROLES, sessionStatus: 'active', row: riley, kind: 'bus', reasonCode: 'school_record' });
    if (!plan.send || plan.route !== 'dismiss-other-method') throw new Error(plan.message);
    const res = await admin.dismissOtherMethod(riley.dismissalId, plan.body, key('admin-bus'));
    expect(res.state).toBe('dismissed_other_method');
    expect((res as DismissalDto).otherMethod).toBe('bus');

    const bob = await rowOf(sid, IDS.studentBob);
    const mm = await apiError(admin.dismissOtherMethod(bob.dismissalId, { expectedVersion: bob.version, method: 'walker', reasonCode: 'school_record' }, key('admin-walk')));
    expect([mm.status, mm.code]).toEqual([409, 'METHOD_MISMATCH']);
    expect(explainReconError(mm, 'dismiss-other-method')).toMatch(/^METHOD_MISMATCH: /);

    const teacherRow = await rowOf(sid, IDS.studentAlice);
    const t = await teacher.markDismissalAbsent(teacherRow.dismissalId, { expectedVersion: teacherRow.version }, key('teacher-absent'));
    expect(t.state).toBe('absent');
  });
});

describe('P2-131r (Q2) revert — hard assertions against the live server', () => {
  if (!RUN_Q2) {
    it.todo(PENDING_Q2);
    return;
  }

  it('absent -> expected with visitId null and otherMethod null; replay stored; ROLE_DENIED for rcc_operator and classroom_staff; reason required', async () => {
    const sid = await startedSession();
    const id = await setDismissal(sid, IDS.studentAlice, 'absent', null);
    const row = await rowOf(sid, IDS.studentAlice);
    expect(row.dismissalId).toBe(id);
    const plan = planRevertDisposition({ roles: ADMIN_ROLES, sessionStatus: 'active', row, visits: [], reasonCode: 'recorded_in_error' });
    if (!plan.send) throw new Error(plan.message);
    for (const c of [rcc, teacher]) {
      const d = await apiError(c.revertDismissal(id, plan.body, key('revert')));
      expect([d.status, d.code]).toEqual([403, 'ROLE_DENIED']);
    }
    const noReason = await apiError(admin.request('POST', `/v1/dismissals/${id}/revert`, { body: { expectedVersion: row.version }, idempotencyKey: key('revert') }));
    expect([noReason.status, noReason.code]).toEqual([422, 'VALIDATION']);
    const k = key('revert');
    const res = await admin.revertDismissal(id, plan.body, k);
    expect({ state: res.state, visitId: res.visitId, otherMethod: res.otherMethod ?? null, version: res.version }).toEqual({
      state: 'expected',
      visitId: null,
      otherMethod: null,
      version: row.version + 1,
    });
    const replay = await admin.revertDismissal(id, plan.body, k);
    expect([replay.state, replay.version]).toEqual(['expected', res.version]);
    const again = await apiError(admin.revertDismissal(id, { expectedVersion: res.version, reasonCode: 'recorded_in_error' }, key('revert')));
    expect([again.status, again.code]).toEqual([409, 'INVALID_TRANSITION']);
  });

  it('absent row bound to a live visit -> INVALID_STATE visit_binding_live (parsed); held -> INVALID_TRANSITION; draft session -> SESSION_NOT_ACTIVE', async () => {
    const sid = await startedSession();
    const vid = await insertVisit(sid, 'queued', []);
    const id = await setDismissal(sid, IDS.studentBob, 'absent', vid); // mark-absent keeps visitId (ruling 2)
    const e = await apiError(admin.revertDismissal(id, { expectedVersion: 1, reasonCode: 'plan_changed' }, key('revert')));
    expect([e.status, e.code]).toEqual([409, 'INVALID_STATE']);
    const blockers = blockersFromError(e.code, e.details, REVERT_BLOCKER_CODES);
    expect(blockers?.map((b) => b.code)).toContain('visit_binding_live');
    expect(explainReconError(e, 'dismissal-revert')).toContain('visit_binding_live: ');
    expect(classifyReconError(e)).toBe('refusal');

    const heldId = await setDismissal(sid, IDS.studentCarol, 'held', null);
    const held = await apiError(admin.revertDismissal(heldId, { expectedVersion: 1, reasonCode: 'recorded_in_error' }, key('revert')));
    expect([held.status, held.code]).toEqual([409, 'INVALID_TRANSITION']);

    const draft = await createdSession();
    const draftId = await setDismissal(draft.sessionId, IDS.studentAlice, 'absent', null);
    const na = await apiError(admin.revertDismissal(draftId, { expectedVersion: 1, reasonCode: 'recorded_in_error' }, key('revert')));
    expect([na.status, na.code]).toEqual([409, 'SESSION_NOT_ACTIVE']);
  });
});

describe('P2-131r (VC) visit cancel — hard assertions against the live server', () => {
  if (!RUN_VC) {
    it.todo(PENDING_VC);
    return;
  }

  it('all_students_non_car via the RCC plan; replay stored; school_admin 403; afterwards a school_admin revert unbinds the student', async () => {
    const sid = await startedSession();
    const vid = await insertVisit(sid, 'queued', [IDS.studentAlice]);
    const did = await setDismissal(sid, IDS.studentAlice, 'absent', vid);
    const snap = await snapshot(sid);
    const visit = snap.visits.find((v) => v.visitId === vid)!;
    const plan = planVisitCancel({ roles: RCC_ROLES, sessionStatus: snap.session.status, visit, batches: snap.batches, dismissals: snap.dismissals, reasonCode: 'all_students_non_car' });
    if (!plan.send) throw new Error(plan.message);
    const denied = await apiError(admin.cancelVisit(vid, plan.body, key('cancel')));
    expect([denied.status, denied.code]).toEqual([403, 'ROLE_DENIED']);
    const k = key('cancel');
    const res = await rcc.cancelVisit(vid, plan.body, k);
    expect([res.state, res.version]).toEqual(['cancelled', visit.version + 1]);
    const replay = await rcc.cancelVisit(vid, plan.body, k);
    expect([replay.state, replay.version]).toEqual(['cancelled', res.version]);
    expect((await rowOf(sid, IDS.studentAlice)).state).toBe('absent'); // all_students_non_car leaves dispositions alone

    if (RUN_Q2) {
      const row = await rowOf(sid, IDS.studentAlice);
      const rev = await admin.revertDismissal(did, { expectedVersion: row.version, reasonCode: 'plan_changed' }, key('revert'));
      expect([rev.state, rev.visitId]).toEqual(['expected', null]);
    }
  });

  it('blockers: student_not_non_car, not_disassociated, student_held (parsed); pickup_resolved INVALID_TRANSITION; nothing written', async () => {
    const sid = await startedSession();
    const v1 = await insertVisit(sid, 'queued', [IDS.studentBob]);
    await setDismissal(sid, IDS.studentBob, 'expected', v1);
    const e1 = await apiError(rcc.cancelVisit(v1, { expectedVersion: 1, reasonCode: 'all_students_non_car' }, key('cancel')));
    expect([e1.status, e1.code]).toEqual([409, 'INVALID_STATE']);
    expect(blockersFromError(e1.code, e1.details, VISIT_CANCEL_BLOCKER_CODES)?.map((b) => b.code)).toContain('student_not_non_car');
    const e2 = await apiError(rcc.cancelVisit(v1, { expectedVersion: 1, reasonCode: 'false_detection' }, key('cancel')));
    expect(blockersFromError(e2.code, e2.details, VISIT_CANCEL_BLOCKER_CODES)?.map((b) => b.code)).toContain('not_disassociated');
    expect(explainReconError(e2, 'visit-cancel')).toMatch(/^INVALID_STATE: The visit cannot be cancelled\./);

    const v2 = await insertVisit(sid, 'loading', [IDS.studentCarol]);
    await setDismissal(sid, IDS.studentCarol, 'held', v2);
    const e3 = await apiError(rcc.cancelVisit(v2, { expectedVersion: 1, reasonCode: 'all_students_non_car' }, key('cancel')));
    expect(blockersFromError(e3.code, e3.details, VISIT_CANCEL_BLOCKER_CODES)?.map((b) => b.code)).toContain('student_held');

    const v3 = await insertVisit(sid, 'pickup_resolved', [IDS.studentRiley]);
    await setDismissal(sid, IDS.studentRiley, 'absent', v3);
    const e4 = await apiError(rcc.cancelVisit(v3, { expectedVersion: 1, reasonCode: 'all_students_non_car' }, key('cancel')));
    expect([e4.status, e4.code]).toEqual([409, 'INVALID_TRANSITION']);
    expect(classifyReconError(e4)).toBe('refusal');

    const snap = await snapshot(sid);
    for (const v of [v1, v2, v3]) expect(snap.visits.find((x) => x.visitId === v)!.state).not.toBe('cancelled');
  });
});

describe('P2-131r (BD) batch discard — hard assertions against the live server', () => {
  if (!RUN_BD) {
    it.todo(PENDING_BD);
    return;
  }

  it('discards a batch whose only member is cancelled; replay stored; school_admin 403; a live member -> RECONCILIATION_INCOMPLETE; exit_authorized -> INVALID_TRANSITION', async () => {
    const sid = await startedSession();
    const vCancelled = await insertVisit(sid, 'cancelled', []);
    const b1 = await insertBatch(sid, 'forming', [vCancelled]);
    const snap = await snapshot(sid);
    const plan = planBatchDiscard({ roles: RCC_ROLES, sessionStatus: snap.session.status, batch: snap.batches.find((b) => b.batchId === b1)!, visits: snap.visits });
    if (!plan.send) throw new Error(plan.message);
    const denied = await apiError(admin.discardBatch(b1, plan.body, key('discard')));
    expect([denied.status, denied.code]).toEqual([403, 'ROLE_DENIED']);
    const k = key('discard');
    const res = await rcc.discardBatch(b1, plan.body, k);
    expect(res.state).toBe('closed');
    const replay = await rcc.discardBatch(b1, plan.body, k);
    expect([replay.state, replay.version]).toEqual(['closed', res.version]);

    const vLive = await insertVisit(sid, 'loading', []);
    const b2 = await insertBatch(sid, 'loading', [vLive]);
    const inc = await apiError(rcc.discardBatch(b2, { expectedVersion: 1 }, key('discard')));
    expect([inc.status, inc.code]).toEqual([409, 'RECONCILIATION_INCOMPLETE']);
    expect(classifyReconError(inc)).toBe('refusal');
    const details = reconDetailsFromError(inc.code, inc.details);
    if (inc.details !== undefined) expect(details).not.toBeNull(); // legacy body (no details) is still valid
    expect(explainReconError(inc, 'batch-discard')).toMatch(/^RECONCILIATION_INCOMPLETE: /);

    const b3 = await insertBatch(sid, 'exit_authorized', []);
    const it3 = await apiError(rcc.discardBatch(b3, { expectedVersion: 1 }, key('discard')));
    expect([it3.status, it3.code]).toEqual([409, 'INVALID_TRANSITION']);
  });
  it('held batch (P2-131a5): discard is INVALID_TRANSITION; member cancel is INVALID_STATE with batch_held; session close lists hold_resolution_required; the RCC plans agree', async () => {
    const sid = await startedSession();
    const vid = await insertVisit(sid, 'loading', [IDS.studentAlice]);
    await setDismissal(sid, IDS.studentAlice, 'absent', vid);
    const bid = await insertBatch(sid, 'held', [vid]);
    const snap = await snapshot(sid);
    const batch = snap.batches.find((b) => b.batchId === bid)!;
    // RCC plans refuse locally with the same codes the server returns.
    expect(planBatchDiscard({ roles: RCC_ROLES, sessionStatus: snap.session.status, batch, visits: snap.visits }).code).toBe('INVALID_TRANSITION');
    const visit = snap.visits.find((v) => v.visitId === vid)!;
    const plan = planVisitCancel({ roles: RCC_ROLES, sessionStatus: snap.session.status, visit, batches: snap.batches, dismissals: snap.dismissals, reasonCode: 'all_students_non_car' });
    expect(plan.send).toBe(false);
    expect(!plan.send && plan.blockers?.map((b) => b.code)).toContain('batch_held');

    const d = await apiError(rcc.discardBatch(bid, { expectedVersion: batch.version }, key('discard')));
    expect([d.status, d.code]).toEqual([409, 'INVALID_TRANSITION']);
    expect(classifyReconError(d)).toBe('refusal');
    const c = await apiError(rcc.cancelVisit(vid, { expectedVersion: visit.version, reasonCode: 'all_students_non_car' }, key('cancel')));
    expect([c.status, c.code]).toEqual([409, 'INVALID_STATE']);
    const codes = blockersFromError(c.code, c.details, VISIT_CANCEL_BLOCKER_CODES)?.map((b) => b.code);
    expect(codes).toContain('batch_held');
    expect(explainReconError(c, 'visit-cancel')).toContain('batch_held: ');
    // Session close: settle the roster, then the held batch has no terminal path.
    await settleProvisionedRoster(db, sid);
    const close = await apiError(admin.closeSession(sid, { expectedVersion: snap.session.version, reconciliationReportId: randomUUID(), unresolvedCaseAcknowledgements: [] }));
    expect([close.status, close.code]).toEqual([409, 'RECONCILIATION_INCOMPLETE']);
    const details = reconDetailsFromError(close.code, close.details);
    expect(details).not.toBeNull();
    expect(details!.remainingBatches.find((b) => b.batchId === bid)?.blockingCode).toBe('hold_resolution_required');
    expect(details!.remainingVisits.find((v) => v.visitId === vid)?.blockingCode).toBe('hold_resolution_required');
    expect(explainReconError(close, 'session-close')).toContain('hold_resolution_required');
  });
});
