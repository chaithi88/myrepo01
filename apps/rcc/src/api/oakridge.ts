/**
 * Oakridge synthetic fixture IDs — mirror of services/cloud-api/src/db/ids.ts.
 * Keep aligned with TeacherView / cloud-api seed. Never real students.
 */
export const OAKRIDGE = {
  tenant: '11111111-1111-4111-8111-111111111111',
  schoolId: '22222222-2222-4222-8222-222222222201',
  schoolName: 'Oakridge Elementary (synthetic)',
  actorRcc: '33333333-3333-4333-8333-333333333301',
  actorTeacher: '33333333-3333-4333-8333-333333333302',
  studentAlice: '44444444-4444-4444-8444-444444444401',
  studentBob: '44444444-4444-4444-8444-444444444402',
  familyId: '55555555-5555-4555-8555-555555555501',
  familyLabel: 'Oak Family A',
  vehicleId: '66666666-6666-4666-8666-666666666601',
  vehiclePlate: 'TX SYN001',
  driverAlice: '77777777-7777-4777-8777-777777777701',
  laneId: 'lane-1',
} as const;

export const STUDENT_LABELS: Record<string, string> = {
  [OAKRIDGE.studentAlice]: 'Alice Synthetic',
  [OAKRIDGE.studentBob]: 'Bob Synthetic',
};
