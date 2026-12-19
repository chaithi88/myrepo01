/**
 * Readable reasons for server codes on the db97209 cloud-api (P2-042 + P2-042d).
 * Codes are always shown by name first; copy never claims a hold cleared, a case resolved,
 * or a student collected.
 */
export const SERVER_CODE_COPY: Record<string, string> = {
  // B1 proposal / approval (P2-042d)
  PROPOSAL_SERVER_OWNED:
    'The proposal, its proposer, and its digest are stored by the server. Approve the stored proposal by id only.',
  EVIDENCE_REVISION_SERVER_OWNED:
    'The evidence revision is assigned by the server. The client never sends one.',
  PROPOSAL_NOT_FOUND: 'There is no stored proposal with that id on this case. Reload the review.',
  PROPOSAL_SUPERSEDED:
    'That proposal was replaced by a newer revision. Its approvals no longer count. Reload and review the current proposal.',
  SECONDARY_APPROVAL_STALE:
    'The proposal or evidence revision changed after approval. A new approval of the current proposal is required.',
  SECONDARY_APPROVAL_REQUIRED: 'A different eligible person must approve the current proposal first.',
  SECONDARY_APPROVAL_INVALID:
    'No still-valid approval by an independent, currently eligible reviewer matches the current proposal.',
  RESOLVER_IS_APPROVER: 'The person who approved cannot also resolve this case.',
  SELF_APPROVAL_FORBIDDEN:
    'The approver cannot be the proposer, the case creator, or the case owner. A different eligible person must approve.',
  NO_ELIGIBLE_REVIEWER:
    'No independent person at this school currently holds exception_operator or school_admin. Approval is blocked.',
  SECONDARY_REVIEW_NOT_APPLICABLE:
    'Secondary review applies only to custody_restriction and staff_disagreement.',
  ALREADY_RESOLVED: 'The case is already resolved.',
  BREAK_GLASS_FORBIDDEN: 'Break-glass is not accepted.',
  EVIDENCE_REGISTRY_UNAVAILABLE: 'Evidence ids are rejected because there is no evidence registry.',
  RESOLUTION_FORBIDDEN: 'That resolution is never allowed.',
  RESTRICTION_DETAIL_FORBIDDEN: 'Custody text is not accepted.',
  // A2 close / reopen
  // PRD-009.2: the remaining students are rendered from details (src/lib/remainingStudents.ts,
  // contract DispositionIncompleteError, frozen at 3e45faa). On 1fe6030 the server sends no details
  // (sessionService.ts:428-433), so this generic copy shows until Backend P2-094 lands. The
  // message string is never parsed.
  DISPOSITION_INCOMPLETE: 'A student has no terminal disposition yet.',
  HELD_STAFF_REQUIRED: 'A held student needs named responsible staff (set on the hold).',
  RECONCILIATION_INCOMPLETE:
    'The server found a visit that is not exited or cancelled, or a batch that is not closed. Reconciliation is computed by the server from those rows; no typed id can satisfy it.',
  ACKNOWLEDGEMENT_INCOMPLETE: 'Each unresolved case needs a named owner and exactly one acknowledgement.',
  ALREADY_CLOSED: 'The session is already closed.',
  NOT_CLOSED: 'Only a closed session can be reopened.',
  INVALID_STATE: 'The session is not in a state that allows this action.',
  // P2-124 / P2-114a preferred name for competing same-date session start (Backend P2-123d).
  SESSION_DATE_ACTIVE:
    'An active session already exists for this school date.',
  ALREADY_ACTIVE:
    'An active session already exists for this school date.',
  IDEMPOTENCY_CONFLICT: 'This idempotency key was already used with a different body.',
  REASON_REQUIRED: 'A reason is required. A blank or spaces-only reason is not accepted.',
  CLOSE_EFFECT_FORBIDDEN: 'Close and reopen do not clear holds, resolve cases, or mark collected.',
  SESSION_NOT_FOUND: 'Session not found in this school.',
  // Shared
  STALE_VERSION:
    'The record changed since it was loaded. Refresh to get the current version. Not retried automatically.',
  VERSION_REQUIRED: 'No server version was sent. Refresh before trying again.',
  ROLE_DENIED: 'The signed-in role may not do this.',
  VALIDATION: 'The request was rejected as invalid.',
  // C3 / visits / batches
  WORKFLOW_TARGET_MISSING:
    'mismatched_tag_plate needs the case visit in this session, still detected or needing resolution, with its server version.',
  VISIT_DISASSOCIATED:
    'This visit observation was disassociated (a recorded visit disassociation, not an exception resolution). It cannot be batched, staged, authorized to exit, or handed off. No re-link workflow exists, so the visit stays blocked.',
  // P2-086 (R-2): handoff association check, which the server runs before VISIT_DISASSOCIATED.
  // P2-118r (contract P2-097s, server P2-115b / NF-18): at most one release per student per school
  // date. On the routes the RCC calls (handoff, confirm-physical-handoff) this code has only this
  // meaning. A refusal, not a version conflict: a retry gets the same 409 and nothing changed.
  ALREADY_CONSUMED: 'Already released today. This student already has a release on this school date.',
  NOT_ASSOCIATED:
    'This student is not associated with that visit in this session, so the handoff was refused. Nothing changed. Refresh to see the current state.',
  // P2-086 (R-1) / P2-088 (D3): Enhanced handoff refusals (403). Party-neutral: the committed
  // release can belong to a guardian or a delegate party. These are refusals, not role denials.
  AUTHORIZATION_INVALID:
    'Handoff refused: the server found no committed Enhanced release for this student at this visit (guardian or delegate party), or the party is no longer eligible. This is not a role problem. Nothing changed. The RCC does not reserve or commit a release.',
  DRIVER_VERIFICATION_REQUIRED:
    'Handoff refused: Enhanced Security needs a driver verification recorded on this visit first. This is not a role problem. Nothing changed.',
  // Exception owner (P2-048a/b)
  OWNER_NOT_ELIGIBLE:
    'The chosen owner is not an active staff member with a staff membership at this school. Nothing changed.',
  IDEMPOTENCY_KEY_MISSING: 'The request had no Idempotency-Key header and was refused.',
  NOT_FOUND: 'Not found in this school (unknown id or another school).',
  RESOLUTION_NOT_ALLOWED: 'No resolution action is offered for this exception type.',
  RESOLUTION_ACTION_BLOCKED: 'The mapped action is blocked because its workflow is missing.',
  EVIDENCE_REQUIRED: 'Approved evidence is required and no evidence registry exists.',
  RESPONSIBLE_STAFF_INVALID: 'Responsible staff must be active staff at this school.',
  // P2-120a / ADR-013 (Chandra 2026-11-07)
  REASON_EXPLANATION_REQUIRED: 'Other requires a meaningful explanation.',
  STUDENT_UNAVAILABLE:
    'Student is not available for car pickup (absent or dismissed another way).',
  HANDOFF_ALREADY_CONFIRMED: 'Physical handoff already recorded.',
  TAKEOVER_NOT_ELIGIBLE: 'Delegate pass or release can still complete.',
  // P2-131a / ADR-014: visit exit, batch begin-clearing / close, dispositions. Codes as contracted.
  EXIT_NOT_CONFIRMED:
    'Physical exit was not confirmed. A staff member must confirm the vehicle actually left before this is recorded.',
  BATCH_UNRESOLVED:
    'A student on this visit has no final outcome yet (handed over, absent, or dismissed another way). The visit cannot be exited.',
  METHOD_MISMATCH:
    "The method does not match the student's live pickup plan for this date, or the student is on a car visit. Use the plan-change workflow first.",
  SESSION_CLOSED: 'The session is closed. Nothing can be recorded on it.',
  SESSION_NOT_ACTIVE: 'The session has not started (draft or ready). Nothing can be recorded on it yet.',
  INVALID_TRANSITION:
    'The record is not in a state that allows this action (it may already have moved on). Refresh to see the current state.',
  VERSION_CONFLICT:
    'The record changed since it was loaded. Refresh to get the current version. Not retried automatically.',
  IDEMPOTENCY_KEY_REUSE:
    'This request key was already used with a different request. Nothing changed. Start a new attempt.',
  VISIT_NOT_FOUND: 'Visit not found in this school.',
  BATCH_NOT_FOUND: 'Batch not found in this school.',
  DISMISSAL_NOT_FOUND: 'Student dismissal not found in this school.',
  CLASSROOM_DENIED: "The student's classroom is not assigned to the signed-in staff member.",
  CROSS_SCHOOL_DENIED: 'The signed-in user has no active membership at this school.',
  PAYLOAD_TOO_LARGE: 'The request was too large and was refused.',
};

export function explainServerCode(code: string, message?: string, fallback = 'The server refused the request.'): string {
  const copy = SERVER_CODE_COPY[code] ?? fallback;
  return `${code}: ${copy}${message ? ` (${message})` : ''}`;
}

/**
 * 409 codes that are business refusals, not version conflicts. Refreshing does not fix them,
 * so screens show the reason instead of a "refresh and retry" conflict banner.
 */
export const NON_CONFLICT_409 = new Set([
  'VISIT_DISASSOCIATED',
  'NOT_ASSOCIATED',
  // P2-118r: per-date release guard on handoff / confirm-physical-handoff (P2-097s).
  'ALREADY_CONSUMED',
  'RECONCILIATION_INCOMPLETE',
  'DISPOSITION_INCOMPLETE',
  'HELD_STAFF_REQUIRED',
  'ACKNOWLEDGEMENT_INCOMPLETE',
  'PROPOSAL_SUPERSEDED',
  'SECONDARY_APPROVAL_STALE',
  'NO_ELIGIBLE_REVIEWER',
  // P2-124 / P2-120a: competing same-date session start (Backend P2-123d).
  'SESSION_DATE_ACTIVE',
  'ALREADY_ACTIVE',
  // INVALID_STATE: classed as refusal (not stale conflict) so QA/Security can check (P2-124).
  'INVALID_STATE',
  // P2-120a ADR-013
  'STUDENT_UNAVAILABLE',
  'HANDOFF_ALREADY_CONFIRMED',
  'TAKEOVER_NOT_ELIGIBLE',
  // P2-131a (new codes, first used by P2-131r). Refreshing does not fix these.
  'BATCH_UNRESOLVED',
  'METHOD_MISMATCH',
  'SESSION_CLOSED',
  'SESSION_NOT_ACTIVE',
  'IDEMPOTENCY_KEY_REUSE',
  // P2-131a6 / a8 (NF-33, Backend c4): 409 INVALID_TRANSITION on the handoff / confirm-physical-handoff
  // routes the RCC calls when the visit is terminal (cancelled, exited, pickup_resolved). A refusal of
  // that one request with zero writes; a refresh does not change it, and nothing is retried.
  'INVALID_TRANSITION',
]);

export function isRefusalNotConflict(status: number, code: string): boolean {
  return status === 409 && NON_CONFLICT_409.has(code);
}

/**
 * An answered 409 that is a business refusal (NON_CONFLICT_409), as opposed to a version conflict
 * (STALE_VERSION / VERSION_CONFLICT), a denial, or no answer. After one, screens re-read server state
 * and never resend the mutation.
 */
export function isAnswered409Refusal(err: unknown): boolean {
  return (
    typeof err === 'object' &&
    err !== null &&
    (err as { status?: unknown }).status === 409 &&
    typeof (err as { code?: unknown }).code === 'string' &&
    NON_CONFLICT_409.has((err as { code: string }).code)
  );
}

/**
 * P2-096: 403 codes that are business refusals on the Enhanced handoff, not role or school
 * denials. The signed-in role is allowed; the server refused this one request. Screens show the
 * reason and stay usable instead of switching to the "denied" screen state.
 */
export const NON_DENIAL_403 = new Set(['AUTHORIZATION_INVALID', 'DRIVER_VERIFICATION_REQUIRED']);

export function isRefusalNotDenial(status: number, code: string): boolean {
  return status === 403 && NON_DENIAL_403.has(code);
}

/** Either kind of business refusal (409 not-a-conflict, or 403 not-a-denial). */
export function isBusinessRefusal(status: number, code: string): boolean {
  return isRefusalNotConflict(status, code) || isRefusalNotDenial(status, code);
}

/**
 * 409 VISIT_DISASSOCIATED from POST /v1/dismissals/{id}/handoff (P2-048b). This is a
 * visit-observation disassociation, distinct from exception resolution. No re-link action
 * exists in the RCC or the contract, so the visit stays blocked at handoff.
 */
export const HANDOFF_VISIT_DISASSOCIATED_COPY =
  'Handoff refused: the visit observation for this student was disassociated. That is a visit-observation disassociation, not an exception resolution, and any exception stays as it is. Handoff and authorization state are unchanged. There is no re-link workflow, so this visit stays blocked for handoff.';

export function explainHandoffDisassociated(message?: string): string {
  return `VISIT_DISASSOCIATED: ${HANDOFF_VISIT_DISASSOCIATED_COPY}${message ? ` (${message})` : ''}`;
}

/**
 * TASK-P2-118r: 409 ALREADY_CONSUMED from POST /v1/dismissals/{id}/handoff or
 * /confirm-physical-handoff ("This student already has a release on this school date",
 * contract P2-097s). A business refusal: shown beside the student and in the banner, never as a
 * version conflict, never as "denied". No override, retry, or new action is offered.
 */
export function isAlreadyConsumed(err: unknown): err is { status: number; code: string; message: string } {
  const e = err as { status?: unknown; code?: unknown } | null;
  return !!e && typeof e === 'object' && e.status === 409 && e.code === 'ALREADY_CONSUMED';
}

export function explainAlreadyConsumed(serverMessage?: string): string {
  return explainServerCode('ALREADY_CONSUMED', serverMessage?.trim() || undefined);
}

/**
 * P2-118r2 (F1): a per-row block that came from a 409 ALREADY_CONSUMED refusal. Such a row keeps
 * Advance disabled whatever its state (ready_for_pickup or release_authorized), because a retry
 * gets the same 409 per contract P2-097s.
 */
export function isAlreadyConsumedBlock(text: string | null | undefined): boolean {
  return typeof text === 'string' && text.startsWith('ALREADY_CONSUMED:');
}

/**
 * P2-118r2 (F2): readable reason for a request that never got a server answer (network failure or
 * aborted fetch). The server did not confirm the action, so its outcome is unknown until a refresh.
 */
export function explainNetworkFailure(message?: string): string {
  const m = message?.trim();
  return `Network error${m && m !== 'Network error' ? ` (${m})` : ''}: no answer from the server, so this action was not confirmed. Refresh when the connection is back to see the current state.`;
}
