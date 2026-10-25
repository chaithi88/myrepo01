/** Demo guardians aligned with cloud-api / parent-web Quinn seed. Synthetic IDs only. */

export const SEED_IDS = {
  schoolOak: '22222222-2222-4222-8222-222222222201',
  schoolPine: '22222222-2222-4222-8222-222222222202',
  guardianAvery: '33333333-3333-4333-8333-333333333306',
  guardianCasey: '33333333-3333-4333-8333-333333333307',
  guardianPine: '33333333-3333-4333-8333-333333333308',
  userOakRcc: '33333333-3333-4333-8333-333333333301',
} as const;

/**
 * P2-095: SYNTHETIC mock school zone (mirrors the cloud-api seed school). Used only for the
 * labelled offline mock's own "today" — never as a Parent default. No fixed calendar date.
 */
export const SYNTHETIC_SCHOOL_TIME_ZONE = 'America/Chicago';
export function syntheticFixtureSchoolDate(now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: SYNTHETIC_SCHOOL_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

export const DEMO_ACTORS: Array<{
  id: string;
  schoolId: string;
  label: string;
  description: string;
}> = [
  {
    id: SEED_IDS.guardianAvery,
    schoolId: SEED_IDS.schoolOak,
    label: 'Avery Quinn (demo)',
    description: 'Oakridge — linked Jordan & Riley',
  },
  {
    id: SEED_IDS.guardianCasey,
    schoolId: SEED_IDS.schoolOak,
    label: 'Casey Quinn (demo)',
    description: 'Oakridge — Jordan (+ Riley invite state)',
  },
  {
    id: SEED_IDS.guardianPine,
    schoolId: SEED_IDS.schoolPine,
    label: 'Pine Guardian (demo)',
    description: 'Pinecrest — Carol only',
  },
  {
    id: SEED_IDS.guardianPine,
    schoolId: SEED_IDS.schoolOak,
    label: 'Pine→Oak (denied)',
    description: 'Wrong school — CROSS_SCHOOL_DENIED',
  },
];
