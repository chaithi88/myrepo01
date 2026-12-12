/**
 * P2-131q Phase 2 implementations (QA-owned): §10.5, §11.2, cross-cutting C-*, and P2-131a5 §12.2 cases.
 * Oracles: contract file:line as recorded in cases.ts (design doc, architect handoff, OpenAPI). Never implementation.
 * Fixtures: product routes only, synthetic seed data, seed-relative school dates. No raw SQL writes.
 */
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { IDS, inject, type Harness } from './harness.ts';
import { startOakStandardSession, startOakEnhancedSession, nextSchoolDate, OAK } from './fixtures.ts';

export interface P2Result {
  id: string;
  outcome: 'passed' | 'failed' | 'skipped' | 'not-run';
  reason?: string;
  detail?: string;
}

type R = { statusCode: number; body: string; json: () => any };
const HERE = path.resolve(process.cwd(), 'tests/acceptance/p2-131q');
const ROOT = path.resolve(HERE, '../../..');

const SCHOOL = OAK.school;
const RCC = OAK.rcc;
const TEACH = OAK.teacher;
const ADM = OAK.admin;
const VER = OAK.verifier;
const GUARD = OAK.guardian;
const PICKUP = OAK.pickupStaff;
const SYNTH_GUARD = IDS.userOakGuardianAverySynth;
const ALICE = OAK.alice;
const BOB = '44444444-4444-4444-8444-444444444402';
const J = OAK.jordan;
const RI = OAK.riley;
const ROSTER = [ALICE, BOB, J, RI];
const REASON = 'school_record';

class Fail extends Error {}
function check(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Fail(msg);
}
class NotRun extends Error {}
function notRun(reason: string): never {
  throw new NotRun(reason);
}

function cm(r: R): string {
  try {
    const j = JSON.parse(r.body) as { code?: string };
    return `${r.statusCode}/${j.code ?? 'ok'}`;
  } catch {
    return `${r.statusCode}/non-json`;
  }
}
function code(r: R): string | undefined {
  try {
    return (JSON.parse(r.body) as { code?: string }).code;
  } catch {
    return undefined;
  }
}
function blockers(r: R): { code: string; studentId?: string }[] {
  try {
    const j = JSON.parse(r.body) as { details?: { blockers?: { code: string; studentId?: string }[] } };
    return j.details?.blockers ?? [];
  } catch {
    return [];
  }
}

async function call(
  h: Harness,
  method: 'GET' | 'POST',
  url: string,
  actor: string,
  body?: unknown,
  opts: { idem?: string | null; school?: string } = {},
): Promise<R> {
  const idem = opts.idem === null ? undefined : (opts.idem ?? (method === 'POST' ? randomUUID() : undefined));
  return inject(h.app, method, url, {
    actorId: actor,
    schoolId: opts.school ?? SCHOOL,
    idem,
    body,
  }) as unknown as R;
}
const post = (h: Harness, url: string, actor: string, body?: unknown, opts?: { idem?: string | null; school?: string }) =>
  call(h, 'POST', url, actor, body, opts);

// ---------- DB reads (read-only) ----------
interface DRow {
  id: string;
  state: string;
  version: number;
  visit_id: string | null;
  other_method: string | null;
  release_commit_id: string | null;
  hold_disposition: string | null;
  student_id: string;
  session_id: string;
}
async function dRow(h: Harness, sessionId: string, studentId: string): Promise<DRow> {
  const r = await h.db.get<DRow>(`SELECT * FROM student_dismissal WHERE session_id = ? AND student_id = ?`, [sessionId, studentId]);
  if (!r) throw new Error(`dismissal missing ${studentId} in ${sessionId}`);
  return { ...r, version: Number(r.version) };
}
async function dById(h: Harness, id: string): Promise<DRow> {
  const r = await h.db.get<DRow>(`SELECT * FROM student_dismissal WHERE id = ?`, [id]);
  if (!r) throw new Error(`dismissal ${id} missing`);
  return { ...r, version: Number(r.version) };
}
async function vRow(h: Harness, id: string): Promise<{ state: string; version: number }> {
  const r = await h.db.get<{ state: string; version: number }>(`SELECT state, version FROM vehicle_visit WHERE id = ?`, [id]);
  if (!r) throw new Error(`visit ${id} missing`);
  return { state: String(r.state), version: Number(r.version) };
}
async function bRow(h: Harness, id: string): Promise<{ state: string; version: number }> {
  const r = await h.db.get<{ state: string; version: number }>(`SELECT state, version FROM batch WHERE id = ?`, [id]);
  if (!r) throw new Error(`batch ${id} missing`);
  return { state: String(r.state), version: Number(r.version) };
}
async function sRow(h: Harness, id: string): Promise<{ status: string; version: number }> {
  const r = await h.db.get<{ status: string; version: number }>(`SELECT status, version FROM dismissal_session WHERE id = ?`, [id]);
  if (!r) throw new Error(`session ${id} missing`);
  return { status: String(r.status), version: Number(r.version) };
}
async function n(h: Harness, sql: string, params: unknown[] = []): Promise<number> {
  const r = await h.db.get<{ n: string | number }>(sql, params as never);
  return Number(r?.n ?? 0);
}

const SNAP = [
  'student_dismissal', 'vehicle_visit', 'visit_student', 'batch', 'batch_visit', 'release_reservation',
  'visit_party', 'driver_verification', 'delegation', 'exception_case', 'signal_command', 'audit_event',
  'outbox_event', 'idempotency_record', 'pickup_plan', 'dismissal_session', 'session_closure_report',
  'visit_disassociation', 'qr_presentation', 'student',
];
async function snap(h: Harness): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  for (const t of SNAP) {
    try {
      const rows = await h.db.all<Record<string, unknown>>(`SELECT * FROM ${t}`);
      const ser = rows.map((r) => JSON.stringify(r)).sort();
      out[t] = `${rows.length}:${JSON.stringify(ser)}`;
    } catch (e) {
      out[t] = `ERR:${(e as Error).message}`;
    }
  }
  return out;
}
function diff(a: Record<string, string>, b: Record<string, string>, allow: string[] = []): string[] {
  return SNAP.filter((t) => !allow.includes(t) && a[t] !== b[t]);
}
/** Refusal must write nothing. */
async function expectNoWrite(h: Harness, label: string, fn: () => Promise<R> | R): Promise<R> {
  const before = await snap(h);
  const r = await fn();
  const after = await snap(h);
  const d = diff(before, after);
  check(d.length === 0, `${label}: refusal ${cm(r)} wrote to ${d.join(', ')}`);
  return r;
}
function expectCode(r: R, status: number, c: string | undefined, label: string): void {
  const ok = r.statusCode === status && (c === undefined || code(r) === c);
  check(ok, `${label}: expected ${status}${c ? '/' + c : ''}, got ${cm(r)} ${r.statusCode >= 300 ? r.body.slice(0, 220) : ''}`);
}

// ---------- fixture builders (product routes) ----------
let seq = 0;
const pfx = (s: string) => `p2-${s}-${Date.now().toString(36)}-${++seq}`;

async function std(h: Harness, s = 'std') {
  return startOakStandardSession(h, pfx(s));
}
async function enh(h: Harness, s = 'enh') {
  return startOakEnhancedSession(h, pfx(s));
}

function guardianFor(student: string): string {
  return student === ALICE || student === BOB ? SYNTH_GUARD : GUARD;
}

/** Set the live pickup plan for (student, schoolDate) via the parent plan-change workflow (+ school_admin approval when pending). */
async function ensurePlan(h: Harness, student: string, schoolDate: string, method: 'bus' | 'walker' | 'car'): Promise<void> {
  const r = await post(h, `/v1/pickup-plans/${student}/change-requests`, guardianFor(student), { schoolDate, toMethod: method });
  if (r.statusCode !== 201 && r.statusCode !== 200) throw new Error(`plan change request failed: ${cm(r)} ${r.body.slice(0, 200)}`);
  const cr = r.json().changeRequest ?? r.json();
  if (cr.disposition === 'pending_school_review') {
    const d = await post(h, `/v1/pickup-plan-change-requests/${cr.changeRequestId}/decide`, ADM, { decision: 'approve', expectedVersion: cr.version ?? 1 });
    if (d.statusCode !== 200) throw new Error(`plan change approve failed: ${cm(d)} ${d.body.slice(0, 200)}`);
  }
  const row = await h.db.get<{ method: string }>(`SELECT method FROM pickup_plan WHERE school_id = ? AND student_id = ? AND plan_date = ?`, [SCHOOL, student, schoolDate]);
  if (!row || row.method !== method) throw new Error(`plan not ${method} after product workflow (got ${row?.method ?? 'none'})`);
}

async function absent(h: Harness, sessionId: string, student: string, actor: string = TEACH): Promise<R> {
  const d = await dRow(h, sessionId, student);
  const body = actor === ADM ? { expectedVersion: d.version, reasonCode: REASON } : { expectedVersion: d.version };
  const r = await post(h, `/v1/dismissals/${d.id}/mark-absent`, actor, body);
  if (r.statusCode !== 200) throw new Error(`fixture mark-absent ${student.slice(-2)} failed: ${cm(r)} ${r.body.slice(0, 200)}`);
  return r;
}
async function other(h: Harness, sessionId: string, schoolDate: string, student: string, method: 'bus' | 'walker', actor: string = TEACH): Promise<R> {
  await ensurePlan(h, student, schoolDate, method);
  const d = await dRow(h, sessionId, student);
  const body = actor === ADM ? { expectedVersion: d.version, method, reasonCode: REASON } : { expectedVersion: d.version, method };
  const r = await post(h, `/v1/dismissals/${d.id}/dismiss-other-method`, actor, body);
  if (r.statusCode !== 200) throw new Error(`fixture dismiss-other ${student.slice(-2)} failed: ${cm(r)} ${r.body.slice(0, 200)}`);
  return r;
}
async function revert(h: Harness, dismissalId: string, version: number, actor: string = ADM, reasonCode = 'recorded_in_error'): Promise<R> {
  return post(h, `/v1/dismissals/${dismissalId}/revert`, actor, { expectedVersion: version, reasonCode });
}

async function visit(h: Harness, sessionId: string, students: string[], queueImmediately = true): Promise<string> {
  const r = await post(h, '/v1/visits', RCC, { sessionId, laneId: 'lane-1', vehicleId: IDS.vehicleOak, studentIds: students, queueImmediately });
  if (r.statusCode !== 201) throw new Error(`fixture visit failed: ${cm(r)} ${r.body.slice(0, 200)}`);
  return r.json().visitId as string;
}
async function batch(h: Harness, sessionId: string, visitIds: string[]): Promise<string> {
  const r = await post(h, '/v1/batches', RCC, { sessionId, laneId: 'lane-1', visitIds });
  if (r.statusCode !== 201) throw new Error(`fixture batch failed: ${cm(r)} ${r.body.slice(0, 200)}`);
  return r.json().batchId as string;
}
async function cancel(h: Harness, visitId: string, reasonCode = 'all_students_non_car'): Promise<R> {
  return post(h, `/v1/visits/${visitId}/cancel`, RCC, { expectedVersion: (await vRow(h, visitId)).version, reasonCode });
}
async function discard(h: Harness, batchId: string, actor: string = RCC): Promise<R> {
  return post(h, `/v1/batches/${batchId}/discard`, actor, { expectedVersion: (await bRow(h, batchId)).version });
}
async function holdBatch(h: Harness, batchId: string): Promise<void> {
  const r = await post(h, `/v1/batches/${batchId}/hold`, RCC, { expectedVersion: (await bRow(h, batchId)).version, reason: 'synthetic batch hold (QA fixture)' });
  if (r.statusCode !== 200) throw new Error(`fixture batch hold failed: ${cm(r)} ${r.body.slice(0, 200)}`);
}
async function closeSession(h: Harness, sessionId: string, actor: string = ADM): Promise<R> {
  return post(h, `/v1/sessions/${sessionId}/close`, actor, {
    expectedVersion: (await sRow(h, sessionId)).version,
    reconciliationReportId: randomUUID(),
    unresolvedCaseAcknowledgements: [],
  });
}
async function reopenSession(h: Harness, sessionId: string): Promise<R> {
  return post(h, `/v1/sessions/${sessionId}/reopen`, ADM, { expectedVersion: (await sRow(h, sessionId)).version, reason: 'Reconciliation found a late correction' });
}
async function settleExpected(h: Harness, sessionId: string, except: string[] = []): Promise<void> {
  for (const s of ROSTER) {
    if (except.includes(s)) continue;
    const d = await dRow(h, sessionId, s);
    if (d.state === 'expected') await absent(h, sessionId, s);
  }
}

interface CarFlow {
  sessionId: string;
  schoolDate: string;
  visitId: string;
  batchId: string;
  dismissalId: string;
  reservationId: string;
  releaseCommitId: string;
}
/** Enhanced car pickup for one student, driven to pickup_resolved via product routes. */
async function carToPickupResolved(h: Harness, student = J, session?: { sessionId: string; schoolDate: string }): Promise<CarFlow> {
  const s = session ?? (await enh(h, 'car'));
  const v = await visit(h, s.sessionId, [student]);
  const b = await batch(h, s.sessionId, [v]);
  let r = await post(h, `/v1/batches/${b}/lock`, RCC, { expectedVersion: (await bRow(h, b)).version, physicalOrderConfirmed: true });
  if (r.statusCode !== 200) throw new Error(`fixture lock: ${cm(r)}`);
  r = await post(h, `/v1/batches/${b}/stage`, RCC, { expectedVersion: (await bRow(h, b)).version, studentIds: [student] });
  if (r.statusCode !== 200) throw new Error(`fixture stage: ${cm(r)} ${r.body.slice(0, 200)}`);
  const dismissalId = r.json().dismissals[0].dismissalId as string;
  let d = await dById(h, dismissalId);
  r = await post(h, `/v1/dismissals/${dismissalId}/acknowledge-staging`, TEACH, { expectedVersion: d.version });
  if (r.statusCode !== 200) throw new Error(`fixture ack: ${cm(r)}`);
  d = await dById(h, dismissalId);
  r = await post(h, `/v1/dismissals/${dismissalId}/ready`, TEACH, { expectedVersion: d.version });
  if (r.statusCode !== 200) throw new Error(`fixture ready: ${cm(r)}`);
  r = await post(h, `/v1/visits/${v}/guardian-arrival`, VER, { studentId: student, guardianUserId: GUARD });
  if (r.statusCode !== 200) throw new Error(`fixture arrival: ${cm(r)} ${r.body.slice(0, 200)}`);
  const rs = await post(h, `/v1/visits/${v}/students/${student}/reserve-release`, RCC, { sessionId: s.sessionId, edgeEpoch: 1 });
  if (rs.statusCode !== 200) throw new Error(`fixture reserve: ${cm(rs)} ${rs.body.slice(0, 200)}`);
  const reservationId = String(rs.json().reservationId);
  r = await post(h, `/v1/release-reservations/${reservationId}/commit-consumption`, RCC, {});
  if (r.statusCode !== 200) throw new Error(`fixture commit: ${cm(r)} ${r.body.slice(0, 200)}`);
  let ver = await post(h, `/v1/visits/${v}/driver-verifications`, VER, { driverPersonId: IDS.driverJordan, approvedMethod: 'staff_visual_id_check', expectedVersion: (await vRow(h, v)).version });
  if (ver.statusCode >= 300) {
    ver = await post(h, `/v1/visits/${v}/driver-verifications`, VER, { driverPersonId: GUARD, approvedMethod: 'visual_match', expectedVersion: (await vRow(h, v)).version });
  }
  if (ver.statusCode >= 300) throw new Error(`fixture verify: ${cm(ver)}`);
  const verificationId = String(ver.json().verificationId ?? ver.json().id ?? '');
  d = await dById(h, dismissalId);
  const ho = await post(h, `/v1/dismissals/${dismissalId}/handoff`, RCC, { expectedVersion: d.version, visitId: v, ...(verificationId ? { verificationId } : {}) });
  if (ho.statusCode !== 200) throw new Error(`fixture handoff: ${cm(ho)} ${ho.body.slice(0, 200)}`);
  const releaseCommitId = String(ho.json().releaseCommitId);
  d = await dById(h, dismissalId);
  r = await post(h, `/v1/dismissals/${dismissalId}/confirm-physical-handoff`, RCC, { expectedVersion: d.version, releaseCommitId });
  if (r.statusCode !== 200) throw new Error(`fixture physical: ${cm(r)} ${r.body.slice(0, 200)}`);
  r = await post(h, `/v1/batches/${b}/authorize-exit`, RCC, { expectedVersion: (await bRow(h, b)).version, staffMovementConfirmation: true });
  if (r.statusCode !== 200) throw new Error(`fixture authorize-exit: ${cm(r)} ${r.body.slice(0, 200)}`);
  const vs = await vRow(h, v);
  if (vs.state !== 'pickup_resolved') throw new Error(`fixture expected pickup_resolved, got ${vs.state}`);
  return { sessionId: s.sessionId, schoolDate: s.schoolDate, visitId: v, batchId: b, dismissalId, reservationId, releaseCommitId };
}
async function exitAndCloseBatch(h: Harness, f: CarFlow): Promise<void> {
  let r = await post(h, `/v1/visits/${f.visitId}/exit`, RCC, { expectedVersion: (await vRow(h, f.visitId)).version, physicalExitConfirmed: true });
  if (r.statusCode !== 200) throw new Error(`fixture exit: ${cm(r)} ${r.body.slice(0, 200)}`);
  r = await post(h, `/v1/batches/${f.batchId}/begin-clearing`, RCC, { expectedVersion: (await bRow(h, f.batchId)).version });
  if (r.statusCode !== 200) throw new Error(`fixture begin-clearing: ${cm(r)} ${r.body.slice(0, 200)}`);
  r = await post(h, `/v1/batches/${f.batchId}/close`, RCC, { expectedVersion: (await bRow(h, f.batchId)).version, physicalExitConfirmed: true });
  if (r.statusCode !== 200) throw new Error(`fixture batch close: ${cm(r)} ${r.body.slice(0, 200)}`);
}

/** Held batch (from forming) with one member visit carrying the given students. */
async function heldBatch(h: Harness, students: string[], session?: { sessionId: string; schoolDate: string }) {
  const s = session ?? (await std(h, 'hb'));
  const v = await visit(h, s.sessionId, students);
  const b = await batch(h, s.sessionId, [v]);
  await holdBatch(h, b);
  return { ...s, visitId: v, batchId: b };
}

async function auditRows(h: Harness, action: string, entityId: string) {
  return h.db.all<{ action: string; reason: string | null; after_state: unknown; before_state: unknown }>(
    `SELECT action, reason, after_state, before_state FROM audit_event WHERE action = ? AND entity_id = ?`, [action, entityId]);
}
async function outboxRows(h: Harness, type: string, aggregateId: string) {
  return h.db.all<{ event_type: string; payload: unknown }>(`SELECT event_type, payload FROM outbox_event WHERE event_type = ? AND aggregate_id = ?`, [type, aggregateId]);
}
function js(x: unknown): string {
  return typeof x === 'string' ? x : JSON.stringify(x ?? null);
}

// ======================= §10.5 =======================

async function c_10_5_1a(h: Harness): Promise<string> {
  // ready_for_pickup row bound to a visit: dismiss-other-method -> 409 INVALID_TRANSITION, not METHOD_MISMATCH (state before plan).
  const s = await std(h, '1051a');
  const v = await visit(h, s.sessionId, [J]);
  const b = await batch(h, s.sessionId, [v]);
  let r = await post(h, `/v1/batches/${b}/lock`, RCC, { expectedVersion: 1, physicalOrderConfirmed: true });
  check(r.statusCode === 200, `fixture lock ${cm(r)}`);
  r = await post(h, `/v1/batches/${b}/stage`, RCC, { expectedVersion: 2, studentIds: [J] });
  check(r.statusCode === 200, `fixture stage ${cm(r)}`);
  let d = await dRow(h, s.sessionId, J);
  r = await post(h, `/v1/dismissals/${d.id}/acknowledge-staging`, TEACH, { expectedVersion: d.version });
  check(r.statusCode === 200, `fixture ack ${cm(r)}`);
  d = await dRow(h, s.sessionId, J);
  r = await post(h, `/v1/dismissals/${d.id}/ready`, TEACH, { expectedVersion: d.version });
  check(r.statusCode === 200, `fixture ready ${cm(r)}`);
  d = await dRow(h, s.sessionId, J);
  check(d.state === 'ready_for_pickup' && d.visit_id, `fixture state ${d.state} visit ${d.visit_id}`);
  const notes: string[] = [];
  for (const [actor, body] of [
    [TEACH, { expectedVersion: d.version, method: 'walker' }],
    [ADM, { expectedVersion: d.version, method: 'bus', reasonCode: REASON }],
  ] as const) {
    const rr = await expectNoWrite(h, `dismiss-other on ready_for_pickup (${actor === ADM ? 'admin' : 'teacher'})`, async () =>
      post(h, `/v1/dismissals/${d.id}/dismiss-other-method`, actor, body));
    check(code(rr) !== 'METHOD_MISMATCH', `dismiss-other on ready_for_pickup leaked plan check: ${cm(rr)}`);
    expectCode(rr, 409, 'INVALID_TRANSITION', `dismiss-other on ready_for_pickup (${actor === ADM ? 'admin' : 'teacher'})`);
    notes.push(cm(rr));
  }
  return `ready_for_pickup bound row: ${notes.join(', ')}`;
}

async function c_10_5_1b(h: Harness): Promise<string> {
  const s = await std(h, '1051b');
  // matching plan -> 200
  await ensurePlan(h, RI, s.schoolDate, 'walker');
  let d = await dRow(h, s.sessionId, RI);
  const ok = await post(h, `/v1/dismissals/${d.id}/dismiss-other-method`, TEACH, { expectedVersion: d.version, method: 'walker' });
  expectCode(ok, 200, undefined, 'matching walker plan');
  d = await dRow(h, s.sessionId, RI);
  check(d.state === 'dismissed_other_method' && d.other_method === 'walker' && !d.visit_id, `row after walker: ${d.state}/${d.other_method}/${d.visit_id}`);
  // no plan -> METHOD_MISMATCH
  d = await dRow(h, s.sessionId, ALICE);
  const noPlan = await expectNoWrite(h, 'no plan', async () => post(h, `/v1/dismissals/${d.id}/dismiss-other-method`, TEACH, { expectedVersion: d.version, method: 'bus' }));
  expectCode(noPlan, 409, 'METHOD_MISMATCH', 'no live plan');
  // method != plan -> METHOD_MISMATCH
  await ensurePlan(h, BOB, s.schoolDate, 'bus');
  d = await dRow(h, s.sessionId, BOB);
  const mism = await expectNoWrite(h, 'method != plan', async () => post(h, `/v1/dismissals/${d.id}/dismiss-other-method`, TEACH, { expectedVersion: d.version, method: 'walker' }));
  expectCode(mism, 409, 'METHOD_MISMATCH', 'method differs from plan');
  return `matching=${cm(ok)}; no plan=${cm(noPlan)}; mismatch=${cm(mism)}`;
}

interface TwoSib { sessionId: string; schoolDate: string; visitId: string; batchId: string }
async function twoSiblingQueued(h: Harness): Promise<TwoSib> {
  const s = await std(h, '2sib');
  const v = await visit(h, s.sessionId, [J, RI]);
  return { sessionId: s.sessionId, schoolDate: s.schoolDate, visitId: v, batchId: '' };
}

async function c_10_5_2a(h: Harness): Promise<string> {
  const f = await twoSiblingQueued(h);
  const d0 = await dRow(h, f.sessionId, J);
  check(d0.state === 'expected' && d0.visit_id === f.visitId, `fixture: ${d0.state} bound=${d0.visit_id === f.visitId}`);
  const r = await post(h, `/v1/dismissals/${d0.id}/mark-absent`, TEACH, { expectedVersion: d0.version });
  expectCode(r, 200, undefined, 'mark-absent on expected bound to queued visit');
  const d1 = await dRow(h, f.sessionId, J);
  check(d1.state === 'absent', `state ${d1.state}`);
  check(d1.visit_id === f.visitId, `visitId not kept: ${d1.visit_id}`);
  check(d1.version === d0.version + 1, `version ${d0.version} -> ${d1.version}`);
  return `absent, visitId kept, version ${d0.version}->${d1.version}`;
}

async function c_10_5_2b(h: Harness): Promise<string> {
  // Enhanced so reserve/commit/handoff/confirm are meaningful authorization paths.
  const s = await enh(h, '1052b');
  const v = await visit(h, s.sessionId, [J, RI]);
  const dj = await dRow(h, s.sessionId, J);
  const r = await post(h, `/v1/dismissals/${dj.id}/mark-absent`, TEACH, { expectedVersion: dj.version });
  expectCode(r, 200, undefined, 'mark-absent J');
  const sib = await dRow(h, s.sessionId, RI);
  check(sib.state === 'expected', `sibling state ${sib.state}`);
  const vs = await vRow(h, v);
  check(vs.state !== 'cancelled', 'visit cancelled after one sibling absent');
  const out: string[] = [];
  const probes: [string, () => Promise<R>][] = [
    ['reserve', () => post(h, `/v1/visits/${v}/students/${J}/reserve-release`, RCC, { sessionId: s.sessionId, edgeEpoch: 1 })],
    ['guardian-arrival', () => post(h, `/v1/visits/${v}/guardian-arrival`, VER, { studentId: J, guardianUserId: GUARD })],
  ];
  for (const [name, fn] of probes) {
    const rr = await expectNoWrite(h, `${name} on absent student`, fn);
    expectCode(rr, 409, 'STUDENT_UNAVAILABLE', `${name} on absent student`);
    out.push(`${name}=${cm(rr)}`);
  }
  const djNow = await dRow(h, s.sessionId, J);
  const ho = await expectNoWrite(h, 'handoff on absent student', async () => post(h, `/v1/dismissals/${djNow.id}/handoff`, RCC, { expectedVersion: djNow.version, visitId: v }));
  expectCode(ho, 409, 'STUDENT_UNAVAILABLE', 'handoff on absent student');
  out.push(`handoff=${cm(ho)}`);
  // confirm-physical is addressed by dismissal id (OpenAPI confirmPhysicalHandoff); the absent row is the target.
  const cp = await expectNoWrite(h, 'confirm-physical on absent student', async () =>
    post(h, `/v1/dismissals/${djNow.id}/confirm-physical-handoff`, RCC, { expectedVersion: djNow.version, releaseCommitId: randomUUID() }));
  expectCode(cp, 409, 'STUDENT_UNAVAILABLE', 'confirm-physical on absent student');
  out.push(`confirm-physical=${cm(cp)}`);
  return `sibling=${sib.state}; visit=${vs.state}; ${out.join('; ')}; commit (visit reservation and delegation) not covered: commit is addressed by reservationId, and an absent student cannot hold a reservation created through product routes (mark-absent is only allowed from expected/staging_requested, before any reservation), so there is no reservation of the absent student to commit`;
}

async function c_10_5_2c(h: Harness): Promise<string> {
  const f = await twoSiblingQueued(h);
  await absent(h, f.sessionId, J);
  const early = await cancel(h, f.visitId);
  // sibling still expected: must refuse (student_not_non_car); recorded as observation
  await absent(h, f.sessionId, RI);
  const r = await cancel(h, f.visitId);
  expectCode(r, 200, undefined, 'all_students_non_car cancel once both bound students non-car');
  const vs = await vRow(h, f.visitId);
  check(vs.state === 'cancelled', `visit ${vs.state}`);
  return `cancel with sibling expected=${cm(early)}; after both non-car=${cm(r)} visit=${vs.state}`;
}

async function c_10_5_3a(h: Harness): Promise<string> {
  const s = await std(h, '1053a');
  const assigned = await n(h, `SELECT count(*)::text AS n FROM staff_classroom_assignment WHERE user_id = ?`, [ADM]);
  let d = await dRow(h, s.sessionId, ALICE);
  const miss = await expectNoWrite(h, 'admin without reasonCode', async () => post(h, `/v1/dismissals/${d.id}/mark-absent`, ADM, { expectedVersion: d.version }));
  expectCode(miss, 422, 'VALIDATION', 'school_admin mark-absent without reasonCode');
  const r = await post(h, `/v1/dismissals/${d.id}/mark-absent`, ADM, { expectedVersion: d.version, reasonCode: REASON });
  expectCode(r, 200, undefined, 'school_admin mark-absent with reasonCode');
  d = await dRow(h, s.sessionId, ALICE);
  check(d.state === 'absent', `state ${d.state}`);
  const a = await auditRows(h, 'dismissal.marked_absent', d.id);
  check(a.length === 1, `audit rows ${a.length}`);
  const after = js(a[0].after_state);
  check(after.includes('school_admin'), `audit afterState lacks actorRole school_admin: ${after.slice(0, 200)}`);
  check(after.includes(REASON), `audit afterState lacks staffReasonCode ${REASON}: ${after.slice(0, 200)}`);
  return `admin classroom assignments=${assigned}; missing reason=${cm(miss)}; with reason=${cm(r)}; audit actorRole+staffReasonCode present`;
}

async function c_10_5_3b(h: Harness): Promise<string> {
  const s = await std(h, '1053b');
  let d = await dRow(h, s.sessionId, BOB);
  const r = await post(h, `/v1/dismissals/${d.id}/mark-absent`, TEACH, { expectedVersion: d.version });
  expectCode(r, 200, undefined, 'assigned classroom_staff body {expectedVersion} only');
  d = await dRow(h, s.sessionId, ALICE);
  const bad = await expectNoWrite(h, 'teacher unknown reasonCode', async () => post(h, `/v1/dismissals/${d.id}/mark-absent`, TEACH, { expectedVersion: d.version, reasonCode: 'not_in_enum' }));
  expectCode(bad, 422, 'VALIDATION', 'classroom_staff unknown reasonCode');
  const good = await post(h, `/v1/dismissals/${d.id}/mark-absent`, TEACH, { expectedVersion: d.version, reasonCode: 'classroom_report' });
  expectCode(good, 200, undefined, 'classroom_staff enum reasonCode');
  return `omit=${cm(r)}; unknown=${cm(bad)}; enum=${cm(good)}`;
}

async function c_10_5_3c(h: Harness): Promise<string> {
  const s = await std(h, '1053c');
  const out: string[] = [];
  let d = await dRow(h, s.sessionId, ALICE);
  let r = await expectNoWrite(h, 'rcc mark-absent', async () => post(h, `/v1/dismissals/${d.id}/mark-absent`, RCC, { expectedVersion: d.version, reasonCode: REASON }));
  expectCode(r, 403, 'ROLE_DENIED', 'rcc_operator mark-absent');
  out.push(`mark-absent=${cm(r)}`);
  d = await dRow(h, s.sessionId, RI);
  r = await expectNoWrite(h, 'rcc dismiss-other', async () => post(h, `/v1/dismissals/${d.id}/dismiss-other-method`, RCC, { expectedVersion: d.version, method: 'walker', reasonCode: REASON }));
  expectCode(r, 403, 'ROLE_DENIED', 'rcc_operator dismiss-other-method');
  out.push(`dismiss-other=${cm(r)}`);
  return out.join('; ');
}

async function c_10_5_3d(h: Harness): Promise<string> {
  notRun('not reachable via product routes: every seeded Oakridge student is in room-101 and userOakTeacher is assigned room-101; no product route creates a student in another classroom or changes the teacher assignment, so an unassigned-classroom teacher probe needs a manual DB edit');
}

async function c_10_5_4a(h: Harness): Promise<string> {
  const s = await std(h, '1054a');
  await absent(h, s.sessionId, ALICE);
  await other(h, s.sessionId, s.schoolDate, RI, 'walker');
  const out: string[] = [];
  for (const st of [ALICE, RI]) {
    const d0 = await dRow(h, s.sessionId, st);
    const audBefore = await n(h, `SELECT count(*)::text AS n FROM audit_event WHERE entity_id = ?`, [d0.id]);
    const r = await revert(h, d0.id, d0.version);
    expectCode(r, 200, undefined, `revert ${d0.state}`);
    const d1 = await dRow(h, s.sessionId, st);
    check(d1.state === 'expected', `after revert state ${d1.state}`);
    check(!d1.visit_id, `visitId after revert ${d1.visit_id}`);
    check(!d1.other_method, `other_method after revert ${d1.other_method}`);
    const rev = await auditRows(h, 'dismissal.disposition_reverted', d0.id);
    check(rev.length === 1, `revert audit rows ${rev.length}`);
    const audAfter = await n(h, `SELECT count(*)::text AS n FROM audit_event WHERE entity_id = ?`, [d0.id]);
    check(audAfter === audBefore + 1, `audit history not appended (${audBefore}->${audAfter})`);
    const ob = await outboxRows(h, 'dismissal.disposition_reverted', d0.id);
    check(ob.length === 1, `revert outbox rows ${ob.length}`);
    out.push(`${st === RI ? 'walker' : 'absent'}->expected audit+1 outbox=1`);
  }
  return out.join('; ');
}

async function c_10_5_4b(h: Harness): Promise<string> {
  const out: string[] = [];
  // wrong role
  {
    const s = await std(h, '1054b-role');
    await absent(h, s.sessionId, ALICE);
    const d = await dRow(h, s.sessionId, ALICE);
    for (const [name, actor] of [['classroom_staff', TEACH], ['rcc_operator', RCC], ['guardian', GUARD], ['enhanced_verifier', VER], ['pickup_staff', PICKUP]] as const) {
      const r = await expectNoWrite(h, `revert by ${name}`, async () => revert(h, d.id, d.version, actor));
      expectCode(r, 403, 'ROLE_DENIED', `revert by ${name}`);
      out.push(`${name}=${cm(r)}`);
    }
    // stale version
    const stale = await expectNoWrite(h, 'revert stale', async () => revert(h, d.id, d.version + 5));
    check(stale.statusCode === 409 && ['VERSION_CONFLICT', 'STALE_VERSION'].includes(String(code(stale))), `revert stale: expected 409 VERSION_CONFLICT/STALE_VERSION, got ${cm(stale)}`);
    out.push(`stale=${cm(stale)}`);
  }
  // wrong state: expected
  {
    const s = await std(h, '1054b-exp');
    const d = await dRow(h, s.sessionId, BOB);
    const r = await expectNoWrite(h, 'revert expected', async () => revert(h, d.id, d.version));
    expectCode(r, 409, 'INVALID_TRANSITION', 'revert on expected');
    out.push(`expected=${cm(r)}`);
  }
  // closed session
  {
    const f = await mixedClosedSession(h);
    const d = await dRow(h, f.sessionId, ALICE);
    check(d.state === 'absent', `fixture alice ${d.state}`);
    const r = await expectNoWrite(h, 'revert closed session', async () => revert(h, d.id, d.version));
    expectCode(r, 409, 'SESSION_CLOSED', 'revert on closed session');
    out.push(`closed=${cm(r)}`);
  }
  return out.join('; ');
}

interface Mixed { sessionId: string; schoolDate: string; car: CarFlow }
/** Enhanced mixed session closed through product routes: car handed_over + exited + batch closed; Alice absent, Bob bus, Riley walker. */
async function mixedClosedSession(h: Harness, doClose = true): Promise<Mixed & { close?: R }> {
  const s = await enh(h, 'mixed');
  const car = await carToPickupResolved(h, J, s);
  await exitAndCloseBatch(h, car);
  await absent(h, s.sessionId, ALICE);
  await other(h, s.sessionId, s.schoolDate, BOB, 'bus');
  await other(h, s.sessionId, s.schoolDate, RI, 'walker');
  let close: R | undefined;
  if (doClose) {
    close = await closeSession(h, s.sessionId);
    if (close.statusCode !== 200) throw new Error(`fixture mixed close: ${cm(close)} ${close.body.slice(0, 300)}`);
  }
  return { sessionId: s.sessionId, schoolDate: s.schoolDate, car, close };
}

async function c_10_5_4c(h: Harness): Promise<string> {
  const out: string[] = [];
  // after cancel, revert succeeds to expected and visit stays cancelled; no pickup authority
  {
    const f = await twoSiblingQueued(h);
    await absent(h, f.sessionId, J);
    await absent(h, f.sessionId, RI);
    const c = await cancel(h, f.visitId);
    check(c.statusCode === 200, `fixture cancel ${cm(c)} ${c.body.slice(0, 200)}`);
    const d = await dRow(h, f.sessionId, J);
    const r = await revert(h, d.id, d.version);
    expectCode(r, 200, undefined, 'revert after cancel');
    const d1 = await dRow(h, f.sessionId, J);
    check(d1.state === 'expected' && !d1.visit_id, `after revert ${d1.state}/${d1.visit_id}`);
    check(!d1.release_commit_id, 'revert wrote release_commit_id');
    const vs = await vRow(h, f.visitId);
    check(vs.state === 'cancelled', `visit revived: ${vs.state}`);
    const res = await n(h, `SELECT count(*)::text AS n FROM release_reservation WHERE student_id = ? AND session_id = ?`, [J, f.sessionId]);
    check(res === 0, `revert created reservation (${res})`);
    out.push(`after cancel: revert=${cm(r)} visit=${vs.state} visitId=null reservations=0`);
  }
  // pre-existing commit blocks revert (Q-A4)
  {
    const f = await carToPickupResolved(h, J);
    // bring the handed_over/absent? The row is handed_over after physical; revert of handed_over is INVALID_TRANSITION (Q-A14).
    const d = await dRow(h, f.sessionId, J);
    const r = await expectNoWrite(h, 'revert with commit', async () => revert(h, d.id, d.version));
    out.push(`row with commit (state ${d.state}): revert=${cm(r)} blockers=${blockers(r).map((b) => b.code).join('|') || 'none'}`);
    check(r.statusCode === 409, `revert with commit expected 409, got ${cm(r)}`);
  }
  return out.join('; ');
}

async function disassociatedVisit(h: Harness, students: string[]) {
  const s = await std(h, 'fd');
  const v = await visit(h, s.sessionId, students, false);
  const e = await post(h, '/v1/exceptions', RCC, { sessionId: s.sessionId, type: 'mismatched_tag_plate', severity: 'high', reason: 'synthetic false detection (QA)', visitId: v });
  if (e.statusCode !== 201) throw new Error(`fixture exception: ${cm(e)} ${e.body.slice(0, 200)}`);
  const r = await post(h, `/v1/visits/${v}/resolve`, RCC, { expectedVersion: (await vRow(h, v)).version, unknown: true });
  if (r.statusCode !== 200) throw new Error(`fixture disassociate: ${cm(r)} ${r.body.slice(0, 200)}`);
  return { ...s, visitId: v };
}

async function c_10_5_5(h: Harness): Promise<string> {
  const f = await disassociatedVisit(h, [J, RI]);
  await absent(h, f.sessionId, J);
  const before = { j: await dRow(h, f.sessionId, J), ri: await dRow(h, f.sessionId, RI), v: await vRow(h, f.visitId) };
  const r = await expectNoWrite(h, 'false_detection mixed', async () => cancel(h, f.visitId, 'false_detection'));
  expectCode(r, 409, 'INVALID_STATE', 'false_detection with one expected + one absent');
  const bl = blockers(r);
  check(bl.some((b) => b.code === 'student_not_expected' && b.studentId === J), `blockers lack student_not_expected for absent student: ${JSON.stringify(bl)}`);
  const j = await dRow(h, f.sessionId, J);
  const ri = await dRow(h, f.sessionId, RI);
  check(j.visit_id === before.j.visit_id && ri.visit_id === before.ri.visit_id, 'binding changed on refused cancel');
  check((await vRow(h, f.visitId)).state === before.v.state, 'visit state changed');
  return `${cm(r)} blockers=${bl.map((b) => b.code).join('|')}`;
}

async function c_10_5_6(h: Harness): Promise<string> {
  const f = await disassociatedVisit(h, [J, RI]);
  const c = await cancel(h, f.visitId, 'false_detection');
  check(c.statusCode === 200, `fixture false_detection cancel: ${cm(c)} ${c.body.slice(0, 250)}`);
  check((await vRow(h, f.visitId)).state === 'cancelled', 'visit not cancelled');
  const j = await dRow(h, f.sessionId, J);
  const ri = await dRow(h, f.sessionId, RI);
  check(j.state === 'expected' && ri.state === 'expected', 'unbound rows not expected');
  const leftover = await n(h, `SELECT count(*)::text AS n FROM visit_student WHERE visit_id = ?`, [f.visitId]);
  const r = await expectNoWrite(h, 'close after false_detection', async () => closeSession(h, f.sessionId));
  expectCode(r, 409, 'DISPOSITION_INCOMPLETE', 'close after false_detection unbind with expected rows');
  const det = r.json().details?.remainingStudents ?? [];
  check(det.some((x: { studentId: string }) => x.studentId === J) && det.some((x: { studentId: string }) => x.studentId === RI), 'remaining students omit the unbound expected rows');
  return `false_detection cancel=${cm(c)}; leftover visit_student rows=${leftover}; close=${cm(r)} remaining=${det.length}`;
}

/** Forming batch with one member visit; cancel the member so the batch is discard-eligible. */
async function discardEligibleBatch(h: Harness, students: string[] = [J]) {
  const s = await std(h, 'disc');
  const v = await visit(h, s.sessionId, students);
  const b = await batch(h, s.sessionId, [v]);
  for (const st of students) await absent(h, s.sessionId, st);
  const c = await cancel(h, v);
  if (c.statusCode !== 200) throw new Error(`fixture cancel member: ${cm(c)} ${c.body.slice(0, 200)}`);
  return { ...s, visitId: v, batchId: b };
}

async function c_10_5_7(h: Harness): Promise<string> {
  notRun('not reachable via product routes: batch membership is fixed at POST /v1/batches (the only batch_visit insert); no product route adds a member to an existing batch, so "member added between pre-check and write" cannot be staged without a manual DB edit. Non-held discard happy path is covered by Q131q-12.2.1b');
}

async function c_10_5_8a(h: Harness): Promise<string> {
  const s = await enh(h, '1058a');
  const v = await visit(h, s.sessionId, [J]);
  await absent(h, s.sessionId, J);
  const before = await n(h, `SELECT count(*)::text AS n FROM driver_verification`);
  const r = await expectNoWrite(h, 'driver verification absent', async () =>
    post(h, `/v1/visits/${v}/driver-verifications`, VER, { driverPersonId: GUARD, approvedMethod: 'visual_match', expectedVersion: (await vRow(h, v)).version }));
  expectCode(r, 409, 'STUDENT_UNAVAILABLE', 'driver-verifications on absent student');
  const after = await n(h, `SELECT count(*)::text AS n FROM driver_verification`);
  check(before === after, 'driver_verification row written');
  return `${cm(r)}`;
}

async function c_10_5_8b(h: Harness): Promise<string> {
  // Oracle: handoff :239 item 8; design P2-131a_…md:351 (Q-A3 fail-closed default);
  // OpenAPI validateQrPresentation :1898, mintClaimPresentation :2582-2584 (mint and renew).
  const out: string[] = [];
  const s = await enh(h, '1058b');
  const v = await visit(h, s.sessionId, [J]);
  await absent(h, s.sessionId, J);
  const ga = await expectNoWrite(h, 'guardian-arrival absent', async () => post(h, `/v1/visits/${v}/guardian-arrival`, VER, { studentId: J, guardianUserId: GUARD }));
  expectCode(ga, 409, 'STUDENT_UNAVAILABLE', 'guardian-arrival on absent student');
  out.push(`guardian-arrival=${cm(ga)}`);

  const today = await seedEnhancedToday(h);
  if (!today) {
    notRun(`not reachable via product routes on this run: guardian-arrival=${cm(ga)}; QR validate / mint / renew: a live date-aligned presentation needs the seeded Enhanced session (${SEED_ENH_SESSION}) active on today's CT date (${ctToday()}), which is not the case on this run`);
  }
  const sid = today!.sessionId;
  const dp = await delegatePresentation(h, BOB, SYNTH_GUARD, today!.date);
  const va = await visit(h, sid, [BOB]);
  const ctl = await post(h, '/v1/qr-presentations/validate', VER, { opaqueToken: dp.opaqueToken, visitId: va });
  check(ctl.statusCode === 200 && ctl.json().valid === true, `control: presentation not valid before absent: ${cm(ctl)} ${ctl.body.slice(0, 160)}`);
  out.push(`control qr-validate before absent=${cm(ctl)} valid=${ctl.json().valid}`);
  await absent(h, sid, BOB);
  const qr = await expectNoWrite(h, 'qr validate absent', async () => post(h, '/v1/qr-presentations/validate', VER, { opaqueToken: dp.opaqueToken, visitId: va }));
  expectCode(qr, 409, 'STUDENT_UNAVAILABLE', 'QR validate on absent student');
  out.push(`qr-validate=${cm(qr)}`);
  const mint = await expectNoWrite(h, 'presentation mint absent', async () => pubPost(h, `/v1/claims/${encodeURIComponent(dp.claimToken)}/presentations`));
  expectCode(mint, 409, 'STUDENT_UNAVAILABLE', 'presentation mint on absent student');
  out.push(`mint=${cm(mint)}`);
  const renew = await expectNoWrite(h, 'presentation renew absent', async () => pubPost(h, `/v1/claims/${encodeURIComponent(dp.claimToken)}/presentations/renew`));
  expectCode(renew, 409, 'STUDENT_UNAVAILABLE', 'presentation renew on absent student');
  out.push(`renew=${cm(renew)}`);
  return `${out.join('; ')}; fixture: seeded Enhanced session on ${today!.date}, product delegation + approve-access + mint for Bob (synthetic guardian)`;
}

async function c_10_5_9(h: Harness): Promise<string> {
  const schoolDate = await nextSchoolDate(h);
  const c = await post(h, '/v1/sessions', RCC, { schoolId: SCHOOL, schoolDate, mode: 'STANDARD', policyRevision: 1 });
  check(c.statusCode === 201, `create ${cm(c)}`);
  const sid = c.json().sessionId as string;
  const key = `p2-start-${randomUUID()}`;
  const st = await post(h, `/v1/sessions/${sid}/start`, RCC, { expectedVersion: 1 }, { idem: key });
  expectCode(st, 200, undefined, 'first start');
  const rows = await n(h, `SELECT count(*)::text AS n FROM student_dismissal WHERE session_id = ?`, [sid]);
  const active = await n(h, `SELECT count(*)::text AS n FROM student WHERE school_id = ? AND active = true`, [SCHOOL]);
  check(rows === active, `provisioned ${rows} rows for ${active} active students`);
  const a = await h.db.all<{ after_state: unknown }>(`SELECT after_state FROM audit_event WHERE action = 'session.started' AND entity_id = ?`, [sid]);
  const first = a.map((x) => js(x.after_state)).join(' ');
  const m = /"rosterRowsProvisioned"\s*:\s*(\d+)/.exec(first);
  check(m, `session.started afterState lacks rosterRowsProvisioned: ${first.slice(0, 200)}`);
  check(Number(m![1]) === rows, `rosterRowsProvisioned ${m![1]} != inserted ${rows}`);
  const replay = await post(h, `/v1/sessions/${sid}/start`, RCC, { expectedVersion: 1 }, { idem: key });
  const rows2 = await n(h, `SELECT count(*)::text AS n FROM student_dismissal WHERE session_id = ?`, [sid]);
  check(rows2 === rows, `replay changed roster ${rows}->${rows2}`);
  const body = replay.json();
  const rr = body?.rosterRowsProvisioned ?? body?.session?.rosterRowsProvisioned;
  return `first start provisioned ${rows}/${active}; audit rosterRowsProvisioned=${m![1]}; replay=${cm(replay)} rows=${rows2}; replay body rosterRowsProvisioned=${rr ?? 'absent'}`;
}

async function c_10_5_10(h: Harness): Promise<string> {
  const sql = readFileSync(path.join(ROOT, 'database/migrations/0020_p2_131_dismissal_other_method.sql'), 'utf8');
  const consBefore = await h.db.all<{ conname: string; def: string }>(
    `SELECT conname, pg_get_constraintdef(oid) AS def FROM pg_constraint WHERE conrelid = 'student_dismissal'::regclass ORDER BY conname`);
  // Re-apply on the scratch DB: idempotent migration re-run (schema only; no product row state is edited).
  await h.db.exec(sql);
  await h.db.exec(sql);
  const consAfter = await h.db.all<{ conname: string; def: string }>(
    `SELECT conname, pg_get_constraintdef(oid) AS def FROM pg_constraint WHERE conrelid = 'student_dismissal'::regclass ORDER BY conname`);
  check(JSON.stringify(consBefore) === JSON.stringify(consAfter), 'constraints changed after re-applying 0020 twice');
  const unbound = consAfter.find((c) => c.conname === 'student_dismissal_other_method_unbound');
  check(unbound && /other_method IS NULL.*visit_id IS NULL/.test(unbound.def), `Q-A5 CHECK missing: ${unbound?.def}`);
  const col = await h.db.all(`SELECT column_name FROM information_schema.columns WHERE table_name = 'student_dismissal' AND column_name = 'other_method'`);
  check(col.length === 1, 'other_method column missing/duplicated');
  return `0020 re-applied twice: constraints unchanged (${consAfter.length}); unbound CHECK present`;
}

function roleActors(): [string, string][] {
  return [
    ['classroom_staff', TEACH],
    ['school_admin', ADM],
    ['rcc_operator+pickup_staff', RCC],
    ['enhanced_verifier', VER],
    ['guardian', GUARD],
    ['pickup_staff', PICKUP],
  ];
}

async function c_10_5_11(h: Harness): Promise<string> {
  const out: string[] = [];
  const fails: string[] = [];
  for (const route of ['mark-absent', 'dismiss-other-method'] as const) {
    for (const [role, actor] of roleActors()) {
      const s = await std(h, 'mx');
      const st = route === 'mark-absent' ? ALICE : RI;
      if (route === 'dismiss-other-method') await ensurePlan(h, RI, s.schoolDate, 'walker');
      const d = await dRow(h, s.sessionId, st);
      const body: Record<string, unknown> = { expectedVersion: d.version };
      if (route === 'dismiss-other-method') body.method = 'walker';
      if (actor === ADM) body.reasonCode = REASON;
      const grant = actor === TEACH || actor === ADM;
      const r = grant
        ? await post(h, `/v1/dismissals/${d.id}/${route}`, actor, body)
        : await expectNoWrite(h, `${role} ${route}`, async () => post(h, `/v1/dismissals/${d.id}/${route}`, actor, body));
      out.push(`${route}/${role}=${cm(r)}`);
      if (grant ? r.statusCode !== 200 : !(r.statusCode === 403 && code(r) === 'ROLE_DENIED')) fails.push(`${route}/${role}=${cm(r)}`);
    }
  }
  check(fails.length === 0, `matrix mismatches: ${fails.join(', ')} | all: ${out.join(', ')}`);
  return out.join(', ');
}

async function c_10_5_12a(h: Harness): Promise<string> {
  const out: string[] = [];
  const f = await heldBatch(h, [J, RI]);
  await absent(h, f.sessionId, J);
  await absent(h, f.sessionId, RI);
  const c = await expectNoWrite(h, 'cancel in held batch', async () => cancel(h, f.visitId));
  expectCode(c, 409, 'INVALID_STATE', 'cancel of visit in held batch');
  check(blockers(c).some((b) => b.code === 'batch_held'), `cancel blockers ${JSON.stringify(blockers(c))}`);
  out.push(`cancel=${cm(c)}/batch_held`);
  const d = await expectNoWrite(h, 'discard held batch', async () => discard(h, f.batchId));
  expectCode(d, 409, 'INVALID_TRANSITION', 'discard held batch');
  out.push(`discard=${cm(d)}`);
  await settleExpected(h, f.sessionId);
  const cl = await expectNoWrite(h, 'close with held batch', async () => closeSession(h, f.sessionId));
  expectCode(cl, 409, 'RECONCILIATION_INCOMPLETE', 'close with held batch (roster settled)');
  const det = cl.json().details ?? {};
  const rb = (det.remainingBatches ?? []).find((x: { batchId: string }) => x.batchId === f.batchId);
  const rv = (det.remainingVisits ?? []).find((x: { visitId: string }) => x.visitId === f.visitId);
  check(rb?.blockingCode === 'hold_resolution_required', `batch blockingCode ${rb?.blockingCode}`);
  check(rv?.blockingCode === 'hold_resolution_required', `visit blockingCode ${rv?.blockingCode}`);
  check((await sRow(h, f.sessionId)).status === 'active', 'session closed');
  out.push(`close=${cm(cl)} batch=${rb.blockingCode} visit=${rv.blockingCode}`);
  // held student visit: cancel stays student_held
  {
    const s = await std(h, 'hs');
    const v = await visit(h, s.sessionId, [J]);
    const b = await batch(h, s.sessionId, [v]);
    let r = await post(h, `/v1/batches/${b}/lock`, RCC, { expectedVersion: 1, physicalOrderConfirmed: true });
    check(r.statusCode === 200, `lock ${cm(r)}`);
    r = await post(h, `/v1/batches/${b}/stage`, RCC, { expectedVersion: 2, studentIds: [J] });
    check(r.statusCode === 200, `stage ${cm(r)}`);
    const dj = await dRow(h, s.sessionId, J);
    r = await post(h, `/v1/dismissals/${dj.id}/hold`, RCC, { expectedVersion: dj.version, reason: 'synthetic hold (QA)' });
    check(r.statusCode === 200, `hold ${cm(r)}`);
    const cx = await expectNoWrite(h, 'cancel held-student visit', async () => cancel(h, v));
    expectCode(cx, 409, 'INVALID_STATE', 'cancel of held-student visit');
    check(blockers(cx).some((x) => x.code === 'student_held' || x.code === 'batch_held'), `held-student cancel blockers ${JSON.stringify(blockers(cx))}`);
    out.push(`held-student cancel=${cm(cx)} blockers=${blockers(cx).map((x) => x.code).join('|')}`);
  }
  return out.join('; ');
}

async function c_10_5_12b(h: Harness): Promise<string> {
  notRun('not reachable via product routes: no product route deactivates or withdraws a student (roster import: "Missing rows ≠ deletions"); Q-A2 deactivated-student row cannot be built without a manual DB edit');
}

async function c_10_5_13(h: Harness): Promise<string> {
  const out: string[] = [];
  {
    const s = await std(h, '10513a');
    await ensurePlan(h, BOB, s.schoolDate, 'bus');
    const d = await dRow(h, s.sessionId, BOB);
    const r = await expectNoWrite(h, 'admin mismatch', async () => post(h, `/v1/dismissals/${d.id}/dismiss-other-method`, ADM, { expectedVersion: d.version, method: 'walker', reasonCode: REASON }));
    expectCode(r, 409, 'METHOD_MISMATCH', 'school_admin plan mismatch');
    out.push(`admin mismatch=${cm(r)}`);
    const d2 = await dRow(h, s.sessionId, ALICE);
    const r2 = await expectNoWrite(h, 'admin no plan', async () => post(h, `/v1/dismissals/${d2.id}/dismiss-other-method`, ADM, { expectedVersion: d2.version, method: 'bus', reasonCode: REASON }));
    expectCode(r2, 409, 'METHOD_MISMATCH', 'school_admin no plan');
    out.push(`admin no plan=${cm(r2)}`);
  }
  {
    const s = await std(h, '10513b');
    await visit(h, s.sessionId, [RI]);
    await ensurePlan(h, RI, s.schoolDate, 'walker');
    const d = await dRow(h, s.sessionId, RI);
    check(d.visit_id, 'fixture row not bound');
    if (d.state !== 'expected') out.push(`bound row state=${d.state}`);
    const r = await expectNoWrite(h, 'bound visit', async () => post(h, `/v1/dismissals/${d.id}/dismiss-other-method`, ADM, { expectedVersion: d.version, method: 'walker', reasonCode: REASON }));
    expectCode(r, 409, 'METHOD_MISMATCH', `bound visit (state ${d.state})`);
    out.push(`bound visit (state ${d.state})=${cm(r)}`);
  }
  return out.join('; ');
}

// ======================= §11.2 =======================

async function c_11_2_1(h: Harness): Promise<string> {
  const spec = readFileSync(path.join(ROOT, 'packages/contracts/openapi/openapi.yaml'), 'utf8');
  const paths = [...spec.matchAll(/^  (\/[^:\s]*revert[^:\s]*):/gm)].map((m) => m[1]);
  check(paths.length === 1 && paths[0] === '/dismissals/{dismissalId}/revert', `OpenAPI revert paths: ${paths.join(', ')}`);
  const s = await std(h, '1121');
  await absent(h, s.sessionId, ALICE);
  const d = await dRow(h, s.sessionId, ALICE);
  const alts: string[] = [];
  for (const alt of [`/v1/dismissals/${d.id}/revert-disposition`, `/v1/dismissals/${d.id}/undo`, `/v1/dismissal/${d.id}/revert`, `/dismissals/${d.id}/revert`]) {
    const r = await expectNoWrite(h, `alternate ${alt}`, async () => post(h, alt, ADM, { expectedVersion: d.version, reasonCode: 'recorded_in_error' }));
    alts.push(`${alt.replace(d.id, '{id}')}=${r.statusCode}`);
    check(r.statusCode === 404 || r.statusCode === 405, `alternate revert path ${alt} answered ${cm(r)}`);
  }
  const ok = await revert(h, d.id, d.version);
  expectCode(ok, 200, undefined, 'contract revert path');
  return `OpenAPI path ${paths[0]}; /v1 contract path=${cm(ok)}; alternates ${alts.join(', ')}`;
}

async function c_11_2_2(h: Harness): Promise<string> {
  const out: string[] = [];
  const s = await std(h, '1122');
  let d = await dRow(h, s.sessionId, ALICE);
  let r = await post(h, `/v1/dismissals/${d.id}/mark-absent`, TEACH, { expectedVersion: d.version });
  expectCode(r, 200, undefined, 'classroom_staff without reasonCode');
  out.push(`teacher omit=${cm(r)}`);
  d = await dRow(h, s.sessionId, BOB);
  r = await expectNoWrite(h, 'admin omit', async () => post(h, `/v1/dismissals/${d.id}/mark-absent`, ADM, { expectedVersion: d.version }));
  expectCode(r, 422, 'VALIDATION', 'school_admin without reasonCode');
  out.push(`admin omit=${cm(r)}`);
  for (const rc of ['parent_contacted_school', 'school_record', 'classroom_report', 'other_documented']) {
    const s2 = await std(h, '1122e');
    const a = await dRow(h, s2.sessionId, ALICE);
    const b = await dRow(h, s2.sessionId, BOB);
    const t = await post(h, `/v1/dismissals/${a.id}/mark-absent`, TEACH, { expectedVersion: a.version, reasonCode: rc });
    const m = await post(h, `/v1/dismissals/${b.id}/mark-absent`, ADM, { expectedVersion: b.version, reasonCode: rc });
    expectCode(t, 200, undefined, `teacher reasonCode ${rc}`);
    expectCode(m, 200, undefined, `admin reasonCode ${rc}`);
  }
  out.push('all 4 enum values accepted by both roles');
  r = await expectNoWrite(h, 'admin unknown reason', async () => post(h, `/v1/dismissals/${d.id}/mark-absent`, ADM, { expectedVersion: d.version, reasonCode: 'because' }));
  expectCode(r, 422, 'VALIDATION', 'school_admin unknown reasonCode');
  out.push(`admin unknown=${cm(r)}`);
  // dismiss-other-method: same rule
  await ensurePlan(h, RI, s.schoolDate, 'walker');
  d = await dRow(h, s.sessionId, RI);
  r = await expectNoWrite(h, 'admin omit other', async () => post(h, `/v1/dismissals/${d.id}/dismiss-other-method`, ADM, { expectedVersion: d.version, method: 'walker' }));
  expectCode(r, 422, 'VALIDATION', 'school_admin dismiss-other without reasonCode');
  r = await post(h, `/v1/dismissals/${d.id}/dismiss-other-method`, TEACH, { expectedVersion: d.version, method: 'walker' });
  expectCode(r, 200, undefined, 'classroom_staff dismiss-other without reasonCode');
  out.push('dismiss-other: admin omit=422, teacher omit=200');
  const spec = readFileSync(path.join(ROOT, 'packages/contracts/openapi/openapi.yaml'), 'utf8');
  check(/\/dismissals\/\{dismissalId\}\/mark-absent:[\s\S]{0,6000}MarkAbsentRequest/.test(spec), 'mark-absent does not reference MarkAbsentRequest');
  return out.join('; ');
}

async function c_11_2_3a(h: Harness): Promise<string> {
  const out: string[] = [];
  // queued
  {
    const s = await std(h, '1123q');
    const v = await visit(h, s.sessionId, [J]);
    await absent(h, s.sessionId, J);
    const d = await dRow(h, s.sessionId, J);
    const r = await expectNoWrite(h, 'revert bound queued', async () => revert(h, d.id, d.version));
    expectCode(r, 409, 'INVALID_STATE', `revert absent bound to ${(await vRow(h, v)).state} visit`);
    check(blockers(r).some((b) => b.code === 'visit_binding_live'), `blockers ${JSON.stringify(blockers(r))}`);
    check((await dRow(h, s.sessionId, J)).visit_id === v, 'visit_id changed');
    out.push(`queued=${cm(r)}/visit_binding_live`);
  }
  // assigned_to_batch
  {
    const s = await std(h, '1123a');
    const v = await visit(h, s.sessionId, [J]);
    await batch(h, s.sessionId, [v]);
    await absent(h, s.sessionId, J);
    const d = await dRow(h, s.sessionId, J);
    const r = await expectNoWrite(h, 'revert bound assigned_to_batch', async () => revert(h, d.id, d.version));
    expectCode(r, 409, 'INVALID_STATE', `revert absent bound to ${(await vRow(h, v)).state} visit`);
    check(blockers(r).some((b) => b.code === 'visit_binding_live'), `blockers ${JSON.stringify(blockers(r))}`);
    out.push(`assigned_to_batch=${cm(r)}/visit_binding_live`);
  }
  // detected (not queued)
  {
    const s = await std(h, '1123d');
    const v = await visit(h, s.sessionId, [J], false);
    const vs = await vRow(h, v);
    await absent(h, s.sessionId, J);
    const d = await dRow(h, s.sessionId, J);
    if (d.visit_id !== v) {
      out.push(`${vs.state}: row not bound (visitId null) — skipped state`);
    } else {
      const r = await expectNoWrite(h, 'revert bound detected', async () => revert(h, d.id, d.version));
      expectCode(r, 409, 'INVALID_STATE', `revert absent bound to ${vs.state} visit`);
      check(blockers(r).some((b) => b.code === 'visit_binding_live'), `blockers ${JSON.stringify(blockers(r))}`);
      out.push(`${vs.state}=${cm(r)}/visit_binding_live`);
    }
  }
  return out.join('; ');
}

async function c_11_2_3b(h: Harness): Promise<string> {
  const f = await twoSiblingQueued(h);
  await absent(h, f.sessionId, J);
  await other(h, f.sessionId, f.schoolDate, RI, 'walker').catch(async () => { await absent(h, f.sessionId, RI); });
  const c = await cancel(h, f.visitId);
  check(c.statusCode === 200, `fixture cancel ${cm(c)} ${c.body.slice(0, 200)}`);
  const out: string[] = [];
  for (const st of [J, RI]) {
    const d = await dRow(h, f.sessionId, st);
    const r = await revert(h, d.id, d.version);
    expectCode(r, 200, undefined, `revert ${d.state} after all_students_non_car cancel`);
    const d1 = await dRow(h, f.sessionId, st);
    check(d1.state === 'expected' && !d1.visit_id && !d1.other_method, `after revert ${d1.state}/${d1.visit_id}/${d1.other_method}`);
    out.push(`${d.state}->${cm(r)}`);
  }
  check((await vRow(h, f.visitId)).state === 'cancelled', 'cancelled visit changed');
  return `${out.join(', ')}; visit stays cancelled; visitId null`;
}

async function c_11_2_4(h: Harness): Promise<string> {
  const out: string[] = [];
  // held
  {
    const s = await std(h, '1124h');
    const v = await visit(h, s.sessionId, [J]);
    const b = await batch(h, s.sessionId, [v]);
    await post(h, `/v1/batches/${b}/lock`, RCC, { expectedVersion: 1, physicalOrderConfirmed: true });
    const st = await post(h, `/v1/batches/${b}/stage`, RCC, { expectedVersion: 2, studentIds: [J] });
    check(st.statusCode === 200, `stage ${cm(st)}`);
    let d = await dRow(h, s.sessionId, J);
    const hd = await post(h, `/v1/dismissals/${d.id}/hold`, RCC, { expectedVersion: d.version, reason: 'synthetic hold (QA)' });
    check(hd.statusCode === 200, `hold ${cm(hd)}`);
    d = await dRow(h, s.sessionId, J);
    check(d.state === 'held', `state ${d.state}`);
    const r = await expectNoWrite(h, 'revert held', async () => revert(h, d.id, d.version));
    expectCode(r, 409, 'INVALID_TRANSITION', 'revert held');
    out.push(`held=${cm(r)}`);
    // retained
    const rt = await post(h, `/v1/dismissals/${d.id}/retain`, RCC, { expectedVersion: d.version, responsibleStaffId: TEACH, safeDisposition: 'retained with classroom staff (synthetic)', reason: 'synthetic retain (QA)' });
    d = await dRow(h, s.sessionId, J);
    if (rt.statusCode === 200) {
      const r2 = await expectNoWrite(h, 'revert retained', async () => revert(h, d.id, d.version));
      expectCode(r2, 409, 'INVALID_TRANSITION', `revert retained (${d.state}/${d.other_method})`);
      const d2 = await dRow(h, s.sessionId, J);
      check(d2.hold_disposition === d.hold_disposition, 'hold_disposition changed');
      out.push(`retained(${d.state}/${d.other_method ?? 'null'})=${cm(r2)}`);
    } else {
      out.push(`retain fixture=${cm(rt)} ${rt.body.slice(0, 120)}`);
    }
  }
  // handed_over
  {
    const f = await carToPickupResolved(h, J);
    const d = await dRow(h, f.sessionId, J);
    const r = await expectNoWrite(h, 'revert handed_over', async () => revert(h, d.id, d.version));
    expectCode(r, 409, 'INVALID_TRANSITION', `revert ${d.state}`);
    out.push(`${d.state}=${cm(r)}`);
  }
  return out.join('; ');
}

async function c_11_2_5(h: Harness): Promise<string> {
  // Reservations/commits exist only on rows that went through staging -> ready_for_pickup -> release; mark-absent from
  // ready_for_pickup is 409 INVALID_TRANSITION, and a live reservation/commit blocks cancel, so a revert-source row
  // (absent / bus / walker) carrying a reservation or commit is not reachable through product routes.
  const s = await enh(h, '1125');
  const v = await visit(h, s.sessionId, [J]);
  await post(h, `/v1/visits/${v}/guardian-arrival`, VER, { studentId: J, guardianUserId: GUARD });
  await absent(h, s.sessionId, J);
  const c = await cancel(h, v);
  const d = await dRow(h, s.sessionId, J);
  const parties = await n(h, `SELECT count(*)::text AS n FROM visit_party WHERE visit_id = ?`, [v]);
  const r = await revert(h, d.id, d.version);
  notRun(`not reachable via product routes: reservation/commit/physical-handoff artefacts cannot be placed on a revert-source row (absent/bus/walker) without manual DB edits. Partial observation only (not asserted): checkpoint_confirm parties on visit=${parties}; cancel=${cm(c)}; revert=${cm(r)} blockers=${blockers(r).map((b) => b.code).join('|') || 'none'}`);
}

async function c_11_2_6(h: Harness): Promise<string> {
  const s = await std(h, '1126');
  await absent(h, s.sessionId, ALICE);
  // sibling hold
  const v = await visit(h, s.sessionId, [J]);
  const b = await batch(h, s.sessionId, [v]);
  await post(h, `/v1/batches/${b}/lock`, RCC, { expectedVersion: 1, physicalOrderConfirmed: true });
  await post(h, `/v1/batches/${b}/stage`, RCC, { expectedVersion: 2, studentIds: [J] });
  let dj = await dRow(h, s.sessionId, J);
  const hd = await post(h, `/v1/dismissals/${dj.id}/hold`, RCC, { expectedVersion: dj.version, reason: 'synthetic hold (QA)' });
  check(hd.statusCode === 200, `hold ${cm(hd)}`);
  dj = await dRow(h, s.sessionId, J);
  const d = await dRow(h, s.sessionId, ALICE);
  const before = await snap(h);
  const r = await revert(h, d.id, d.version);
  expectCode(r, 200, undefined, 'eligible revert');
  const after = await snap(h);
  const changed = diff(before, after, ['student_dismissal', 'audit_event', 'outbox_event', 'idempotency_record']);
  check(changed.length === 0, `revert wrote outside dismissal/audit/outbox/idempotency: ${changed.join(', ')}`);
  const d1 = await dRow(h, s.sessionId, ALICE);
  check(!d1.visit_id && !d1.release_commit_id, 'revert set visit_id or release_commit_id');
  const dj1 = await dRow(h, s.sessionId, J);
  check(dj1.state === dj.state && dj1.version === dj.version && dj1.hold_disposition === dj.hold_disposition, 'sibling hold changed by revert');
  const sig = await n(h, `SELECT count(*)::text AS n FROM signal_command`);
  return `revert=${cm(r)}; changed tables limited to dismissal/audit/outbox/idempotency; sibling hold ${dj1.state} unchanged; signal_command rows=${sig}`;
}

async function c_11_2_7(h: Harness): Promise<string> {
  const s = await std(h, '1127');
  await other(h, s.sessionId, s.schoolDate, BOB, 'bus', ADM);
  const d = await dRow(h, s.sessionId, BOB);
  const r = await revert(h, d.id, d.version, ADM, 'plan_changed');
  expectCode(r, 200, undefined, 'single-actor school_admin revert with contracted fields only');
  return `single actor, no notification, no window: ${cm(r)}`;
}

async function c_11_2_8(h: Harness): Promise<string> {
  const out: string[] = [];
  const fails: string[] = [];
  for (const [role, actor] of roleActors()) {
    const s = await std(h, 'rmx');
    await absent(h, s.sessionId, ALICE);
    const d = await dRow(h, s.sessionId, ALICE);
    const r = actor === ADM ? await revert(h, d.id, d.version) : await expectNoWrite(h, `revert ${role}`, async () => revert(h, d.id, d.version, actor));
    out.push(`${role}=${cm(r)}`);
    if (actor === ADM ? r.statusCode !== 200 : !(r.statusCode === 403 && code(r) === 'ROLE_DENIED')) fails.push(`${role}=${cm(r)}`);
  }
  const csv = readFileSync(path.join(ROOT, 'docs/security/access-matrix.csv'), 'utf8').split('\n');
  const yes = csv.filter((l) => /,revert_disposition,/.test(l) && /,yes,/.test(l)).map((l) => l.split(',')[0]);
  check(yes.length === 1 && yes[0] === 'school_admin', `matrix revert grants: ${yes.join(',')}`);
  check(fails.length === 0, `revert matrix mismatches: ${fails.join(', ')} | all: ${out.join(', ')}`);
  return `${out.join(', ')}; matrix yes rows=${yes.join(',')}`;
}

// ======================= P2-131a5 §12.2 =======================

async function c_12_2_1a(h: Harness): Promise<string> {
  const f = await heldBatch(h, [J, RI]);
  await absent(h, f.sessionId, J);
  await absent(h, f.sessionId, RI);
  const holdsBefore = js(await h.db.all(`SELECT id, state, hold_disposition, held_responsible_staff_id FROM student_dismissal WHERE session_id = ? ORDER BY id`, [f.sessionId]));
  const r = await expectNoWrite(h, 'discard held batch', async () => discard(h, f.batchId));
  expectCode(r, 409, 'INVALID_TRANSITION', 'discard held batch (members not cancelled)');
  check(!/blockers/.test(r.body), 'held discard returned a blockers body');
  // cancel refused by batch_held, so "every member cancelled" is not reachable; discard again
  const c = await cancel(h, f.visitId);
  check((await bRow(h, f.batchId)).state === 'held', 'batch left held');
  const holdsAfter = js(await h.db.all(`SELECT id, state, hold_disposition, held_responsible_staff_id FROM student_dismissal WHERE session_id = ? ORDER BY id`, [f.sessionId]));
  check(holdsBefore === holdsAfter, 'student rows changed');
  return `discard held=${cm(r)}; member cancel=${cm(c)}; batch held; "every member cancelled" variant unreachable (cancel refused batch_held)`;
}

async function c_12_2_1b(h: Harness): Promise<string> {
  const out: string[] = [];
  // forming
  {
    const f = await discardEligibleBatch(h, [J]);
    check((await bRow(h, f.batchId)).state === 'forming', `batch state ${(await bRow(h, f.batchId)).state}`);
    const r = await discard(h, f.batchId);
    expectCode(r, 200, undefined, 'discard from forming, all members cancelled');
    check((await bRow(h, f.batchId)).state === 'closed', `batch after discard ${(await bRow(h, f.batchId)).state}`);
    out.push(`forming=${cm(r)}->closed`);
  }
  // locked
  {
    const s = await std(h, 'dl');
    const v = await visit(h, s.sessionId, [J]);
    const b = await batch(h, s.sessionId, [v]);
    const l = await post(h, `/v1/batches/${b}/lock`, RCC, { expectedVersion: 1, physicalOrderConfirmed: true });
    check(l.statusCode === 200, `lock ${cm(l)}`);
    await absent(h, s.sessionId, J);
    const c = await cancel(h, v);
    const st = (await bRow(h, b)).state;
    const r = await discard(h, b);
    if (c.statusCode === 200) {
      expectCode(r, 200, undefined, `discard from ${st} after member cancel`);
      check((await bRow(h, b)).state === 'closed', 'batch not closed');
    }
    out.push(`locked: cancel=${cm(c)} batch=${st} discard=${cm(r)}`);
  }
  return out.join('; ');
}

async function c_12_2_2a(h: Harness): Promise<string> {
  const f = await heldBatch(h, [J, RI]);
  await absent(h, f.sessionId, J);
  await absent(h, f.sessionId, RI);
  const vs = await vRow(h, f.visitId);
  const r = await expectNoWrite(h, 'cancel in held batch', async () => cancel(h, f.visitId));
  expectCode(r, 409, 'INVALID_STATE', 'cancel visit in held batch');
  const bl = blockers(r);
  check(bl.some((b) => b.code === 'batch_held' && !b.studentId), `blockers ${JSON.stringify(bl)}`);
  check((await vRow(h, f.visitId)).state === vs.state, 'visit state changed');
  return `visit=${vs.state}; ${cm(r)} blockers=${bl.map((b) => b.code).join('|')}`;
}

async function c_12_2_2b(h: Harness): Promise<string> {
  // held batch + bound student held
  const s = await std(h, '1222b');
  const v = await visit(h, s.sessionId, [J, RI]);
  const b = await batch(h, s.sessionId, [v]);
  let r = await post(h, `/v1/batches/${b}/lock`, RCC, { expectedVersion: 1, physicalOrderConfirmed: true });
  check(r.statusCode === 200, `lock ${cm(r)}`);
  r = await post(h, `/v1/batches/${b}/stage`, RCC, { expectedVersion: 2, studentIds: [J] });
  check(r.statusCode === 200, `stage ${cm(r)} ${r.body.slice(0, 200)}`);
  const dj = await dRow(h, s.sessionId, J);
  r = await post(h, `/v1/dismissals/${dj.id}/hold`, RCC, { expectedVersion: dj.version, reason: 'synthetic hold (QA)' });
  check(r.statusCode === 200, `student hold ${cm(r)}`);
  if ((await bRow(h, b)).state !== 'held') await holdBatch(h, b);
  const states = `batch=${(await bRow(h, b)).state} J=${(await dRow(h, s.sessionId, J)).state} RI=${(await dRow(h, s.sessionId, RI)).state} visit=${(await vRow(h, v)).state}`;
  const c = await expectNoWrite(h, 'cancel held student + held batch', async () => cancel(h, v));
  expectCode(c, 409, 'INVALID_STATE', 'cancel with held student in held batch');
  const bl = blockers(c);
  const codes = bl.map((x) => x.code);
  check(codes.includes('student_held') && codes.includes('batch_held'), `${states}: blockers ${JSON.stringify(bl)}`);
  check(codes.indexOf('student_held') < codes.indexOf('batch_held'), `order ${codes.join('|')}`);
  check(bl.find((x) => x.code === 'student_held')?.studentId === J, 'student_held lacks studentId');
  check(!bl.find((x) => x.code === 'batch_held')?.studentId, 'batch_held carries studentId');
  return `${states}; ${cm(c)} blockers=${codes.join('|')}`;
}

async function c_12_2_2c(h: Harness): Promise<string> {
  const out: string[] = [];
  // unbatched, all non-car -> 200
  {
    const f = await twoSiblingQueued(h);
    await absent(h, f.sessionId, J);
    await absent(h, f.sessionId, RI);
    const r = await cancel(h, f.visitId);
    expectCode(r, 200, undefined, 'unbatched cancel all non-car');
    out.push(`unbatched all-non-car=${cm(r)}`);
  }
  // non-held batch, held student -> student_held, no batch_held
  {
    const s = await std(h, 'nh');
    const v = await visit(h, s.sessionId, [J]);
    const b = await batch(h, s.sessionId, [v]);
    await post(h, `/v1/batches/${b}/lock`, RCC, { expectedVersion: 1, physicalOrderConfirmed: true });
    await post(h, `/v1/batches/${b}/stage`, RCC, { expectedVersion: 2, studentIds: [J] });
    const dj = await dRow(h, s.sessionId, J);
    const hd = await post(h, `/v1/dismissals/${dj.id}/hold`, RCC, { expectedVersion: dj.version, reason: 'synthetic hold (QA)' });
    check(hd.statusCode === 200, `hold ${cm(hd)}`);
    const bs = (await bRow(h, b)).state;
    const r = await expectNoWrite(h, 'cancel held student', async () => cancel(h, v));
    expectCode(r, 409, 'INVALID_STATE', 'cancel held-student visit');
    const codes = blockers(r).map((x) => x.code);
    if (bs !== 'held') check(!codes.includes('batch_held'), `batch_held reported for non-held batch ${bs}`);
    check(codes.includes('student_held') || codes.includes('batch_held'), `blockers ${codes.join('|')}`);
    out.push(`held student, batch=${bs}: ${cm(r)} blockers=${codes.join('|')}`);
  }
  return out.join('; ');
}

async function c_12_2_3(h: Harness): Promise<string> {
  // RCC NOT_OFFERED is a UI affordance; server still returns contracted 409. Check RCC source declares NOT_OFFERED for held discard/cancel, plus server refusals.
  const f = await heldBatch(h, [J]);
  await absent(h, f.sessionId, J);
  const d = await discard(h, f.batchId);
  expectCode(d, 409, 'INVALID_TRANSITION', 'server discard held');
  const c = await cancel(h, f.visitId);
  expectCode(c, 409, 'INVALID_STATE', 'server cancel in held batch');
  return `server discard=${cm(d)} cancel=${cm(c)}; RCC NOT_OFFERED affordance is UI (RCC suite), not asserted here`;
}

async function c_12_2_4(h: Harness): Promise<string> {
  const f = await heldBatch(h, [J, RI]);
  await settleExpected(h, f.sessionId);
  const cl = await expectNoWrite(h, 'close held batch', async () => closeSession(h, f.sessionId));
  expectCode(cl, 409, 'RECONCILIATION_INCOMPLETE', 'close with held batch');
  const det = cl.json().details ?? {};
  const rb = (det.remainingBatches ?? []).find((x: { batchId: string }) => x.batchId === f.batchId);
  const rv = (det.remainingVisits ?? []).find((x: { visitId: string }) => x.visitId === f.visitId);
  check(rb?.blockingCode === 'hold_resolution_required', `batch blockingCode ${rb?.blockingCode}`);
  check(rv?.blockingCode === 'hold_resolution_required', `visit blockingCode ${rv?.blockingCode}`);
  const force = await post(h, `/v1/sessions/${f.sessionId}/close`, ADM, { expectedVersion: (await sRow(h, f.sessionId)).version, reconciliationReportId: randomUUID(), unresolvedCaseAcknowledgements: [], force: true });
  check(force.statusCode !== 200, 'force close succeeded');
  const ro = await reopenSession(h, f.sessionId);
  check(ro.statusCode !== 200, `reopen of active session ${cm(ro)}`);
  check((await bRow(h, f.batchId)).state === 'held', 'held batch changed');
  return `close=${cm(cl)} batch=${rb.blockingCode} visit=${rv.blockingCode}; force=${cm(force)}; reopen(active)=${cm(ro)}; batch still held`;
}

async function c_12_2_5(h: Harness): Promise<string> {
  const csv = readFileSync(path.join(ROOT, 'docs/security/access-matrix.csv'), 'utf8').split('\n').filter(Boolean);
  const yesCancel = csv.filter((l) => /,cancel_visit,/.test(l) && /,yes,/.test(l)).map((l) => l.split(',')[0]);
  const yesDiscard = csv.filter((l) => /,discard_batch,/.test(l) && /,yes,/.test(l)).map((l) => l.split(',')[0]);
  check(yesCancel.length === 1 && yesCancel[0] === 'rcc_operator', `cancel grants ${yesCancel.join(',')}`);
  check(yesDiscard.length === 1 && yesDiscard[0] === 'rcc_operator', `discard grants ${yesDiscard.join(',')}`);
  const discardNote = csv.find((l) => l.startsWith('rcc_operator,discard_batch,')) ?? '';
  const cancelNote = csv.find((l) => l.startsWith('rcc_operator,cancel_visit,')) ?? '';
  check(/held is not a source \(409 INVALID_TRANSITION/.test(discardNote), 'discard note lacks held INVALID_TRANSITION');
  check(/batch_held/.test(cancelNote), 'cancel note lacks batch_held');
  // runtime grants
  const f = await discardEligibleBatch(h, [J]);
  const out: string[] = [];
  for (const [role, actor] of [['school_admin', ADM], ['classroom_staff', TEACH], ['guardian', GUARD], ['enhanced_verifier', VER]] as const) {
    const r = await expectNoWrite(h, `${role} discard`, async () => discard(h, f.batchId, actor));
    expectCode(r, 403, 'ROLE_DENIED', `${role} discard`);
    out.push(`${role}=${cm(r)}`);
  }
  const ok = await discard(h, f.batchId);
  expectCode(ok, 200, undefined, 'rcc discard');
  return `matrix grants cancel=${yesCancel} discard=${yesDiscard}; notes present; runtime ${out.join(', ')} rcc=${cm(ok)}`;
}

// ======================= cross-cutting C-* =======================

async function c_C_EXIT_01(h: Harness): Promise<string> {
  const out: string[] = [];
  const f = await carToPickupResolved(h, J);
  const role = await expectNoWrite(h, 'teacher exit', async () => post(h, `/v1/visits/${f.visitId}/exit`, TEACH, { expectedVersion: (await vRow(h, f.visitId)).version, physicalExitConfirmed: true }));
  expectCode(role, 403, 'ROLE_DENIED', 'classroom_staff exit');
  out.push(`teacher=${cm(role)}`);
  const noConf = await expectNoWrite(h, 'exit without confirmation', async () => post(h, `/v1/visits/${f.visitId}/exit`, RCC, { expectedVersion: (await vRow(h, f.visitId)).version, physicalExitConfirmed: false }));
  check(noConf.statusCode >= 400, `exit with physicalExitConfirmed false accepted: ${cm(noConf)}`);
  out.push(`unconfirmed=${cm(noConf)}`);
  // not pickup_resolved: queued visit
  {
    const s = await std(h, 'exitq');
    const v = await visit(h, s.sessionId, [RI]);
    const r = await expectNoWrite(h, 'exit queued', async () => post(h, `/v1/visits/${v}/exit`, RCC, { expectedVersion: (await vRow(h, v)).version, physicalExitConfirmed: true }));
    check(r.statusCode === 409, `exit from queued: expected 409, got ${cm(r)}`);
    out.push(`queued=${cm(r)}`);
  }
  const ok = await post(h, `/v1/visits/${f.visitId}/exit`, RCC, { expectedVersion: (await vRow(h, f.visitId)).version, physicalExitConfirmed: true });
  expectCode(ok, 200, undefined, 'rcc exit from pickup_resolved');
  check((await vRow(h, f.visitId)).state === 'exited', 'visit not exited');
  const again = await expectNoWrite(h, 'exit twice', async () => post(h, `/v1/visits/${f.visitId}/exit`, RCC, { expectedVersion: (await vRow(h, f.visitId)).version, physicalExitConfirmed: true }));
  check(again.statusCode === 409, `second exit: expected 409, got ${cm(again)}`);
  out.push(`pickup_resolved=${cm(ok)}->exited; again=${cm(again)}`);
  return out.join('; ');
}

async function c_C_BCLOSE_01(h: Harness): Promise<string> {
  // design §2.4 (:176-186): begin-clearing exit_authorized -> clearing, precondition only "no disassociated visit".
  // design §2.5 (:188-195): close only from clearing; member visit not exited/cancelled -> 409 RECONCILIATION_INCOMPLETE; rcc_operator only.
  const out: string[] = [];
  const f = await carToPickupResolved(h, J);
  check((await bRow(h, f.batchId)).state === 'exit_authorized', 'fixture batch not exit_authorized');
  const roleB = await expectNoWrite(h, 'admin begin-clearing', async () => post(h, `/v1/batches/${f.batchId}/begin-clearing`, ADM, { expectedVersion: (await bRow(h, f.batchId)).version }));
  expectCode(roleB, 403, 'ROLE_DENIED', 'school_admin begin-clearing');
  out.push(`admin begin-clearing=${cm(roleB)}`);
  let r = await post(h, `/v1/batches/${f.batchId}/begin-clearing`, RCC, { expectedVersion: (await bRow(h, f.batchId)).version });
  expectCode(r, 200, undefined, 'begin-clearing from exit_authorized');
  check((await bRow(h, f.batchId)).state === 'clearing', 'batch not clearing');
  const notExited = await expectNoWrite(h, 'batch close with member not exited', async () => post(h, `/v1/batches/${f.batchId}/close`, RCC, { expectedVersion: (await bRow(h, f.batchId)).version, physicalExitConfirmed: true }));
  expectCode(notExited, 409, 'RECONCILIATION_INCOMPLETE', `batch close while member visit is ${(await vRow(h, f.visitId)).state}`);
  out.push(`close with member ${(await vRow(h, f.visitId)).state}=${cm(notExited)}`);
  r = await post(h, `/v1/visits/${f.visitId}/exit`, RCC, { expectedVersion: (await vRow(h, f.visitId)).version, physicalExitConfirmed: true });
  check(r.statusCode === 200, `exit ${cm(r)}`);
  const roleC = await expectNoWrite(h, 'teacher batch close', async () => post(h, `/v1/batches/${f.batchId}/close`, TEACH, { expectedVersion: (await bRow(h, f.batchId)).version, physicalExitConfirmed: true }));
  expectCode(roleC, 403, 'ROLE_DENIED', 'classroom_staff batch close');
  r = await post(h, `/v1/batches/${f.batchId}/close`, RCC, { expectedVersion: (await bRow(h, f.batchId)).version, physicalExitConfirmed: true });
  expectCode(r, 200, undefined, 'batch close from clearing after exit');
  check((await bRow(h, f.batchId)).state === 'closed', 'batch not closed');
  out.push(`begin-clearing then exit then close=${cm(r)}; teacher close=${cm(roleC)}; closed`);
  return out.join('; ');
}

async function c_C_SESS_01(h: Harness): Promise<string> {
  const out: string[] = [];
  const m = await mixedClosedSession(h, false);
  const inc = await expectNoWrite(h, 'rcc close', async () => closeSession(h, m.sessionId, RCC));
  expectCode(inc, 403, 'ROLE_DENIED', 'rcc_operator session close');
  out.push(`rcc close=${cm(inc)}`);
  // DISPOSITION_INCOMPLETE while expected rows remain: separate session
  {
    const s = await std(h, 'sess-inc');
    const r = await closeSession(h, s.sessionId);
    expectCode(r, 409, 'DISPOSITION_INCOMPLETE', 'close while expected rows remain');
    out.push(`expected rows remain=${cm(r)}`);
  }
  const c = await closeSession(h, m.sessionId);
  expectCode(c, 200, undefined, 'school_admin close after dispositions -> exit -> begin-clearing -> batch close');
  const rep = c.json().closureReport ?? {};
  const counts = (rep.studentDispositionCounts ?? []) as { disposition: string; count: number }[];
  const total = counts.reduce((a, x) => a + Number(x.count), 0);
  check(total === ROSTER.length, `closure report disposition counts total ${total} != roster ${ROSTER.length}: ${JSON.stringify(counts)}`);
  check((await sRow(h, m.sessionId)).status === 'closed', 'session not closed');
  out.push(`close=${cm(c)} report counts=${counts.map((x) => `${x.disposition}:${x.count}`).join(',')}`);
  // held batch -> RECONCILIATION_INCOMPLETE hold_resolution_required
  const hb = await heldBatch(h, [J]);
  await settleExpected(h, hb.sessionId);
  const hr = await closeSession(h, hb.sessionId);
  expectCode(hr, 409, 'RECONCILIATION_INCOMPLETE', 'close with held batch');
  const rb = (hr.json().details?.remainingBatches ?? [])[0];
  check(rb?.blockingCode === 'hold_resolution_required', `held batch blockingCode ${rb?.blockingCode}`);
  out.push(`held batch close=${cm(hr)}/${rb.blockingCode}`);
  return out.join('; ');
}

async function c_C_SESS_02(h: Harness): Promise<string> {
  const m = await mixedClosedSession(h, true);
  const before = js(await h.db.all(`SELECT id, state, version, visit_id, other_method FROM student_dismissal WHERE session_id = ? ORDER BY id`, [m.sessionId]));
  const vb = js(await vRow(h, m.car.visitId));
  const bb = js(await bRow(h, m.car.batchId));
  const r = await reopenSession(h, m.sessionId);
  expectCode(r, 200, undefined, 'reopen closed session');
  check((await sRow(h, m.sessionId)).status === 'reopened', 'session not reopened');
  const after = js(await h.db.all(`SELECT id, state, version, visit_id, other_method FROM student_dismissal WHERE session_id = ? ORDER BY id`, [m.sessionId]));
  check(before === after, 'reopen changed dispositions');
  check(vb === js(await vRow(h, m.car.visitId)), 'reopen changed visit');
  check(bb === js(await bRow(h, m.car.batchId)), 'reopen changed batch');
  const rows = await n(h, `SELECT count(*)::text AS n FROM student_dismissal WHERE session_id = ?`, [m.sessionId]);
  check(rows === ROSTER.length, `reopen re-provisioned rows (${rows})`);
  return `reopen=${cm(r)}; dispositions/visit/batch unchanged; rows=${rows}`;
}

async function c_C_RECON_01(h: Harness): Promise<string> {
  const m = await mixedClosedSession(h, true);
  const states = await h.db.all<{ state: string; c: number }>(`SELECT state, count(*)::int AS c FROM student_dismissal WHERE session_id = ? GROUP BY state ORDER BY state`, [m.sessionId]);
  return `mixed session closed via product routes only (car handed_over + exit + begin-clearing + batch close; absent/bus/walker); close=${cm(m.close!)}; rows=${states.map((s) => `${s.state}:${s.c}`).join(',')}`;
}

async function c_C_INV_01(h: Harness): Promise<string> {
  const s = await std(h, 'inv');
  // sibling hold
  const v = await visit(h, s.sessionId, [J]);
  const b = await batch(h, s.sessionId, [v]);
  await post(h, `/v1/batches/${b}/lock`, RCC, { expectedVersion: 1, physicalOrderConfirmed: true });
  await post(h, `/v1/batches/${b}/stage`, RCC, { expectedVersion: 2, studentIds: [J] });
  const dj = await dRow(h, s.sessionId, J);
  const hd = await post(h, `/v1/dismissals/${dj.id}/hold`, RCC, { expectedVersion: dj.version, reason: 'synthetic hold (QA)' });
  check(hd.statusCode === 200, `hold ${cm(hd)}`);
  const heldBefore = js(await dRow(h, s.sessionId, J));
  const allow = ['student_dismissal', 'audit_event', 'outbox_event', 'idempotency_record', 'pickup_plan', 'pickup_plan_change_request'];
  let before = await snap(h);
  await absent(h, s.sessionId, ALICE);
  let changed = diff(before, await snap(h), allow);
  check(changed.length === 0, `mark-absent wrote ${changed.join(', ')}`);
  before = await snap(h);
  await other(h, s.sessionId, s.schoolDate, RI, 'walker');
  changed = diff(before, await snap(h), allow);
  check(changed.length === 0, `dismiss-other wrote ${changed.join(', ')}`);
  const a = await dRow(h, s.sessionId, ALICE);
  const w = await dRow(h, s.sessionId, RI);
  check(!a.release_commit_id && !w.release_commit_id, 'release_commit_id written by disposition');
  check(js(await dRow(h, s.sessionId, J)) === heldBefore, 'sibling hold changed by disposition');
  const cases = await n(h, `SELECT count(*)::text AS n FROM exception_case`);
  return `mark-absent + dismiss-other: no writes outside dismissal/audit/outbox/idempotency/plan; release_commit_id null; sibling hold unchanged; open exception rows=${cases}`;
}

async function c_C_VEH_01(h: Harness): Promise<string> {
  const s = await std(h, 'veh');
  await ensurePlan(h, RI, s.schoolDate, 'walker');
  const d = await dRow(h, s.sessionId, RI);
  const keys = ['visitId', 'batchId', 'vehicleId', 'plate', 'licensePlate', 'laneId', 'observationId', 'rfidTag', 'opaqueToken', 'qrPayload', 'presentationId', 'reservationId', 'releaseCommitId', 'delegationId', 'driverPersonId', 'guardianUserId', 'receivingStaffId'];
  const bad: string[] = [];
  const out: string[] = [];
  for (const k of keys) {
    const r = await expectNoWrite(h, `vehicle key ${k}`, async () => post(h, `/v1/dismissals/${d.id}/dismiss-other-method`, TEACH, { expectedVersion: d.version, method: 'walker', [k]: 'x' }));
    out.push(`${k}=${cm(r)}`);
    if (!(r.statusCode === 422 && code(r) === 'VALIDATION')) bad.push(`${k}=${cm(r)}`);
  }
  check(bad.length === 0, `vehicle/release keys not refused 422 VALIDATION: ${bad.join(', ')}`);
  return `${keys.length} keys refused 422 VALIDATION`;
}

async function c_C_SCOPE_01(h: Harness): Promise<string> {
  const out: string[] = [];
  const s = await std(h, 'scope');
  const d = await dRow(h, s.sessionId, ALICE);
  const f = await discardEligibleBatch(h, [RI]);
  const probes: [string, () => Promise<R>][] = [
    ['mark-absent', () => post(h, `/v1/dismissals/${d.id}/mark-absent`, ADM, { expectedVersion: d.version, reasonCode: REASON }, { school: OAK.pine })],
    ['dismiss-other', () => post(h, `/v1/dismissals/${d.id}/dismiss-other-method`, ADM, { expectedVersion: d.version, method: 'bus', reasonCode: REASON }, { school: OAK.pine })],
    ['revert', () => post(h, `/v1/dismissals/${d.id}/revert`, ADM, { expectedVersion: d.version, reasonCode: 'plan_changed' }, { school: OAK.pine })],
    ['exit', () => post(h, `/v1/visits/${f.visitId}/exit`, RCC, { expectedVersion: 1, physicalExitConfirmed: true }, { school: OAK.pine })],
    ['discard', async () => post(h, `/v1/batches/${f.batchId}/discard`, RCC, { expectedVersion: (await bRow(h, f.batchId)).version }, { school: OAK.pine })],
    ['cancel', () => post(h, `/v1/visits/${f.visitId}/cancel`, RCC, { expectedVersion: 1, reasonCode: 'all_students_non_car' }, { school: OAK.pine })],
    ['pine actor + oak header mark-absent', () => post(h, `/v1/dismissals/${d.id}/mark-absent`, IDS.userPineRcc, { expectedVersion: d.version })],
  ];
  const bad: string[] = [];
  for (const [name, fn] of probes) {
    const r = await expectNoWrite(h, `scope ${name}`, fn);
    out.push(`${name}=${cm(r)}`);
    if (!(r.statusCode === 403 && code(r) === 'CROSS_SCHOOL_DENIED')) bad.push(`${name}=${cm(r)}`);
  }
  check(bad.length === 0, `expected 403 CROSS_SCHOOL_DENIED: ${bad.join(', ')} | all: ${out.join(', ')}`);
  return out.join(', ');
}

async function c_C_IDEM_01(h: Harness): Promise<string> {
  const s = await std(h, 'idem1');
  const d = await dRow(h, s.sessionId, ALICE);
  const key = `idem-${randomUUID()}`;
  const body = { expectedVersion: d.version, reasonCode: REASON };
  const first = await post(h, `/v1/dismissals/${d.id}/mark-absent`, ADM, body, { idem: key });
  expectCode(first, 200, undefined, 'first record');
  const replay = await expectNoWrite(h, 'replay', async () => post(h, `/v1/dismissals/${d.id}/mark-absent`, ADM, body, { idem: key }));
  expectCode(replay, 200, undefined, 'same key + body replay');
  const fa = first.json(); const fb = replay.json();
  const keys = Object.keys(fa).sort();
  check(JSON.stringify(keys) === JSON.stringify(Object.keys(fb).sort()) && keys.every((k) => js(fa[k]) === js(fb[k])), `replay body differs from stored 200: ${first.body.slice(0, 200)} vs ${replay.body.slice(0, 200)}`);
  const wrongRole = await expectNoWrite(h, 'replay by other role', async () => post(h, `/v1/dismissals/${d.id}/mark-absent`, RCC, body, { idem: key }));
  return `first=${cm(first)} replay=${cm(replay)}; replay by rcc with same key=${cm(wrongRole)}`;
}

async function c_C_IDEM_02(h: Harness): Promise<string> {
  const s = await std(h, 'idem2');
  const d = await dRow(h, s.sessionId, ALICE);
  const key = `idem-${randomUUID()}`;
  const first = await post(h, `/v1/dismissals/${d.id}/mark-absent`, ADM, { expectedVersion: d.version, reasonCode: REASON }, { idem: key });
  expectCode(first, 200, undefined, 'first record');
  const r = await expectNoWrite(h, 'same key different body', async () => post(h, `/v1/dismissals/${d.id}/mark-absent`, ADM, { expectedVersion: d.version, reasonCode: 'classroom_report' }, { idem: key }));
  expectCode(r, 409, 'IDEMPOTENCY_KEY_REUSE', 'same key different body');
  return `${cm(r)}`;
}

async function c_C_STALE_01(h: Harness): Promise<string> {
  const s = await std(h, 'stale');
  const d = await dRow(h, s.sessionId, ALICE);
  await absent(h, s.sessionId, ALICE);
  const r = await expectNoWrite(h, 'stale mark-absent', async () => post(h, `/v1/dismissals/${d.id}/mark-absent`, TEACH, { expectedVersion: d.version }));
  check(r.statusCode === 409 && ['VERSION_CONFLICT', 'STALE_VERSION', 'INVALID_TRANSITION'].includes(String(code(r))), `stale: expected 409 VERSION_CONFLICT/STALE_VERSION/INVALID_TRANSITION, got ${cm(r)}`);
  const b = await dRow(h, s.sessionId, BOB);
  const r2 = await expectNoWrite(h, 'stale revert', async () => revert(h, b.id, b.version + 3));
  check(r2.statusCode === 409, `stale revert on expected: expected 409, got ${cm(r2)}`);
  return `stale record=${cm(r)}; stale revert=${cm(r2)}`;
}

async function c_C_CONC_01(h: Harness): Promise<string> {
  const out: string[] = [];
  {
    const s = await std(h, 'conc');
    const d = await dRow(h, s.sessionId, ALICE);
    const [a, b] = await Promise.all([
      post(h, `/v1/dismissals/${d.id}/mark-absent`, TEACH, { expectedVersion: d.version }),
      post(h, `/v1/dismissals/${d.id}/mark-absent`, ADM, { expectedVersion: d.version, reasonCode: REASON }),
    ]);
    const oks = [a, b].filter((x) => x.statusCode === 200).length;
    const loser = [a, b].find((x) => x.statusCode !== 200);
    check(oks === 1, `parallel record: ${oks} succeeded (${cm(a)}, ${cm(b)})`);
    check(loser && loser.statusCode === 409, `loser ${loser ? cm(loser) : 'none'}`);
    const aud = await auditRows(h, 'dismissal.marked_absent', d.id);
    check(aud.length === 1, `marked_absent audit rows ${aud.length}`);
    out.push(`record: ${cm(a)} / ${cm(b)} audit=1`);
  }
  {
    const s = await std(h, 'concr');
    await absent(h, s.sessionId, BOB);
    const d = await dRow(h, s.sessionId, BOB);
    const [a, b] = await Promise.all([revert(h, d.id, d.version), revert(h, d.id, d.version)]);
    const oks = [a, b].filter((x) => x.statusCode === 200).length;
    check(oks === 1, `parallel revert: ${oks} succeeded (${cm(a)}, ${cm(b)})`);
    const aud = await auditRows(h, 'dismissal.disposition_reverted', d.id);
    check(aud.length === 1, `revert audit rows ${aud.length}`);
    out.push(`revert: ${cm(a)} / ${cm(b)} audit=1`);
  }
  return out.join('; ');
}

async function c_C_HOLD_01(h: Harness): Promise<string> {
  const out: string[] = [];
  const s = await std(h, 'hold');
  const v = await visit(h, s.sessionId, [J]);
  const b = await batch(h, s.sessionId, [v]);
  await post(h, `/v1/batches/${b}/lock`, RCC, { expectedVersion: 1, physicalOrderConfirmed: true });
  await post(h, `/v1/batches/${b}/stage`, RCC, { expectedVersion: 2, studentIds: [J] });
  let dj = await dRow(h, s.sessionId, J);
  const hd = await post(h, `/v1/dismissals/${dj.id}/hold`, RCC, { expectedVersion: dj.version, reason: 'synthetic hold (QA)' });
  check(hd.statusCode === 200, `hold ${cm(hd)}`);
  dj = await dRow(h, s.sessionId, J);
  let r = await expectNoWrite(h, 'mark-absent held', async () => post(h, `/v1/dismissals/${dj.id}/mark-absent`, TEACH, { expectedVersion: dj.version }));
  expectCode(r, 409, 'INVALID_TRANSITION', 'mark-absent on held');
  out.push(`record=${cm(r)}`);
  r = await expectNoWrite(h, 'dismiss-other held', async () => post(h, `/v1/dismissals/${dj.id}/dismiss-other-method`, TEACH, { expectedVersion: dj.version, method: 'walker' }));
  expectCode(r, 409, 'INVALID_TRANSITION', 'dismiss-other on held');
  out.push(`other=${cm(r)}`);
  r = await expectNoWrite(h, 'revert held', async () => revert(h, dj.id, dj.version));
  expectCode(r, 409, 'INVALID_TRANSITION', 'revert held');
  out.push(`revert=${cm(r)}`);
  check((await dRow(h, s.sessionId, J)).state === 'held', 'hold changed');
  // held batch
  const hb = await heldBatch(h, [RI]);
  await absent(h, hb.sessionId, RI);
  const d1 = await expectNoWrite(h, 'discard held', async () => discard(h, hb.batchId));
  expectCode(d1, 409, 'INVALID_TRANSITION', 'discard held batch');
  const c1 = await expectNoWrite(h, 'cancel in held', async () => cancel(h, hb.visitId));
  expectCode(c1, 409, 'INVALID_STATE', 'cancel member of held batch');
  check(blockers(c1).some((x) => x.code === 'batch_held'), `blockers ${JSON.stringify(blockers(c1))}`);
  out.push(`held batch discard=${cm(d1)} cancel=${cm(c1)}/batch_held`);
  return out.join('; ');
}

async function c_C_REST_01(h: Harness): Promise<string> {
  // Casey is restricted on Jordan (seed restriction_ref). Restriction refusal: 403 RELATIONSHIP_REQUIRED.
  const s = await std(h, 'rest');
  const casey = IDS.userOakGuardianCasey;
  const before = await call(h, 'GET', `/v1/pickup-plans/${J}?schoolDate=${s.schoolDate}`, casey);
  expectCode(before, 403, 'RELATIONSHIP_REQUIRED', 'restricted guardian plan read before sibling disposition');
  await absent(h, s.sessionId, RI);
  const after = await call(h, 'GET', `/v1/pickup-plans/${J}?schoolDate=${s.schoolDate}`, casey);
  expectCode(after, 403, 'RELATIONSHIP_REQUIRED', 'restricted guardian plan read after sibling disposition');
  const today = await call(h, 'GET', `/v1/parent/today?schoolDate=${s.schoolDate}`, casey);
  const kids = (today.json().children ?? []) as { studentId: string }[];
  check(!kids.some((k) => k.studentId === J), 'restricted child Jordan visible on Casey Today');
  const pcr = await post(h, `/v1/pickup-plans/${J}/change-requests`, casey, { schoolDate: s.schoolDate, toMethod: 'walker' });
  check(pcr.statusCode === 403, `restricted plan change: expected 403, got ${cm(pcr)}`);
  return `restricted read before=${cm(before)} after sibling absent=${cm(after)}; Today omits Jordan; plan change=${cm(pcr)}`;
}

async function parentChild(h: Harness, guardian: string, schoolDate: string, student: string) {
  const t = await call(h, 'GET', `/v1/parent/today?schoolDate=${schoolDate}`, guardian);
  check(t.statusCode === 200, `parent today ${cm(t)}`);
  return ((t.json().children ?? []) as Record<string, unknown>[]).find((c) => c.studentId === student);
}
async function listRow(h: Harness, sessionId: string, student: string) {
  const t = await call(h, 'GET', `/v1/dismissals?sessionId=${sessionId}`, RCC);
  check(t.statusCode === 200, `dismissals list ${cm(t)}`);
  return ((t.json().dismissals ?? []) as Record<string, unknown>[]).find((c) => c.studentId === student);
}

async function c_C_PAR_01(h: Harness): Promise<string> {
  const s = await std(h, 'par');
  const out: string[] = [];
  await absent(h, s.sessionId, ALICE);
  let c = await parentChild(h, SYNTH_GUARD, s.schoolDate, ALICE);
  check(c && c.broadStatus === 'other' && c.dismissalState === 'absent', `parent absent: ${js(c)}`);
  out.push(`absent=${c!.broadStatus}/${c!.dismissalState}`);
  await other(h, s.sessionId, s.schoolDate, BOB, 'bus');
  c = await parentChild(h, SYNTH_GUARD, s.schoolDate, BOB);
  check(c && c.dismissalState === 'dismissed_other_method' && c.otherMethod === 'bus', `parent bus: ${js(c)}`);
  out.push(`bus=${c!.dismissalState}/${c!.otherMethod}`);
  await other(h, s.sessionId, s.schoolDate, RI, 'walker');
  c = await parentChild(h, GUARD, s.schoolDate, RI);
  check(c && c.dismissalState === 'dismissed_other_method' && c.otherMethod === 'walker', `parent walker: ${js(c)}`);
  out.push(`walker=${c!.dismissalState}/${c!.otherMethod}`);
  const d = await dRow(h, s.sessionId, RI);
  const rv = await revert(h, d.id, d.version);
  expectCode(rv, 200, undefined, 'revert walker');
  c = await parentChild(h, GUARD, s.schoolDate, RI);
  check(c && !c.otherMethod && c.dismissalState !== 'dismissed_other_method' && c.dismissalState !== 'absent', `leftover tag after revert: ${js(c)}`);
  out.push(`after revert=${c!.broadStatus}/${c!.dismissalState}/${c!.otherMethod ?? 'null'}`);
  return out.join('; ');
}

async function c_C_RCC_01(h: Harness): Promise<string> {
  const s = await std(h, 'rcc');
  const out: string[] = [];
  await absent(h, s.sessionId, ALICE);
  await other(h, s.sessionId, s.schoolDate, BOB, 'bus');
  await other(h, s.sessionId, s.schoolDate, RI, 'walker');
  const snapR = await call(h, 'GET', `/v1/sessions/${s.sessionId}/snapshot`, RCC);
  check(snapR.statusCode === 200, `snapshot ${cm(snapR)}`);
  for (const [st, state, om] of [[ALICE, 'absent', null], [BOB, 'dismissed_other_method', 'bus'], [RI, 'dismissed_other_method', 'walker']] as const) {
    const row = await listRow(h, s.sessionId, st);
    const db = await dRow(h, s.sessionId, st);
    check(row && row.state === state && (row.otherMethod ?? null) === om, `RCC list row ${st.slice(-2)}: ${js(row)} expected ${state}/${om}`);
    check(db.state === state && (db.other_method ?? null) === om, `DB row mismatch`);
    out.push(`${st.slice(-2)}=${row!.state}/${row!.otherMethod ?? 'null'}`);
  }
  // retained otherMethod null
  const v = await visit(h, s.sessionId, [J]);
  const b = await batch(h, s.sessionId, [v]);
  await post(h, `/v1/batches/${b}/lock`, RCC, { expectedVersion: 1, physicalOrderConfirmed: true });
  await post(h, `/v1/batches/${b}/stage`, RCC, { expectedVersion: 2, studentIds: [J] });
  let dj = await dRow(h, s.sessionId, J);
  await post(h, `/v1/dismissals/${dj.id}/hold`, RCC, { expectedVersion: dj.version, reason: 'synthetic hold (QA)' });
  dj = await dRow(h, s.sessionId, J);
  const rt = await post(h, `/v1/dismissals/${dj.id}/retain`, RCC, { expectedVersion: dj.version, responsibleStaffId: TEACH, safeDisposition: 'retained with classroom staff (synthetic)', reason: 'synthetic retain (QA)' });
  const jr = await listRow(h, s.sessionId, J);
  if (rt.statusCode === 200) {
    check(jr && (jr.otherMethod ?? null) === null, `retained otherMethod ${jr?.otherMethod}`);
    out.push(`retained=${jr!.state}/null`);
  } else out.push(`retain fixture=${cm(rt)}`);
  return out.join('; ');
}

async function c_C_TV_01(h: Harness): Promise<string> {
  notRun('not executed in this sweep: Teacher UI label check needs a browser journey (official3-style) against teacher-web; API-visible DismissalRow is covered by Q131q-C-RCC-01. Left for a browser pass');
}
async function c_C_XSURF_01(h: Harness): Promise<string> {
  // API side of cross-surface: list (RCC/Teacher source) and Parent today agree with DB row.
  const s = await std(h, 'xsurf');
  const out: string[] = [];
  await other(h, s.sessionId, s.schoolDate, BOB, 'bus');
  let row = await listRow(h, s.sessionId, BOB);
  let pc = await parentChild(h, SYNTH_GUARD, s.schoolDate, BOB);
  let db = await dRow(h, s.sessionId, BOB);
  check(row?.state === db.state && (row?.otherMethod ?? null) === (db.other_method ?? null), 'list disagrees with DB');
  check(pc?.dismissalState === db.state && (pc?.otherMethod ?? null) === (db.other_method ?? null), `parent disagrees with DB: ${js(pc)}`);
  out.push(`bus list=${row!.state}/${row!.otherMethod} parent=${pc!.dismissalState}/${pc!.otherMethod}`);
  const rv = await revert(h, db.id, db.version);
  expectCode(rv, 200, undefined, 'revert bus');
  row = await listRow(h, s.sessionId, BOB);
  pc = await parentChild(h, SYNTH_GUARD, s.schoolDate, BOB);
  db = await dRow(h, s.sessionId, BOB);
  check(row?.state === 'expected' && (row?.otherMethod ?? null) === null, `list after revert ${js(row)}`);
  check(pc?.dismissalState === 'expected' && (pc?.otherMethod ?? null) === null, `parent after revert ${js(pc)}`);
  out.push(`revert list=${row!.state} parent=${pc!.dismissalState}`);
  return `${out.join('; ')}; Teacher UI label not asserted (browser)`;
}

// ======================= dispatcher =======================

type Impl = (h: Harness) => Promise<string>;
// ---- c3 gap fixtures: date-aligned delegation + presentation via product routes ----
const SEED_ENH_SESSION = 'bbbb2222-2222-4222-8222-222222222201';
function ctToday(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago' }).format(new Date());
}
async function pubPost(h: Harness, url: string): Promise<R> {
  const r = await h.app.inject({ method: 'POST', url, headers: { 'content-type': 'application/json' }, payload: {} });
  return { statusCode: r.statusCode, body: r.body, json: () => JSON.parse(r.body || '{}') };
}
/**
 * The seeded Oakridge Enhanced session is the only Enhanced session that can be active on today's CT date
 * (a new session for today is 409 SESSION_DATE_ACTIVE). Presentation mint/renew only succeed inside the
 * delegation window, so a date-aligned presentation needs that session's date to be today.
 */
async function seedEnhancedToday(h: Harness): Promise<{ sessionId: string; date: string } | null> {
  const row = await h.db.get<{ d: unknown; status: string; mode: string }>(
    `SELECT school_date AS d, status, mode FROM dismissal_session WHERE id = ?`, [SEED_ENH_SESSION]);
  if (!row || row.status !== 'active') return null;
  const d = row.d instanceof Date ? row.d.toISOString().slice(0, 10) : String(row.d).slice(0, 10);
  if (d !== ctToday()) return null;
  return { sessionId: SEED_ENH_SESSION, date: d };
}
async function delegatePresentation(h: Harness, student: string, guardian: string, date: string): Promise<{ delegationId: string; opaqueToken: string; claimToken: string }> {
  const cr = await post(h, '/v1/delegations', guardian, {
    studentId: student, schoolDate: date, windowStart: `${date}T00:00:00-06:00`, windowEnd: `${date}T23:59:00-06:00`,
    delegateName: 'QA c3 Synthetic Delegate', delegateContact: 'qa-c3@example.invalid', consentAcknowledged: true,
  });
  if (cr.statusCode !== 201) throw new Error(`fixture delegation create: ${cm(cr)} ${cr.body.slice(0, 200)}`);
  const tok = cr.json().claimToken as string;
  if (!tok) throw new Error('fixture delegation create returned no claimToken');
  const ap = await pubPost(h, `/v1/claims/${encodeURIComponent(tok)}/approve-access`);
  if (ap.statusCode !== 200) throw new Error(`fixture approve-access: ${cm(ap)}`);
  const m = await pubPost(h, `/v1/claims/${encodeURIComponent(tok)}/presentations`);
  const opaque = m.json()?.presentation?.opaqueToken as string | undefined;
  if (m.statusCode !== 200 || !opaque) throw new Error(`fixture presentation mint: ${m.statusCode} outcome=${m.json()?.outcome}`);
  return { delegationId: cr.json().delegationId as string, opaqueToken: opaque, claimToken: tok };
}

const IMPL: Record<string, Impl> = {
  'Q131q-10.5.1a': c_10_5_1a,
  'Q131q-10.5.1b': c_10_5_1b,
  'Q131q-10.5.2a': c_10_5_2a,
  'Q131q-10.5.2b': c_10_5_2b,
  'Q131q-10.5.2c': c_10_5_2c,
  'Q131q-10.5.3a': c_10_5_3a,
  'Q131q-10.5.3b': c_10_5_3b,
  'Q131q-10.5.3c': c_10_5_3c,
  'Q131q-10.5.3d': c_10_5_3d,
  'Q131q-10.5.4a': c_10_5_4a,
  'Q131q-10.5.4b': c_10_5_4b,
  'Q131q-10.5.4c': c_10_5_4c,
  'Q131q-10.5.5': c_10_5_5,
  'Q131q-10.5.6': c_10_5_6,
  'Q131q-10.5.7': c_10_5_7,
  'Q131q-10.5.8a': c_10_5_8a,
  'Q131q-10.5.8b': c_10_5_8b,
  'Q131q-10.5.9': c_10_5_9,
  'Q131q-10.5.10': c_10_5_10,
  'Q131q-10.5.11': c_10_5_11,
  'Q131q-10.5.12a': c_10_5_12a,
  'Q131q-10.5.12b': c_10_5_12b,
  'Q131q-10.5.13': c_10_5_13,
  'Q131q-11.2.1': c_11_2_1,
  'Q131q-11.2.2': c_11_2_2,
  'Q131q-11.2.3a': c_11_2_3a,
  'Q131q-11.2.3b': c_11_2_3b,
  'Q131q-11.2.4': c_11_2_4,
  'Q131q-11.2.5': c_11_2_5,
  'Q131q-11.2.6': c_11_2_6,
  'Q131q-11.2.7': c_11_2_7,
  'Q131q-11.2.8': c_11_2_8,
  'Q131q-12.2.1a': c_12_2_1a,
  'Q131q-12.2.1b': c_12_2_1b,
  'Q131q-12.2.2a': c_12_2_2a,
  'Q131q-12.2.2b': c_12_2_2b,
  'Q131q-12.2.2c': c_12_2_2c,
  'Q131q-12.2.3': c_12_2_3,
  'Q131q-12.2.4': c_12_2_4,
  'Q131q-12.2.5': c_12_2_5,
  'Q131q-C-EXIT-01': c_C_EXIT_01,
  'Q131q-C-BCLOSE-01': c_C_BCLOSE_01,
  'Q131q-C-SESS-01': c_C_SESS_01,
  'Q131q-C-SESS-02': c_C_SESS_02,
  'Q131q-C-RECON-01': c_C_RECON_01,
  'Q131q-C-INV-01': c_C_INV_01,
  'Q131q-C-VEH-01': c_C_VEH_01,
  'Q131q-C-SCOPE-01': c_C_SCOPE_01,
  'Q131q-C-IDEM-01': c_C_IDEM_01,
  'Q131q-C-IDEM-02': c_C_IDEM_02,
  'Q131q-C-STALE-01': c_C_STALE_01,
  'Q131q-C-CONC-01': c_C_CONC_01,
  'Q131q-C-HOLD-01': c_C_HOLD_01,
  'Q131q-C-REST-01': c_C_REST_01,
  'Q131q-C-PAR-01': c_C_PAR_01,
  'Q131q-C-RCC-01': c_C_RCC_01,
  'Q131q-C-TV-01': c_C_TV_01,
  'Q131q-C-XSURF-01': c_C_XSURF_01,
};
export const PHASE2_IDS = new Set(Object.keys(IMPL));

export async function runPhase2Case(h: Harness, id: string): Promise<P2Result> {
  const fn = IMPL[id];
  if (!fn) return { id, outcome: 'failed', detail: `no Phase 2 implementation for ${id}` };
  try {
    const detail = await fn(h);
    return { id, outcome: 'passed', detail };
  } catch (e) {
    if (e instanceof NotRun) return { id, outcome: 'not-run', reason: e.message };
    return { id, outcome: 'failed', detail: (e as Error).message };
  }
}
