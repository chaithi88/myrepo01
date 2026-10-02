/**
 * Synthetic authorized classroom assignments for local demos (P2-030).
 *
 * BLOCKER / server gap: cloud-api does not expose staff→classroom assignments.
 * GET /v1/me returns school roles only. Dismissal and session snapshot DTOs
 * return studentId but not classroomId (student.classroom_id stays in the DB).
 * Until Backend publishes assignments, TeacherView uses this seed mirror:
 * Oakridge classroom staff is assigned only to room-101, matching
 * services/cloud-api seed student.classroom_id for Oak students.
 * Do not offer classrooms the actor is not assigned to.
 */
import { SYNTHETIC_IDS } from './actors';
import {
  classroomChoices,
  type ClassroomAssignment,
} from './classroomFilter';

const SYNTHETIC_CLASSROOM_ASSIGNMENTS: Record<string, readonly ClassroomAssignment[]> = {
  [SYNTHETIC_IDS.userOakTeacher]: [
    { classroomId: 'room-101', label: 'Room 101 (synthetic)' },
  ],
};

export function assignmentsForActor(actorId: string): ClassroomAssignment[] {
  return classroomChoices(SYNTHETIC_CLASSROOM_ASSIGNMENTS[actorId] ?? []);
}
