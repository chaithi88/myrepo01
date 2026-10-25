/**
 * P2-094: driver-neutral response formatting for DB time values.
 * pg / PGlite return TIMESTAMPTZ and DATE as JS Date objects; String(Date) is the process-local
 * "Thu Oct 15 2026 15:00:00 GMT-0500 (Central Daylight Time)" form, so it depends on the server's
 * own TZ (the box runs America/Chicago). sql.js returns the stored text. Same rules as the P2-088 r5
 * `isoTs` and P2-042/P2-059c `schoolDateOnly` in authorizationProtocolService.
 * P2-103 (PF-1): the one helper for every Delegation, PickupPlan and PickupPlanChangeRequest
 * date/time field (`isoTs` / `isoTsOrNull` for date-time, `schoolDateOnly` for date).
 * P2-104: also Invitation and ImportJob timestamps, session schoolDate, and `isAtOrPast` for
 * expiry checks (compare instants, never text: String(Date) on pg/PGlite is "Sun Oct 25 …").
 */

/** TIMESTAMPTZ → ISO 8601 UTC (toISOString form). Unparseable text is returned unchanged. */
export function isoTs(value: unknown): string {
  const d = value instanceof Date ? value : new Date(String(value));
  return Number.isNaN(d.getTime()) ? String(value) : d.toISOString();
}

/** Nullable TIMESTAMPTZ → ISO 8601 UTC, or null when the column is NULL. */
export function isoTsOrNull(value: unknown): string | null {
  return value == null ? null : isoTs(value);
}

/**
 * TIMESTAMPTZ / ISO text at or before `nowMs` (an expiry check: `expires_at <= now`).
 * Compares instants on every driver. Unparseable values count as past (fail closed).
 */
export function isAtOrPast(value: unknown, nowMs: number = Date.now()): boolean {
  const ms = (value instanceof Date ? value : new Date(String(value))).getTime();
  return Number.isNaN(ms) || ms <= nowMs;
}

/** DATE → YYYY-MM-DD on every driver (pg Date at local or UTC midnight; sqlite text). */
export function schoolDateOnly(value: unknown): string {
  if (value instanceof Date) {
    const utcMidnight =
      value.getUTCHours() === 0 && value.getUTCMinutes() === 0 && value.getUTCSeconds() === 0;
    const y = utcMidnight ? value.getUTCFullYear() : value.getFullYear();
    const m = (utcMidnight ? value.getUTCMonth() : value.getMonth()) + 1;
    const d = utcMidnight ? value.getUTCDate() : value.getDate();
    return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  }
  return String(value ?? '').slice(0, 10);
}
