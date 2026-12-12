/**
 * TASK-P2-131t — classroom dispositions (absent / bus / walker).
 *
 * Contract (main d15d9b75; ADR-014; docs/architecture/P2-131a_DISPOSITIONS_VISIT_EXIT_BATCH_CLOSE.md
 * §2.1/§2.2/§3; packages/contracts/openapi/openapi.yaml `markDismissalAbsent`,
 * `dismissOtherMethod`, `MarkAbsentRequest`, `DismissOtherMethodRequest`, `DismissalRow.otherMethod`):
 *
 * - POST /v1/dismissals/{dismissalId}/mark-absent           body { expectedVersion }
 * - POST /v1/dismissals/{dismissalId}/dismiss-other-method  body { expectedVersion, method: bus|walker }
 * - X-School-Id + Idempotency-Key required; bodies are strict allowlists (any other key,
 *   incl. every vehicle/release field, is 422 VALIDATION).
 * - Roles: classroom_staff, assigned classroom of the student only (Q1 OPEN, fail-closed default).
 * - Source states: `expected` / `staging_requested` only. `held` → 409 INVALID_TRANSITION
 *   (hold stays effective). Terminal rows stay terminal (Q2 OPEN: no correction route → no undo UI).
 * - Recording never releases a student, clears holds, resolves cases, or grants guardian
 *   authority (INV-DISP-1). Copy here must never imply any of those.
 *
 * Everything in this module is a UI hint or display mapping. The server is the authority:
 * the UI shows only the server's outcome (no optimistic success).
 */
import type { DismissalDto } from './types';

export type DispositionKind = 'absent' | 'bus' | 'walker';

/**
 * P2-131a4 / a4b (Q-A12, OpenAPI `DispositionReasonCode`): closed staff reason, optional for
 * classroom_staff (required only for school_admin, which has no control in teacher-web).
 * Never free text, never defaulted: it is sent only when the teacher picks one.
 */
export const DISPOSITION_REASON_CODES = [
  'parent_contacted_school',
  'school_record',
  'classroom_report',
  'other_documented',
] as const;
export type DispositionReasonCode = (typeof DISPOSITION_REASON_CODES)[number];

export const DISPOSITION_REASON_LABELS: Record<DispositionReasonCode, string> = {
  parent_contacted_school: 'Parent contacted the school',
  school_record: 'School record',
  classroom_report: 'Classroom report',
  other_documented: 'Other (documented elsewhere)',
};

export function isDispositionReasonCode(v: unknown): v is DispositionReasonCode {
  return typeof v === 'string' && (DISPOSITION_REASON_CODES as readonly string[]).includes(v);
}
export type OtherMethod = 'bus' | 'walker';

export const DISPOSITION_KINDS: readonly DispositionKind[] = ['absent', 'bus', 'walker'];

/** Contract §2.1/§2.2: the only states either route records from. */
export const DISPOSITION_SOURCE_STATES: readonly string[] = ['expected', 'staging_requested'];

/** Same role string the contract gates on (Q1 default). Not an authorization engine. */
export const DISPOSITION_RECORDER_ROLE = 'classroom_staff';

export function markAbsentPath(dismissalId: string): string {
  return `/v1/dismissals/${encodeURIComponent(dismissalId)}/mark-absent`;
}

export function dismissOtherMethodPath(dismissalId: string): string {
  return `/v1/dismissals/${encodeURIComponent(dismissalId)}/dismiss-other-method`;
}

function checkedReason(reasonCode: DispositionReasonCode | null | undefined): { reasonCode?: DispositionReasonCode } {
  if (reasonCode === undefined || reasonCode === null) return {};
  if (!isDispositionReasonCode(reasonCode)) {
    throw new Error(`Unsupported disposition reason code: ${String(reasonCode)}`);
  }
  return { reasonCode };
}

/**
 * `MarkAbsentRequest` — `{ expectedVersion }`, plus the closed `reasonCode` only when the
 * teacher chose one (omitted otherwise — never null, never defaulted).
 */
export function buildMarkAbsentBody(
  d: Pick<DismissalDto, 'version'>,
  reasonCode?: DispositionReasonCode | null,
): { expectedVersion: number; reasonCode?: DispositionReasonCode } {
  return { expectedVersion: d.version, ...checkedReason(reasonCode) };
}

/** `DismissOtherMethodRequest` — `{ expectedVersion, method }` (+ optional `reasonCode`). Never a vehicle field. */
export function buildDismissOtherMethodBody(
  d: Pick<DismissalDto, 'version'>,
  method: OtherMethod,
  reasonCode?: DispositionReasonCode | null,
): { expectedVersion: number; method: OtherMethod; reasonCode?: DispositionReasonCode } {
  if (method !== 'bus' && method !== 'walker') {
    throw new Error(`Unsupported disposition method: ${String(method)}`);
  }
  return { expectedVersion: d.version, method, ...checkedReason(reasonCode) };
}

/**
 * The classroom-recorded disposition a server row shows, or null.
 * Retained rows (`disposition: retained`, `otherMethod` null) are NOT classroom dispositions.
 * A `dismissed_other_method` row without a valid `otherMethod` stays null (fail closed:
 * it keeps today's retained / not-collected presentation).
 */
export function recordedDisposition(d: DismissalDto): DispositionKind | null {
  if (d.disposition === 'retained' || d.disposition === 'held') return null;
  if (d.state === 'absent') return 'absent';
  if (d.state === 'dismissed_other_method' && (d.otherMethod === 'bus' || d.otherMethod === 'walker')) {
    return d.otherMethod;
  }
  return null;
}

/** Teacher label (contract §7 suggestion; wording ours). Never "released" / "collected". */
export function recordedDispositionLabel(kind: DispositionKind): string {
  switch (kind) {
    case 'absent':
      return 'Recorded: absent';
    case 'bus':
      return 'Recorded: bus (not a vehicle pickup)';
    case 'walker':
      return 'Recorded: walker (not a vehicle pickup)';
  }
}

/** Standing note shown with every recorded disposition (INV-DISP-1). */
export const DISPOSITION_EFFECT_NOTE =
  'A recorded disposition is not a pickup release. Holds, cases and pickup authority are unchanged. Corrections are not available here.';

export type DispositionEligibility = { ok: true; methods: DispositionKind[] } | { ok: false; reason: string };

/**
 * UI gate for offering disposition actions on one row. Fails closed:
 * - actor must hold classroom_staff (from GET /v1/me; Q1 default, no expansion),
 * - the row's DTO classroomId must be one of the actor's server classroomAssignments,
 * - held / blocked / already-final rows get no action,
 * - only `expected` / `staging_requested` rows are offered,
 * - bus / walker are not offered on a row already bound to a car visit (server would
 *   refuse 409 METHOD_MISMATCH; PRD-009.3). Plan match is server-only.
 */
export function dispositionEligibility(
  d: DismissalDto,
  ctx: { roles: readonly string[]; assignedClassroomIds: readonly string[] },
): DispositionEligibility {
  if (!ctx.roles.includes(DISPOSITION_RECORDER_ROLE)) {
    return { ok: false, reason: 'Only classroom staff record dispositions' };
  }
  const room = d.classroomId?.trim();
  const assigned = new Set(ctx.assignedClassroomIds.map((c) => c.trim()).filter(Boolean));
  if (!room || !assigned.has(room)) {
    return { ok: false, reason: 'Student is not in an assigned classroom' };
  }
  if (d.state === 'held' || d.disposition === 'held') {
    return { ok: false, reason: 'Held — the hold stays in effect; no disposition here' };
  }
  if (d.disposition === 'retained') {
    return { ok: false, reason: 'Retained — final; no disposition here' };
  }
  if (recordedDisposition(d) || d.state === 'absent' || d.state === 'dismissed_other_method' || d.state === 'handed_over' || d.state === 'cancelled') {
    return { ok: false, reason: 'Already final — corrections are not available' };
  }
  if (!DISPOSITION_SOURCE_STATES.includes(d.state)) {
    return { ok: false, reason: `Not available from ${d.state}` };
  }
  // P2-131a4b: a reverted row is a plain `expected` row with otherMethod null. A row that claims
  // `expected` but still carries a method tag is not a contract shape — offer nothing (fail closed).
  if (d.otherMethod === 'bus' || d.otherMethod === 'walker') {
    return { ok: false, reason: 'Unexpected method tag on an open row — refresh the roster' };
  }
  const methods: DispositionKind[] = d.visitId ? ['absent'] : ['absent', 'bus', 'walker'];
  return { ok: true, methods };
}

/** Error copy. Every refusal says nothing was recorded; never shows a success or release. */
export function dispositionErrorMessage(err: { status?: number; code?: string } | null | undefined): string {
  const status = err?.status;
  const code = err?.code ?? '';
  if (status === 0 || code === 'NETWORK_ERROR') {
    return 'Outcome unknown — connection lost. Refresh the roster before trying again.';
  }
  switch (code) {
    case 'METHOD_MISMATCH':
      return "Not recorded — this method doesn't match the student's pickup plan for today (or there is no plan). Use the plan-change process, then try again; there is no override. Nothing recorded.";
    case 'SESSION_CLOSED':
      return 'Not recorded — this dismissal session is closed. Nothing recorded.';
    case 'SESSION_NOT_ACTIVE':
      return 'Not recorded — this dismissal session has not started. Nothing recorded.';
    case 'VERSION_CONFLICT':
    case 'STALE_VERSION':
      return 'Not recorded — the student changed since you loaded the roster. Refresh and check again. Nothing recorded.';
    case 'INVALID_TRANSITION':
      return 'Not recorded — the student is held or already has an outcome. Nothing recorded.';
    case 'ROLE_DENIED':
      return 'Not recorded — your role cannot record dispositions. Nothing recorded.';
    case 'CLASSROOM_DENIED':
      return 'Not recorded — this student is not in your assigned classroom. Nothing recorded.';
    case 'CROSS_SCHOOL_DENIED':
      return 'Not recorded — you are not a member of the selected school. Nothing recorded.';
    case 'DISMISSAL_NOT_FOUND':
      return 'Not recorded — student dismissal not found for this school. Nothing recorded.';
    case 'IDEMPOTENCY_KEY_REUSE':
      return 'Not recorded — request conflict. Refresh and try again. Nothing recorded.';
    case 'VALIDATION':
      return 'Not recorded — the server rejected the request. Nothing recorded.';
    case 'INVALID_STATE':
      return 'Not recorded — the student or session is not in a state that allows this. Nothing recorded.';
    default:
      return `Not recorded — the server refused (${code || `HTTP ${status ?? '?'}`}). Nothing recorded.`;
  }
}

export type DispositionOutcome =
  | { kind: 'recorded'; disposition: DispositionKind; label: string; row: DismissalDto }
  | { kind: 'unconfirmed'; message: string };

/**
 * Success is read from the server response row only. If the row does not show the requested
 * disposition (or is for another dismissal), the UI does not claim success.
 */
export function dispositionOutcomeFromResponse(
  requested: DispositionKind,
  dismissalId: string,
  row: DismissalDto | null | undefined,
): DispositionOutcome {
  if (!row || row.dismissalId !== dismissalId) {
    return { kind: 'unconfirmed', message: 'Server response did not confirm the record. Refresh the roster.' };
  }
  const got = recordedDisposition(row);
  if (got !== requested) {
    return { kind: 'unconfirmed', message: 'Server response did not confirm the record. Refresh the roster.' };
  }
  return { kind: 'recorded', disposition: got, label: recordedDispositionLabel(got), row };
}

export function actionButtonLabel(kind: DispositionKind): string {
  switch (kind) {
    case 'absent':
      return 'Record absent';
    case 'bus':
      return 'Record bus';
    case 'walker':
      return 'Record walker';
  }
}
