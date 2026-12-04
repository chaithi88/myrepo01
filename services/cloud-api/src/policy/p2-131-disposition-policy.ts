/**
 * P2-131b/c fail-closed policy defaults (ADR-014 Q1 / Q2 / Q3).
 *
 * Isolated in this one file so a later Chandra answer is a small, reviewable change
 * here rather than a hunt through routes and services. These are contract defaults,
 * not final policy: Q1, Q2 and Q3 were asked of Chandra via Coordinator and are OPEN.
 *
 * Q1 OPEN — May school_admin and/or rcc_operator also record absent / bus / walker?
 *   Default: classroom_staff only. Every other role is 403 ROLE_DENIED.
 *
 * Q2 OPEN — Who, if anyone, may correct a wrong disposition?
 *   Default: no correction route exists; terminal rows stay terminal; session
 *   reopen does not revert or re-provision (session close/reopen is reused
 *   unchanged and must stay that way).
 *
 * Q3 OPEN — Method differs from the live pickup plan, or there is no plan?
 *   Default: refuse 409 METHOD_MISMATCH and use the existing plan-change workflow.
 *   A row already bound to a car visit (visit_id not null) is also METHOD_MISMATCH.
 */
export const DISPOSITION_RECORD_ROLES = ['classroom_staff'] as const;

/** Allowed source states for mark-absent and dismiss-other-method (service-level narrowing). */
export const DISPOSITION_SOURCE_STATES = ['expected', 'staging_requested'] as const;

/** Bound-dismissal set that visit exit requires (INV-07). */
export const VISIT_EXIT_TERMINAL_STATES = [
  'handed_over',
  'absent',
  'dismissed_other_method',
] as const;

export const METHOD_MISMATCH_CODE = 'METHOD_MISMATCH';
export const METHOD_MISMATCH_MESSAGE =
  'Method does not match the live pickup plan for this date';

export const DISPOSITION_AUDIT_REASONS = {
  absent: 'marked_absent',
  bus: 'dismissed_bus',
  walker: 'dismissed_walker',
} as const;

export const VEHICLE_OR_RELEASE_FIELD_KEYS = [
  'visitId',
  'batchId',
  'vehicleId',
  'plate',
  'licensePlate',
  'laneId',
  'observationId',
  'rfidTag',
  'opaqueToken',
  'qrPayload',
  'presentationId',
  'reservationId',
  'releaseCommitId',
  'delegationId',
  'driverPersonId',
  'guardianUserId',
  'receivingStaffId',
] as const;

export function isDispositionSourceState(state: string): boolean {
  return (DISPOSITION_SOURCE_STATES as readonly string[]).includes(state);
}

export function isVisitExitTerminalState(state: string): boolean {
  return (VISIT_EXIT_TERMINAL_STATES as readonly string[]).includes(state);
}
