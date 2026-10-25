/**
 * TASK-P2-096: today's school date comes from the school's own IANA timezone as the server
 * reports it. The RCC never guesses (no hard-coded America/Chicago, no browser timezone).
 *
 * As of main 1fe6030 neither GET /v1/me (actorId, displayName, memberships[{schoolId, roles,
 * tenantId, classroomAssignments, version}]) nor the Session DTO (sessionId, schoolId,
 * schoolDate, mode, status, version, policyRevision) carries a school timezone. The school
 * table has one, but no RCC-facing field exposes it. Backend finding recorded in
 * evidence/handoffs/TASK-P2-096.md. Until Backend adds a field, the timezone is unknown and the
 * RCC shows that instead of opening a session for a guessed date.
 */
import type { MeResponse, SessionDto } from '../api/types.js';

export const SCHOOL_TIMEZONE_UNKNOWN_COPY =
  'School timezone unknown: the server did not report this school’s timezone, so today’s school date cannot be worked out. The RCC does not guess a timezone (not Chicago, not this browser’s), so no session is opened for a guessed date.';

export type SchoolDateResult =
  | { ok: true; timeZone: string; schoolDate: string }
  | { ok: false; code: 'SCHOOL_TIMEZONE_UNKNOWN' | 'SCHOOL_TIMEZONE_INVALID'; message: string };

/**
 * The school timezone from what the server returned. On 1fe6030 no /v1/me or session field
 * carries it, so this returns null. TODO(P2-096 Backend finding): read the field once Backend
 * adds and documents it; do not invent a field name here.
 */
export function schoolTimezoneFromServer(
  _me: MeResponse | null,
  _session: SessionDto | null,
): string | null {
  return null;
}

/** YYYY-MM-DD for `now` in the given IANA timezone, or an explicit unknown/invalid state. */
export function resolveSchoolDate(timeZone: string | null | undefined, now: Date = new Date()): SchoolDateResult {
  if (typeof timeZone !== 'string' || timeZone.trim() === '') {
    return { ok: false, code: 'SCHOOL_TIMEZONE_UNKNOWN', message: SCHOOL_TIMEZONE_UNKNOWN_COPY };
  }
  let fmt: Intl.DateTimeFormat;
  try {
    fmt = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' });
  } catch {
    return {
      ok: false,
      code: 'SCHOOL_TIMEZONE_INVALID',
      message: `School timezone "${timeZone}" from the server is not a valid IANA timezone. ${SCHOOL_TIMEZONE_UNKNOWN_COPY}`,
    };
  }
  const parts = Object.fromEntries(fmt.formatToParts(now).map((p) => [p.type, p.value]));
  return { ok: true, timeZone, schoolDate: `${parts.year}-${parts.month}-${parts.day}` };
}
