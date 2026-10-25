import { syntheticFixtureSchoolDate } from '../auth/demoActors';
import type { TodaySnapshot } from './types';

/** Labeled SYNTHETIC mock — fictional names only; for offline / Node / API-down. */
export function buildSyntheticToday(opts?: {
  schoolDate?: string;
  guardianLabel?: string;
  /** P2-095: injectable clock for the mock's own today. */
  clock?: () => Date;
}): TodaySnapshot {
  return {
    schoolDate: opts?.schoolDate ?? syntheticFixtureSchoolDate((opts?.clock ?? (() => new Date()))()),
    schoolName: 'Oakridge Elementary (synthetic)',
    operatingModeLabel: 'Standard',
    guardianLabel: opts?.guardianLabel ?? 'Avery Quinn (demo)',
    children: [
      {
        studentId: '44444444-4444-4444-8444-444444444404',
        displayName: 'Jordan Quinn (synthetic)',
        planLabel: 'Car rider',
        statusLabel: 'Scheduled',
      },
      {
        studentId: '44444444-4444-4444-8444-444444444405',
        displayName: 'Riley Quinn (synthetic)',
        planLabel: 'Car rider',
        statusLabel: 'Scheduled',
      },
    ],
    privacyNote: 'Fictional — synthetic demo data. No real student PII.',
    source: 'synthetic',
    pendingInvitationCount: 0,
  };
}
