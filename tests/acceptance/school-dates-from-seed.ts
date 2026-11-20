/**
 * P2-123h (QA-owned): derive unused school-day dates from already-applied seed rows.
 * Reads fixture tables only. Does not import product seed-date helpers
 * (computeSeedSchoolDate / SEED_SCHOOL_DATE) and does not copy product date logic.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';

export type SeedDateDb = {
  all: <T extends object>(sql: string, params?: unknown[]) => Promise<T[]>;
};

/** UTC date-only add so DST cannot skip or duplicate a calendar day. */
export function addUtcDays(isoDate: string, days: number): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate);
  assert.ok(m, `not a YYYY-MM-DD date: ${isoDate}`);
  return new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + days)).toISOString().slice(0, 10);
}

export function asIsoDate(value: unknown): string {
  if (value instanceof Date) {
    // DATE values are calendar dates; pg typically yields UTC midnight.
    return value.toISOString().slice(0, 10);
  }
  const m = /^(\d{4}-\d{2}-\d{2})/.exec(String(value));
  assert.ok(m, `seed date is not a calendar date: ${String(value)}`);
  return m[1];
}

export type SeedDerivedDates = {
  anchor: string;
  used: string[];
  derived: string[];
};

/**
 * Return `count` unused YYYY-MM-DD values derived as the latest seeded school-day + 1, +2, …
 */
export async function schoolDatesFromSeed(
  db: SeedDateDb,
  schoolId: string,
  count: number,
): Promise<SeedDerivedDates> {
  const used = new Set<string>();
  const sessionRows = await db.all<{ school_date: unknown }>(
    `SELECT school_date FROM dismissal_session WHERE school_id = ?`,
    [schoolId],
  );
  for (const r of sessionRows ?? []) used.add(asIsoDate(r.school_date));
  const planRows = await db.all<{ plan_date: unknown }>(
    `SELECT plan_date FROM pickup_plan WHERE school_id = ?`,
    [schoolId],
  );
  for (const r of planRows ?? []) used.add(asIsoDate(r.plan_date));
  const delegationRows = await db.all<{ school_date: unknown }>(
    `SELECT school_date FROM delegation WHERE school_id = ?`,
    [schoolId],
  );
  for (const r of delegationRows ?? []) used.add(asIsoDate(r.school_date));
  assert.ok(used.size > 0, 'seed must expose at least one school-day date');
  const anchor = [...used].sort().at(-1)!;
  const derived: string[] = [];
  for (let days = 1; derived.length < count; days += 1) {
    const cand = addUtcDays(anchor, days);
    if (!used.has(cand)) derived.push(cand);
  }
  const result = { anchor, used: [...used].sort(), derived };
  const logPath = process.env.P2123H_SEED_LOG;
  if (logPath) {
    fs.appendFileSync(logPath, `${JSON.stringify({ at: new Date().toISOString(), ...result })}\n`);
  }
  return result;
}

/** observedAt used by existing observation fixtures: 21:00Z on the session's school date. */
export function observedAtOnSchoolDate(schoolDate: string): string {
  assert.ok(/^\d{4}-\d{2}-\d{2}$/.test(schoolDate), `not a YYYY-MM-DD date: ${schoolDate}`);
  return `${schoolDate}T21:00:00.000Z`;
}
