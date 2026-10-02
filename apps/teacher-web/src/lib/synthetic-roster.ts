import { SYNTHETIC_IDS } from './actors';

/** Local display names only. Classroom comes from dismissal.classroomId, not this map. */
const ROSTER: Record<string, { displayName: string; grade: string }> = {
  [SYNTHETIC_IDS.studentAlice]: {
    displayName: 'Alice Synthetic',
    grade: '3',
  },
  [SYNTHETIC_IDS.studentBob]: {
    displayName: 'Bob Synthetic',
    grade: '3',
  },
  [SYNTHETIC_IDS.studentCarol]: {
    displayName: 'Carol Synthetic',
    grade: '4',
  },
  [SYNTHETIC_IDS.studentJordan]: {
    displayName: 'Jordan Quinn (synthetic)',
    grade: '3',
  },
  [SYNTHETIC_IDS.studentRiley]: {
    displayName: 'Riley Quinn (synthetic)',
    grade: '3',
  },
};

export function studentDisplay(studentId: string): {
  displayName: string;
  grade: string;
  synthetic: true;
} {
  const hit = ROSTER[studentId];
  if (hit) return { ...hit, synthetic: true };
  return {
    displayName: `Student ${studentId.slice(0, 8)}… (synthetic id)`,
    grade: '—',
    synthetic: true,
  };
}
