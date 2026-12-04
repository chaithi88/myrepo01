/**
 * P2-128r (re-applied in P2-131r): date-independent school dates for RCC real-API tests.
 *
 * The synthetic seed creates an ACTIVE Oakridge session on SEED_SCHOOL_DATE (today, America/Chicago,
 * computed at module load), and decision 15 allows one active session per school + school date
 * (409 SESSION_DATE_ACTIVE). Hardcoded calendar dates therefore start failing on the day they become
 * "today" (P2-070b used 2026-12-NN and failed on 2026-12-03).
 *
 * unusedSchoolDate() hands out a fresh, unique YYYY-MM-DD per call, starting
 * UNUSED_DATE_OFFSET_DAYS after the seed date, so it can never equal the seeded session's date.
 * Each realapi file runs on its own fresh database (in-process sql.js/PGlite, or one migrated TCP pg
 * DB per file in tests/acceptance/p2-108h/rcc-realapi-pg.sh), so a per-module counter is enough.
 * Test-only. Not product code.
 */
import { SEED_SCHOOL_DATE } from '../../../services/cloud-api/src/db/seed.js';

export const UNUSED_DATE_OFFSET_DAYS = 400;
const DAY_MS = 86_400_000;
let next = 0;

export function unusedSchoolDate(): string {
  const base = Date.parse(`${SEED_SCHOOL_DATE}T12:00:00Z`);
  if (!Number.isFinite(base)) throw new Error(`unusedSchoolDate: bad SEED_SCHOOL_DATE ${SEED_SCHOOL_DATE}`);
  const date = new Date(base + (UNUSED_DATE_OFFSET_DAYS + next) * DAY_MS).toISOString().slice(0, 10);
  next += 1;
  if (date === SEED_SCHOOL_DATE) throw new Error('unusedSchoolDate collided with the seed date');
  return date;
}
