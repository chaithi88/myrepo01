/**
 * TASK-P2-094b — GET /v1/me memberships[].timezone (contract P2-097 Part 5, main eb15169).
 *
 * Display only: the IANA name is read verbatim from school.timezone for the membership's
 * schoolId (no validation, no rewriting, no migration). Never an empty string: a missing
 * school row, a NULL column, or "" all map to null so clients show "time zone unavailable".
 * Never an authorization input.
 */
import type { DbClient } from '../db/client.js';

export function normalizeSchoolTimezone(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  const s = String(value);
  return s.length > 0 ? s : null;
}

/** One indexed PK lookup, scoped to the actor's tenant as well as the school. */
export async function readMembershipSchoolTimezone(
  db: DbClient,
  schoolId: string,
  tenantId: string,
): Promise<string | null> {
  const row = await db.get<{ timezone: string | null }>(
    `SELECT timezone FROM school WHERE id = ? AND tenant_id = ?`,
    [schoolId, tenantId],
  );
  return normalizeSchoolTimezone(row?.timezone);
}
