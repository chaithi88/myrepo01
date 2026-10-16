/**
* (Copy of apps/parent-web/src/lib/dateDisplay.ts; keep in sync.)
 * P2-069 — human date/time display in the configured school timezone.
 * Instants from the API are UTC ISO strings. School dates are YYYY-MM-DD calendar days.
 * The school IANA timezone comes from the API (Today `timezone`, plan-list `timezone`,
 * or GET /v1/me schools[].timezone). Only if none is available do we fall back to the
 * device timezone, and then the label always carries a zone abbreviation.
 */

export function resolveSchoolTimeZone(...candidates: Array<string | null | undefined>): {
  timeZone: string | undefined;
  fromSchool: boolean;
} {
  for (const c of candidates) {
    if (c && isValidTimeZone(c)) return { timeZone: c, fromSchool: true };
  }
  return { timeZone: undefined, fromSchool: false };
}

export function isValidTimeZone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

function parseInstant(iso: string | null | undefined): Date | null {
  if (!iso) return null;
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? null : d;
}

/** e.g. "Oct 15, 2026, 3:05 PM CDT". Unknown/invalid → "—". */
export function formatSchoolDateTime(iso: string | null | undefined, timeZone?: string): string {
  const d = parseInstant(iso);
  if (!d) return '—';
  return new Intl.DateTimeFormat('en-US', {
    timeZone,
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    timeZoneName: 'short',
  }).format(d);
}

/** e.g. "3:05 PM CDT". */
export function formatSchoolTime(iso: string | null | undefined, timeZone?: string): string {
  const d = parseInstant(iso);
  if (!d) return '—';
  return new Intl.DateTimeFormat('en-US', {
    timeZone,
    hour: 'numeric',
    minute: '2-digit',
    timeZoneName: 'short',
  }).format(d);
}

/** Calendar school date "2026-10-15" → "Thu, Oct 15, 2026" (no timezone shift). */
export function formatSchoolDay(ymd: string | null | undefined): string {
  if (!ymd) return '—';
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd);
  if (!m) return ymd;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12));
  return new Intl.DateTimeFormat('en-US', {
    timeZone: 'UTC',
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  }).format(d);
}
