/**
 * P2-131r (contract P2-131a §2.3–2.6, ADR-014): reconciliation before session close, visit exit,
 * and batch begin-clearing / close, as driven from the EXISTING SessionClosePanel.
 *
 * Routes and bodies (exact contract names; nothing invented):
 *   POST /v1/visits/{visitId}/exit            { expectedVersion, physicalExitConfirmed }  -> Visit
 *   POST /v1/batches/{batchId}/begin-clearing { expectedVersion }                         -> BatchTransitionResponse
 *   POST /v1/batches/{batchId}/close          { expectedVersion, physicalExitConfirmed }  -> BatchTransitionResponse
 *   Headers: X-School-Id, Idempotency-Key (required). Role: rcc_operator only (contract: every other
 *   role, incl. pickup_staff / school_admin / exception_operator, is 403 ROLE_DENIED).
 *
 * Session close and reopen are unchanged and stay school_admin only (lib/sessionClose.ts).
 * Order for a clean close (§2.6): dispositions -> authorize-exit -> visit exit (each) ->
 * begin-clearing -> batch close -> session close.
 *
 * The client-side checks below only explain a disabled control and stop obviously refused sends.
 * The server re-checks everything and is the authority. Nothing here writes signal state, changes a
 * dismissal, or marks a student collected (INV-DISP-5).
 */
import type { BatchDto, DismissalDto, SessionDto, VisitDto } from '../api/types.js';
import { CloudApiError } from '../api/client.js';
import { hasAnyRole } from './rccRoles.js';
import { explainNetworkFailure, explainServerCode, NON_CONFLICT_409 } from './serverCodes.js';
import { countDispositions, type DispositionCounts } from './dispositions.js';
import {
  REVERT_BLOCKER_CODES,
  VISIT_CANCEL_BLOCKER_CODES,
  blockerWords,
  blockersFromError,
  reconDetailsFromError,
  reconDetailsWords,
} from './reconBlockers.js';
import { countVehiclePickupReleases } from './releaseAccounting.js';

export const VISIT_EXIT_ROLES: readonly string[] = ['rcc_operator'];
export const BATCH_CLEARING_ROLES: readonly string[] = ['rcc_operator'];

export const VISIT_EXIT_PATH = '/v1/visits/{visitId}/exit';
export const BATCH_BEGIN_CLEARING_PATH = '/v1/batches/{batchId}/begin-clearing';
export const BATCH_CLOSE_PATH = '/v1/batches/{batchId}/close';

/** Session statuses on which the new routes run (closed -> SESSION_CLOSED; draft/ready -> SESSION_NOT_ACTIVE). */
export const RECON_SESSION_STATUSES: readonly string[] = ['active', 'reopened'];
/** Session close terminal set (sessionService closeSessionInTransaction). */
export const CLOSE_TERMINAL_DISMISSAL_STATES: readonly string[] = ['handed_over', 'dismissed_other_method', 'absent', 'held'];
/** States a visit-bound student must be in before visit exit (INV-07; else 409 BATCH_UNRESOLVED). */
export const EXIT_RESOLVED_DISMISSAL_STATES: readonly string[] = ['handed_over', 'absent', 'dismissed_other_method'];
export const VISIT_DONE_STATES: readonly string[] = ['exited', 'cancelled'];
export const VISIT_EXIT_BATCH_STATES: readonly string[] = ['exit_authorized', 'clearing'];

export const VISIT_EXIT_EFFECT_NOTE =
  'Visit exit records a staff confirmation that the vehicle left. It does not change any student, does not mark anyone collected, and sends no signal.';
export const BATCH_CLOSE_EFFECT_NOTE =
  'Batch close does not exit visits (exit each visit first), does not change any student, and sends no signal. It is not the session close.';
export const RECON_SNAPSHOT_NOTE =
  'Computed from the loaded snapshot. The server recomputes all of this at session close and decides.';

export function canExitVisits(roles: readonly string[]): boolean {
  return hasAnyRole(roles, VISIT_EXIT_ROLES);
}

export function canClearBatches(roles: readonly string[]): boolean {
  return hasAnyRole(roles, BATCH_CLEARING_ROLES);
}

type Blocked = { send: false; code: string; message: string };
const block = (code: string, words: string): Blocked => ({
  send: false,
  code,
  message: `${code}: ${words} No request will be sent.`,
});

function sessionBlock(status: string | null | undefined): Blocked | null {
  if (!status) return block('SESSION_NOT_FOUND', 'No session is loaded.');
  if (status === 'closed') return block('SESSION_CLOSED', 'The session is closed.');
  if (!RECON_SESSION_STATUSES.includes(status)) {
    return block('SESSION_NOT_ACTIVE', `The session is ${status}, not active or reopened.`);
  }
  return null;
}

function versionOk(v: unknown): v is number {
  return typeof v === 'number' && Number.isInteger(v) && v >= 1;
}

export function batchOfVisit(visitId: string, batches: readonly BatchDto[]): BatchDto | null {
  return batches.find((b) => b.visitIds.includes(visitId)) ?? null;
}

export function boundDismissals(visitId: string, dismissals: readonly DismissalDto[]): DismissalDto[] {
  return dismissals.filter((d) => d.visitId === visitId);
}

export type VisitExitPlan =
  | { send: true; code: 'OK'; message: string; body: { expectedVersion: number; physicalExitConfirmed: true } }
  | Blocked;

export function planVisitExit(input: {
  roles: readonly string[];
  sessionStatus: string | null | undefined;
  visit: VisitDto;
  batches: readonly BatchDto[];
  dismissals: readonly DismissalDto[];
  physicalExitConfirmed: boolean;
  offline?: boolean;
}): VisitExitPlan {
  if (!canExitVisits(input.roles)) return block('ROLE_DENIED', 'Visit exit is rcc_operator only.');
  if (input.offline) return block('OFFLINE', 'Offline. Visit exit is not queued.');
  const s = sessionBlock(input.sessionStatus);
  if (s) return s;
  const v = input.visit;
  if (VISIT_DONE_STATES.includes(v.state)) return block('INVALID_TRANSITION', `The visit is already ${v.state}.`);
  if (v.state !== 'pickup_resolved') {
    return block('INVALID_TRANSITION', `Only a pickup_resolved visit can exit; this visit is ${v.state}.`);
  }
  const batch = batchOfVisit(v.visitId, input.batches);
  if (!batch || !VISIT_EXIT_BATCH_STATES.includes(batch.state)) {
    return block(
      'INVALID_STATE',
      `Its batch must be exit_authorized or clearing${batch ? `; it is ${batch.state}` : '; it is in no batch'}.`,
    );
  }
  const unresolved = boundDismissals(v.visitId, input.dismissals).filter(
    (d) => !EXIT_RESOLVED_DISMISSAL_STATES.includes(d.state),
  );
  if (unresolved.length) {
    return block(
      'BATCH_UNRESOLVED',
      `${unresolved.length} student(s) on this visit are not handed over, absent, or dismissed another way.`,
    );
  }
  if (!versionOk(v.version)) return block('VERSION_REQUIRED', 'The visit has no server version. Refresh.');
  if (input.physicalExitConfirmed !== true) {
    return block('EXIT_NOT_CONFIRMED', 'Tick the box to confirm the vehicle physically left.');
  }
  return {
    send: true,
    code: 'OK',
    message: `POST ${VISIT_EXIT_PATH} with expectedVersion ${v.version} + Idempotency-Key. ${VISIT_EXIT_EFFECT_NOTE}`,
    body: { expectedVersion: v.version, physicalExitConfirmed: true },
  };
}

export type BatchBeginClearingPlan =
  | { send: true; code: 'OK'; message: string; body: { expectedVersion: number } }
  | Blocked;

function disassociatedMember(batch: BatchDto, visits: readonly VisitDto[]): boolean {
  return visits.some((v) => batch.visitIds.includes(v.visitId) && v.disassociated === true);
}

export function planBatchBeginClearing(input: {
  roles: readonly string[];
  sessionStatus: string | null | undefined;
  batch: BatchDto;
  visits: readonly VisitDto[];
  offline?: boolean;
}): BatchBeginClearingPlan {
  if (!canClearBatches(input.roles)) return block('ROLE_DENIED', 'Batch clearing is rcc_operator only.');
  if (input.offline) return block('OFFLINE', 'Offline. Begin clearing is not queued.');
  const s = sessionBlock(input.sessionStatus);
  if (s) return s;
  const b = input.batch;
  if (b.state !== 'exit_authorized') {
    return block('INVALID_TRANSITION', `Only an exit_authorized batch can begin clearing; this batch is ${b.state}.`);
  }
  if (disassociatedMember(b, input.visits)) {
    return block('VISIT_DISASSOCIATED', 'A visit in this batch was disassociated.');
  }
  if (!versionOk(b.version)) return block('VERSION_REQUIRED', 'The batch has no server version. Refresh.');
  return {
    send: true,
    code: 'OK',
    message: `POST ${BATCH_BEGIN_CLEARING_PATH} with expectedVersion ${b.version} + Idempotency-Key. No visit or student changes; no signal.`,
    body: { expectedVersion: b.version },
  };
}

export type BatchClosePlan =
  | { send: true; code: 'OK'; message: string; body: { expectedVersion: number; physicalExitConfirmed: true } }
  | Blocked;

export function planBatchClose(input: {
  roles: readonly string[];
  sessionStatus: string | null | undefined;
  batch: BatchDto;
  visits: readonly VisitDto[];
  physicalExitConfirmed: boolean;
  offline?: boolean;
}): BatchClosePlan {
  if (!canClearBatches(input.roles)) return block('ROLE_DENIED', 'Batch close is rcc_operator only.');
  if (input.offline) return block('OFFLINE', 'Offline. Batch close is not queued.');
  const s = sessionBlock(input.sessionStatus);
  if (s) return s;
  const b = input.batch;
  if (b.state === 'closed') return block('INVALID_TRANSITION', 'The batch is already closed.');
  if (b.state !== 'clearing') {
    return block('INVALID_TRANSITION', `Only a clearing batch can close; this batch is ${b.state}.`);
  }
  if (disassociatedMember(b, input.visits)) {
    return block('VISIT_DISASSOCIATED', 'A visit in this batch was disassociated.');
  }
  const open = b.visitIds.filter((id) => {
    const v = input.visits.find((x) => x.visitId === id);
    return !v || !VISIT_DONE_STATES.includes(v.state);
  });
  if (open.length) {
    return block(
      'RECONCILIATION_INCOMPLETE',
      `${open.length} visit(s) in this batch are not exited or cancelled. Exit each visit first; batch close never exits visits.`,
    );
  }
  if (!versionOk(b.version)) return block('VERSION_REQUIRED', 'The batch has no server version. Refresh.');
  if (input.physicalExitConfirmed !== true) {
    return block('EXIT_NOT_CONFIRMED', 'Tick the box to confirm the batch physically cleared.');
  }
  return {
    send: true,
    code: 'OK',
    message: `POST ${BATCH_CLOSE_PATH} with expectedVersion ${b.version} + Idempotency-Key. ${BATCH_CLOSE_EFFECT_NOTE}`,
    body: { expectedVersion: b.version, physicalExitConfirmed: true },
  };
}

// ---------------------------------------------------------------------------------------------
// Reconciliation summary shown in SessionClosePanel (read-only)

export type ReconciliationSummary = {
  dismissalCount: number;
  vehiclePickupReleases: number;
  dispositions: DispositionCounts;
  held: number;
  heldWithoutStaff: DismissalDto[];
  /** Non-terminal for session close (would be 409 DISPOSITION_INCOMPLETE). */
  needingDisposition: DismissalDto[];
  /** Visits not exited / cancelled (would be 409 RECONCILIATION_INCOMPLETE). */
  openVisits: VisitDto[];
  /** Batches not closed (would be 409 RECONCILIATION_INCOMPLETE). */
  openBatches: BatchDto[];
  /** True when nothing above blocks close in the loaded snapshot. Never a promise the server agrees. */
  looksReconciled: boolean;
};

/**
 * Session close error precedence (P2-131a7 pin at d07af09b; cloud-api closeSessionInTransaction).
 * The first failing step wins; a refused close writes nothing. Order, after role / body validation and
 * the session lookup (SESSION_NOT_FOUND, STALE_VERSION, ALREADY_CLOSED, INVALID_STATE):
 *   1 DISPOSITION_INCOMPLETE  2 HELD_STAFF_REQUIRED  3 RECONCILIATION_INCOMPLETE  4 ACKNOWLEDGEMENT_INCOMPLETE
 * Acknowledgement is last; it never hides an earlier step.
 */
export const CLOSE_PRECEDENCE = [
  'DISPOSITION_INCOMPLETE',
  'HELD_STAFF_REQUIRED',
  'RECONCILIATION_INCOMPLETE',
  'ACKNOWLEDGEMENT_INCOMPLETE',
] as const;
export type CloseStep = (typeof CLOSE_PRECEDENCE)[number];

const CLOSE_STEP_WORDS: Record<CloseStep, string> = {
  DISPOSITION_INCOMPLETE: 'every student row needs a terminal disposition (handed over, absent, bus, walker, retained, or held)',
  HELD_STAFF_REQUIRED: 'every held student needs named responsible staff (checked only after dispositions are complete)',
  RECONCILIATION_INCOMPLETE: 'every visit must be exited or cancelled and every batch closed (checked only after the steps above)',
  ACKNOWLEDGEMENT_INCOMPLETE:
    'every unresolved case needs a named owner and one acknowledgement (checked last, only after the steps above)',
};

export type CloseOrderItem = { code: CloseStep; words: string; blocking: boolean; count: number };

/** The four close checks in the server's order, each marked from the loaded snapshot (server decides). */
export function orderedCloseBlockers(
  summary: Pick<ReconciliationSummary, 'needingDisposition' | 'heldWithoutStaff' | 'openVisits' | 'openBatches'>,
  unresolvedCaseCount = 0,
): CloseOrderItem[] {
  const counts: Record<CloseStep, number> = {
    DISPOSITION_INCOMPLETE: summary.needingDisposition.length,
    HELD_STAFF_REQUIRED: summary.heldWithoutStaff.length,
    RECONCILIATION_INCOMPLETE: summary.openVisits.length + summary.openBatches.length,
    ACKNOWLEDGEMENT_INCOMPLETE: unresolvedCaseCount,
  };
  return CLOSE_PRECEDENCE.map((code) => ({ code, words: CLOSE_STEP_WORDS[code], blocking: counts[code] > 0, count: counts[code] }));
}

/** The earliest step the loaded snapshot says would fail, or null. Later steps never mask it. */
export function firstCloseBlocker(items: readonly CloseOrderItem[]): CloseOrderItem | null {
  return items.find((i) => i.blocking) ?? null;
}

export function summarizeReconciliation(input: {
  visits: readonly VisitDto[];
  batches: readonly BatchDto[];
  dismissals: readonly DismissalDto[];
}): ReconciliationSummary {
  const needingDisposition = input.dismissals.filter((d) => !CLOSE_TERMINAL_DISMISSAL_STATES.includes(d.state));
  const heldRows = input.dismissals.filter((d) => d.state === 'held');
  const heldWithoutStaff = heldRows.filter((d) => !d.responsibleStaffId);
  const openVisits = input.visits.filter((v) => !VISIT_DONE_STATES.includes(v.state));
  const openBatches = input.batches.filter((b) => b.state !== 'closed');
  return {
    dismissalCount: input.dismissals.length,
    vehiclePickupReleases: countVehiclePickupReleases(input.dismissals.map((d) => d.state)),
    dispositions: countDispositions(input.dismissals),
    held: heldRows.length,
    heldWithoutStaff,
    needingDisposition,
    openVisits,
    openBatches,
    looksReconciled:
      needingDisposition.length === 0 && heldWithoutStaff.length === 0 && openVisits.length === 0 && openBatches.length === 0,
  };
}

/** Next step for an open batch, in contract order. */
export function batchNextStep(b: BatchDto): string {
  switch (b.state) {
    case 'exit_authorized':
      return 'Next: begin clearing (after its visits exit or in parallel), then close.';
    case 'clearing':
      return 'Next: exit every visit in it, then close the batch.';
    case 'held':
      return 'Held batch: it cannot clear or close while held.';
    default:
      return `Next: authorize exit first (batch is ${b.state}).`;
  }
}

// ---------------------------------------------------------------------------------------------
// Errors and attempts

/** Contract 409s on the new routes that are refusals, not stale-version conflicts. */
export const RECON_NON_CONFLICT_409: ReadonlySet<string> = new Set([
  ...NON_CONFLICT_409,
  // INVALID_TRANSITION means the row (or its visit) is in a state the command cannot run from;
  // retrying with a fresh version gets the same refusal. Since the c4 round (P2-131a8; Architect ruling,
  // Dec 12) it is also in the global NON_CONFLICT_409 refusal set, so this entry is redundant and kept
  // only for clarity. VERSION_CONFLICT and STALE_VERSION stay retryable conflicts (RECON_CONFLICT_CODES).
  'INVALID_TRANSITION',
]);

/** Only these are version conflicts (refresh, never auto-retry). */
export const RECON_CONFLICT_CODES: ReadonlySet<string> = new Set(['STALE_VERSION', 'VERSION_CONFLICT']);

export type ReconErrorClass = 'offline' | 'denied' | 'conflict' | 'refusal' | 'other';

export function classifyReconError(err: unknown): ReconErrorClass {
  if (!(err instanceof CloudApiError)) return 'other';
  if (err.code === 'OFFLINE' || err.status === 0) return 'offline';
  if (err.status === 409 && RECON_CONFLICT_CODES.has(err.code)) return 'conflict';
  if (err.status === 409 && RECON_NON_CONFLICT_409.has(err.code)) return 'refusal';
  if (err.status === 401 || err.status === 403) return 'denied';
  if (err.status === 409) return 'conflict';
  if (err.status === 400 || err.status === 404 || err.status === 413 || err.status === 422) return 'refusal';
  return 'other';
}

export type ReconRoute =
  | 'visit-exit'
  | 'batch-begin-clearing'
  | 'batch-close'
  | 'visit-cancel'
  | 'batch-discard'
  | 'mark-absent'
  | 'dismiss-other-method'
  | 'dismissal-revert'
  | 'session-close';

/** Route-specific plain words for 409 INVALID_STATE (the global copy is session-specific). */
const INVALID_STATE_WORDS: Partial<Record<ReconRoute, string>> = {
  'visit-cancel': 'The visit cannot be cancelled.',
  'dismissal-revert': 'The disposition cannot be reverted.',
};

/**
 * "CODE: plain words (server detail)". Network failure gets the P2-118r2 wording. Structured
 * details (closed blocker codes on INVALID_STATE; RECONCILIATION_INCOMPLETE remaining items) are
 * appended in plain words; an off-schema details body is ignored, never guessed at.
 */
export function explainReconError(
  err: unknown,
  route?: ReconRoute,
  studentLabel: (studentId: string) => string = (id) => `student ${id.slice(0, 8)}`,
): string {
  if (err instanceof CloudApiError) {
    if (err.code === 'OFFLINE' || err.status === 0) return explainNetworkFailure(err.message);
    let text = explainServerCode(err.code, err.serverMessage);
    const words = route ? INVALID_STATE_WORDS[route] : undefined;
    if (err.code === 'INVALID_STATE' && words) {
      text = `INVALID_STATE: ${words}${err.serverMessage ? ` (${err.serverMessage})` : ''}`;
      const allowed = route === 'visit-cancel' ? VISIT_CANCEL_BLOCKER_CODES : REVERT_BLOCKER_CODES;
      const blockers = blockersFromError(err.code, err.details, allowed);
      if (blockers) text += ` Blocked by: ${blockerWords(blockers, studentLabel)}.`;
    }
    const recon = reconDetailsFromError(err.code, err.details);
    if (recon) text += ` ${reconDetailsWords(recon)}`;
    return classifyReconError(err) === 'conflict' ? `${text} Refresh before trying again.` : text;
  }
  return explainNetworkFailure(err instanceof Error ? err.message : undefined);
}

/**
 * One Idempotency-Key per attempt. The same key is reused only to retry the same target + body after
 * no answer (network failure / 5xx); any answered refusal or a different body starts a new attempt.
 */
export type ReconAttempt = { key: string; fingerprint: string; open: boolean };

export function nextReconAttempt(
  prev: ReconAttempt | null,
  route: ReconRoute,
  targetId: string,
  body: unknown,
  newKey: () => string = () => `${route}-${crypto.randomUUID()}`,
): ReconAttempt {
  const fingerprint = `${route}|${targetId}|${JSON.stringify(body)}`;
  if (prev && prev.open && prev.fingerprint === fingerprint) return prev;
  return { key: newKey(), fingerprint, open: true };
}

export function reconAttemptRetryable(err: unknown): boolean {
  if (!(err instanceof CloudApiError)) return true;
  if (err.code === 'OFFLINE' || err.status === 0) return true;
  return err.status >= 500;
}

export function reconSessionReady(session: SessionDto | null | undefined): boolean {
  return !!session && RECON_SESSION_STATUSES.includes(session.status);
}
