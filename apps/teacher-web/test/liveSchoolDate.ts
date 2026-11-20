/**
 * TASK-P2-127u: seed-derived school dates for the live suites.
 *
 * Since P2-120a the server allows ONE active/reopened session per school date
 * (409 SESSION_DATE_ACTIVE). The live suites used fixed literals ('2026-09-17' twice,
 * '2026-09-18'), so the second start on the same date was refused. Each caller now gets
 * a date strictly after every session the school already has — the seeded Enhanced
 * session (seed date = Chicago "today" at seed time) and anything earlier tests created —
 * read from the API, never a calendar literal. Fixture only; no assertion depends on it.
 */
import { listSessions, type ActorAuth } from '../src/lib/api';

let lastIssued = '';

function addDays(ymd: string, days: number): string {
  const t = Date.parse(`${ymd}T12:00:00Z`) + days * 86_400_000;
  return new Date(t).toISOString().slice(0, 10);
}

export function maxDate(dates: readonly string[]): string {
  return dates.filter((d) => /^\d{4}-\d{2}-\d{2}/.test(d)).map((d) => d.slice(0, 10)).sort().at(-1) ?? '';
}

/** Next unused school date for this school: max(existing session dates, last issued) + 1 day. */
export async function nextUnusedSchoolDate(auth: ActorAuth): Promise<string> {
  const { sessions } = await listSessions(auth);
  const base = maxDate([...sessions.map((s) => s.schoolDate), lastIssued]);
  if (!base) throw new Error('[P2-127u] no seeded session date to derive from (seed missing?)');
  lastIssued = addDays(base, 1);
  return lastIssued;
}
