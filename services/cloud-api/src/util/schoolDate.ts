/**
 * P2-066: strict calendar-date check for client-supplied school dates (YYYY-MM-DD).
 * Shape alone is not enough: Postgres rejects 2026-02-30 / 2026-13-01 with a cast error (500),
 * while sql.js stores the text. Checked on the server before any query so every driver returns
 * the same 422 VALIDATION.
 */
import { ApiError } from './errors.js';

const SCHOOL_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

export function isValidSchoolDate(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const m = SCHOOL_DATE_RE.exec(value);
  if (!m) return false;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  if (y < 1 || mo < 1 || mo > 12 || d < 1) return false;
  const dt = new Date(Date.UTC(y, mo - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d;
}

export function assertSchoolDate(value: unknown, field = 'schoolDate'): string {
  if (!isValidSchoolDate(value)) {
    throw new ApiError(422, 'VALIDATION', `${field} must be a valid calendar date (YYYY-MM-DD)`);
  }
  return value;
}
