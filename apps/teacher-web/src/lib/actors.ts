/**
 * Synthetic fixture actors from services/cloud-api/src/db/ids.ts
 * Label: SYNTHETIC — never real staff or students.
 */
export const SYNTHETIC_IDS = {
  tenant: '11111111-1111-4111-8111-111111111111',
  schoolOak: '22222222-2222-4222-8222-222222222201',
  schoolPine: '22222222-2222-4222-8222-222222222202',
  userOakRcc: '33333333-3333-4333-8333-333333333301',
  userOakTeacher: '33333333-3333-4333-8333-333333333302',
  userPineRcc: '33333333-3333-4333-8333-333333333303',
  userOakVerifier: '33333333-3333-4333-8333-333333333305',
  /** Oak primary guardian — Quinn family (synthetic) */
  userOakGuardianAvery: '33333333-3333-4333-8333-333333333306',
  /** Oak secondary guardian — restricted pickup fixture (synthetic) */
  userOakGuardianCasey: '33333333-3333-4333-8333-333333333307',
  studentAlice: '44444444-4444-4444-8444-444444444401',
  studentBob: '44444444-4444-4444-8444-444444444402',
  studentCarol: '44444444-4444-4444-8444-444444444403',
  studentJordan: '44444444-4444-4444-8444-444444444404',
  studentRiley: '44444444-4444-4444-8444-444444444405',
  vehicleOak: '66666666-6666-4666-8666-666666666601',
  sessionOakEnhanced: 'bbbb2222-2222-4222-8222-222222222201',
  visitOakEnhanced: 'bbbb2222-2222-4222-8222-222222222211',
  delegationJordanActive: 'cccc3333-3333-4333-8333-333333333301',
  // P2-093c: seed QR token removed from client code (tests: test/fixtures/seedQr.ts; dev-only: lib/demoHelpers.ts).
  /** P2-015 ready dismissal on Enhanced session (physical-after-consume). */
  dismissalJordanEnhanced: 'bbbb2222-2222-4222-8222-222222222221',
  verificationJordanEnhanced: 'eeee5555-5555-4555-8555-555555555501',
} as const;

export interface SyntheticActorOption {
  id: string;
  label: string;
  schoolId: string;
  schoolLabel: string;
  expectedRoles: string[];
  note: string;
}

/** Sign-in choices for local M1 demos. */
export const SYNTHETIC_ACTORS: SyntheticActorOption[] = [
  {
    id: SYNTHETIC_IDS.userOakTeacher,
    label: 'Oak Classroom Staff',
    schoolId: SYNTHETIC_IDS.schoolOak,
    schoolLabel: 'Oakridge Elementary (synthetic)',
    expectedRoles: ['classroom_staff'],
    note: 'Classroom workspace — staging acknowledge / ready',
  },
  {
    id: SYNTHETIC_IDS.userOakRcc,
    label: 'Oak RCC Operator / Pickup Staff',
    schoolId: SYNTHETIC_IDS.schoolOak,
    schoolLabel: 'Oakridge Elementary (synthetic)',
    expectedRoles: ['rcc_operator', 'pickup_staff'],
    note: 'Pickup workspace — handoff confirm (also has RCC roles)',
  },
  {
    id: SYNTHETIC_IDS.userPineRcc,
    label: 'Pine RCC Operator / Pickup Staff',
    schoolId: SYNTHETIC_IDS.schoolPine,
    schoolLabel: 'Pinecrest Elementary (synthetic)',
    expectedRoles: ['rcc_operator', 'pickup_staff'],
    note: 'Cross-school check / Pinecrest pickup',
  },
  {
    id: SYNTHETIC_IDS.userOakVerifier,
    label: 'Oak Enhanced Verifier',
    schoolId: SYNTHETIC_IDS.schoolOak,
    schoolLabel: 'Oakridge Elementary (synthetic)',
    expectedRoles: ['enhanced_verifier'],
    note: 'Enhanced QR validate + driver verification write (no reserve/commit)',
  },
];

export function rolesToWorkspaces(roles: string[]): Array<'classroom' | 'pickup'> {
  const out: Array<'classroom' | 'pickup'> = [];
  if (roles.includes('classroom_staff')) out.push('classroom');
  // pickup_staff OR enhanced_verifier → pickup workspace (verifier panel; no fake classroom Verify)
  if (roles.includes('pickup_staff') || roles.includes('enhanced_verifier')) out.push('pickup');
  return out;
}
