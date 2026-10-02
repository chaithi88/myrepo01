import { SYNTHETIC_IDS } from './actors';

/** Local display map — API returns studentId only. Labeled synthetic. */
const ROSTER: Record<string, { displayName: string; classroomId: string; grade: string }> = {
  [SYNTHETIC_IDS.studentAlice]: {
    displayName: 'Alice Synthetic',
    classroomId: 'room-101',
    grade: '3',
  },
  [SYNTHETIC_IDS.studentBob]: {
    displayName: 'Bob Synthetic',
    classroomId: 'room-101',
    grade: '3',
  },
  [SYNTHETIC_IDS.studentCarol]: {
    displayName: 'Carol Synthetic',
    classroomId: 'room-202',
    grade: '4',
  },
  [SYNTHETIC_IDS.studentJordan]: {
    displayName: 'Jordan Quinn (synthetic)',
    classroomId: 'room-101',
    grade: '3',
  },
  /** Seed mirror — student.classroom_id room-101 (API does not return it). */
  [SYNTHETIC_IDS.studentRiley]: {
    displayName: 'Riley Quinn (synthetic)',
    classroomId: 'room-101',
    grade: '3',
  },
};

export function studentDisplay(studentId: string): {
  displayName: string;
  classroomId: string;
  grade: string;
  synthetic: true;
} {
  const hit = ROSTER[studentId];
  if (hit) return { ...hit, synthetic: true };
  return {
    displayName: `Student ${studentId.slice(0, 8)}… (synthetic id)`,
    classroomId: 'unlisted',
    grade: '—',
    synthetic: true,
  };
}

/** Classroom from the local seed mirror, or null when the student is unknown. */
export function rosterClassroomId(studentId: string): string | null {
  return ROSTER[studentId]?.classroomId ?? null;
}
