/**
 * P2-124 (Chandra decision 15): return a committed-but-not-handed-over student to class with a
 * recorded reason + named responsible staff. Before another pickup attempt the outstanding release
 * permission must be invalidated and fresh authorization required. Never reset/erase an actual
 * physical handoff — the control is never shown for `handed_over`.
 *
 * GAP: no return-to-class route is in OpenAPI on main 501fe3e2. Domain today allows
 * `return_to_classroom` from ready_for_pickup / held / staging_acknowledged, but NOT from
 * `release_authorized` (the committed state Chandra named). Backend P2-123d is expected to land
 * the route + domain transition. Until the path appears in the contract, the RCC leaves the
 * control disabled with a clear "not yet available" state and does not invent an endpoint path
 * or POST. No guardian-only routes. RG-016 stays open.
 */
import type { DismissalDto } from '../api/types.js';

/** OpenAPI on this base has no return-to-class operation. Do not invent a path. */
export const RETURN_TO_CLASS_ROUTE_IN_CONTRACT = false;

export const RETURN_TO_CLASS_NOT_AVAILABLE =
  'Return to class is not yet available: no return-to-class route is in the OpenAPI contract on this base (Backend P2-123d pending). The control stays disabled. Nothing will be sent.';

export const RETURN_TO_CLASS_AFTER_NOTE =
  'After return to class: prior release permission is invalid. Fresh authorization checks are required before another pickup attempt. Completed physical handoffs are never reset.';

export const RETURN_TO_CLASS_HANDED_OVER_BLOCK =
  'Return to class is never offered for a handed-over student. A physical handoff is not reset or erased.';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/**
 * Chandra: committed (release_authorized) but NOT handed over.
 * Domain today also allows ready_for_pickup / held; those stay out of the RCC affordance until
 * the contracted route lands, so we do not widen beyond the approved committed case.
 */
export function isReturnToClassCandidate(d: Pick<DismissalDto, 'state'>): boolean {
  return d.state === 'release_authorized';
}

export type ReturnToClassPlan =
  | {
      send: false;
      code:
        | 'NOT_AVAILABLE'
        | 'NOT_ELIGIBLE'
        | 'HANDED_OVER'
        | 'REASON_REQUIRED'
        | 'RESPONSIBLE_STAFF_REQUIRED'
        | 'RESPONSIBLE_STAFF_INVALID'
        | 'OFFLINE';
      message: string;
    }
  | {
      // Reserved for when P2-123d lands the route in OpenAPI. Never true while
      // RETURN_TO_CLASS_ROUTE_IN_CONTRACT is false.
      send: true;
      code: 'OK';
      message: string;
      body: { expectedVersion: number; reason: string; responsibleStaffId: string };
    };

export function planReturnToClass(input: {
  dismissal: Pick<DismissalDto, 'state' | 'version' | 'dismissalId'>;
  reason: string;
  responsibleStaffId: string;
  offline?: boolean;
  /** Probe: set true only when a live OpenAPI/capability check found the route. */
  routeAvailable?: boolean;
}): ReturnToClassPlan {
  const routeOk = input.routeAvailable === true && RETURN_TO_CLASS_ROUTE_IN_CONTRACT;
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
  if (input.offline) {
    return { send: false, code: 'OFFLINE', message: 'Offline. Return to class is not queued. No request will be sent.' };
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
  if (!routeOk) {
    return { send: false, code: 'NOT_AVAILABLE', message: RETURN_TO_CLASS_NOT_AVAILABLE };
  }
  // Unreachable while RETURN_TO_CLASS_ROUTE_IN_CONTRACT is false — kept so the shape is ready.
  return {
    send: true,
    code: 'OK',
    message: `Return to class planned. ${RETURN_TO_CLASS_AFTER_NOTE}`,
    body: {
      expectedVersion: input.dismissal.version,
      reason,
      responsibleStaffId: staff,
    },
  };
}
