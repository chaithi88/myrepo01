/**
 * P2-095 — Parent school date defaults to *today in the school's IANA time zone*.
 * No seeded / fixed / env default and no device-time-zone guess: when the school time zone is
 * unknown the date is `null` and the UI shows TIME_ZONE_UNAVAILABLE (Coordinator final rule).
 * The clock is injectable so tests can pin "now".
 */
import { isValidTimeZone } from './dateDisplay';

export type Clock = () => Date;
export const systemClock: Clock = () => new Date();

const YMD = /^\d{4}-\d{2}-\d{2}$/;

export function isValidSchoolDate(value: string | null | undefined): value is string {
  if (!value || !YMD.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

/** Today's calendar date (YYYY-MM-DD) in `timeZone`, or null when the zone is missing/invalid. */
export function schoolDateInTimeZone(
  timeZone: string | null | undefined,
  clock: Clock = systemClock,
): string | null {
  if (!isValidTimeZone(timeZone)) return null;
  const now = clock();
  if (Number.isNaN(now.getTime())) return null;
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: timeZone as string,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '';
  const ymd = `${get('year')}-${get('month')}-${get('day')}`;
  return isValidSchoolDate(ymd) ? ymd : null;
}

export type SchoolDateSource = 'selected' | 'school-tz' | 'unavailable';

/**
 * Resolve the date Parent should request/show.
 * 1. A date the guardian explicitly picked in the UI (valid YYYY-MM-DD) wins.
 * 2. Otherwise today in the first valid school time zone among `timeZones` (e.g. /v1/me school,
 *    then the Today/list response `timezone`).
 * 3. Otherwise `null` / 'unavailable' — never device time, never a seeded constant.
 */
export function resolveSchoolDate(input: {
  selected?: string | null;
  timeZones: Array<string | null | undefined>;
  clock?: Clock;
}): { schoolDate: string | null; source: SchoolDateSource; timeZone: string | null } {
  if (isValidSchoolDate(input.selected ?? null)) {
    return { schoolDate: input.selected as string, source: 'selected', timeZone: null };
  }
  for (const tz of input.timeZones) {
    const d = schoolDateInTimeZone(tz, input.clock);
    if (d) return { schoolDate: d, source: 'school-tz', timeZone: tz as string };
  }
  return { schoolDate: null, source: 'unavailable', timeZone: null };
}
