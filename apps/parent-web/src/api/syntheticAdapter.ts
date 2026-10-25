/**
 * LABELED SYNTHETIC mock — offline / demo fallback only when cloud-api unreachable
 * or NEXT_PUBLIC_API_MODE=synthetic. Prefer live GET /v1/parent/today (P2-002).
 * Seed shape mirrors Oakridge Quinn family (not Harborview).
 */

import { GuardianApiError } from './errors';
import { SEED_IDS, syntheticFixtureSchoolDate } from './demoActors';
import type { GuardianApiConfig, GuardianMe, GuardianTodayApi, TodaySnapshot } from './types';

export class SyntheticGuardianApi implements GuardianTodayApi {
  readonly mode = 'synthetic' as const;

  constructor(
    private readonly config: GuardianApiConfig,
    private readonly latencyMs = 40,
  ) {}

  /** Mock server "today" in its synthetic school zone (injectable clock). */
  private fixtureDate(): string {
    return syntheticFixtureSchoolDate((this.config.clock ?? (() => new Date()))());
  }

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
    const fixtureDate = this.fixtureDate();
    const schoolDate = opts?.schoolDate ?? this.config.schoolDate ?? fixtureDate;
    const emptyByDate = schoolDate !== fixtureDate;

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
  async listDelegations(opts?: {
    schoolDate?: string;
    studentId?: string;
    signal?: AbortSignal;
  }): Promise<{ delegations: import('./types').DelegationDto[] }> {
    await this.delay(opts?.signal);
    const schoolDate = opts?.schoolDate ?? this.fixtureDate();
    return {
      delegations: [
        {
          delegationId: SEED_IDS.delegationJordanActive,
          studentId: SEED_IDS.studentJordan,
          schoolId: SEED_IDS.schoolOak,
          schoolDate,
          windowStart: new Date().toISOString(),
          windowEnd: new Date(Date.now() + 4 * 3600_000).toISOString(),
          delegateName: 'Pat Delegate (synthetic)',
          state: 'active',
          parentStatus: 'completed',
          authorizationRevision: 1,
          version: 1,
          createdAt: new Date().toISOString(),
          demoClaimToken: SEED_IDS.claimTokenJordanLive,
        },
      ],
    };
  }

  async createDelegation(
    input: import('./types').CreateDelegationInput,
    opts?: { signal?: AbortSignal; idempotencyKey?: string },
  ): Promise<import('./types').DelegationDto> {
    await this.delay(opts?.signal);
    return {
      delegationId: 'synth-delegation-created',
      studentId: input.studentId,
      schoolId: this.config.schoolId,
      schoolDate: input.schoolDate,
      windowStart: input.windowStart,
      windowEnd: input.windowEnd,
      delegateName: input.delegateName,
      state: 'active',
      parentStatus: 'completed',
      authorizationRevision: 1,
      version: 1,
      createdAt: new Date().toISOString(),
      claimToken: 'synth-claim-created-demo',
      claimExpiresAt: input.windowEnd,
    };
  }

  async revokeDelegation(
    delegationId: string,
    body: { expectedVersion: number; reason: string },
    opts?: { signal?: AbortSignal; idempotencyKey?: string },
  ): Promise<import('./types').RevokeDelegationResult> {
    await this.delay(opts?.signal);
    void body;
    return {
      delegationId,
      revocationStatus: 'confirmed',
      alreadyCommittedRelease: false,
      releaseCommitId: null,
      staffAlertRecommended: false,
      version: body.expectedVersion + 1,
      parentStatus: 'revoked',
    };
  }

  async listInvitations(
    signal?: AbortSignal,
  ): Promise<{ invitations: import('./types').InvitationDto[] }> {
    await this.delay(signal);
    return {
      invitations: [
        {
          invitationId: 'synth-invite-riley',
          schoolId: SEED_IDS.schoolOak,
          studentId: SEED_IDS.studentRiley,
          studentDisplayName: 'Riley Quinn',
          state: 'pending_guardian_approval',
          createdAt: new Date().toISOString(),
        },
      ],
    };
  }

  async acceptInvitation(
    token: string,
    opts?: { signal?: AbortSignal; idempotencyKey?: string },
  ): Promise<import('./types').AcceptInvitationResult> {
    await this.delay(opts?.signal);
    return {
      invitationId: 'synth-invite-accepted',
      state: 'accepted',
      accessGranted: false,
      tokenPreview: token.slice(0, 8),
    };
  }

  async requestSelfLink(
    body: { studentId?: string; verifiedPhone?: string; verifiedEmail?: string },
    opts?: { signal?: AbortSignal },
  ): Promise<unknown> {
    await this.delay(opts?.signal);
    void body;
    throw new GuardianApiError(
      403,
      { code: 'LINK_REVIEW_REQUIRED', message: 'School review required (SEC-013)' },
      'School review required',
    );
  }

  async listPickupPlans(opts?: {
    schoolDate?: string;
    signal?: AbortSignal;
  }): Promise<{ plans: import('./types').PickupPlanDto[] }> {
    await this.delay(opts?.signal);
    const planDate = opts?.schoolDate ?? this.fixtureDate();
    return {
      plans: [
        {
          planId: 'synth-plan-jordan',
          studentId: SEED_IDS.studentJordan,
          schoolId: SEED_IDS.schoolOak,
          planDate,
          method: 'car',
          windowStart: null,
          windowEnd: null,
          version: 1,
        },
      ],
    };
  }

  async getPickupPlan(
    studentId: string,
    opts?: { schoolDate?: string; signal?: AbortSignal },
  ): Promise<import('./types').PickupPlanDto> {
    const { plans } = await this.listPickupPlans(opts);
    const hit = plans.find((p) => p.studentId === studentId) ?? plans[0];
    if (!hit) {
      throw new GuardianApiError(404, { code: 'NOT_FOUND', message: 'No plan' }, 'No plan');
    }
    return { ...hit, studentId };
  }

  async listPlanChangeRequests(
    studentId: string,
    opts?: { schoolDate?: string; signal?: AbortSignal },
  ): Promise<{ changeRequests: import('./types').PickupPlanChangeRequestDto[] }> {
    await this.delay(opts?.signal);
    return { changeRequests: [] };
  }

  async createPlanChangeRequest(
    studentId: string,
    input: import('./types').CreatePlanChangeInput,
    opts?: { signal?: AbortSignal; idempotencyKey?: string },
  ): Promise<import('./types').CreatePlanChangeResult> {
    await this.delay(opts?.signal);
    const disposition =
      input.toMethod === 'bus' ? 'pending_school_review' : 'applied';
    const planDate = input.schoolDate ?? this.fixtureDate();
    return {
      changeRequest: {
        changeRequestId: 'synth-pcr-1',
        studentId,
        schoolId: this.config.schoolId,
        planDate,
        requestedByUserId: this.config.actorId,
        fromMethod: 'car',
        toMethod: String(input.toMethod),
        disposition,
        cutoffClass: 'within-cutoff',
        reason: input.reason ?? null,
        decidedByUserId: null,
        decidedAt: null,
        version: 1,
        createdAt: new Date().toISOString(),
      },
      plan:
        disposition === 'applied'
          ? {
              planId: 'synth-plan-jordan',
              studentId,
              schoolId: this.config.schoolId,
              planDate,
              method: String(input.toMethod),
              windowStart: null,
              windowEnd: null,
              version: 2,
            }
          : null,
      policyNote:
        disposition === 'applied'
          ? 'Demo: applied within cutoff'
          : 'Demo: bus requires school review',
    };
  }

}
