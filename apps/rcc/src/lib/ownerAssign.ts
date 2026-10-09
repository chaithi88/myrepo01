/**
 * TASK-P2-048c / P2-048h: exception owner assign/reassign bound to P2-048a/b
 * POST /v1/exceptions/{exceptionId}/owner (assignExceptionOwner), with owner choices from the
 * P2-048e/f read GET /v1/exceptions/{exceptionId}/eligible-owners (listEligibleExceptionOwners).
 *
 * - Roles: school_admin or exception_operator only. Everyone else sees the owner read-only.
 * - Body: exactly {expectedVersion, ownerUserId, reason}. expectedVersion is the server
 *   ExceptionCase.version; the client never invents one.
 * - Owner choices (P2-048h): exactly the server's `eligibleOwners` list, in the order returned,
 *   each shown with displayName and roles. No client filtering, adding, or reordering (the
 *   contract guarantees no order and defines no filters). The P2-048c self-only (GET /v1/me) path
 *   is removed. An empty list is shown as "no eligible owners"; the signed-in user is NOT added,
 *   because the server is authoritative on eligibility. Only school_admin / exception_operator
 *   fetch it (same callers as the owner route); others never call it.
 * - Reason: the contract's shape, a required free-text string (AssignExceptionOwnerRequest.reason:
 *   type string, minLength 1, "Not custody text"). openapi.yaml defines no maxLength and the server
 *   validator (exceptionsService.requireReason) has no length check, so the RCC enforces none.
 *   The server rejects a non-string or whitespace-only value (422 REASON_REQUIRED) but stores the
 *   reason exactly as sent (it does not trim), so the RCC blocks blank/whitespace-only input and
 *   otherwise sends the text as typed, untrimmed.
 * - Idempotency-Key: one per submit attempt, reused on retry of the same attempt.
 */
import type { AssignExceptionOwnerBody, EligibleExceptionOwnerDto } from '../api/types.js';
import type { ExceptionCaseView } from './exceptions.js';
import { explainServerCode } from './serverCodes.js';

export const OWNER_ASSIGN_ROLES = ['school_admin', 'exception_operator'] as const;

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

export const NO_ELIGIBLE_OWNERS =
  'No eligible owners were returned by the server for this case, so nothing can be assigned. The RCC does not add anyone itself.';

export const OWNERS_NOT_LOADED =
  'The eligible-owner list has not been read from the server yet. No request will be sent.';

export const OWNER_READ_ONLY =
  'Only school_admin or exception_operator can assign or reassign the owner. The owner is shown read-only. No request will be sent.';

/** One entry of GET /v1/exceptions/{id}/eligible-owners, shown as returned. */
export interface OwnerChoice {
  userId: string;
  displayName: string | null;
  roles: string[];
  label: string;
}

export function canAssignOwner(roles: readonly string[]): boolean {
  return roles.some((r) => (OWNER_ASSIGN_ROLES as readonly string[]).includes(r));
}

/** Whether the RCC may call eligible-owners for this case (same callers as the owner route). */
export function shouldFetchEligibleOwners(roles: readonly string[], item: Pick<ExceptionCaseView, 'source'>): boolean {
  return canAssignOwner(roles) && item.source === 'exception_api';
}

export function ownerChoiceLabel(owner: EligibleExceptionOwnerDto): string {
  const name = owner.displayName ?? `(no display name) ${owner.userId}`;
  return `${name} · ${owner.roles.length ? owner.roles.join(', ') : 'no staff roles listed'}`;
}

/** Exactly the server list, same order, no filtering or additions. */
export function ownerChoicesFromEligible(list: readonly EligibleExceptionOwnerDto[]): OwnerChoice[] {
  return list.map((o) => ({ userId: o.userId, displayName: o.displayName, roles: [...o.roles], label: ownerChoiceLabel(o) }));
}

/**
 * 403/404 from eligible-owners in plain words, code first. A 404 is a missing or other-school
 * case, never an empty list.
 */
export function explainEligibleOwnersError(status: number, code: string, message?: string): string {
  if (status === 404) {
    return `${explainServerCode(code || 'NOT_FOUND', message)} The case was not found in this school (unknown id or another school). This is not an empty owner list.`;
  }
  if (status === 403) {
    return `${explainServerCode(code || 'ROLE_DENIED', message)} Only school_admin or exception_operator can read eligible owners.`;
  }
  return explainServerCode(code, message, 'The eligible-owner list could not be read.');
}

export type OwnerAssignPlan =
  | { send: true; code: 'OK'; message: string; path: string; body: AssignExceptionOwnerBody }
  | {
      send: false;
      code:
        | 'ROLE_DENIED'
        | 'NOT_SERVER_CASE'
        | 'VERSION_REQUIRED'
        | 'OWNERS_NOT_LOADED'
        | 'NO_ELIGIBLE_OWNERS'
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
  /** Server eligible-owners list; null when not (yet) read. */
  choices: readonly OwnerChoice[] | null;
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
  if (input.choices === null) {
    return { send: false, code: 'OWNERS_NOT_LOADED', message: OWNERS_NOT_LOADED };
  }
  if (input.choices.length === 0) {
    return { send: false, code: 'NO_ELIGIBLE_OWNERS', message: NO_ELIGIBLE_OWNERS };
  }
  if (!input.ownerUserId) {
    return { send: false, code: 'OWNER_REQUIRED', message: 'Choose an owner. No request will be sent.' };
  }
  if (!input.choices.some((c) => c.userId === input.ownerUserId)) {
    return {
      send: false,
      code: 'OWNER_NOT_OFFERED',
      message: 'That person is not on the server’s eligible-owner list for this case. No request will be sent.',
    };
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
