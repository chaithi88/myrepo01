/**
 * P2-131q / Architect a8 §15.5 QA delta (QA-owned).
 * Oracles: OpenAPI P2-131a8 paragraphs and handoff §15.5, never implementation.
 * Product routes only; no raw SQL writes.
 */
import { randomUUID } from 'node:crypto';
import { IDS, inject, type Harness } from './harness.ts';
import { startOakStandardSession, getDismissalRow, OAK } from './fixtures.ts';
import type { Nf33Result } from './nf33.ts';

const RCC = IDS.userOakRcc;
const TEACH = IDS.userOakTeacher;
const ADM = IDS.userOakAdmin;
const J = IDS.studentJordan;

type InjectResult = { statusCode: number; body: string; json: () => any };
async function post(h: Harness, url: string, actor: string, body?: unknown, idem?: string): Promise<InjectResult> {
  return inject(h.app, 'POST', url, { actorId: actor, schoolId: OAK.school, idem: idem ?? randomUUID(), body }) as unknown as InjectResult;
}
function cm(r: { statusCode: number; body: string }): string {
  try { const j = JSON.parse(r.body) as { code?: string }; return `${r.statusCode}/${j.code ?? 'ok'}`; } catch { return `${r.statusCode}/non-json`; }
}
async function count(h: Harness, sql: string, params: unknown[] = []): Promise<number> {
  const row = await h.db.get<{ n: string | number }>(sql, params as never);
  return Number(row?.n ?? 0);
}
const WRITE_TABLES = ['student_dismissal', 'vehicle_visit', 'visit_student', 'visit_party', 'release_reservation', 'driver_verification', 'audit_event', 'outbox_event', 'idempotency_record'] as const;
async function snap(h: Harness): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  for (const t of WRITE_TABLES) out[t] = JSON.stringify(await h.db.all(`SELECT * FROM ${t}`));
  return out;
}
function diff(a: Record<string, string>, b: Record<string, string>): string[] { return WRITE_TABLES.filter((t) => a[t] !== b[t]); }
async function visitRow(h: Harness, id: string) {
  const r = await h.db.get<{ state: string; version: number }>(`SELECT state, version FROM vehicle_visit WHERE id = ?`, [id]);
  if (!r) throw new Error(`visit ${id} missing`);
  return { state: String(r.state), version: Number(r.version) };
}
async function dRow(h: Harness, sessionId: string, student: string = J) {
  const row = await getDismissalRow(h, student, sessionId);
  if (!row) throw new Error('dismissal missing');
  return { id: String(row.id), state: String(row.state), version: Number(row.version), visitId: row.visit_id ? String(row.visit_id) : null, commitId: row.release_commit_id ? String(row.release_commit_id) : null };
}
async function makeVisit(h: Harness, sessionId: string, students: string[]) {
  const r = await post(h, '/v1/visits', RCC, { sessionId, laneId: 'lane-1', vehicleId: IDS.vehicleOak, studentIds: students, queueImmediately: true });
  if (r.statusCode !== 201) throw new Error(`visit create failed: ${cm(r)} ${r.body.slice(0, 200)}`);
  return r.json().visitId as string;
}
function must(r: InjectResult, ok: number[], what: string) {
  if (!ok.includes(r.statusCode)) throw new Error(`${what} failed: ${cm(r)} ${r.body.slice(0, 200)}`);
}

/** Standard product flow: batch, lock, stage, ack, ready, (arrival), handoff, confirm-physical for each student; authorize-exit; optional exit. */
async function stageReady(h: Harness, sessionId: string, visitId: string, students: string[], notes: string[]) {
  const b = await post(h, '/v1/batches', RCC, { sessionId, laneId: 'lane-1', visitIds: [visitId] });
  must(b, [201], 'batch create');
  const batchId = b.json().batchId as string;
  const bver = async () => Number((await h.db.get<{ version: number }>(`SELECT version FROM batch WHERE id = ?`, [batchId]))!.version);
  must(await post(h, `/v1/batches/${batchId}/lock`, RCC, { expectedVersion: await bver(), physicalOrderConfirmed: true }), [200], 'lock');
  must(await post(h, `/v1/batches/${batchId}/stage`, RCC, { expectedVersion: await bver(), studentIds: students }), [200], 'stage');
  for (const s of students) {
    let d = await dRow(h, sessionId, s);
    must(await post(h, `/v1/dismissals/${d.id}/acknowledge-staging`, TEACH, { expectedVersion: d.version }), [200], 'ack');
    d = await dRow(h, sessionId, s);
    must(await post(h, `/v1/dismissals/${d.id}/ready`, TEACH, { expectedVersion: d.version }), [200], 'ready');
  }
  notes.push('batch+lock+stage+ack+ready=ok');
  return { batchId, bver };
}

interface StdCtx { sessionId: string; visitId: string; dismissalId: string; state: string; commitId: string | null; notes: string[] }
const stdCache: Record<string, StdCtx> = {};

async function stdCancelled(h: Harness): Promise<StdCtx> {
  if (stdCache.cancelled) return stdCache.cancelled;
  const notes: string[] = ['STANDARD session'];
  const { sessionId } = await startOakStandardSession(h, `a8-std-can-${randomUUID().slice(0, 8)}`);
  const visitId = await makeVisit(h, sessionId, [J]);
  let d = await dRow(h, sessionId);
  const abs = await post(h, `/v1/dismissals/${d.id}/mark-absent`, TEACH, { expectedVersion: d.version });
  must(abs, [200], 'mark-absent'); notes.push(`mark-absent=${cm(abs)}`);
  const cx = await post(h, `/v1/visits/${visitId}/cancel`, RCC, { expectedVersion: (await visitRow(h, visitId)).version, reasonCode: 'all_students_non_car' });
  must(cx, [200], 'cancel'); notes.push(`cancel=${cm(cx)}`);
  const vs = await visitRow(h, visitId);
  if (vs.state !== 'cancelled') throw new Error(`visit ${vs.state}, expected cancelled`);
  d = await dRow(h, sessionId);
  notes.push(`row=${d.state} bound=${d.visitId === visitId}`);
  return (stdCache.cancelled = { sessionId, visitId, dismissalId: d.id, state: 'cancelled', commitId: d.commitId, notes });
}

async function stdResolved(h: Harness, thenExit: boolean): Promise<StdCtx> {
  const key = thenExit ? 'exited' : 'pickup_resolved';
  if (stdCache[key]) return stdCache[key];
  if (thenExit && stdCache.pickup_resolved) {
    const pr = stdCache.pickup_resolved;
    const ex = await post(h, `/v1/visits/${pr.visitId}/exit`, RCC, { expectedVersion: (await visitRow(h, pr.visitId)).version, physicalExitConfirmed: true });
    must(ex, [200], 'exit');
    const vs = await visitRow(h, pr.visitId);
    if (vs.state !== 'exited') throw new Error(`visit ${vs.state}, expected exited`);
    return (stdCache.exited = { ...pr, state: 'exited', notes: [...pr.notes, `exit=${cm(ex)}`] });
  }
  const notes: string[] = ['STANDARD session'];
  const { sessionId } = await startOakStandardSession(h, `a8-std-pr-${randomUUID().slice(0, 8)}`);
  const visitId = await makeVisit(h, sessionId, [J]);
  const { batchId, bver } = await stageReady(h, sessionId, visitId, [J], notes);
  const arr = await post(h, `/v1/visits/${visitId}/guardian-arrival`, RCC, { studentId: J, guardianUserId: OAK.guardian });
  must(arr, [200], 'guardian-arrival'); notes.push(`arrival=${cm(arr)}`);
  let d = await dRow(h, sessionId);
  const ho = await post(h, `/v1/dismissals/${d.id}/handoff`, RCC, { expectedVersion: d.version, visitId });
  must(ho, [200], 'handoff'); notes.push(`handoff=${cm(ho)}`);
  const commitId = String(ho.json().releaseCommitId);
  d = await dRow(h, sessionId);
  const ph = await post(h, `/v1/dismissals/${d.id}/confirm-physical-handoff`, RCC, { expectedVersion: d.version, releaseCommitId: commitId });
  must(ph, [200], 'confirm-physical'); notes.push(`physical=${cm(ph)}`);
  const ax = await post(h, `/v1/batches/${batchId}/authorize-exit`, RCC, { expectedVersion: await bver(), staffMovementConfirmation: true });
  must(ax, [200], 'authorize-exit'); notes.push(`authorize-exit=${cm(ax)}`);
  let vs = await visitRow(h, visitId);
  if (vs.state !== 'pickup_resolved') throw new Error(`visit ${vs.state}, expected pickup_resolved`);
  d = await dRow(h, sessionId);
  const pr: StdCtx = { sessionId, visitId, dismissalId: d.id, state: 'pickup_resolved', commitId, notes };
  stdCache.pickup_resolved = pr;
  if (!thenExit) return pr;
  return stdResolved(h, true);
}

type StdOp = 'authorizeHandoff' | 'confirmPhysicalHandoff';
async function runStdCell(h: Harness, op: StdOp, state: 'cancelled' | 'exited' | 'pickup_resolved'): Promise<Nf33Result> {
  const id = `Q131q-15.5.1-std-${op}-${state}`;
  // History (kept): before a10 this cell was not-run — 'not reachable via product routes: confirm-physical-handoff
  // decides on the dismissal's stored visit only when releaseCommitId matches (openapi.yaml:1497-1498); a live commit
  // blocks cancel, and a cancelled visit's bound row has no commit, so any releaseCommitId is 409
  // RELEASE_COMMIT_MISMATCH before the visit check'. Superseded by a10 §17 (handoff TASK-P2-131a-architect.md
  // §17.1 :586, §17.2 :590, §17.5 :617-618): the terminal check keys on the bound visit; fixture mark-absent,
  // cancel all_students_non_car, confirm-physical with any releaseCommitId -> 409 INVALID_TRANSITION, zero writes.
  // Expected to fail until Backend c5 lands (§17.3).
  let ctx: StdCtx;
  try {
    ctx = state === 'cancelled' ? await stdCancelled(h) : await stdResolved(h, state === 'exited');
  } catch (e) {
    return { id, outcome: 'failed', detail: `setup ${state}: ${(e as Error).message}` };
  }
  const d = await dRow(h, ctx.sessionId);
  const before = await snap(h);
  const r = op === 'authorizeHandoff'
    ? await post(h, `/v1/dismissals/${ctx.dismissalId}/handoff`, RCC, { expectedVersion: d.version, visitId: ctx.visitId })
    // cancelled bound row has no commit: "any releaseCommitId" (§17.5 :618) -> a fresh synthetic uuid.
    : await post(h, `/v1/dismissals/${ctx.dismissalId}/confirm-physical-handoff`, RCC, { expectedVersion: d.version, releaseCommitId: ctx.commitId ?? randomUUID() });
  const changed = diff(before, await snap(h));
  // §17.2 :590 message `Visit is <state>` is checked on the cancelled cell only (the a10 cell); other std cells keep their existing oracle.
  const msgOk = state !== 'cancelled' || r.body.includes('Visit is cancelled');
  const notes = `setup=[${ctx.notes.join('; ')}] expected=409/INVALID_TRANSITION${state === 'cancelled' ? ' "Visit is cancelled"' : ''} got=${cm(r)} message=${(() => { try { return String(r.json().message); } catch { return '?'; } })()} writes=${changed.join(',') || 'none'}`;
  if (r.statusCode === 409 && /INVALID_TRANSITION/.test(r.body) && msgOk && changed.length === 0) return { id, outcome: 'passed', detail: notes };
  return { id, outcome: 'failed', detail: `${notes} body=${r.body.slice(0, 160)}` };
}

/** NF-33 window: Standard cancel -> Q2 revert -> new visit -> stage to ready_for_pickup -> handoff naming the cancelled visit. */
async function windowCtx(h: Harness) {
  const notes: string[] = ['STANDARD session'];
  const { sessionId } = await startOakStandardSession(h, `a8-std-win-${randomUUID().slice(0, 8)}`);
  const cancelledVisit = await makeVisit(h, sessionId, [J]);
  let d = await dRow(h, sessionId);
  const abs = await post(h, `/v1/dismissals/${d.id}/mark-absent`, TEACH, { expectedVersion: d.version });
  must(abs, [200], 'mark-absent'); notes.push(`mark-absent=${cm(abs)}`);
  const cx = await post(h, `/v1/visits/${cancelledVisit}/cancel`, RCC, { expectedVersion: (await visitRow(h, cancelledVisit)).version, reasonCode: 'all_students_non_car' });
  must(cx, [200], 'cancel'); notes.push(`cancel=${cm(cx)}`);
  d = await dRow(h, sessionId);
  const rv = await post(h, `/v1/dismissals/${d.id}/revert`, ADM, { expectedVersion: d.version, reasonCode: 'recorded_in_error' });
  must(rv, [200], 'revert'); notes.push(`revert=${cm(rv)}`);
  const live = await makeVisit(h, sessionId, [J]);
  await stageReady(h, sessionId, live, [J], notes);
  d = await dRow(h, sessionId);
  notes.push(`row=${d.state}; cancelled visit=${(await visitRow(h, cancelledVisit)).state}`);
  return { sessionId, cancelledVisit, live, d, notes };
}
let winCache: Awaited<ReturnType<typeof windowCtx>> | undefined;

async function runWindowHandoff(h: Harness): Promise<Nf33Result> {
  const id = 'Q131q-15.5.1-std-window-authorizeHandoff-cancelled';
  try { winCache ??= await windowCtx(h); } catch (e) { return { id, outcome: 'failed', detail: `setup window: ${(e as Error).message}` }; }
  const w = winCache;
  const d = await dRow(h, w.sessionId);
  const before = await snap(h);
  const r = await post(h, `/v1/dismissals/${d.id}/handoff`, RCC, { expectedVersion: d.version, visitId: w.cancelledVisit });
  const changed = diff(before, await snap(h));
  const notes = `setup=[${w.notes.join('; ')}] expected=409/INVALID_TRANSITION (ahead of NOT_ASSOCIATED) got=${cm(r)} writes=${changed.join(',') || 'none'}`;
  if (r.statusCode === 409 && /INVALID_TRANSITION/.test(r.body) && changed.length === 0) return { id, outcome: 'passed', detail: notes };
  return { id, outcome: 'failed', detail: `${notes} body=${r.body.slice(0, 160)}` };
}

async function runWindowNotFound(h: Harness): Promise<Nf33Result> {
  const id = 'Q131q-15.5.3-std-window-authorizeHandoff-notfound';
  try { winCache ??= await windowCtx(h); } catch (e) { return { id, outcome: 'failed', detail: `setup window: ${(e as Error).message}` }; }
  const w = winCache;
  const d = await dRow(h, w.sessionId);
  const before = await snap(h);
  const r = await post(h, `/v1/dismissals/${d.id}/handoff`, RCC, { expectedVersion: d.version, visitId: randomUUID() });
  const changed = diff(before, await snap(h));
  const notes = `setup=[${w.notes.join('; ')}] expected=404 (not-found wins) got=${cm(r)} writes=${changed.join(',') || 'none'}`;
  if (r.statusCode === 404 && changed.length === 0) return { id, outcome: 'passed', detail: notes };
  return { id, outcome: 'failed', detail: `${notes} body=${r.body.slice(0, 160)}` };
}

// ---- NF-30 ----
type Nf30Route = 'mark-absent' | 'dismiss-other-method' | 'revert';
const mix = (s: string) => s.split('').map((c, i) => (i % 2 ? c.toUpperCase() : c)).join('');

async function runNf30(h: Harness, route: Nf30Route, casing: 'upper' | 'mixed'): Promise<Nf33Result> {
  const id = `Q131q-15.5.4-nf30-${route}-${casing}-pg`;
  const notes: string[] = [];
  try {
    const { sessionId, schoolDate } = await startOakStandardSession(h, `a8-nf30-${randomUUID().slice(0, 8)}`);
    const student = route === 'dismiss-other-method' ? OAK.alice : J;
    if (route === 'dismiss-other-method') {
      // dismiss-other-method needs a bus plan for the date (else 409 METHOD_MISMATCH); set it through the product plan-change workflow.
      const pc = await post(h, `/v1/pickup-plans/${student}/change-requests`, IDS.userOakGuardianAverySynth, { schoolDate, toMethod: 'bus' });
      must(pc, [200, 201], 'plan change request');
      const cr = pc.json().changeRequest ?? pc.json();
      if (cr.disposition === 'pending_school_review') must(await post(h, `/v1/pickup-plan-change-requests/${cr.changeRequestId}/decide`, ADM, { decision: 'approve', expectedVersion: cr.version ?? 1 }), [200], 'plan approve');
      const plan = await h.db.get<{ method: string }>(`SELECT method FROM pickup_plan WHERE school_id = ? AND student_id = ? AND plan_date = ?`, [OAK.school, student, schoolDate]);
      if (!plan || plan.method !== 'bus') throw new Error(`plan not bus after product workflow (got ${plan?.method ?? 'none'})`);
      notes.push('plan=bus (product change request)');
    }
    let d = await dRow(h, sessionId, student);
    if (route === 'revert') {
      const abs = await post(h, `/v1/dismissals/${d.id}/mark-absent`, TEACH, { expectedVersion: d.version });
      must(abs, [200], 'fixture mark-absent'); notes.push(`fixture mark-absent=${cm(abs)}`);
      // mark-absent bumps the dismissal version (version + 1); take expectedVersion from its response, not the pre-setup read.
      const v = abs.json()?.version;
      if (typeof v !== 'number') throw new Error(`fixture mark-absent response has no version: ${abs.body.slice(0, 160)}`);
      d = { ...d, version: v };
      notes.push(`revert expectedVersion from mark-absent response=${v}`);
    }
    const actor = route === 'revert' ? ADM : TEACH;
    const body = route === 'revert' ? { expectedVersion: d.version, reasonCode: 'recorded_in_error' }
      : route === 'dismiss-other-method' ? { expectedVersion: d.version, method: 'bus' } : { expectedVersion: d.version };
    const key = `a8-nf30-${randomUUID()}`;
    const cased = casing === 'upper' ? d.id.toUpperCase() : mix(d.id);
    const first = await post(h, `/v1/dismissals/${cased}/${route}`, actor, body, key);
    notes.push(`${casing}-case=${cm(first)}`);
    const recs = async () => h.db.all<{ target: string; response_status: number }>(`SELECT target, response_status FROM idempotency_record WHERE key = ?`, [key]);
    const auditN = async () => count(h, `SELECT COUNT(*)::text AS n FROM audit_event WHERE entity_id = ?`, [d.id]);
    const r1 = await recs();
    const targets = r1.map((x) => String(x.target));
    notes.push(`idem_targets=[${targets.join('|')}] audit_rows=${await auditN()}`);
    const lower = await post(h, `/v1/dismissals/${d.id}/${route}`, actor, body, key);
    const r2 = await recs();
    notes.push(`lower-case replay same key+body=${cm(lower)} idem_records=${r2.length} audit_rows=${await auditN()}`);
    const problems: string[] = [];
    if (first.statusCode !== 200) problems.push(`${casing}-case status ${cm(first)} (lower-case would be 200)`);
    if (targets.length !== 1 || targets[0] !== d.id) problems.push(`idempotency_record.target not canonical lower-case`);
    if (lower.statusCode !== first.statusCode || (lower.statusCode === 200 && JSON.stringify(lower.json()?.state) !== JSON.stringify(first.json()?.state))) problems.push(`lower-case repeat did not replay the stored result`);
    if (r2.length !== 1) problems.push(`idempotency records=${r2.length}, expected 1`);
    const a = await auditN();
    const expectedAudit = route === 'revert' ? 2 : 1;
    if (a !== expectedAudit) problems.push(`audit rows=${a}, expected ${expectedAudit}`);
    if (problems.length) return { id, outcome: 'failed', detail: `${problems.join('; ')}. ${notes.join('; ')}` };
    return { id, outcome: 'passed', detail: notes.join('; ') };
  } catch (e) {
    return { id, outcome: 'failed', detail: `${(e as Error).message} (${notes.join('; ')})` };
  }
}

export const A8_IDS = new Set<string>([
  ...(['authorizeHandoff', 'confirmPhysicalHandoff'] as StdOp[]).flatMap((op) => ['cancelled', 'exited', 'pickup_resolved'].map((s) => `Q131q-15.5.1-std-${op}-${s}`)),
  'Q131q-15.5.1-std-window-authorizeHandoff-cancelled',
  'Q131q-15.5.1-std-window-confirmPhysicalHandoff',
  'Q131q-15.5.1-std-window-exit',
  'Q131q-15.5.3-std-window-authorizeHandoff-notfound',
  ...(['mark-absent', 'dismiss-other-method', 'revert'] as Nf30Route[]).flatMap((r) => ['upper', 'mixed'].flatMap((c) => [`Q131q-15.5.4-nf30-${r}-${c}-pg`, `Q131q-15.5.4-nf30-${r}-${c}-pglite`])),
]);

const PGLITE_REASON = 'not executed in this sweep: PGlite pass not-run — the P2-131q harness is pg-only by design (harness.ts refuses CLOUD_DB_DRIVER=pglite, H-01 asserts the refusal) and has no explicit, separately labelled PGlite mode; no fallback was built';

export async function runA8Case(h: Harness, id: string): Promise<Nf33Result> {
  let m = /^Q131q-15\.5\.1-std-(authorizeHandoff|confirmPhysicalHandoff)-(cancelled|exited|pickup_resolved)$/.exec(id);
  if (m) return runStdCell(h, m[1] as StdOp, m[2] as 'cancelled' | 'exited' | 'pickup_resolved');
  if (id === 'Q131q-15.5.1-std-window-authorizeHandoff-cancelled') return runWindowHandoff(h);
  if (id === 'Q131q-15.5.3-std-window-authorizeHandoff-notfound') return runWindowNotFound(h);
  if (id === 'Q131q-15.5.1-std-window-confirmPhysicalHandoff') {
    return { id, outcome: 'not-run', reason: 'not reachable via product routes: confirm-physical-handoff decides on the visit stored on the dismissal (openapi.yaml:1497-1498); after cancel -> Q2 revert the row is unbound and a new live visit rebinds it, so the stored visit is never the cancelled one, and no commit exists on a cancelled visit' };
  }
  if (id === 'Q131q-15.5.1-std-window-exit') {
    return { id, outcome: 'not-run', reason: 'not reachable via product routes: after exit every bound dismissal is handed_over (or absent/dismissed_other_method only if never released); Q2 revert applies only to absent / dismissed_other_method, and a handed_over row cannot be staged to ready_for_pickup, so "exit, Q2 revert, stage to ready_for_pickup" cannot be built' };
  }
  m = /^Q131q-15\.5\.4-nf30-(mark-absent|dismiss-other-method|revert)-(upper|mixed)-(pg|pglite)$/.exec(id);
  if (m) {
    if (m[3] === 'pglite') return { id, outcome: 'not-run', reason: PGLITE_REASON };
    return runNf30(h, m[1] as Nf30Route, m[2] as 'upper' | 'mixed');
  }
  return { id, outcome: 'failed', detail: `unknown a8 id ${id}` };
}
