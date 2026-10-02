/**
 * Classroom assignments published by GET /v1/me (P2-030b).
 *
 * Membership shape: classroomAssignments: [{ classroomId }].
 * No local seed mirror. Oak classroom staff is room-101 only because that is
 * what the API returns — this module does not add rooms.
 */
import {
  classroomChoices,
  type ClassroomAssignment,
} from './classroomFilter';

export type MembershipClassroomSource = {
  classroomAssignments?: readonly { classroomId?: string | null; label?: string | null }[] | null;
} | null | undefined;

export function assignmentsFromMembership(
  membership: MembershipClassroomSource,
): ClassroomAssignment[] {
  const raw = membership?.classroomAssignments ?? [];
  return classroomChoices(
    raw.map((assignment) => ({
      classroomId: String(assignment?.classroomId ?? ''),
      label: assignment?.label ?? undefined,
    })),
  );
}
