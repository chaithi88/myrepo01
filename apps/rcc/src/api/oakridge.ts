/**
 * Oakridge synthetic fixture IDs — mirror of services/cloud-api/src/db/ids.ts.
 * Keep aligned with TeacherView / cloud-api seed. Never real students.
 */
export const OAKRIDGE = {
  tenant: '11111111-1111-4111-8111-111111111111',
  schoolId: '22222222-2222-4222-8222-222222222201',
  schoolName: 'Oakridge Elementary (synthetic)',
  actorRcc: '33333333-3333-4333-8333-333333333301',
  actorAdmin: '33333333-3333-4333-8333-333333333304',
  /**
   * P2-036b Oak seed staff id (cloud-api IDS.userOakExceptionCover).
   * Seeded as pickup_staff only so GET /v1/me returns membership.version.
   * Never userOakRcc. This client does not grant exception_operator onto actorRcc.
   */
  actorSyntheticExceptionCover: '33333333-3333-4333-8333-3333333333a6',
  actorTeacher: '33333333-3333-4333-8333-333333333302',
  actorVerifier: '33333333-3333-4333-8333-333333333305',
  actorGuardianAvery: '33333333-3333-4333-8333-333333333306',
  studentAlice: '44444444-4444-4444-8444-444444444401',
  studentBob: '44444444-4444-4444-8444-444444444402',
  studentJordan: '44444444-4444-4444-8444-444444444404',
  familyId: '55555555-5555-4555-8555-555555555501',
  familyLabel: 'Oak Family A',
  vehicleId: '66666666-6666-4666-8666-666666666601',
  vehiclePlate: 'TX SYN001',
  driverAlice: '77777777-7777-4777-8777-777777777701',
  laneId: 'lane-1',
  /** P2-015 / P2-024 Enhanced Jordan integrated path */
  sessionOakEnhanced: 'bbbb2222-2222-4222-8222-222222222201',
  visitOakEnhanced: 'bbbb2222-2222-4222-8222-222222222211',
  dismissalJordanEnhanced: 'bbbb2222-2222-4222-8222-222222222221',
  verificationJordanEnhanced: 'eeee5555-5555-4555-8555-555555555501',
  delegationJordanActive: 'cccc3333-3333-4333-8333-333333333301',
} as const;

export const STUDENT_LABELS: Record<string, string> = {
  [OAKRIDGE.studentAlice]: 'Alice Synthetic',
  [OAKRIDGE.studentBob]: 'Bob Synthetic',
  [OAKRIDGE.studentJordan]: 'Jordan Synthetic',
  // P2-118r2 F4 (QA P2-108h): seed IDS.studentRiley (synthetic; seed name 'Riley Quinn').
  '44444444-4444-4444-8444-444444444405': 'Riley Synthetic',
};

/**
 * P2-124: synthetic same-school active staff choices for Retain / return-to-class pickers.
 * Server still validates the id is active staff at the school. No staff-list route in OpenAPI
 * on this base — these are the seeded Oak staff ids only (local synthetic). Never elevates
 * userOakRcc roles.
 */
export const SAME_SCHOOL_STAFF_OPTIONS: ReadonlyArray<{ id: string; label: string }> = [
  { id: OAKRIDGE.actorRcc, label: 'Oak RCC operator (synthetic)' },
  { id: OAKRIDGE.actorAdmin, label: 'Oak school admin (synthetic)' },
  { id: OAKRIDGE.actorTeacher, label: 'Oak teacher (synthetic)' },
  { id: OAKRIDGE.actorSyntheticExceptionCover, label: 'Oak exception cover (synthetic)' },
  { id: OAKRIDGE.actorVerifier, label: 'Oak verifier (synthetic)' },
];
