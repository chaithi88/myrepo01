/**
 * TASK-P2-096: today's school date comes from the school's own IANA timezone as the server
 * reports it. The RCC never guesses (no hard-coded America/Chicago, no browser/device timezone).
 *
 * Source (Coordinator option (a) for Backend finding B1): the P2-097 Part 5 contract frozen at
 * 1dd6c52 (task/P2-097c-me-timezone): `MeResponse.memberships[].timezone`, optional, nullable,
 * IANA, display only. The RCC reads the membership whose schoolId matches the X-School-Id the
 * client sends. Absent / null / empty / invalid IANA ⇒ explicit "time zone unavailable" state
 * and Open/start session stays disabled. Backend P2-094b (populating it) is not built yet; a
 * server without the field (e.g. main 1fe6030) therefore yields the unavailable state.
 */
import type { MeResponse } from '../api/types.js';

export const SCHOOL_TIMEZONE_UNKNOWN_COPY =
  'School timezone unknown: the server did not report this school’s timezone, so today’s school date cannot be worked out. The RCC does not guess a timezone (not Chicago, not this browser’s), so no session is opened for a guessed date.';

export type SchoolDateResult =
  | { ok: true; timeZone: string; schoolDate: string }
  | { ok: false; code: 'SCHOOL_TIMEZONE_UNKNOWN' | 'SCHOOL_TIMEZONE_INVALID'; message: string };

/**
 * The raw `timezone` of the membership for the selected school (the one matching the
 * X-School-Id in use), exactly as the server sent it, or null when there is no /me yet, no
 * matching membership, or the field is absent/null. No other membership, field or default is
 * consulted. Validity is checked by resolveSchoolDate.
 */
export function schoolTimezoneFromServer(me: MeResponse | null, selectedSchoolId: string): string | null {
  if (!me || !Array.isArray(me.memberships)) return null;
  const membership = me.memberships.find((m) => m.schoolId === selectedSchoolId);
  const tz = membership?.timezone;
  return typeof tz === 'string' ? tz : null;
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

/** Open/start session is enabled only with a valid server school timezone, online, not loading. */
export function canOpenSession(input: { offline: boolean; screenState: string; schoolDate: SchoolDateResult }): boolean {
  return !input.offline && input.screenState !== 'loading' && input.schoolDate.ok;
}
