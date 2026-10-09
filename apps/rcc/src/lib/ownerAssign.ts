/**
 * TASK-P2-048c: exception owner assign/reassign bound to P2-048a/b
 * POST /v1/exceptions/{exceptionId}/owner (assignExceptionOwner).
 *
 * - Roles: school_admin or exception_operator only. Everyone else sees the owner read-only.
 * - Body: exactly {expectedVersion, ownerUserId, reason}. expectedVersion is the server
 *   ExceptionCase.version; the client never invents one.
 * - Owner choices: only staff the RCC can already confirm as active at this school through a
 *   contracted read. a505fec has no staff-directory / membership list route, so the only such
 *   person is the signed-in user (GET /v1/me resolves only an active user with an active
 *   membership at X-School-Id). Picking anyone else is blocked visibly (STAFF_READ_GAP).
 * - Reason: the contract's shape, a required free-text string (AssignExceptionOwnerRequest.reason:
 *   type string, minLength 1, "Not custody text"). openapi.yaml defines no maxLength and the server
 *   validator (exceptionsService.requireReason) has no length check, so the RCC enforces none.
 *   The server rejects a non-string or whitespace-only value (422 REASON_REQUIRED) but stores the
 *   reason exactly as sent (it does not trim), so the RCC blocks blank/whitespace-only input and
 *   otherwise sends the text as typed, untrimmed.
 * - Idempotency-Key: one per submit attempt, reused on retry of the same attempt.
 */
import type { AssignExceptionOwnerBody, MeResponse } from '../api/types.js';
import type { ExceptionCaseView } from './exceptions.js';
import { explainServerCode } from './serverCodes.js';

export const OWNER_ASSIGN_ROLES = ['school_admin', 'exception_operator'] as const;

/** Staff roles (cloud-api auth/roles.ts staff set; guardian / device_adapter are not staff). */
export const STAFF_ROLES = [
  'school_admin',
  'rcc_operator',
  'classroom_staff',
  'pickup_staff',
  'enhanced_verifier',
  'exception_operator',
] as const;

/** E1 helper text shown with the reason field (exact wording). */
export const OWNER_REASON_HELP = 'Operational reason only, no custody details';

/** The contract and server define no reason length limit (see header). */
export const OWNER_REASON_MAX_LENGTH: number | null = null;

/** Mirrors the server check: blank or whitespace-only is REASON_REQUIRED. */
export function ownerReasonMissing(reason: string): boolean {
  return reason.trim().length === 0;
}

export const OWNER_GRANTS_NOTHING =
  'Ownership does not grant release authority, roles, or self-approval: the owner cannot approve this case’s secondary review. Assigning an owner does not resolve the case, clear a hold, or confirm handoff.';

export const STAFF_READ_GAP =
  'No contracted same-school staff list exists on this build (no staff-directory or membership read route). The RCC can only confirm the signed-in user as active staff at this school (GET /v1/me), so other staff cannot be picked here. Picking another person stays blocked until a staff read route is contracted.';

export const OWNER_READ_ONLY =
  'Only school_admin or exception_operator can assign or reassign the owner. The owner is shown read-only. No request will be sent.';

export interface OwnerChoice {
  userId: string;
  label: string;
  source: 'GET /v1/me';
}

export function canAssignOwner(roles: readonly string[]): boolean {
  return roles.some((r) => (OWNER_ASSIGN_ROLES as readonly string[]).includes(r));
}

/** Owner choices from contracted reads only: the signed-in user if active staff at this school. */
export function ownerChoicesFromMe(me: MeResponse | null, schoolId: string): OwnerChoice[] {
  if (!me) return [];
  const membership = me.memberships.find((m) => m.schoolId === schoolId);
  if (!membership) return [];
  if (!membership.roles.some((r) => (STAFF_ROLES as readonly string[]).includes(r))) return [];
  return [{ userId: me.actorId, label: `Me (${me.displayName || me.actorId})`, source: 'GET /v1/me' }];
}

export type OwnerAssignPlan =
  | { send: true; code: 'OK'; message: string; path: string; body: AssignExceptionOwnerBody }
  | {
      send: false;
      code:
        | 'ROLE_DENIED'
        | 'NOT_SERVER_CASE'
        | 'VERSION_REQUIRED'
        | 'OWNER_REQUIRED'
        | 'OWNER_NOT_OFFERED'
        | 'ALREADY_OWNER'
        | 'REASON_REQUIRED'
        | 'OFFLINE';
      message: string;
    };

export function planOwnerAssign(input: {
  roles: readonly string[];
  item: ExceptionCaseView;
  ownerUserId: string;
  reason: string;
  choices: readonly OwnerChoice[];
  offline?: boolean;
}): OwnerAssignPlan {
  if (!canAssignOwner(input.roles)) return { send: false, code: 'ROLE_DENIED', message: OWNER_READ_ONLY };
  if (input.item.source !== 'exception_api') {
    return {
      send: false,
      code: 'NOT_SERVER_CASE',
      message: 'This row is derived from dismissal state, not a server exception case. No request will be sent.',
    };
  }
  if (input.offline) {
    return { send: false, code: 'OFFLINE', message: 'Offline. The assignment is not queued. No request will be sent.' };
  }
  const version = input.item.version;
  if (typeof version !== 'number' || !Number.isInteger(version) || version < 1) {
    return {
      send: false,
      code: 'VERSION_REQUIRED',
      message: `${explainServerCode('VERSION_REQUIRED')} The client does not invent a version. No request will be sent.`,
    };
  }
  if (!input.ownerUserId) {
    return { send: false, code: 'OWNER_REQUIRED', message: 'Choose an owner. No request will be sent.' };
  }
  if (!input.choices.some((c) => c.userId === input.ownerUserId)) {
    return { send: false, code: 'OWNER_NOT_OFFERED', message: `${STAFF_READ_GAP} No request will be sent.` };
  }
  if (input.item.ownerUserId && input.item.ownerUserId === input.ownerUserId) {
    return { send: false, code: 'ALREADY_OWNER', message: 'That person already owns this case. No request will be sent.' };
  }
  // Sent as typed: the server does not trim the stored reason.
  const reason = input.reason;
  if (ownerReasonMissing(reason)) {
    return {
      send: false,
      code: 'REASON_REQUIRED',
      message: `${explainServerCode('REASON_REQUIRED')} No request will be sent.`,
    };
  }
  return {
    send: true,
    code: 'OK',
    message: `POST /v1/exceptions/{exceptionId}/owner at server version ${version}. ${OWNER_GRANTS_NOTHING}`,
    path: `/v1/exceptions/${encodeURIComponent(input.item.exceptionId)}/owner`,
    body: { expectedVersion: version, ownerUserId: input.ownerUserId, reason },
  };
}

/**
 * One submit attempt. The Idempotency-Key is generated when the attempt starts and reused when
 * the same attempt (same case + same body) is retried after a transport failure or 5xx, so the
 * server can replay its stored 200 instead of writing twice. A definitive server answer (2xx,
 * 4xx, 409) ends the attempt; the next submit gets a new key.
 */
export interface OwnerAttempt {
  key: string;
  fingerprint: string;
  open: boolean;
}

export function ownerFingerprint(exceptionId: string, body: AssignExceptionOwnerBody): string {
  return JSON.stringify([exceptionId, body.expectedVersion, body.ownerUserId, body.reason]);
}

export function nextOwnerAttempt(
  prev: OwnerAttempt | null,
  exceptionId: string,
  body: AssignExceptionOwnerBody,
  newKey: () => string = () => `exception-owner-${crypto.randomUUID()}`,
): OwnerAttempt {
  const fingerprint = ownerFingerprint(exceptionId, body);
  if (prev && prev.open && prev.fingerprint === fingerprint) return prev;
  return { key: newKey(), fingerprint, open: true };
}

/** Whether a failure leaves the attempt open for a same-key retry. */
export function ownerAttemptRetryable(err: { status?: number; code?: string } | null): boolean {
  if (!err) return false;
  if (err.code === 'OFFLINE' || err.status === 0) return true;
  return typeof err.status === 'number' && err.status >= 500;
}

export function explainOwnerError(code: string, message?: string): string {
  return explainServerCode(code, message);
}

export function ownerSuccessText(input: {
  previousOwnerUserId: string | null;
  newOwnerUserId: string;
  ownerName: string | null;
  version: number;
}): string {
  const who = input.ownerName ? `${input.ownerName} (${input.newOwnerUserId})` : input.newOwnerUserId;
  const prev = input.previousOwnerUserId ?? 'none';
  return `Owner is now ${who}; previous owner ${prev}. Case version ${input.version}. ${OWNER_GRANTS_NOTHING}`;
}
