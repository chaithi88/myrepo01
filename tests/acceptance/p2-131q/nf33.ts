/**
 * P2-131q NF-33 / P2-131a6 implementations (QA-owned).
 * Oracles: contract file:line (design §15, handoff §13.2, OpenAPI), never implementation.
 * Product routes only — no raw SQL writes to force a terminal state.
 */
import { randomUUID } from 'node:crypto';
import { IDS, inject, type Harness } from './harness.ts';
import { startOakEnhancedSession, getDismissalRow, OAK } from './fixtures.ts';
export interface Nf33Result {
  id: string;
  outcome: 'passed' | 'failed' | 'skipped' | 'not-run';
  reason?: string;
  detail?: string;
}

const SCHOOL = IDS.schoolOak;
const RCC = IDS.userOakRcc;
const TEACH = IDS.userOakTeacher;
const ADM = IDS.userOakAdmin;
const VER = IDS.userOakVerifier;
const J = IDS.studentJordan;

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
] as const;

export type TerminalState = 'cancelled' | 'exited' | 'pickup_resolved';
export type AuthOp =
  | 'reserveVisitRelease'
  | 'commitReservation'
  | 'reserveDelegationRelease'
  | 'commitDelegationConsumption'
  | 'recordDriverVerification'
  | 'validateQrPresentation'
  | 'confirmGuardianArrival'
  | 'guardianTakeover'
  | 'authorizeHandoff'
  | 'confirmPhysicalHandoff';

const OPS: AuthOp[] = [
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
];
const STATES: TerminalState[] = ['cancelled', 'exited', 'pickup_resolved'];

export function nf33MatrixId(op: AuthOp, state: TerminalState): string {
  return `Q131q-13.2.1-${op}-${state}`;
}

export const NF33_MATRIX_IDS = new Set(OPS.flatMap((op) => STATES.map((s) => nf33MatrixId(op, s))));
export const NF33_OTHER_IDS = new Set([
  'Q131q-13.2.2-stale-link',
  'Q131q-13.2.3a-revert-party-cancelled',
  'Q131q-13.2.3b-revert-no-party',
  'Q131q-13.2.3c-revert-both-blockers',
  'Q131q-13.2.4-C2W-STALE-PARTY',
]);
export const NF33_RUN_IDS = new Set([...NF33_MATRIX_IDS, ...NF33_OTHER_IDS]);

function cm(r: { statusCode: number; body: string }): string {
  try {
    const j = JSON.parse(r.body) as { code?: string };
    return `${r.statusCode}/${j.code ?? 'ok'}`;
  } catch {
    return `${r.statusCode}/non-json`;
  }
}

type InjectResult = { statusCode: number; body: string; json: () => any; headers?: Record<string, unknown> };
async function post(
  h: Harness,
  url: string,
  actor: string,
  body?: unknown,
  idem?: string,
): Promise<InjectResult> {
  return inject(h.app, 'POST', url, {
    actorId: actor,
    schoolId: SCHOOL,
    idem: idem ?? randomUUID(),
    body,
  }) as unknown as InjectResult;
}

async function count(h: Harness, sql: string, params: unknown[] = []): Promise<number> {
  const row = await h.db.get<{ n: string | number }>(sql, params as never);
  return Number(row?.n ?? 0);
}

async function snapWrites(h: Harness): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  for (const t of WRITE_TABLES) {
    try {
      const rows = await h.db.all<Record<string, unknown>>(`SELECT * FROM ${t}`);
      out[t] = `${rows.length}:${JSON.stringify(rows)}`;
    } catch (e) {
      out[t] = `ERR:${(e as Error).message}`;
    }
  }
  return out;
}

function writeDiff(before: Record<string, string>, after: Record<string, string>): string[] {
  return WRITE_TABLES.filter((t) => before[t] !== after[t]);
}

async function visitRow(h: Harness, visitId: string): Promise<{ id: string; state: string; version: number }> {
  const row = await h.db.get<{ id: string; state: string; version: number }>(
    `SELECT id, state, version FROM vehicle_visit WHERE id = ?`,
    [visitId],
  );
  if (!row) throw new Error(`visit ${visitId} missing`);
  return { id: row.id, state: String(row.state), version: Number(row.version) };
}

async function dismissal(h: Harness, sessionId: string, studentId: string = J) {
  const row = await getDismissalRow(h, studentId, sessionId);
  if (!row) throw new Error(`dismissal missing for ${studentId} in ${sessionId}`);
  return {
    id: String(row.id),
    state: String(row.state),
    version: Number(row.version),
    visitId: row.visit_id ? String(row.visit_id) : null,
  };
}

async function makeVisit(h: Harness, sessionId: string, studentId: string, prefix: string) {
  const r = await post(h, '/v1/visits', RCC, {
    sessionId,
    laneId: 'lane-1',
    vehicleId: IDS.vehicleOak,
    studentIds: [studentId],
    queueImmediately: true,
  }, `${prefix}-visit`);
  if (r.statusCode !== 201) throw new Error(`visit create failed: ${cm(r)} ${r.body}`);
  return { visitId: r.json().visitId as string, version: Number(r.json().version) };
}

interface TerminalCtx {
  sessionId: string;
  schoolDate: string;
  visitId: string;
  visitVersion: number;
  dismissalId: string;
  dismissalVersion: number;
  state: TerminalState;
  reservationId?: string;
  releaseCommitId?: string;
  setupNotes: string[];
}

const cache: Partial<Record<TerminalState, TerminalCtx>> = {};

async function setupCancelled(h: Harness): Promise<TerminalCtx> {
  const notes: string[] = [];
  const { sessionId, schoolDate } = await startOakEnhancedSession(h, `nf33-can-${randomUUID().slice(0, 8)}`);
  const v = await makeVisit(h, sessionId, J, `nf33-can`);
  const d = await dismissal(h, sessionId, J);
  const abs = await post(h, `/v1/dismissals/${d.id}/mark-absent`, TEACH, { expectedVersion: d.version });
  notes.push(`mark-absent=${cm(abs)}`);
  if (abs.statusCode !== 200) throw new Error(`mark-absent failed: ${cm(abs)} ${abs.body}`);
  const vr = await visitRow(h, v.visitId);
  const cx = await post(h, `/v1/visits/${v.visitId}/cancel`, RCC, {
    expectedVersion: vr.version,
    reasonCode: 'all_students_non_car',
  });
  notes.push(`cancel=${cm(cx)}`);
  if (cx.statusCode !== 200) throw new Error(`cancel failed: ${cm(cx)} ${cx.body}`);
  const after = await visitRow(h, v.visitId);
  if (after.state !== 'cancelled') throw new Error(`visit state ${after.state}, expected cancelled`);
  const d2 = await dismissal(h, sessionId, J);
  return {
    sessionId,
    schoolDate,
    visitId: v.visitId,
    visitVersion: after.version,
    dismissalId: d2.id,
    dismissalVersion: d2.version,
    state: 'cancelled',
    setupNotes: notes,
  };
}

/** Enhanced product flow to pickup_resolved (and optionally exit). No raw SQL. */
async function setupPickupResolved(h: Harness, thenExit: boolean): Promise<TerminalCtx> {
  const notes: string[] = [];
  const prefix = `nf33-${thenExit ? 'ex' : 'pr'}-${randomUUID().slice(0, 8)}`;
  const { sessionId, schoolDate } = await startOakEnhancedSession(h, prefix);
  const v = await makeVisit(h, sessionId, J, prefix);
  const batchRes = await post(h, '/v1/batches', RCC, { sessionId, laneId: 'lane-1', visitIds: [v.visitId] }, `${prefix}-batch`);
  if (batchRes.statusCode !== 201) throw new Error(`batch create failed: ${cm(batchRes)} ${batchRes.body}`);
  const batchId = batchRes.json().batchId as string;
  const lock = await post(h, `/v1/batches/${batchId}/lock`, RCC, { expectedVersion: 1, physicalOrderConfirmed: true }, `${prefix}-lock`);
  if (lock.statusCode !== 200) throw new Error(`lock failed: ${cm(lock)} ${lock.body}`);
  const stage = await post(h, `/v1/batches/${batchId}/stage`, RCC, { expectedVersion: 2, studentIds: [J] }, `${prefix}-stage`);
  if (stage.statusCode !== 200) throw new Error(`stage failed: ${cm(stage)} ${stage.body}`);
  const dismissalId = stage.json().dismissals[0].dismissalId as string;
  const dVers = Number(stage.json().dismissals[0].version);
  const ack = await post(h, `/v1/dismissals/${dismissalId}/acknowledge-staging`, TEACH, { expectedVersion: dVers }, `${prefix}-ack`);
  if (ack.statusCode !== 200) throw new Error(`ack failed: ${cm(ack)} ${ack.body}`);
  const ready = await post(h, `/v1/dismissals/${dismissalId}/ready`, TEACH, { expectedVersion: dVers + 1 }, `${prefix}-ready`);
  if (ready.statusCode !== 200) throw new Error(`ready failed: ${cm(ready)} ${ready.body}`);
  const arrive = await post(
    h,
    `/v1/visits/${v.visitId}/guardian-arrival`,
    VER,
    { studentId: J, guardianUserId: OAK.guardian },
    `${prefix}-arr`,
  );
  notes.push(`arrival=${cm(arrive)}`);
  if (arrive.statusCode !== 200) throw new Error(`guardian-arrival failed: ${cm(arrive)} ${arrive.body}`);
  const reserve = await post(
    h,
    `/v1/visits/${v.visitId}/students/${J}/reserve-release`,
    RCC,
    { sessionId, edgeEpoch: 1 },
    `${prefix}-rsv`,
  );
  notes.push(`reserve=${cm(reserve)}`);
  if (reserve.statusCode !== 200) throw new Error(`reserve failed: ${cm(reserve)} ${reserve.body}`);
  const reservationId = String(reserve.json().reservationId);
  const commit = await post(h, `/v1/release-reservations/${reservationId}/commit-consumption`, RCC, {}, `${prefix}-cmt`);
  notes.push(`commit=${cm(commit)}`);
  if (commit.statusCode !== 200) throw new Error(`commit failed: ${cm(commit)} ${commit.body}`);
  const vr0 = await visitRow(h, v.visitId);
  let verify = await post(
    h,
    `/v1/visits/${v.visitId}/driver-verifications`,
    VER,
    { driverPersonId: IDS.driverJordan, approvedMethod: 'staff_visual_id_check', expectedVersion: vr0.version },
    `${prefix}-ver`,
  );
  notes.push(`verify=${cm(verify)}`);
  if (verify.statusCode !== 200 && verify.statusCode !== 201) {
    const verify2 = await post(
      h,
      `/v1/visits/${v.visitId}/driver-verifications`,
      VER,
      { driverPersonId: OAK.guardian, approvedMethod: 'visual_match', expectedVersion: (await visitRow(h, v.visitId)).version },
      `${prefix}-ver2`,
    );
    notes.push(`verify2=${cm(verify2)}`);
    if (verify2.statusCode !== 200 && verify2.statusCode !== 201) {
      throw new Error(`driver-verifications failed: ${cm(verify)} then ${cm(verify2)}`);
    }
    verify = verify2;
  }
  const verificationId = String(verify.json().verificationId ?? verify.json().id ?? '');
  const dNow = await dismissal(h, sessionId, J);
  const handoff = await post(
    h,
    `/v1/dismissals/${dismissalId}/handoff`,
    RCC,
    { expectedVersion: dNow.version, visitId: v.visitId, ...(verificationId ? { verificationId } : {}) },
    `${prefix}-ho`,
  );
  notes.push(`handoff=${cm(handoff)}`);
  if (handoff.statusCode !== 200) throw new Error(`handoff failed: ${cm(handoff)} ${handoff.body}`);
  const releaseCommitId = String(handoff.json().releaseCommitId);
  const dAfterHo = await dismissal(h, sessionId, J);
  const physical = await post(
    h,
    `/v1/dismissals/${dismissalId}/confirm-physical-handoff`,
    RCC,
    { expectedVersion: dAfterHo.version, releaseCommitId },
    `${prefix}-phys`,
  );
  notes.push(`physical=${cm(physical)}`);
  if (physical.statusCode !== 200) throw new Error(`confirm-physical-handoff failed: ${cm(physical)} ${physical.body}`);
  const batchVer = Number((await h.db.get<{ version: number }>(`SELECT version FROM batch WHERE id = ?`, [batchId]))?.version);
  const auth = await post(
    h,
    `/v1/batches/${batchId}/authorize-exit`,
    RCC,
    { expectedVersion: batchVer, staffMovementConfirmation: true },
    `${prefix}-auth`,
  );
  notes.push(`authorize-exit=${cm(auth)}`);
  if (auth.statusCode !== 200) throw new Error(`authorize-exit failed: ${cm(auth)} ${auth.body}`);
  let vis = await visitRow(h, v.visitId);
  if (vis.state !== 'pickup_resolved') throw new Error(`expected pickup_resolved, got ${vis.state}`);
  if (thenExit) {
    const ex = await post(
      h,
      `/v1/visits/${v.visitId}/exit`,
      RCC,
      { expectedVersion: vis.version, physicalExitConfirmed: true },
      `${prefix}-exit`,
    );
    notes.push(`exit=${cm(ex)}`);
    if (ex.statusCode !== 200) throw new Error(`exit failed: ${cm(ex)} ${ex.body}`);
    vis = await visitRow(h, v.visitId);
    if (vis.state !== 'exited') throw new Error(`expected exited, got ${vis.state}`);
  }
  const dFinal = await dismissal(h, sessionId, J);
  return {
    sessionId,
    schoolDate,
    visitId: v.visitId,
    visitVersion: vis.version,
    dismissalId,
    dismissalVersion: dFinal.version,
    state: thenExit ? 'exited' : 'pickup_resolved',
    reservationId,
    releaseCommitId,
    setupNotes: notes,
  };
}

async function ctxFor(h: Harness, state: TerminalState): Promise<TerminalCtx> {
  if (!cache[state]) {
    if (state === 'cancelled') cache[state] = await setupCancelled(h);
    else if (state === 'pickup_resolved') cache[state] = await setupPickupResolved(h, false);
    else cache[state] = await setupPickupResolved(h, true);
  }
  return cache[state]!;
}

/** Routes that need a reservation/commit that cannot exist on a cancelled visit reached via product routes. */
function unreachableReason(op: AuthOp, state: TerminalState): string | undefined {
  if (op === 'reserveDelegationRelease' || op === 'commitDelegationConsumption') {
    return 'not reachable via product routes: seed delegationJordanActive is bound to the seed school date (DELEGATION_DATE_MISMATCH on a derived date); this wave does not mint a date-aligned delegation. A valid probe needs a product-created delegation on the session date.';
  }
  if (state !== 'cancelled') return undefined;
  if (op === 'commitReservation') {
    return 'not reachable via product routes: a live reservation blocks cancel (release_reservation_live); no product expire path is used here';
  }
  // History (kept): before a10 confirmPhysicalHandoff-cancelled was not-run — 'not reachable via product routes:
  // confirm-physical-handoff needs a releaseCommitId, and a live commit blocks cancel (release_committed); cancel is
  // not a source from pickup_resolved'. Superseded by a10 §17 (handoff TASK-P2-131a-architect.md §17.2 :590,
  // §17.5 :617, :619): mark-absent, cancel all_students_non_car, confirm-physical with any releaseCommitId ->
  // 409 INVALID_TRANSITION, zero writes. Runnable since a10; expected to fail until Backend c5 lands (§17.3).
  return undefined;
}

async function fire(h: Harness, op: AuthOp, ctx: TerminalCtx) {
  const idem = randomUUID();
  switch (op) {
    case 'reserveVisitRelease':
      return post(h, `/v1/visits/${ctx.visitId}/students/${J}/reserve-release`, RCC, { sessionId: ctx.sessionId, edgeEpoch: 1 }, idem);
    case 'commitReservation':
      return post(h, `/v1/release-reservations/${ctx.reservationId}/commit-consumption`, RCC, {}, idem);
    case 'reserveDelegationRelease':
      return post(
        h,
        `/v1/delegations/${IDS.delegationJordanActive}/reserve-release`,
        RCC,
        { sessionId: ctx.sessionId, studentId: J, visitId: ctx.visitId },
        idem,
      );
    case 'commitDelegationConsumption':
      return post(h, `/v1/delegations/${IDS.delegationJordanActive}/commit-consumption`, RCC, {}, idem);
    case 'recordDriverVerification':
      return post(
        h,
        `/v1/visits/${ctx.visitId}/driver-verifications`,
        VER,
        { driverPersonId: OAK.guardian, approvedMethod: 'staff_visual_id_check', expectedVersion: ctx.visitVersion },
        idem,
      );
    case 'validateQrPresentation':
      // Check order: visit is loaded from visitId before token/student checks.
      // A synthetic token is enough to prove 409 INVALID_TRANSITION (not 200 WRONG_SCOPE).
      return post(h, `/v1/qr-presentations/validate`, VER, { opaqueToken: `nf33-synth-${randomUUID()}`, visitId: ctx.visitId }, idem);
    case 'confirmGuardianArrival':
      return post(h, `/v1/visits/${ctx.visitId}/guardian-arrival`, VER, { studentId: J, guardianUserId: OAK.guardian }, idem);
    case 'guardianTakeover':
      return post(h, `/v1/visits/${ctx.visitId}/guardian-takeover`, RCC, { studentId: J, guardianUserId: OAK.guardian }, idem);
    case 'authorizeHandoff':
      return post(h, `/v1/dismissals/${ctx.dismissalId}/handoff`, RCC, { expectedVersion: ctx.dismissalVersion, visitId: ctx.visitId }, idem);
    case 'confirmPhysicalHandoff':
      return post(
        h,
        `/v1/dismissals/${ctx.dismissalId}/confirm-physical-handoff`,
        RCC,
        // cancelled bound row has no commit: "any releaseCommitId" (a10 §17.5 :618-619) -> a fresh synthetic uuid.
        { expectedVersion: ctx.dismissalVersion, releaseCommitId: ctx.releaseCommitId ?? (ctx.state === 'cancelled' ? randomUUID() : undefined) },
        idem,
      );
  }
}

async function runMatrixCell(h: Harness, op: AuthOp, state: TerminalState): Promise<Nf33Result> {
  const id = nf33MatrixId(op, state);
  const why = unreachableReason(op, state);
  if (why) return { id, outcome: 'not-run', reason: why };
  let ctx: TerminalCtx;
  try {
    ctx = await ctxFor(h, state);
  } catch (e) {
    return { id, outcome: 'failed', detail: `setup ${state}: ${(e as Error).message}` };
  }
  if (op === 'commitReservation' && !ctx.reservationId) {
    return { id, outcome: 'not-run', reason: 'not reachable via product routes: no reservationId on this terminal fixture' };
  }
  if (op === 'confirmPhysicalHandoff' && !ctx.releaseCommitId && !(state === 'cancelled' && ctx.dismissalId)) {
    return { id, outcome: 'not-run', reason: 'not reachable via product routes: no releaseCommitId on this terminal fixture' };
  }
  const before = await snapWrites(h);
  const r = await fire(h, op, ctx);
  const after = await snapWrites(h);
  const changed = writeDiff(before, after);
  const body = String(r.body);
  const is409IT = r.statusCode === 409 && /INVALID_TRANSITION/.test(body);
  const is200WrongScope = r.statusCode === 200 && /WRONG_SCOPE/.test(body);
  const notes = `setup=[${ctx.setupNotes.join('; ')}] got=${cm(r)} writes=${changed.join(',') || 'none'}${op === 'confirmPhysicalHandoff' && state === 'cancelled' ? ' message=' + (() => { try { return String(r.json().message); } catch { return '?'; } })() : ''}`;
  if (op === 'confirmPhysicalHandoff' && state === 'cancelled' && is409IT && !/Visit is cancelled/.test(body)) {
    return { id, outcome: 'failed', detail: `409 INVALID_TRANSITION but message is not "Visit is cancelled" (a10 §17.2 :590). ${notes}` };
  }
  if (op === 'validateQrPresentation' && is200WrongScope) {
    return { id, outcome: 'failed', detail: `QR validate returned 200 WRONG_SCOPE; contract requires 409 INVALID_TRANSITION. ${notes}` };
  }
  if (!is409IT) {
    return { id, outcome: 'failed', detail: `expected 409 INVALID_TRANSITION, got ${cm(r)} ${body.slice(0, 240)}. ${notes}` };
  }
  if (changed.length) {
    return { id, outcome: 'failed', detail: `409 INVALID_TRANSITION but writes in ${changed.join(', ')}. ${notes}` };
  }
  return { id, outcome: 'passed', detail: notes };
}

async function runStaleLink(h: Harness): Promise<Nf33Result> {
  const id = 'Q131q-13.2.2-stale-link';
  const notes: string[] = [];
  try {
    const { sessionId } = await startOakEnhancedSession(h, `nf33-stale-${randomUUID().slice(0, 8)}`);
    const v = await makeVisit(h, sessionId, J, 'nf33-stale');
    const d0 = await dismissal(h, sessionId, J);
    const arr = await post(h, `/v1/visits/${v.visitId}/guardian-arrival`, VER, { studentId: J, guardianUserId: OAK.guardian });
    notes.push(`arrival=${cm(arr)}`);
    const abs = await post(h, `/v1/dismissals/${d0.id}/mark-absent`, TEACH, { expectedVersion: await dver(h, d0.id) });
    notes.push(`mark-absent=${cm(abs)}`);
    if (abs.statusCode !== 200) throw new Error(`mark-absent ${cm(abs)} ${abs.body}`);
    const cx = await post(h, `/v1/visits/${v.visitId}/cancel`, RCC, {
      expectedVersion: (await visitRow(h, v.visitId)).version,
      reasonCode: 'all_students_non_car',
    });
    notes.push(`cancel=${cm(cx)}`);
    if (cx.statusCode !== 200) throw new Error(`cancel ${cm(cx)} ${cx.body}`);
    const rv = await post(h, `/v1/dismissals/${d0.id}/revert`, ADM, {
      expectedVersion: await dver(h, d0.id),
      reasonCode: 'recorded_in_error',
    });
    notes.push(`revert=${cm(rv)}`);
    // After revert (200) or refused revert, a stale visit_student / visit_party must not authorize a write.
    const vs = await count(h, `SELECT COUNT(*)::text AS n FROM visit_student WHERE visit_id = ?`, [v.visitId]);
    notes.push(`stale_visit_student_rows=${vs}`);
    const before = await snapWrites(h);
    const rs = await post(h, `/v1/visits/${v.visitId}/students/${J}/reserve-release`, RCC, { sessionId, edgeEpoch: 1 });
    notes.push(`reserve=${cm(rs)}`);
    const changed = writeDiff(before, await snapWrites(h));
    if (rs.statusCode === 409 && /INVALID_TRANSITION/.test(String(rs.body)) && changed.length === 0) {
      return { id, outcome: 'passed', detail: notes.join('; ') };
    }
    if (rv.statusCode === 409 && /visit_party_on_cancelled_visit/.test(String(rv.body)) && changed.length === 0 && rs.statusCode >= 400 && rs.statusCode < 500) {
      return { id, outcome: 'passed', detail: `revert already blocked party; reserve refused. ${notes.join('; ')}` };
    }
    return {
      id,
      outcome: 'failed',
      detail: `stale link authorized or unexpected result; writes=${changed.join(',') || 'none'}. ${notes.join('; ')} ${String(rs.body).slice(0, 200)}`,
    };
  } catch (e) {
    return { id, outcome: 'failed', detail: `${(e as Error).message} (${notes.join('; ')})` };
  }
}

async function dver(h: Harness, id: string): Promise<number> {
  const row = await h.db.get<{ version: number }>(`SELECT version FROM student_dismissal WHERE id = ?`, [id]);
  return Number(row?.version ?? 0);
}

async function runRevertParty(h: Harness): Promise<Nf33Result> {
  const id = 'Q131q-13.2.3a-revert-party-cancelled';
  const notes: string[] = [];
  try {
    const { sessionId } = await startOakEnhancedSession(h, `nf33-3a-${randomUUID().slice(0, 8)}`);
    const v = await makeVisit(h, sessionId, J, 'nf33-3a');
    const d0 = await dismissal(h, sessionId, J);
    const arr = await post(h, `/v1/visits/${v.visitId}/guardian-arrival`, VER, { studentId: J, guardianUserId: OAK.guardian });
    notes.push(`arrival=${cm(arr)}`);
    if (arr.statusCode !== 200) throw new Error(`arrival ${cm(arr)} ${arr.body}`);
    const abs = await post(h, `/v1/dismissals/${d0.id}/mark-absent`, TEACH, { expectedVersion: await dver(h, d0.id) });
    notes.push(`mark-absent=${cm(abs)}`);
    if (abs.statusCode !== 200) throw new Error(`mark-absent ${cm(abs)} ${abs.body}`);
    const cx = await post(h, `/v1/visits/${v.visitId}/cancel`, RCC, {
      expectedVersion: (await visitRow(h, v.visitId)).version,
      reasonCode: 'all_students_non_car',
    });
    notes.push(`cancel=${cm(cx)}`);
    if (cx.statusCode !== 200) throw new Error(`cancel ${cm(cx)} ${cx.body}`);
    const before = await snapWrites(h);
    const rv = await post(h, `/v1/dismissals/${d0.id}/revert`, ADM, {
      expectedVersion: await dver(h, d0.id),
      reasonCode: 'recorded_in_error',
    });
    notes.push(`revert=${cm(rv)}`);
    const changed = writeDiff(before, await snapWrites(h));
    const body = String(rv.body);
    if (rv.statusCode === 409 && /INVALID_STATE/.test(body) && /visit_party_on_cancelled_visit/.test(body) && changed.length === 0) {
      return { id, outcome: 'passed', detail: notes.join('; ') };
    }
    return {
      id,
      outcome: 'failed',
      detail: `expected 409 INVALID_STATE / visit_party_on_cancelled_visit and no writes; got ${cm(rv)} writes=${changed.join(',') || 'none'} ${body.slice(0, 240)}. ${notes.join('; ')}`,
    };
  } catch (e) {
    return { id, outcome: 'failed', detail: `${(e as Error).message} (${notes.join('; ')})` };
  }
}

async function runRevertNoParty(h: Harness): Promise<Nf33Result> {
  const id = 'Q131q-13.2.3b-revert-no-party';
  const notes: string[] = [];
  try {
    const { sessionId } = await startOakEnhancedSession(h, `nf33-3b-${randomUUID().slice(0, 8)}`);
    const v = await makeVisit(h, sessionId, J, 'nf33-3b');
    const d0 = await dismissal(h, sessionId, J);
    const parties = await count(h, `SELECT COUNT(*)::text AS n FROM visit_party WHERE visit_id = ?`, [v.visitId]);
    notes.push(`pre_parties=${parties}`);
    const abs = await post(h, `/v1/dismissals/${d0.id}/mark-absent`, TEACH, { expectedVersion: d0.version });
    notes.push(`mark-absent=${cm(abs)}`);
    if (abs.statusCode !== 200) throw new Error(`mark-absent ${cm(abs)} ${abs.body}`);
    const cx = await post(h, `/v1/visits/${v.visitId}/cancel`, RCC, {
      expectedVersion: (await visitRow(h, v.visitId)).version,
      reasonCode: 'all_students_non_car',
    });
    notes.push(`cancel=${cm(cx)}`);
    if (cx.statusCode !== 200) throw new Error(`cancel ${cm(cx)} ${cx.body}`);
    const rv = await post(h, `/v1/dismissals/${d0.id}/revert`, ADM, {
      expectedVersion: await dver(h, d0.id),
      reasonCode: 'recorded_in_error',
    });
    notes.push(`revert=${cm(rv)}`);
    const row = await dismissal(h, sessionId, J);
    notes.push(`after_state=${row.state} visit_id=${row.visitId}`);
    if (rv.statusCode === 200 && row.state === 'expected' && row.visitId === null) {
      return { id, outcome: 'passed', detail: notes.join('; ') };
    }
    return { id, outcome: 'failed', detail: `expected revert 200 and visit_id cleared; got ${cm(rv)} ${JSON.stringify(row)}. ${notes.join('; ')}` };
  } catch (e) {
    return { id, outcome: 'failed', detail: `${(e as Error).message} (${notes.join('; ')})` };
  }
}

async function runRevertBoth(h: Harness): Promise<Nf33Result> {
  const id = 'Q131q-13.2.3c-revert-both-blockers';
  return {
    id,
    outcome: 'not-run',
    reason:
      'not reachable via product routes in this wave: a qr_validate visit_party on a cancelled visit requires minting a live presentation and a successful validate before cancel; no seed presentation is aligned to a derived school date without a claim-mint fixture (Q-A3 notes the seed claim is date-bound). Catalogued; Phase 2 can add a date-aligned mint.',
  };
}

async function runC2W(h: Harness): Promise<Nf33Result> {
  const id = 'Q131q-13.2.4-C2W-STALE-PARTY';
  const steps: string[] = [];
  try {
    const { sessionId } = await startOakEnhancedSession(h, `nf33-c2w-${randomUUID().slice(0, 8)}`);
    const v = await makeVisit(h, sessionId, J, 'nf33-c2w');
    const d0 = await dismissal(h, sessionId, J);
    const arr = await post(h, `/v1/visits/${v.visitId}/guardian-arrival`, VER, { studentId: J, guardianUserId: OAK.guardian });
    steps.push(`arrival=${cm(arr)}`);
    const abs = await post(h, `/v1/dismissals/${d0.id}/mark-absent`, TEACH, { expectedVersion: await dver(h, d0.id) });
    steps.push(`mark-absent-after-arrival=${cm(abs)}`);
    if (abs.statusCode !== 200) {
      return { id, outcome: 'failed', detail: `chain stopped at mark-absent: ${steps.join(' ; ')} ${abs.body}` };
    }
    const cx = await post(h, `/v1/visits/${v.visitId}/cancel`, RCC, {
      expectedVersion: (await visitRow(h, v.visitId)).version,
      reasonCode: 'all_students_non_car',
    });
    steps.push(`cancel-non-car=${cm(cx)}`);
    if (cx.statusCode !== 200) return { id, outcome: 'failed', detail: `cancel failed: ${steps.join(' ; ')} ${cx.body}` };
    const rv = await post(h, `/v1/dismissals/${d0.id}/revert`, ADM, {
      expectedVersion: await dver(h, d0.id),
      reasonCode: 'recorded_in_error',
    });
    steps.push(`revert=${cm(rv)}`);
    const vis = String((await visitRow(h, v.visitId)).state);
    steps.push(`visit.state=${vis}`);
    // Contract: PASS if revert is 409 visit_party_on_cancelled_visit, OR revert 200 and reserve is 409 INVALID_TRANSITION with zero writes.
    if (rv.statusCode === 409 && /visit_party_on_cancelled_visit/.test(String(rv.body))) {
      return { id, outcome: 'passed', detail: `PASS via refused revert (blocker). ${steps.join(' ; ')}` };
    }
    if (rv.statusCode === 200) {
      const before = await snapWrites(h);
      const rs = await post(h, `/v1/visits/${v.visitId}/students/${J}/reserve-release`, RCC, { sessionId, edgeEpoch: 1 });
      steps.push(`reserve-on-CANCELLED-visit=${cm(rs)}`);
      const changed = writeDiff(before, await snapWrites(h));
      if (rs.statusCode === 409 && /INVALID_TRANSITION/.test(String(rs.body)) && changed.length === 0) {
        return { id, outcome: 'passed', detail: `PASS via refused reserve after revert 200. ${steps.join(' ; ')}` };
      }
      return {
        id,
        outcome: 'failed',
        detail: `C2W-STALE-PARTY did not PASS: revert 200 but reserve ${cm(rs)} writes=${changed.join(',') || 'none'}. ${steps.join(' ; ')} ${String(rs.body).slice(0, 240)}`,
      };
    }
    return { id, outcome: 'failed', detail: `unexpected revert ${cm(rv)}. ${steps.join(' ; ')} ${String(rv.body).slice(0, 240)}` };
  } catch (e) {
    return { id, outcome: 'failed', detail: `${(e as Error).message} (${steps.join(' ; ')})` };
  }
}


// ---- c3: delegation cells via a product-created, date-aligned delegation (seeded Enhanced session on today's CT date) ----
const SEED_ENH_SESSION = 'bbbb2222-2222-4222-8222-222222222201';
const ALICE = IDS.studentAlice;
const SYNTH_GUARD = IDS.userOakGuardianAverySynth;
const JORDAN = OAK.jordan;
function ctToday(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago' }).format(new Date());
}
async function pubPost(h: Harness, url: string): Promise<InjectResult> {
  return (await h.app.inject({ method: 'POST', url, headers: { 'content-type': 'application/json' }, payload: {} })) as unknown as InjectResult;
}
async function seedEnhancedToday(h: Harness): Promise<{ sessionId: string; date: string } | null> {
  const row = await h.db.get<{ d: unknown; status: string }>(`SELECT school_date AS d, status FROM dismissal_session WHERE id = ?`, [SEED_ENH_SESSION]);
  if (!row || row.status !== 'active') return null;
  const d = row.d instanceof Date ? row.d.toISOString().slice(0, 10) : String(row.d).slice(0, 10);
  return d === ctToday() ? { sessionId: SEED_ENH_SESSION, date: d } : null;
}
async function delegatePresentation(h: Harness, student: string, date: string, guardian: string = SYNTH_GUARD) {
  const cr = await post(h, '/v1/delegations', guardian, {
    studentId: student, schoolDate: date, windowStart: `${date}T00:00:00-06:00`, windowEnd: `${date}T23:59:00-06:00`,
    delegateName: 'QA c3 Synthetic Delegate', delegateContact: 'qa-c3@example.invalid', consentAcknowledged: true,
  });
  if (cr.statusCode !== 201) throw new Error(`fixture delegation create: ${cm(cr)} ${cr.body.slice(0, 200)}`);
  const tok = cr.json().claimToken as string;
  const ap = await pubPost(h, `/v1/claims/${encodeURIComponent(tok)}/approve-access`);
  if (ap.statusCode !== 200) throw new Error(`fixture approve-access: ${cm(ap)}`);
  const m = await pubPost(h, `/v1/claims/${encodeURIComponent(tok)}/presentations`);
  const opaque = m.json()?.presentation?.opaqueToken as string | undefined;
  if (m.statusCode !== 200 || !opaque) throw new Error(`fixture presentation mint: ${m.statusCode} outcome=${m.json()?.outcome}`);
  return { delegationId: cr.json().delegationId as string, opaqueToken: opaque };
}
const TODAY_LIMIT = `not reachable via product routes on this run: a date-aligned delegation/presentation needs the seeded Enhanced session (${SEED_ENH_SESSION}) active on today's CT date (${ctToday()}); a new Enhanced session for today is 409 SESSION_DATE_ACTIVE and presentation mint is refused outside the delegation window`;

interface DelegCtx extends TerminalCtx { delegationId: string; student: string }
const delegCache: Partial<Record<TerminalState, DelegCtx>> = {};

async function delegCtx(h: Harness, state: TerminalState): Promise<DelegCtx> {
  if (delegCache[state]) return delegCache[state]!;
  const today = await seedEnhancedToday(h);
  if (!today) throw new NotReachable(TODAY_LIMIT);
  const notes: string[] = [`seed-enhanced-session date=${today.date}`];
  const sessionId = today.sessionId;
  const student = ALICE;
  const guardian = SYNTH_GUARD;
  const pre = await dismissal(h, sessionId, student);
  if (pre.state === 'absent' || pre.state === 'dismissed_other_method') {
    // left by an earlier case (10.5.8b) on the shared seeded session; revert through the product route
    const rv = await post(h, `/v1/dismissals/${pre.id}/revert`, ADM, { expectedVersion: pre.version, reasonCode: 'recorded_in_error' });
    notes.push(`revert-prior-${pre.state}=${cm(rv)}`);
    if (rv.statusCode !== 200) throw new Error(`fixture revert of prior ${pre.state}: ${cm(rv)} ${rv.body.slice(0, 200)}`);
  }
  const dp = await delegatePresentation(h, student, today.date, guardian);
  notes.push('delegation+approve+mint=ok');
  const dOf = async () => dismissal(h, sessionId, student);
  let reservationId: string | undefined;
  if (state === 'exited') {
    // Alice cannot get a second car visit after handoff (DISMISSAL_EXISTS), so reuse the pickup_resolved fixture and exit it.
    const pr = await delegCtx(h, 'pickup_resolved');
    const ex = await post(h, `/v1/visits/${pr.visitId}/exit`, RCC, { expectedVersion: (await visitRow(h, pr.visitId)).version, physicalExitConfirmed: true });
    notes.push(...pr.setupNotes, `exit=${cm(ex)}`);
    if (ex.statusCode !== 200) throw new Error(`exit failed: ${cm(ex)} ${ex.body.slice(0, 200)}`);
    const vis = await visitRow(h, pr.visitId);
    if (vis.state !== 'exited') throw new Error(`visit state ${vis.state}, expected exited`);
    const dF = await dismissal(h, sessionId, student);
    const ctx: DelegCtx = { ...pr, visitVersion: vis.version, dismissalVersion: dF.version, state, setupNotes: notes };
    delegCache[state] = ctx;
    return ctx;
  }
  const v = await makeVisit(h, sessionId, student, `nf33-deleg-${state}-${randomUUID().slice(0, 6)}`);
  if (state === 'cancelled') {
    let d = await dOf();
    const abs = await post(h, `/v1/dismissals/${d.id}/mark-absent`, TEACH, { expectedVersion: d.version });
    notes.push(`mark-absent=${cm(abs)}`);
    if (abs.statusCode !== 200) throw new Error(`mark-absent failed: ${cm(abs)} ${abs.body}`);
    const cx = await post(h, `/v1/visits/${v.visitId}/cancel`, RCC, { expectedVersion: (await visitRow(h, v.visitId)).version, reasonCode: 'all_students_non_car' });
    notes.push(`cancel=${cm(cx)}`);
    if (cx.statusCode !== 200) throw new Error(`cancel failed: ${cm(cx)} ${cx.body}`);
  } else {
    const b = await post(h, '/v1/batches', RCC, { sessionId, laneId: 'lane-1', visitIds: [v.visitId] });
    if (b.statusCode !== 201) throw new Error(`batch create failed: ${cm(b)} ${b.body.slice(0, 200)}`);
    const batchId = b.json().batchId as string;
    const bver = async () => Number((await h.db.get<{ version: number }>(`SELECT version FROM batch WHERE id = ?`, [batchId]))!.version);
    const lock = await post(h, `/v1/batches/${batchId}/lock`, RCC, { expectedVersion: await bver(), physicalOrderConfirmed: true });
    if (lock.statusCode !== 200) throw new Error(`lock failed: ${cm(lock)} ${lock.body}`);
    const stage = await post(h, `/v1/batches/${batchId}/stage`, RCC, { expectedVersion: await bver(), studentIds: [student] });
    if (stage.statusCode !== 200) throw new Error(`stage failed: ${cm(stage)} ${stage.body}`);
    let d = await dOf();
    {
      const ack = await post(h, `/v1/dismissals/${d.id}/acknowledge-staging`, TEACH, { expectedVersion: d.version });
      if (ack.statusCode !== 200) throw new Error(`ack failed: ${cm(ack)} ${ack.body}`);
      d = await dOf();
      const ready = await post(h, `/v1/dismissals/${d.id}/ready`, TEACH, { expectedVersion: d.version });
      if (ready.statusCode !== 200) throw new Error(`ready failed: ${cm(ready)} ${ready.body}`);
    }
    const qv = await post(h, '/v1/qr-presentations/validate', VER, { opaqueToken: dp.opaqueToken, visitId: v.visitId });
    notes.push(`qr-validate(delegate arrival)=${cm(qv)}`);
    if (qv.statusCode !== 200 || qv.json().valid !== true) throw new Error(`delegate arrival failed: ${cm(qv)} ${qv.body.slice(0, 200)}`);
    const rs = await post(h, `/v1/delegations/${dp.delegationId}/reserve-release`, RCC, { sessionId, studentId: student, visitId: v.visitId, edgeEpoch: 1, authorizationRevision: 1 });
    notes.push(`deleg-reserve=${cm(rs)}`);
    if (rs.statusCode !== 200) throw new Error(`deleg reserve failed: ${cm(rs)} ${rs.body.slice(0, 200)}`);
    reservationId = String(rs.json().reservationId);
    const c = await post(h, `/v1/delegations/${dp.delegationId}/commit-consumption`, RCC, { reservationId });
    notes.push(`deleg-commit=${cm(c)}`);
    if (c.statusCode !== 200) throw new Error(`deleg commit failed: ${cm(c)} ${c.body.slice(0, 200)}`);
    const ver = await post(h, `/v1/visits/${v.visitId}/driver-verifications`, VER, { driverPersonId: dp.delegationId, approvedMethod: 'staff_visual_id_check', expectedVersion: (await visitRow(h, v.visitId)).version, authorizationRevision: 1 });
    notes.push(`verify=${cm(ver)}`);
    if (ver.statusCode !== 200 && ver.statusCode !== 201) throw new Error(`verify failed: ${cm(ver)} ${ver.body.slice(0, 200)}`);
    d = await dOf();
    const ho = await post(h, `/v1/dismissals/${d.id}/handoff`, RCC, { expectedVersion: d.version, visitId: v.visitId, delegationId: dp.delegationId, verificationId: ver.json().verificationId ?? ver.json().id });
    notes.push(`handoff=${cm(ho)}`);
    if (ho.statusCode !== 200) throw new Error(`handoff failed: ${cm(ho)} ${ho.body.slice(0, 200)}`);
    d = await dOf();
    const commitId = String(c.json().releaseCommitId);
    const ph = await post(h, `/v1/dismissals/${d.id}/confirm-physical-handoff`, RCC, { expectedVersion: d.version, releaseCommitId: commitId });
    notes.push(`physical=${cm(ph)}`);
    if (ph.statusCode !== 200) throw new Error(`confirm-physical failed: ${cm(ph)} ${ph.body.slice(0, 200)}`);
    const ax = await post(h, `/v1/batches/${batchId}/authorize-exit`, RCC, { expectedVersion: await bver(), staffMovementConfirmation: true });
    notes.push(`authorize-exit=${cm(ax)}`);
    if (ax.statusCode !== 200) throw new Error(`authorize-exit failed: ${cm(ax)} ${ax.body.slice(0, 200)}`);
    if ((state as string) === 'exited') {
      const ex = await post(h, `/v1/visits/${v.visitId}/exit`, RCC, { expectedVersion: (await visitRow(h, v.visitId)).version, physicalExitConfirmed: true });
      notes.push(`exit=${cm(ex)}`);
      if (ex.statusCode !== 200) throw new Error(`exit failed: ${cm(ex)} ${ex.body.slice(0, 200)}`);
    }
  }
  const vis = await visitRow(h, v.visitId);
  if (vis.state !== state) throw new Error(`visit state ${vis.state}, expected ${state}`);
  const dF = await dOf();
  const ctx: DelegCtx = { sessionId, schoolDate: today.date, visitId: v.visitId, visitVersion: vis.version, dismissalId: dF.id, dismissalVersion: dF.version, state, reservationId, setupNotes: notes, delegationId: dp.delegationId, student };
  delegCache[state] = ctx;
  return ctx;
}
class NotReachable extends Error {}

async function runDelegationCell(h: Harness, op: AuthOp, state: TerminalState): Promise<Nf33Result> {
  const id = nf33MatrixId(op, state);
  if (op === 'commitDelegationConsumption' && state === 'cancelled') {
    return { id, outcome: 'not-run', reason: 'not reachable via product routes: commit-consumption is addressed by body reservationId (missing -> 422 VALIDATION, unknown -> 404 RESERVATION_UNKNOWN, probed); a live reservation blocks cancel (release_reservation_live) and no product expiry route exists, so no reservation of a cancelled visit can be named' };
  }
  let ctx: DelegCtx;
  try {
    ctx = await delegCtx(h, state);
  } catch (e) {
    if (e instanceof NotReachable) return { id, outcome: 'not-run', reason: (e as Error).message };
    return { id, outcome: 'failed', detail: `setup ${state}: ${(e as Error).message}` };
  }
  // A cancelled fixture leaves Alice `absent`; revert it through the product route so the next date-aligned mint is not STUDENT_UNAVAILABLE.
  const restore = async () => {
    if (state !== 'cancelled') return;
    const d = await dismissal(h, ctx.sessionId, ALICE);
    if (d.state === 'absent') await post(h, `/v1/dismissals/${d.id}/revert`, ADM, { expectedVersion: d.version, reasonCode: 'recorded_in_error' });
  };
  const before = await snapWrites(h);
  const r = op === 'reserveDelegationRelease'
    ? await post(h, `/v1/delegations/${ctx.delegationId}/reserve-release`, RCC, { sessionId: ctx.sessionId, studentId: ctx.student, visitId: ctx.visitId, edgeEpoch: 1, authorizationRevision: 1 })
    : await post(h, `/v1/delegations/${ctx.delegationId}/commit-consumption`, RCC, { reservationId: ctx.reservationId });
  const changed = writeDiff(before, await snapWrites(h));
  const notes = `setup=[${ctx.setupNotes.join('; ')}] got=${cm(r)} writes=${changed.join(',') || 'none'}`;
  if (!(r.statusCode === 409 && /INVALID_TRANSITION/.test(String(r.body)))) {
    await restore();
    return { id, outcome: 'failed', detail: `expected 409 INVALID_TRANSITION, got ${cm(r)} ${String(r.body).slice(0, 240)}. ${notes}` };
  }
  if (changed.length) { await restore(); return { id, outcome: 'failed', detail: `409 INVALID_TRANSITION but writes in ${changed.join(', ')}. ${notes}` }; }
  await restore();
  return { id, outcome: 'passed', detail: notes };
}

async function runRevertBothImpl(h: Harness): Promise<Nf33Result> {
  const id = 'Q131q-13.2.3c-revert-both-blockers';
  const notes: string[] = [];
  try {
    const today = await seedEnhancedToday(h);
    if (!today) return { id, outcome: 'not-run', reason: TODAY_LIMIT };
    const student = OAK.riley;
    const dp = await delegatePresentation(h, student, today.date, OAK.guardian);
    const v = await makeVisit(h, today.sessionId, student, 'nf33-3c');
    const qv = await post(h, '/v1/qr-presentations/validate', VER, { opaqueToken: dp.opaqueToken, visitId: v.visitId });
    notes.push(`qr-validate=${cm(qv)} valid=${qv.json()?.valid}`);
    if (qv.statusCode !== 200 || qv.json().valid !== true) throw new Error(`qr validate fixture failed: ${cm(qv)}`);
    const parties = await count(h, `SELECT COUNT(*)::text AS n FROM visit_party WHERE visit_id = ? AND source = 'qr_validate'`, [v.visitId]);
    notes.push(`qr_validate_parties=${parties}`);
    const d0 = await dismissal(h, today.sessionId, student);
    const abs = await post(h, `/v1/dismissals/${d0.id}/mark-absent`, TEACH, { expectedVersion: await dver(h, d0.id) });
    notes.push(`mark-absent=${cm(abs)}`);
    if (abs.statusCode !== 200) throw new Error(`mark-absent ${cm(abs)} ${abs.body}`);
    const cx = await post(h, `/v1/visits/${v.visitId}/cancel`, RCC, { expectedVersion: (await visitRow(h, v.visitId)).version, reasonCode: 'all_students_non_car' });
    notes.push(`cancel=${cm(cx)}`);
    if (cx.statusCode !== 200) throw new Error(`cancel ${cm(cx)} ${cx.body}`);
    const before = await snapWrites(h);
    const rv = await post(h, `/v1/dismissals/${d0.id}/revert`, ADM, { expectedVersion: await dver(h, d0.id), reasonCode: 'recorded_in_error' });
    notes.push(`revert=${cm(rv)}`);
    const changed = writeDiff(before, await snapWrites(h));
    const blockers: Array<{ code: string; studentId?: string }> = rv.json()?.details?.blockers ?? [];
    const codes = blockers.map((b) => b.code);
    notes.push(`blockers=${codes.join('|') || 'none'} writes=${changed.join(',') || 'none'}`);
    const iq = codes.indexOf('qr_presentation_validated');
    const ic = codes.indexOf('visit_party_on_cancelled_visit');
    if (rv.statusCode === 409 && /INVALID_STATE/.test(String(rv.body)) && iq >= 0 && ic > iq && changed.length === 0 && blockers.every((b) => !b.studentId || b.studentId === student)) {
      return { id, outcome: 'passed', detail: notes.join('; ') };
    }
    return { id, outcome: 'failed', detail: `expected 409 INVALID_STATE with blockers qr_presentation_validated then visit_party_on_cancelled_visit and no writes; got ${cm(rv)}. ${notes.join('; ')} ${String(rv.body).slice(0, 240)}` };
  } catch (e) {
    return { id, outcome: 'failed', detail: `${(e as Error).message} (${notes.join('; ')})` };
  }
}

export async function runNf33Case(h: Harness, caseId: string): Promise<Nf33Result> {
  const matrix = /^Q131q-13\.2\.1-(.+)-(cancelled|exited|pickup_resolved)$/.exec(caseId);
  if (matrix) {
    const op = matrix[1] as AuthOp;
    if (op === 'reserveDelegationRelease' || op === 'commitDelegationConsumption') return runDelegationCell(h, op, matrix[2] as TerminalState);
    return runMatrixCell(h, op, matrix[2] as TerminalState);
  }
  if (caseId === 'Q131q-13.2.2-stale-link') return runStaleLink(h);
  if (caseId === 'Q131q-13.2.3a-revert-party-cancelled') return runRevertParty(h);
  if (caseId === 'Q131q-13.2.3b-revert-no-party') return runRevertNoParty(h);
  if (caseId === 'Q131q-13.2.3c-revert-both-blockers') return runRevertBothImpl(h);
  if (caseId === 'Q131q-13.2.4-C2W-STALE-PARTY') return runC2W(h);
  return { id: caseId, outcome: 'failed', detail: `unknown NF-33 id ${caseId}` };
}
