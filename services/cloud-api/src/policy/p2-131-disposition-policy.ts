/**
 * P2-131b/c disposition policy (ADR-014 Q1 / Q2 / Q3).
 *
 * Q1, Q2 and Q3 were approved by Chandra on 2026-12-03 7:47 PM CT, as reported
 * by Coordinator (t529s2288). Local synthetic only.
 *
 * Q1 approved — school_admin may record absent / bus / walker at school scope
 * (required closed reasonCode). classroom_staff remains assigned-classroom
 * only (reasonCode optional). Every other role is 403 ROLE_DENIED.
 *
 * Q2 approved — school_admin may revert an absent / bus / walker disposition
 * via POST /v1/dismissals/:dismissalId/revert. No extra safeguards (Q-C10
 * pending). classroom_staff and rcc_operator are 403 ROLE_DENIED.
 *
 * Q3 approved — Method differs from the live pickup plan, or there is no plan?
 * Refuse 409 METHOD_MISMATCH and use the existing plan-change workflow.
 * A row already bound to a car visit (visit_id not null) is also METHOD_MISMATCH
 * for dismiss-other-method. No admin override.
 */
import { ApiError } from '../util/errors.js';

export const DISPOSITION_RECORD_ROLES = ['classroom_staff', 'school_admin'] as const;

export const DISPOSITION_REVERT_ROLES = ['school_admin'] as const;

export const DISPOSITION_STAFF_REASON_CODES = [
  'parent_contacted_school',
  'school_record',
  'classroom_report',
  'other_documented',
] as const;

export const DISPOSITION_REVERT_REASON_CODES = ['recorded_in_error', 'plan_changed'] as const;

export type DispositionStaffReasonCode = (typeof DISPOSITION_STAFF_REASON_CODES)[number];
export type DispositionRevertReasonCode = (typeof DISPOSITION_REVERT_REASON_CODES)[number];
export type DispositionRecordRole = (typeof DISPOSITION_RECORD_ROLES)[number];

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

export function isStaffReasonCode(value: unknown): value is DispositionStaffReasonCode {
  return (
    typeof value === 'string' &&
    (DISPOSITION_STAFF_REASON_CODES as readonly string[]).includes(value)
  );
}

export function isRevertReasonCode(value: unknown): value is DispositionRevertReasonCode {
  return (
    typeof value === 'string' &&
    (DISPOSITION_REVERT_REASON_CODES as readonly string[]).includes(value)
  );
}

/** Prefer school_admin when both record roles are present. */
export function dispositionRecordRole(roles: readonly string[]): DispositionRecordRole | null {
  if (roles.includes('school_admin')) return 'school_admin';
  if (roles.includes('classroom_staff')) return 'classroom_staff';
  return null;
}

/** Assigned-classroom check is skipped for school_admin (still school-scoped). */
export function requiresAssignedClassroom(roles: readonly string[]): boolean {
  return dispositionRecordRole(roles) === 'classroom_staff';
}

/**
 * reasonCode is required for school_admin on record routes (422 VALIDATION if
 * missing or not in the closed enum). Optional for classroom_staff; if present
 * it must be in the enum. Existing `{expectedVersion}` bodies stay valid for classroom.
 */
export function readRecordReasonCode(
  body: Record<string, unknown>,
  roles: readonly string[],
): DispositionStaffReasonCode | undefined {
  const role = dispositionRecordRole(roles);
  const present = Object.prototype.hasOwnProperty.call(body, 'reasonCode');
  if (!present || body.reasonCode === undefined) {
    if (role === 'school_admin') {
      throw new ApiError(422, 'VALIDATION', 'reasonCode is required for school_admin');
    }
    return undefined;
  }
  if (!isStaffReasonCode(body.reasonCode)) {
    throw new ApiError(422, 'VALIDATION', 'reasonCode must be a closed staff reason code');
  }
  return body.reasonCode;
}

export function readRevertReasonCode(body: Record<string, unknown>): DispositionRevertReasonCode {
  if (!Object.prototype.hasOwnProperty.call(body, 'reasonCode') || body.reasonCode === undefined) {
    throw new ApiError(422, 'VALIDATION', 'reasonCode is required');
  }
  if (!isRevertReasonCode(body.reasonCode)) {
    throw new ApiError(422, 'VALIDATION', 'reasonCode must be recorded_in_error or plan_changed');
  }
  return body.reasonCode;
}
