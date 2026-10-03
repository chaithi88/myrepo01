/**
 * TASK-P2-036 — school_admin grants exception_operator to one separate
 * synthetic user. expectedVersion comes from that user's GET /v1/me
 * membership.version. Oak userOakRcc is never the target.
 * This is not a role switcher and does not change resolve permissions.
 */
import { OAKRIDGE } from '../api/oakridge.js';
import type { MeResponse } from '../api/types.js';

/** Seeded Oak pickup_staff (P2-036b). Not Oak RCC. exception_operator is not seeded. */
export const SYNTHETIC_EXCEPTION_COVER_USER_ID = OAKRIDGE.actorSyntheticExceptionCover;

export const EXCEPTION_OPERATOR_ROLE = 'exception_operator' as const;

export function membershipVersionFromMe(
  me: Pick<MeResponse, 'memberships'> | null | undefined,
  schoolId: string,
): number | null {
  const row = me?.memberships.find((membership) => membership.schoolId === schoolId);
  const version = row?.version;
  if (typeof version !== 'number' || !Number.isInteger(version) || version < 1) return null;
  return version;
}

export interface ExceptionOperatorGrantBody {
  userId: string;
  schoolId: string;
  role: typeof EXCEPTION_OPERATOR_ROLE;
  reason: string;
  expectedVersion: number;
}

export type ExceptionOperatorGrantPlan =
  | {
      send: false;
      code: 'ROLE_DENIED' | 'TARGET_FORBIDDEN' | 'VERSION_UNAVAILABLE' | 'REASON_REQUIRED';
      message: string;
      userId: string;
    }
  | {
      send: true;
      code: 'OK';
      message: string;
      body: ExceptionOperatorGrantBody;
    };

/**
 * Build the membership POST, or refuse to send.
 * Version is read from the target membership on GET /v1/me. It is never defaulted.
 * userId is the separate cover identity only.
 */
export function planExceptionOperatorGrant(input: {
  signerRoles: readonly string[];
  schoolId: string;
  reason: string;
  targetMe: Pick<MeResponse, 'memberships'> | null | undefined;
  targetUserId?: string;
}): ExceptionOperatorGrantPlan {
  const userId = input.targetUserId ?? SYNTHETIC_EXCEPTION_COVER_USER_ID;
  if (userId === OAKRIDGE.actorRcc || userId !== SYNTHETIC_EXCEPTION_COVER_USER_ID) {
    return {
      send: false,
      code: 'TARGET_FORBIDDEN',
      userId,
      message:
        'This client assigns exception_operator only to the separate synthetic operator. Oak RCC is not granted that role. No membership request will be sent.',
    };
  }
  if (!input.signerRoles.includes('school_admin')) {
    return {
      send: false,
      code: 'ROLE_DENIED',
      userId,
      message: 'Only school_admin may assign roles. No membership request will be sent.',
    };
  }
  if (!input.reason.trim()) {
    return {
      send: false,
      code: 'REASON_REQUIRED',
      userId,
      message: 'Reason is required. No request sent.',
    };
  }
  const expectedVersion = membershipVersionFromMe(input.targetMe, input.schoolId);
  if (expectedVersion == null) {
    return {
      send: false,
      code: 'VERSION_UNAVAILABLE',
      userId,
      message:
        'Membership version was not on GET /v1/me for the separate operator. No request sent. A version is not invented.',
    };
  }
  return {
    send: true,
    code: 'OK',
    message: 'POST /v1/memberships with expectedVersion from GET /v1/me.',
    body: {
      userId,
      schoolId: input.schoolId,
      role: EXCEPTION_OPERATOR_ROLE,
      reason: input.reason.trim(),
      expectedVersion,
    },
  };
}

export function grantTargetsOakRcc(body: { userId?: string; role?: string } | null | undefined): boolean {
  return body?.userId === OAKRIDGE.actorRcc;
}

export async function submitExceptionOperatorGrant<T>(deps: {
  signerRoles: readonly string[];
  schoolId: string;
  reason: string;
  readTargetMe: () => Promise<MeResponse>;
  postGrant: (body: ExceptionOperatorGrantBody) => Promise<T>;
}): Promise<
  | { sent: false; plan: Extract<ExceptionOperatorGrantPlan, { send: false }> }
  | { sent: true; plan: Extract<ExceptionOperatorGrantPlan, { send: true }>; response: T }
> {
  let targetMe: MeResponse | null = null;
  const mayRead =
    deps.signerRoles.includes('school_admin') && deps.reason.trim().length > 0;
  if (mayRead) {
    try {
      targetMe = await deps.readTargetMe();
    } catch {
      targetMe = null;
    }
  }
  const plan = planExceptionOperatorGrant({
    signerRoles: deps.signerRoles,
    schoolId: deps.schoolId,
    reason: deps.reason,
    targetMe,
  });
  if (!plan.send) return { sent: false, plan };
  if (grantTargetsOakRcc(plan.body)) {
    return {
      sent: false,
      plan: {
        send: false,
        code: 'TARGET_FORBIDDEN',
        userId: plan.body.userId,
        message: 'Refusing to grant exception_operator to Oak RCC. No request sent.',
      },
    };
  }
  const response = await deps.postGrant(plan.body);
  return { sent: true, plan, response };
}
