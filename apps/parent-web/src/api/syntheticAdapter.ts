/**
 * LABELED SYNTHETIC mock — offline / demo fallback only when cloud-api unreachable
 * or NEXT_PUBLIC_API_MODE=synthetic. Prefer live GET /v1/parent/today (P2-002).
 * Seed shape mirrors Oakridge Quinn family (not Harborview).
 */

import { GuardianApiError } from './errors';
import { SEED_IDS } from './demoActors';
import type { GuardianApiConfig, GuardianMe, GuardianTodayApi, TodaySnapshot } from './types';

export class SyntheticGuardianApi implements GuardianTodayApi {
  readonly mode = 'synthetic' as const;

  constructor(
    private readonly config: GuardianApiConfig,
    private readonly latencyMs = 40,
  ) {}

  private async delay(signal?: AbortSignal): Promise<void> {
    if (this.latencyMs <= 0) return;
    await new Promise<void>((resolve, reject) => {
      const t = setTimeout(resolve, this.latencyMs);
      signal?.addEventListener(
        'abort',
        () => {
          clearTimeout(t);
          reject(new GuardianApiError(0, { code: 'ABORTED', message: 'Aborted' }, 'Aborted'));
        },
        { once: true },
      );
    });
  }

  async getMe(signal?: AbortSignal): Promise<GuardianMe> {
    await this.delay(signal);
    const { actorId, schoolId } = this.config;
    if (actorId === SEED_IDS.userOakRcc) {
      return {
        actorId,
        displayName: 'Oak RCC (demo)',
        roles: ['rcc_operator'],
        schools: [
          {
            schoolId: SEED_IDS.schoolOak,
            schoolName: 'Oakridge Elementary (synthetic)',
            timezone: 'America/Chicago',
            operatingMode: 'STANDARD',
          },
        ],
        synthetic: true,
      };
    }
    if (actorId === SEED_IDS.guardianPine && schoolId === SEED_IDS.schoolOak) {
      return {
        actorId,
        displayName: 'Pine Guardian (demo)',
        roles: ['guardian'],
        schools: [],
        synthetic: true,
      };
    }
    if (actorId === SEED_IDS.guardianPine) {
      return {
        actorId,
        displayName: 'Pine Guardian (demo)',
        roles: ['guardian'],
        schools: [
          {
            schoolId: SEED_IDS.schoolPine,
            schoolName: 'Pinecrest Elementary (synthetic)',
            timezone: 'America/Chicago',
            operatingMode: 'STANDARD',
          },
        ],
        synthetic: true,
      };
    }
    if (actorId === SEED_IDS.guardianCasey) {
      return {
        actorId,
        displayName: 'Casey Quinn (demo)',
        roles: ['guardian'],
        schools: [
          {
            schoolId: SEED_IDS.schoolOak,
            schoolName: 'Oakridge Elementary (synthetic)',
            timezone: 'America/Chicago',
            operatingMode: 'STANDARD',
          },
        ],
        synthetic: true,
      };
    }
    return {
      actorId: SEED_IDS.guardianAvery,
      displayName: 'Avery Quinn (demo)',
      roles: ['guardian'],
      schools: [
        {
          schoolId: SEED_IDS.schoolOak,
          schoolName: 'Oakridge Elementary (synthetic)',
          timezone: 'America/Chicago',
          operatingMode: 'STANDARD',
        },
      ],
      synthetic: true,
    };
  }

  async getToday(
    schoolId: string,
    opts?: { etag?: string | null; signal?: AbortSignal; schoolDate?: string | null },
  ): Promise<TodaySnapshot | null> {
    await this.delay(opts?.signal);
    const { actorId } = this.config;

    if (actorId === SEED_IDS.userOakRcc) {
      throw new GuardianApiError(403, { code: 'ROLE_DENIED', message: 'Role not permitted' }, 'Denied');
    }
    if (actorId === SEED_IDS.guardianPine && schoolId === SEED_IDS.schoolOak) {
      throw new GuardianApiError(
        403,
        { code: 'CROSS_SCHOOL_DENIED', message: 'No membership for requested school' },
        'Denied',
      );
    }

    const generatedAt = new Date().toISOString();
    const schoolDate = opts?.schoolDate ?? this.config.schoolDate ?? SEED_IDS.seedSchoolDate;
    const emptyByDate = schoolDate !== SEED_IDS.seedSchoolDate;

    if (actorId === SEED_IDS.guardianCasey) {
      const snap: TodaySnapshot = {
        schoolId: SEED_IDS.schoolOak,
        schoolName: 'Oakridge Elementary (synthetic)',
        schoolDate,
        timezone: 'America/Chicago',
        operatingMode: 'STANDARD',
        guardianDisplayName: 'Casey Quinn (demo)',
        etag: `synth-casey-${schoolDate}`,
        generatedAt,
        children: emptyByDate
          ? [
              {
                studentId: SEED_IDS.studentJordan,
                displayName: 'Jordan Quinn',
                relationshipStatus: 'active',
                pickupMethod: 'none',
                broadStatus: 'no_plan',
                planChangeStatus: 'none',
              },
            ]
          : [
              {
                studentId: SEED_IDS.studentJordan,
                displayName: 'Jordan Quinn',
                relationshipStatus: 'active',
                pickupMethod: 'car_pickup',
                broadStatus: 'expected',
                planChangeStatus: 'none',
              },
              {
                studentId: SEED_IDS.studentRiley,
                displayName: 'Riley Quinn',
                relationshipStatus: 'pending-school-approval',
                pickupMethod: 'none',
                broadStatus: 'no_plan',
                planChangeStatus: 'none',
                delegationChip: 'pending-school-approval',
              },
            ],
        emptyDay: emptyByDate,
        pendingLink: false,
        synthetic: true,
        privacyNote: 'Fictional — synthetic demo data',
        dataSource: 'synthetic-mock',
      };
      if (opts?.etag === snap.etag) return null;
      return snap;
    }

    if (actorId === SEED_IDS.guardianPine) {
      const snap: TodaySnapshot = {
        schoolId: SEED_IDS.schoolPine,
        schoolName: 'Pinecrest Elementary (synthetic)',
        schoolDate,
        timezone: 'America/Chicago',
        operatingMode: 'STANDARD',
        guardianDisplayName: 'Pine Guardian (demo)',
        etag: `synth-pine-${schoolDate}`,
        generatedAt,
        children: [
          {
            studentId: SEED_IDS.studentCarol,
            displayName: 'Carol (demo)',
            relationshipStatus: 'active',
            pickupMethod: emptyByDate ? 'none' : 'car_pickup',
            broadStatus: emptyByDate ? 'no_plan' : 'expected',
            planChangeStatus: 'none',
          },
        ],
        emptyDay: emptyByDate,
        pendingLink: false,
        synthetic: true,
        privacyNote: 'Fictional — synthetic demo data',
        dataSource: 'synthetic-mock',
      };
      if (opts?.etag === snap.etag) return null;
      return snap;
    }

    // Avery
    const snap: TodaySnapshot = {
      schoolId: SEED_IDS.schoolOak,
      schoolName: 'Oakridge Elementary (synthetic)',
      schoolDate,
      timezone: 'America/Chicago',
      operatingMode: 'STANDARD',
      guardianDisplayName: 'Avery Quinn (demo)',
      etag: `synth-avery-${schoolDate}`,
      generatedAt,
      children: emptyByDate
        ? [
            {
              studentId: SEED_IDS.studentJordan,
              displayName: 'Jordan Quinn',
              relationshipStatus: 'active',
              pickupMethod: 'none',
              broadStatus: 'no_plan',
              planChangeStatus: 'none',
            },
            {
              studentId: SEED_IDS.studentRiley,
              displayName: 'Riley Quinn',
              relationshipStatus: 'active',
              pickupMethod: 'none',
              broadStatus: 'no_plan',
              planChangeStatus: 'none',
            },
          ]
        : [
            {
              studentId: SEED_IDS.studentJordan,
              displayName: 'Jordan Quinn',
              relationshipStatus: 'active',
              pickupMethod: 'car_pickup',
              broadStatus: 'expected',
              planChangeStatus: 'within-cutoff',
              cutoffLocalTime: '14:30',
            },
            {
              studentId: SEED_IDS.studentRiley,
              displayName: 'Riley Quinn',
              relationshipStatus: 'active',
              pickupMethod: 'car_pickup',
              broadStatus: 'expected',
              planChangeStatus: 'within-cutoff',
              cutoffLocalTime: '14:30',
            },
          ],
      emptyDay: emptyByDate,
      pendingLink: false,
      synthetic: true,
      privacyNote: 'Fictional — synthetic demo data',
      dataSource: 'synthetic-mock',
    };
    if (opts?.etag === snap.etag) return null;
    return snap;
  }
}
