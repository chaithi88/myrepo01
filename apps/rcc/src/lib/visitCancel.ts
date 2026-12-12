/**
 * P2-131r gap 4 (contract P2-131a3 at main d3c97391): visit cancel and batch discard.
 *   POST /v1/visits/{visitId}/cancel    { expectedVersion, reasonCode }  rcc_operator only
 *   POST /v1/batches/{batchId}/discard  { expectedVersion }              rcc_operator only
 * Both need an Idempotency-Key. Neither releases a student, clears a hold, resolves a case or grants
 * pickup authority. These plans explain the control and pre-list the blockers visible in the session
 * snapshot; reservations are not visible to the RCC, so the server's details.blockers are authoritative.
 *
 * Held batch (P2-131a5, contract at d07af09b; Q-A1 / Q-VC2 fail closed): a held batch is NOT a discard
 * source (409 INVALID_TRANSITION), and cancel of a member visit is refused with 409 INVALID_STATE and the
 * batch-level blocker `batch_held`. The RCC mirrors both and offers neither as a way out of a held batch.
 */
import type { BatchDiscardBody, BatchDto, DismissalDto, VisitCancelBody, VisitCancelReasonCode, VisitDto } from '../api/types.js';
import { hasAnyRole } from './rccRoles.js';
import { RECON_SESSION_STATUSES, batchOfVisit } from './reconciliation.js';
import type { Blocker } from './reconBlockers.js';
import { VISIT_CANCEL_BLOCKER_CODES } from './reconBlockers.js';

export const VISIT_CANCEL_ROLES: readonly string[] = ['rcc_operator'];
export const BATCH_DISCARD_ROLES: readonly string[] = ['rcc_operator'];
export const VISIT_CANCEL_PATH = '/v1/visits/{visitId}/cancel';
export const BATCH_DISCARD_PATH = '/v1/batches/{batchId}/discard';

export const VISIT_CANCEL_SOURCE_STATES: readonly string[] = ['detected', 'needs_resolution', 'queued', 'assigned_to_batch', 'loading'];
export const BATCH_DISCARD_SOURCE_STATES: readonly string[] = ['forming', 'locked', 'staging', 'loading', 'release_ready'];

export const VISIT_CANCEL_REASON_CODES: readonly VisitCancelReasonCode[] = ['all_students_non_car', 'false_detection'];
export const VISIT_CANCEL_REASON_WORDS: Record<VisitCancelReasonCode, string> = {
  all_students_non_car: 'Every student on it is absent, bus or walker',
  false_detection: 'False detection (disassociation recorded; every student still expected)',
};

export const VISIT_CANCEL_EFFECT_NOTE =
  'Cancel ends the visit only. It is not a vehicle pickup release, it does not clear a hold, and it gives nobody pickup authority. For false detection the students are unbound and stay on the expected list.';
export const BATCH_DISCARD_EFFECT_NOTE =
  'Discard closes a batch whose visits were all cancelled. It claims no physical exit, does not clear a hold, and gives nobody pickup authority.';

export function canCancelVisits(roles: readonly string[]): boolean {
  return hasAnyRole(roles, VISIT_CANCEL_ROLES);
}
export function canDiscardBatches(roles: readonly string[]): boolean {
  return hasAnyRole(roles, BATCH_DISCARD_ROLES);
}
export function isVisitCancelReasonCode(v: unknown): v is VisitCancelReasonCode {
  return typeof v === 'string' && (VISIT_CANCEL_REASON_CODES as readonly string[]).includes(v);
}

type Blocked = { send: false; code: string; message: string; blockers?: Blocker[] };
const block = (code: string, words: string, blockers?: Blocker[]): Blocked => ({
  send: false,
  code,
  message: `${code}: ${words} No request will be sent.`,
  ...(blockers ? { blockers } : {}),
});

function sessionBlock(status: string | null | undefined): Blocked | null {
  if (!status) return block('SESSION_NOT_FOUND', 'No session is loaded.');
  if (status === 'closed') return block('SESSION_CLOSED', 'The session is closed.');
  if (!RECON_SESSION_STATUSES.includes(status)) return block('SESSION_NOT_ACTIVE', `The session is ${status}, not active or reopened.`);
  return null;
}
const versionOk = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 1;

/** Bound students per the contract: union of Visit.studentIds and dismissals with this visitId. */
export function cancelBoundDismissals(visit: VisitDto, dismissals: readonly DismissalDto[]): DismissalDto[] {
  const ids = new Set(visit.studentIds ?? []);
  return dismissals.filter((d) => d.visitId === visit.visitId || ids.has(d.studentId));
}

const REASON_INDEPENDENT_BLOCKERS: readonly string[] = [
  'student_held',
  'batch_held',
  'physical_handoff_recorded',
  'release_committed',
  'staging_in_progress',
];
const STAGING_STATES = ['staging_requested', 'staging_acknowledged', 'ready_for_pickup'];
const NON_CAR_STATES = ['absent', 'dismissed_other_method'];

/** Snapshot-visible blockers in the contract's order (code, then studentId). Reservations are server-only. */
export function snapshotCancelBlockers(
  visit: VisitDto,
  dismissals: readonly DismissalDto[],
  reasonCode: VisitCancelReasonCode,
  batches: readonly BatchDto[] = [],
): Blocker[] {
  const bound = cancelBoundDismissals(visit, dismissals);
  const out: Blocker[] = [];
  const add = (code: string, d?: DismissalDto) => out.push(d ? { code, studentId: d.studentId } : { code });
  for (const d of bound) {
    if (d.state === 'held') add('student_held', d);
    if (d.state === 'handed_over') add('physical_handoff_recorded', d);
    if (d.state === 'release_authorized' || d.releaseCommitId != null) add('release_committed', d);
    if (STAGING_STATES.includes(d.state)) add('staging_in_progress', d);
    if (reasonCode === 'all_students_non_car' && !NON_CAR_STATES.includes(d.state)) add('student_not_non_car', d);
    if (reasonCode === 'false_detection' && d.state !== 'expected') add('student_not_expected', d);
  }
  if (batchOfVisit(visit.visitId, batches)?.state === 'held') add('batch_held');
  if (reasonCode === 'false_detection' && visit.disassociated !== true) add('not_disassociated');
  const order = (c: string) => (VISIT_CANCEL_BLOCKER_CODES as readonly string[]).indexOf(c);
  return out.sort((a, b) => order(a.code) - order(b.code) || (a.studentId ?? '').localeCompare(b.studentId ?? ''));
}

/** Reason the server would accept given the snapshot, or null when neither applies (Q-VC1: fail closed). */
export function suggestCancelReason(
  visit: VisitDto,
  dismissals: readonly DismissalDto[],
  batches: readonly BatchDto[] = [],
): VisitCancelReasonCode | null {
  for (const r of VISIT_CANCEL_REASON_CODES) if (snapshotCancelBlockers(visit, dismissals, r, batches).length === 0 && (r !== 'all_students_non_car' || cancelBoundDismissals(visit, dismissals).length > 0)) return r;
  return null;
}

export type VisitCancelPlan = { send: true; code: 'OK'; message: string; body: VisitCancelBody } | Blocked;

export function planVisitCancel(input: {
  roles: readonly string[];
  sessionStatus: string | null | undefined;
  visit: VisitDto;
  batches: readonly BatchDto[];
  dismissals: readonly DismissalDto[];
  reasonCode: string | null | undefined;
  offline?: boolean;
}): VisitCancelPlan {
  if (!canCancelVisits(input.roles)) return block('ROLE_DENIED', 'Visit cancel is rcc_operator only.');
  if (input.offline) return block('OFFLINE', 'Offline. Cancel is not queued.');
  const s = sessionBlock(input.sessionStatus);
  if (s) return s;
  const v = input.visit;
  if (v.state === 'pickup_resolved') return block('INVALID_TRANSITION', 'A pickup-resolved visit is not cancellable; exit it instead.');
  if (!VISIT_CANCEL_SOURCE_STATES.includes(v.state)) return block('INVALID_TRANSITION', `The visit is ${v.state}; it cannot be cancelled.`);
  if (!isVisitCancelReasonCode(input.reasonCode)) {
    // Reason-independent blockers (held student / batch, handoff, release, staging) are shown first.
    const always = snapshotCancelBlockers(v, input.dismissals, 'all_students_non_car', input.batches).filter((b) =>
      REASON_INDEPENDENT_BLOCKERS.includes(b.code),
    );
    if (always.length > 0) return block('INVALID_STATE', 'The visit cannot be cancelled.', always);
    return block('VALIDATION', 'Pick a cancel reason from the list.');
  }
  if (input.reasonCode === 'all_students_non_car' && cancelBoundDismissals(v, input.dismissals).length === 0) {
    return block('INVALID_STATE', 'student_not_non_car: the visit has no bound student (all_students_non_car needs at least one).');
  }
  const blockers = snapshotCancelBlockers(v, input.dismissals, input.reasonCode, input.batches);
  if (blockers.length > 0) return block('INVALID_STATE', 'The visit cannot be cancelled.', blockers);
  if (!versionOk(v.version)) return block('VERSION_REQUIRED', 'The visit has no server version. Refresh.');
  return {
    send: true,
    code: 'OK',
    message: `POST ${VISIT_CANCEL_PATH} with expectedVersion ${v.version}, reasonCode ${input.reasonCode} + Idempotency-Key. ${VISIT_CANCEL_EFFECT_NOTE}`,
    body: { expectedVersion: v.version, reasonCode: input.reasonCode },
  };
}

export type BatchDiscardPlan = { send: true; code: 'OK'; message: string; body: BatchDiscardBody } | Blocked;

export function planBatchDiscard(input: {
  roles: readonly string[];
  sessionStatus: string | null | undefined;
  batch: BatchDto;
  visits: readonly VisitDto[];
  offline?: boolean;
}): BatchDiscardPlan {
  if (!canDiscardBatches(input.roles)) return block('ROLE_DENIED', 'Batch discard is rcc_operator only.');
  if (input.offline) return block('OFFLINE', 'Offline. Discard is not queued.');
  const s = sessionBlock(input.sessionStatus);
  if (s) return s;
  const b = input.batch;
  if (!BATCH_DISCARD_SOURCE_STATES.includes(b.state)) {
    const why =
      b.state === 'held'
        ? 'it is held; a held batch has no terminal path (Q-A1) and the hold must be resolved first'
        : b.state === 'closed'
          ? 'it is already closed'
          : 'use begin clearing and close instead';
    return block('INVALID_TRANSITION', `The batch is ${b.state}; ${why}.`);
  }
  const live = (b.visitIds ?? []).filter((id) => input.visits.find((v) => v.visitId === id)?.state !== 'cancelled');
  if (live.length > 0) {
    return block('RECONCILIATION_INCOMPLETE', `${live.length} visit(s) in this batch are not cancelled (every member must be cancelled first).`);
  }
  if (!versionOk(b.version)) return block('VERSION_REQUIRED', 'The batch has no server version. Refresh.');
  return {
    send: true,
    code: 'OK',
    message: `POST ${BATCH_DISCARD_PATH} with expectedVersion ${b.version} + Idempotency-Key. ${BATCH_DISCARD_EFFECT_NOTE}`,
    body: { expectedVersion: b.version },
  };
}
