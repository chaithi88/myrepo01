/**
 * P2-124 / P2-120a ADR-013 item 15: return a committed-but-not-handed-over student to class.
 *
 * Contract (openapi on b0c8bcd9): POST /dismissals/{dismissalId}/return-to-class
 *   Body: { expectedVersion, reason, responsibleStaffId } (ReturnToClassRequest)
 *   Headers: X-School-Id, Idempotency-Key
 *   Roles: classroom_staff | pickup_staff (school-scoped). Others 403 ROLE_DENIED.
 *   Precondition: state release_authorized; handed_over → 409 HANDOFF_ALREADY_CONFIRMED.
 *   Effect: invalidate outstanding release permission; fresh auth required afterward.
 *
 * Backend P2-123d implements the route. Until the live server answers 200, real-API tests
 * report PENDING (capability probe). The RCC wires the exact contract path and body — no
 * invented fields. Never call guardian-only routes. RG-016 stays open.
 */
import type { DismissalDto } from '../api/types.js';

/** OpenAPI on base b0c8bcd9 defines POST /dismissals/{id}/return-to-class. */
export const RETURN_TO_CLASS_ROUTE_IN_CONTRACT = true;

export const RETURN_TO_CLASS_PATH = '/v1/dismissals/{dismissalId}/return-to-class';

export const RETURN_TO_CLASS_ROLES = ['classroom_staff', 'pickup_staff'] as const;

export const RETURN_TO_CLASS_AFTER_NOTE =
  'After return to class: prior release permission is invalid. Fresh authorization checks are required before another pickup attempt. Completed physical handoffs are never reset.';

export const RETURN_TO_CLASS_HANDED_OVER_BLOCK =
  'HANDOFF_ALREADY_CONFIRMED: Physical handoff already recorded. Return to class is never offered for a handed-over student. Nothing will be sent.';

export const RETURN_TO_CLASS_PENDING_NOTE =
  'Return to class is contracted (P2-120a) but Backend P2-123d has not implemented it on this server yet. The control stays available to plan; the live call reports PENDING until the server answers.';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function isReturnToClassCandidate(d: Pick<DismissalDto, 'state'>): boolean {
  return d.state === 'release_authorized';
}

export function canRoleReturnToClass(roles: readonly string[]): boolean {
  return RETURN_TO_CLASS_ROLES.some((r) => roles.includes(r));
}

export type ReturnToClassBody = {
  expectedVersion: number;
  reason: string;
  responsibleStaffId: string;
};

export type ReturnToClassPlan =
  | {
      send: true;
      code: 'OK';
      message: string;
      path: string;
      body: ReturnToClassBody;
    }
  | {
      send: false;
      code:
        | 'ROLE_DENIED'
        | 'NOT_ELIGIBLE'
        | 'HANDED_OVER'
        | 'REASON_REQUIRED'
        | 'RESPONSIBLE_STAFF_REQUIRED'
        | 'RESPONSIBLE_STAFF_INVALID'
        | 'VERSION_REQUIRED'
        | 'OFFLINE';
      message: string;
    };

export function planReturnToClass(input: {
  dismissal: Pick<DismissalDto, 'state' | 'version' | 'dismissalId'>;
  reason: string;
  responsibleStaffId: string;
  roles?: readonly string[];
  offline?: boolean;
}): ReturnToClassPlan {
  if (input.dismissal.state === 'handed_over') {
    return { send: false, code: 'HANDED_OVER', message: RETURN_TO_CLASS_HANDED_OVER_BLOCK };
  }
  if (!isReturnToClassCandidate(input.dismissal)) {
    return {
      send: false,
      code: 'NOT_ELIGIBLE',
      message:
        'NOT_ELIGIBLE: return to class is only for a committed (release authorized) student who has not been handed over. No request will be sent.',
    };
  }
  if (input.roles && !canRoleReturnToClass(input.roles)) {
    return {
      send: false,
      code: 'ROLE_DENIED',
      message:
        'ROLE_DENIED: return to class requires classroom_staff or pickup_staff at this school. No request will be sent.',
    };
  }
  if (input.offline) {
    return { send: false, code: 'OFFLINE', message: 'Offline. Return to class is not queued. No request will be sent.' };
  }
  if (
    !Number.isInteger(input.dismissal.version) ||
    input.dismissal.version < 1
  ) {
    return {
      send: false,
      code: 'VERSION_REQUIRED',
      message: 'VERSION_REQUIRED: expectedVersion must be the server dismissal version. No request will be sent.',
    };
  }
  const reason = input.reason?.trim() ?? '';
  if (!reason) {
    return {
      send: false,
      code: 'REASON_REQUIRED',
      message: 'REASON_REQUIRED: enter a return-to-class reason. No request will be sent.',
    };
  }
  const staff = input.responsibleStaffId?.trim() ?? '';
  if (!staff) {
    return {
      send: false,
      code: 'RESPONSIBLE_STAFF_REQUIRED',
      message:
        'RESPONSIBLE_STAFF_REQUIRED: name the responsible staff member (active staff at this school). No request will be sent.',
    };
  }
  if (!UUID_RE.test(staff)) {
    return {
      send: false,
      code: 'RESPONSIBLE_STAFF_INVALID',
      message: 'RESPONSIBLE_STAFF_INVALID: responsible staff must be a staff user id. No request will be sent.',
    };
  }
  return {
    send: true,
    code: 'OK',
    message: `POST ${RETURN_TO_CLASS_PATH} with expectedVersion + Idempotency-Key. ${RETURN_TO_CLASS_AFTER_NOTE}`,
    path: `/v1/dismissals/${encodeURIComponent(input.dismissal.dismissalId)}/return-to-class`,
    body: {
      expectedVersion: input.dismissal.version,
      reason,
      responsibleStaffId: staff,
    },
  };
}
