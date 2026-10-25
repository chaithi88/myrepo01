/* Copy of apps/parent-web/src/lib/dateDisplay.ts; keep in sync. */
/**
 * P2-069 / P2-095 — human date/time display in the configured school timezone.
 * Instants from the API are UTC ISO strings. School dates are YYYY-MM-DD calendar days.
 * The school IANA timezone comes only from the API: Today `timezone`, plan-list /
 * change-request-list `timezone`, or the delegate pass `DelegatePassSnapshot.timezone`
 * (Architect P2-097 Part 1).
 *
 * P2-095 final rule (Coordinator + Architect): NO device-timezone fallback. When the school
 * timezone is missing, null or not a valid IANA name, instants render as the explicit
 * TIME_ZONE_UNAVAILABLE state. The P2-069 labelled device fallback is removed.
 * Display only: these helpers never decide validity or expiry (the server's expiresAt does).
 */

export const TIME_ZONE_UNAVAILABLE = 'Time zone unavailable';

export function resolveSchoolTimeZone(...candidates: Array<string | null | undefined>): {
  timeZone: string | undefined;
  fromSchool: boolean;
} {
  for (const c of candidates) {
    if (c && isValidTimeZone(c)) return { timeZone: c, fromSchool: true };
  }
  return { timeZone: undefined, fromSchool: false };
}

export function isValidTimeZone(tz: string | null | undefined): boolean {
  if (!tz || typeof tz !== 'string') return false;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

function parseInstant(iso: string | null | undefined): Date | null {
  if (!iso || typeof iso !== 'string') return null;
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? null : d;
}

/**
 * e.g. "Oct 15, 2026, 3:05 PM CDT". Missing/null/invalid instant → "—".
 * Missing/null/invalid school timezone → TIME_ZONE_UNAVAILABLE (never device time).
 */
export function formatSchoolDateTime(iso: string | null | undefined, timeZone?: string | null): string {
  const d = parseInstant(iso);
  if (!d) return '—';
  if (!timeZone || !isValidTimeZone(timeZone)) return TIME_ZONE_UNAVAILABLE;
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

/** e.g. "3:05 PM CDT". Same "—" / TIME_ZONE_UNAVAILABLE rules. */
export function formatSchoolTime(iso: string | null | undefined, timeZone?: string | null): string {
  const d = parseInstant(iso);
  if (!d) return '—';
  if (!timeZone || !isValidTimeZone(timeZone)) return TIME_ZONE_UNAVAILABLE;
  return new Intl.DateTimeFormat('en-US', {
    timeZone,
    hour: 'numeric',
    minute: '2-digit',
    timeZoneName: 'short',
  }).format(d);
}

/**
 * Window "3:00 PM – 3:30 PM CDT" in the school timezone (day shown separately).
 * Either instant missing/null/invalid → "—"; timezone unavailable → TIME_ZONE_UNAVAILABLE.
 */
export function formatSchoolWindow(
  startIso: string | null | undefined,
  endIso: string | null | undefined,
  timeZone?: string | null,
): string {
  const s = parseInstant(startIso);
  const e = parseInstant(endIso);
  if (!s || !e) return '—';
  if (!timeZone || !isValidTimeZone(timeZone)) return TIME_ZONE_UNAVAILABLE;
  const start = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hour: 'numeric',
    minute: '2-digit',
  }).format(s);
  return `${start} – ${formatSchoolTime(endIso, timeZone)}`;
}

/** Calendar school date "2026-10-15" → "Thu, Oct 15, 2026" (no tz shift). Null/empty/malformed → "—". */
export function formatSchoolDay(ymd: string | null | undefined): string {
  if (!ymd || typeof ymd !== 'string') return '—';
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd);
  if (!m) return '—';
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12));
  if (Number.isNaN(d.getTime())) return '—';
  return new Intl.DateTimeFormat('en-US', {
    timeZone: 'UTC',
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  }).format(d);
}
