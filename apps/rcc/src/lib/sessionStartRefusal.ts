/**
 * P2-124 (Chandra decision 15): at most one active dismissal session per school + school-local
 * date. When the server refuses a second same-date start (409), show CODE: plain words (server
 * detail) and point the operator to audited reopen of the existing dated session. Do not offer a
 * replacement session. Never bind to message strings for classification — codes only.
 *
 * Backend P2-123d (ETA Sun Nov 8 evening CT) will land the refuse-on-competing-start codes.
 * P2-114a preferred `SESSION_DATE_ACTIVE` (or reuse `INVALID_STATE`). Until that lands, the UI
 * still surfaces any non-version 409 from create/start as a refusal with the reopen pointer.
 * RG-016 stays open. Security N-1: raw server message stays appended via explainServerCode.
 */
import { explainServerCode, SERVER_CODE_COPY } from './serverCodes.js';

/** Candidate / documented codes for a competing same-date session start (P2-114a / P2-123d). */
export const SESSION_START_REFUSAL_CODES = new Set([
  'SESSION_DATE_ACTIVE',
  'INVALID_STATE',
  'ALREADY_ACTIVE',
]);

/** Version / idempotency 409s are conflicts, not competing-session refusals. */
const SESSION_START_CONFLICT_CODES = new Set([
  'STALE_VERSION',
  'VERSION_CONFLICT',
  'VERSION_REQUIRED',
  'IDEMPOTENCY_CONFLICT',
]);

export const COMPETING_SESSION_REOPEN_POINTER =
  'Do not open a replacement session. Use the audited reopen of the existing dated session (school_admin only). Reopen does not replay commands, restore consumed authorizations, or change completed handoffs.';

export function isSessionStartRefusal(status: number, code: string): boolean {
  if (status !== 409) return false;
  if (SESSION_START_CONFLICT_CODES.has(code)) return false;
  // Prefer the documented competing-session codes; also accept any other 409 that is not a
  // version/idempotency conflict so a newly named P2-123d code still surfaces as a refusal.
  return true;
}

export function explainCompetingSessionRefusal(code: string, serverMessage?: string): string {
  const detail = serverMessage?.trim();
  // Prefer the shared map (Security N-1 appends the raw server message). SESSION_DATE_ACTIVE is
  // the P2-114a preferred name; INVALID_STATE copy is session-start-aware via the pointer below.
  const base = explainServerCode(
    code,
    detail,
    SERVER_CODE_COPY[code] ?? 'A second dismissal session for this school date was refused.',
  );
  return `${base} ${COMPETING_SESSION_REOPEN_POINTER}`;
}
