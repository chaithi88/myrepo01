/** Demo guardians aligned with cloud-api / parent-web Quinn seed. Synthetic IDs only. */

export const SEED_IDS = {
  schoolOak: '22222222-2222-4222-8222-222222222201',
  schoolPine: '22222222-2222-4222-8222-222222222202',
  guardianAvery: '33333333-3333-4333-8333-333333333306',
  guardianCasey: '33333333-3333-4333-8333-333333333307',
  guardianPine: '33333333-3333-4333-8333-333333333308',
  userOakRcc: '33333333-3333-4333-8333-333333333301',
  seedSchoolDate: '2026-09-17',
} as const;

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
