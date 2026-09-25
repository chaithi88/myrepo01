/** Demo guardians aligned with cloud-api seed (Oakridge Quinn family). Synthetic IDs only. */

export const SEED_IDS = {
  schoolOak: '22222222-2222-4222-8222-222222222201',
  schoolPine: '22222222-2222-4222-8222-222222222202',
  guardianAvery: '33333333-3333-4333-8333-333333333306',
  guardianCasey: '33333333-3333-4333-8333-333333333307',
  guardianPine: '33333333-3333-4333-8333-333333333308',
  /** Staff — ROLE_DENIED on guardian Today */
  userOakRcc: '33333333-3333-4333-8333-333333333301',
  studentJordan: '44444444-4444-4444-8444-444444444404',
  studentRiley: '44444444-4444-4444-8444-444444444405',
  studentCarol: '44444444-4444-4444-8444-444444444403',
  /** Shared Oakridge Jordan Enhanced E2E path (tip services/cloud-api/src/db/ids.ts) */
  sessionOakEnhanced: 'bbbb2222-2222-4222-8222-222222222201',
  dismissalJordanEnhanced: 'bbbb2222-2222-4222-8222-222222222221',
  delegationJordanActive: 'cccc3333-3333-4333-8333-333333333301',
  /** Opaque claim plaintext — hash stored server-side; same as delegate-web DEMO_CLAIM_TOKENS.jordanLive */
  claimTokenJordanLive: 'synth-claim-jordan',
  /** Casey→Riley school-issued invite accept plaintext (SEC-013 hash-at-rest) */
  inviteAcceptTokenCaseyRiley: 'inv_synth_casey_riley_accept_7f3a9c2e1b0d4e5f',
  /**
   * Fallback school-local date. Prefer cloud-api SEED_SCHOOL_DATE (America/Chicago "today")
   * from GET /v1/parent/today — do not invent a second seeded demo calendar.
   */
  seedSchoolDate: '2026-09-17',
} as const;

/** Chicago calendar date helper — mirrors cloud-api computeSeedSchoolDate for local smoke. */
export function chicagoSchoolDate(now = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Chicago',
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
    description: 'Oakridge — linked Jordan & Riley · Enhanced E2E path',
  },
  {
    id: SEED_IDS.guardianCasey,
    schoolId: SEED_IDS.schoolOak,
    label: 'Casey Quinn (demo)',
    description: 'Oakridge — Jordan (+ Riley invite/approval state)',
  },
  {
    id: SEED_IDS.guardianPine,
    schoolId: SEED_IDS.schoolPine,
    label: 'Pine Guardian (demo)',
    description: 'Pinecrest — Carol only (cross-family isolation)',
  },
  {
    id: SEED_IDS.guardianPine,
    schoolId: SEED_IDS.schoolOak,
    label: 'Pine→Oak (denied)',
    description: 'Wrong school scope — CROSS_SCHOOL_DENIED',
  },
  {
    id: SEED_IDS.userOakRcc,
    schoolId: SEED_IDS.schoolOak,
    label: 'RCC operator (denied)',
    description: 'Wrong role — ROLE_DENIED on parent Today',
  },
];
