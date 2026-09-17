/**
 * SYNTHETIC / FICTIONAL demo family for ParentView Today (TASK-P2-001).
 * Matches docs/design/screens/parentview-today.md sample.
 * Not real PII. Do not treat as production seed until Backend P2-002 lands.
 */

import type { GuardianMe, TodaySnapshot } from './types.js';

export const SYNTHETIC_IDS = {
  schoolHarbor: '22222222-2222-4222-8222-222222222210',
  /** Avery Quinn — linked guardian with Jordan & Riley */
  guardianAvery: '33333333-3333-4333-8333-333333333310',
  /** Pending school approval — no authorized children */
  guardianPending: '33333333-3333-4333-8333-333333333311',
  /** Empty-day: linked but no pickup plan for today */
  guardianEmptyDay: '33333333-3333-4333-8333-333333333312',
  /** No relationship to Harborview students (denied) */
  guardianDenied: '33333333-3333-4333-8333-333333333399',
  studentJordan: '44444444-4444-4444-8444-444444444410',
  studentRiley: '44444444-4444-4444-8444-444444444411',
  familyQuinn: '55555555-5555-4555-8555-555555555510',
} as const;

export const DEMO_ACTORS: Array<{
  id: string;
  label: string;
  description: string;
}> = [
  {
    id: SYNTHETIC_IDS.guardianAvery,
    label: 'Avery Quinn (demo)',
    description: 'Linked children: Jordan & Riley Quinn',
  },
  {
    id: SYNTHETIC_IDS.guardianPending,
    label: 'Casey Morgan (pending link)',
    description: 'Awaiting school approval — no roster',
  },
  {
    id: SYNTHETIC_IDS.guardianEmptyDay,
    label: 'Sam Rivera (empty day)',
    description: 'Linked child, no pickup planned today',
  },
  {
    id: SYNTHETIC_IDS.guardianDenied,
    label: 'Unrelated actor (denied)',
    description: 'Wrong guardian / no relationship',
  },
];

const HARBOR_SCHOOL = {
  schoolId: SYNTHETIC_IDS.schoolHarbor,
  schoolName: 'Harborview Elementary (synthetic)',
  timezone: 'America/Chicago',
  operatingMode: 'STANDARD' as const,
};

export function syntheticMeFor(actorId: string): GuardianMe {
  if (actorId === SYNTHETIC_IDS.guardianDenied) {
    return {
      actorId,
      displayName: 'Demo Actor (no link)',
      email: 'denied-demo@example.invalid',
      schools: [],
      synthetic: true,
    };
  }
  if (actorId === SYNTHETIC_IDS.guardianPending) {
    return {
      actorId,
      displayName: 'Casey Morgan (demo)',
      email: 'casey.morgan@example.invalid',
      schools: [HARBOR_SCHOOL],
      synthetic: true,
    };
  }
  if (actorId === SYNTHETIC_IDS.guardianEmptyDay) {
    return {
      actorId,
      displayName: 'Sam Rivera (demo)',
      email: 'sam.rivera@example.invalid',
      schools: [HARBOR_SCHOOL],
      synthetic: true,
    };
  }
  // Default Avery Quinn (+ any unknown actor treated as Avery for demo convenience only when matching id)
  return {
    actorId: SYNTHETIC_IDS.guardianAvery,
    displayName: 'Avery Quinn (demo)',
    email: 'avery.quinn@example.invalid',
    schools: [HARBOR_SCHOOL],
    synthetic: true,
  };
}

export function syntheticTodayFor(
  actorId: string,
  schoolId: string,
  generatedAt: string,
): TodaySnapshot {
  const baseMeta = {
    schoolId: SYNTHETIC_IDS.schoolHarbor,
    schoolName: HARBOR_SCHOOL.schoolName,
    schoolDate: '2026-09-17',
    timezone: HARBOR_SCHOOL.timezone,
    operatingMode: HARBOR_SCHOOL.operatingMode,
    generatedAt,
    synthetic: true as const,
  };

  if (actorId === SYNTHETIC_IDS.guardianDenied || schoolId !== SYNTHETIC_IDS.schoolHarbor) {
    // Caller should treat as denied; return empty payload with marker children.
    return {
      ...baseMeta,
      schoolId,
      guardianDisplayName: 'Demo Actor (no link)',
      etag: 'denied-0',
      children: [],
      emptyDay: false,
      pendingLink: false,
    };
  }

  if (actorId === SYNTHETIC_IDS.guardianPending) {
    return {
      ...baseMeta,
      guardianDisplayName: 'Casey Morgan (demo)',
      etag: 'pending-1',
      children: [],
      emptyDay: false,
      pendingLink: true,
    };
  }

  if (actorId === SYNTHETIC_IDS.guardianEmptyDay) {
    return {
      ...baseMeta,
      guardianDisplayName: 'Sam Rivera (demo)',
      etag: 'empty-day-1',
      children: [
        {
          studentId: '44444444-4444-4444-8444-444444444419',
          displayName: 'Taylor Rivera (demo)',
          relationshipStatus: 'active',
          pickupMethod: 'none',
          broadStatus: 'no_plan',
          planChangeStatus: 'none',
        },
      ],
      emptyDay: true,
      pendingLink: false,
    };
  }

  // Avery Quinn — authorized Jordan & Riley only
  return {
    ...baseMeta,
    guardianDisplayName: 'Avery Quinn (demo)',
    etag: 'harbor-avery-v3',
    children: [
      {
        studentId: SYNTHETIC_IDS.studentJordan,
        displayName: 'Jordan Quinn',
        relationshipStatus: 'active',
        pickupMethod: 'car_pickup',
        broadStatus: 'expected',
        planChangeStatus: 'within-cutoff',
        cutoffLocalTime: '14:30',
        delegationChip: null,
        carpoolChip: null,
      },
      {
        studentId: SYNTHETIC_IDS.studentRiley,
        displayName: 'Riley Quinn',
        relationshipStatus: 'active',
        pickupMethod: 'car_pickup',
        broadStatus: 'expected',
        planChangeStatus: 'within-cutoff',
        cutoffLocalTime: '14:30',
        delegationChip: null,
        carpoolChip: null,
      },
    ],
    emptyDay: false,
    pendingLink: false,
  };
}

/** Returns true when this actor has no authorized relationship for the school. */
export function isDeniedActor(actorId: string, schoolId: string): boolean {
  if (schoolId !== SYNTHETIC_IDS.schoolHarbor) return true;
  return actorId === SYNTHETIC_IDS.guardianDenied;
}
