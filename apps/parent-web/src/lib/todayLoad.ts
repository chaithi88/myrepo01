/**
 * P2-095 — load Today for the resolved school date (pure; unit-tested with a fake api + clock).
 * Order: guardian-picked date → today in /v1/me school tz → today in the Today response tz.
 * When no zone is known the first request omits schoolDate (server decides in the school's own
 * zone); Parent then reports source 'unavailable' and does not adopt or invent a date.
 */
import type { GuardianTodayApi, TodaySnapshot } from '../api/types';
import { resolveSchoolDate, systemClock, type Clock, type SchoolDateSource } from './schoolDate';

export interface TodayLoadResult {
  snapshot: TodaySnapshot | null;
  schoolDate: string | null;
  source: SchoolDateSource;
  requests: number;
}

export async function loadTodayForSchoolDate(input: {
  api: Pick<GuardianTodayApi, 'getToday'>;
  schoolId: string;
  meTimeZone: string | null | undefined;
  selectedDate: string | null;
  etag: string | null;
  clock?: Clock;
}): Promise<TodayLoadResult> {
  const clock = input.clock ?? systemClock;
  const first = resolveSchoolDate({
    selected: input.selectedDate,
    timeZones: [input.meTimeZone],
    clock,
  });
  let requests = 1;
  let snap = await input.api.getToday(input.schoolId, {
    etag: input.etag,
    schoolDate: first.schoolDate,
  });
  if (first.source !== 'unavailable') {
    return { snapshot: snap, schoolDate: first.schoolDate, source: first.source, requests };
  }
  if (!snap) {
    // 304-style "unchanged" with no zone known: keep caller state, still no guess.
    return { snapshot: null, schoolDate: null, source: 'unavailable', requests };
  }
  const second = resolveSchoolDate({ timeZones: [snap.timezone], clock });
  if (!second.schoolDate) {
    return { snapshot: snap, schoolDate: null, source: 'unavailable', requests };
  }
  if (second.schoolDate !== snap.schoolDate) {
    requests += 1;
    snap = await input.api.getToday(input.schoolId, { etag: null, schoolDate: second.schoolDate });
  }
  return { snapshot: snap, schoolDate: second.schoolDate, source: 'school-tz', requests };
}
