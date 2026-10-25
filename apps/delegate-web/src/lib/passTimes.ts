/**
 * P2-095 — delegate pass times in the school timezone.
 *
 * The pass contract (OpenAPI DelegatePassSnapshot) has no timezone yet; Backend/Architect
 * P2-094 is adding it. Delegate-web consumes the optional `timezone` (IANA) field — the same
 * name the Today / plan-list responses already use. Until it is present we render the
 * explicit TIME_ZONE_UNAVAILABLE state: no device-time formatting and no use of the server's
 * preformatted `windowLabel` (which is currently hard-coded to America/Chicago "CT").
 */
import type { DelegatePassSnapshot } from '../api/types';
import {
  formatSchoolDay,
  formatSchoolTime,
  formatSchoolWindow,
  resolveSchoolTimeZone,
  TIME_ZONE_UNAVAILABLE,
} from './dateDisplay';

export type PassTimes = {
  timeZoneAvailable: boolean;
  timeZone: string | null;
  /** Calendar school day — safe without a timezone (YYYY-MM-DD). */
  dayLabel: string;
  /** "3:00 PM – 3:40 PM CDT" or TIME_ZONE_UNAVAILABLE. */
  windowLabel: string;
  /** Presentation expiry or TIME_ZONE_UNAVAILABLE / "—" when no presentation. */
  expiresLabel: string;
};

export function passTimes(
  snapshot: Pick<DelegatePassSnapshot, 'schoolDate' | 'windowStart' | 'windowEnd' | 'timezone'> & {
    presentation?: { expiresAt: string } | null;
  },
): PassTimes {
  const tz = resolveSchoolTimeZone(snapshot.timezone);
  return {
    timeZoneAvailable: tz.fromSchool,
    timeZone: tz.timeZone ?? null,
    dayLabel: formatSchoolDay(snapshot.schoolDate),
    windowLabel: formatSchoolWindow(snapshot.windowStart, snapshot.windowEnd, tz.timeZone),
    expiresLabel: snapshot.presentation
      ? formatSchoolTime(snapshot.presentation.expiresAt, tz.timeZone)
      : '—',
  };
}

export { TIME_ZONE_UNAVAILABLE };
