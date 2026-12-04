/** ParentView DTOs — aligned with cloud-api P2-002 guardianService (+ UI view model). */

export type OperatingMode = 'STANDARD' | 'ENHANCED_SECURITY';

export type ApiMode = 'auto' | 'cloud' | 'synthetic';

export type RelationshipStatus = 'active' | 'pending-school-approval' | 'revoked' | 'none';

export type PickupMethod = 'car_pickup' | 'car' | 'walker' | 'bus' | 'other' | 'none';

export type BroadPickupStatus =
  | 'expected'
  | 'in_progress'
  | 'in-progress'
  | 'completed'
  | 'held'
  | 'other_method'
  | 'other'
  | 'no_plan';

export type PlanChangeStatus =
  | 'none'
  | 'within-cutoff'
  | 'cutoff-passed-school-review';

export interface ApiErrorBody {
  code?: string;
  message?: string;
  requestId?: string;
}

/** Live GET /v1/me */
export interface MeResponse {
  actorId: string;
  displayName: string;
  memberships: Array<{
    schoolId: string;
    roles: string[];
    tenantId?: string;
    version?: number;
    /**
     * Contract: packages/contracts/openapi/openapi.yaml MeResponse.memberships[].timezone
     * (P2-097 Part 5, on main at eb15169; optional, nullable, IANA; same meaning as
     * DelegatePassSnapshot.timezone). TS mirror of the OpenAPI schema — contracts ship no TS
     * types; conformance is pinned by test/contractFixtures.test.ts against main's fixtures.
     * Server side (P2-094b) not on main yet. Missing / null / invalid ⇒ "Time zone unavailable".
     */
    timezone?: string | null;
  }>;
}

/** Live GET /v1/relationships */
export interface RelationshipDto {
  id: string;
  schoolId: string;
  guardianUserId: string;
  studentId: string;
  studentDisplayName: string;
  source: string;
  permissions: string[];
  effectiveFrom: string;
  effectiveTo: string | null;
  restrictionRef: string | null;
  status: 'active' | 'pending-school-approval';
}

/** Live GET /v1/parent/today child */
export interface ParentTodayChildDto {
  studentId: string;
  displayName: string;
  relationshipStatus: 'active' | 'pending-school-approval';
  permissions: string[];
  pickupMethod: string | null;
  broadStatus: string | null;
  dismissalState: string | null;
  /**
   * P2-131a (additive, Backend P2-131b): 'bus' | 'walker' on dismiss-other-method rows, else null.
   * Optional: absent until P2-131b is live. Unknown values are ignored by the mapper.
   */
  otherMethod?: string | null;
  familyId: string | null;
}

/** Live GET /v1/parent/today */
export interface ParentTodayResponse {
  generatedAt: string;
  schoolId: string;
  schoolName: string;
  timezone: string;
  schoolDate: string;
  guardian: { userId: string; displayName: string };
  children: ParentTodayChildDto[];
  privacyNote: string;
}

export interface GuardianMe {
  actorId: string;
  displayName: string;
  email?: string | null;
  schools: Array<{
    schoolId: string;
    schoolName: string;
    /** School IANA timezone when the API provides one; null = unavailable (never guessed). */
    timezone: string | null;
    operatingMode: OperatingMode;
  }>;
  roles: string[];
  synthetic?: boolean;
}

export interface TodayChildCard {
  studentId: string;
  displayName: string;
  relationshipStatus: RelationshipStatus;
  pickupMethod: PickupMethod;
  broadStatus: BroadPickupStatus;
  planChangeStatus: PlanChangeStatus;
  cutoffLocalTime?: string | null;
  delegationChip?: string | null;
  carpoolChip?: string | null;
  selfReportPending?: boolean;
  permissions?: string[];
  /** Raw domain dismissal state from GET /v1/parent/today (Enhanced path). */
  dismissalState?: string | null;
  /** ParentView label — Ready for pickup / Release authorized / Handed over. */
  dismissalLabel?: string | null;
  /**
   * P2-131p (additive, read-only): recorded classroom disposition (absent / bus / walker).
   * null/absent when none recorded or the server did not send it. Never staff or reason text.
   */
  disposition?: import('../lib/dispositionStatus').ChildDisposition | null;
}

export interface TodaySnapshot {
  schoolId: string;
  schoolName: string;
  schoolDate: string;
  timezone: string;
  operatingMode: OperatingMode;
  guardianDisplayName: string;
  etag: string;
  generatedAt: string;
  children: TodayChildCard[];
  emptyDay: boolean;
  pendingLink: boolean;
  /** true when data came from labeled offline mock fallback */
  synthetic: boolean;
  privacyNote?: string;
  dataSource: 'cloud-api' | 'synthetic-mock';
}

export interface GuardianApiConfig {
  baseUrl: string;
  actorId: string;
  schoolId: string;
  schoolDate?: string | null;
  /** P2-095: injectable clock (tests). Synthetic mock uses it for its fixture "today". */
  clock?: () => Date;
  /**
   * Optional pre-minted signed synthetic Bearer (CLI/env).
   * When null/omit, client mints via @rideguard/api-client (local demo only).
   */
  bearerToken?: string | null;
}

export type DelegationState =
  | 'proposed'
  | 'pending_guardian_approval'
  | 'pending_school_approval'
  | 'active'
  | 'revoked'
  | 'expired'
  | 'consumed';

export type ParentDelegationStatus =
  | 'pending'
  | 'failed'
  | 'expired'
  | 'revoked'
  | 'completed';

export interface DelegationDto {
  delegationId: string;
  studentId: string;
  schoolId: string;
  tenantId?: string;
  schoolDate: string;
  windowStart: string;
  windowEnd: string;
  delegateName: string;
  /** Protocol-authoritative domain state (OpenAPI DelegationState). */
  state: DelegationState | string;
  /**
   * Parent chip vocabulary from P2-020a.
   * Note: Backend maps both `active` and `consumed` → `completed`;
   * UI must use `state` to show Active vs Completed (consumed).
   */
  parentStatus?: ParentDelegationStatus | string;
  authorizationRevision: number;
  version: number;
  createdAt: string;
  consumptionReleaseCommitId?: string | null;
  /** Create-only plaintext claim for delegate-web deep link (hash stored server-side). */
  claimToken?: string | null;
  claimExpiresAt?: string | null;
  /** @deprecated prefer claimToken — kept for seeded Jordan attach */
  demoClaimToken?: string | null;
  expiresAt?: string | null;
}

export interface CreateDelegationInput {
  studentId: string;
  schoolDate: string;
  windowStart: string;
  windowEnd: string;
  delegateName: string;
  delegateContact: string;
  consentAcknowledged: boolean;
}

export interface RevokeDelegationResult {
  delegationId: string;
  revocationStatus: 'confirmed' | 'already_committed' | string;
  alreadyCommittedRelease: boolean;
  releaseCommitId: string | null;
  staffAlertRecommended: boolean;
  version: number;
  parentStatus?: ParentDelegationStatus | string;
}

export type InvitationState =
  | 'proposed'
  | 'pending_guardian_approval'
  | 'pending_school_approval'
  | 'accepted'
  | 'approved'
  | 'denied'
  | 'expired'
  | 'revoked'
  | string;

export interface InvitationDto {
  invitationId: string;
  schoolId: string;
  studentId: string;
  studentDisplayName?: string;
  guardianUserId?: string;
  state: InvitationState;
  version?: number;
  familyId?: string | null;
  createdAt?: string;
  expiresAt?: string | null;
}

export interface AcceptInvitationResult {
  invitationId?: string;
  state?: string;
  /** SEC-013: accept does not grant student operational access until school approval. */
  accessGranted?: boolean;
  [key: string]: unknown;
}

/** Scaffold only — Backend P2-020a has no pickup-plan change route on tip. */
export type PlanChangeRequestStatus =
  | 'draft'
  | 'submitted'
  | 'applied'
  | 'in_school_review'
  | 'approved'
  | 'rejected'
  | 'cancelled'
  | 'blocked_missing_api';

export interface PlanChangeScaffold {
  studentId: string;
  currentMethod: string | null;
  requestedMethod: string;
  schoolDate: string;
  cutoffLocalTime: string;
  withinCutoff: boolean;
  status: PlanChangeRequestStatus;
  note: string;
}


/** P2-020a pickup-plan read model (GET /v1/pickup-plans*). */
export interface PickupPlanDto {
  planId: string;
  studentId: string;
  schoolId: string;
  planDate: string;
  method: string;
  windowStart: string | null;
  windowEnd: string | null;
  version: number;
}

export type PlanChangeDisposition =
  | 'applied'
  | 'pending_school_review'
  | 'approved'
  | 'rejected'
  | 'cancelled';

export type PlanCutoffClass = 'within-cutoff' | 'cutoff-passed-school-review' | string;

export interface PickupPlanChangeRequestDto {
  changeRequestId: string;
  studentId: string;
  schoolId: string;
  planDate: string;
  requestedByUserId: string;
  fromMethod: string | null;
  toMethod: string;
  disposition: PlanChangeDisposition | string;
  cutoffClass: PlanCutoffClass;
  reason: string | null;
  /** Set only on cancel. Does not replace `reason`. */
  cancelReason?: string | null;
  decidedByUserId: string | null;
  decidedAt: string | null;
  version: number;
  createdAt: string;
}

export interface CreatePlanChangeInput {
  toMethod: 'car' | 'bus' | 'walker' | string;
  schoolDate?: string;
  reason?: string;
}

export interface CreatePlanChangeResult {
  changeRequest: PickupPlanChangeRequestDto;
  plan: PickupPlanDto | null;
  policyNote: string;
}

export interface CancelPlanChangeInput {
  expectedVersion: number;
  reason?: string;
}

export interface CancelPlanChangeResult {
  changeRequest: PickupPlanChangeRequestDto;
  /** Server's current live plan. Unchanged when a pending request is cancelled. */
  plan: PickupPlanDto | null;
  policyNote: string;
}

export interface GuardianTodayApi {
  readonly mode: 'synthetic' | 'cloud';
  getMe(signal?: AbortSignal): Promise<GuardianMe>;
  getToday(
    schoolId: string,
    opts?: { etag?: string | null; signal?: AbortSignal; schoolDate?: string | null },
  ): Promise<TodaySnapshot | null>;
  getRelationships?(signal?: AbortSignal): Promise<{ relationships: RelationshipDto[] }>;
  listDelegations?(
    opts?: { schoolDate?: string; studentId?: string; signal?: AbortSignal },
  ): Promise<{ delegations: DelegationDto[] }>;
  createDelegation?(
    input: CreateDelegationInput,
    opts?: { signal?: AbortSignal; idempotencyKey?: string },
  ): Promise<DelegationDto>;
  revokeDelegation?(
    delegationId: string,
    body: { expectedVersion: number; reason: string },
    opts?: { signal?: AbortSignal; idempotencyKey?: string },
  ): Promise<RevokeDelegationResult>;
  listInvitations?(signal?: AbortSignal): Promise<{ invitations: InvitationDto[] }>;
  acceptInvitation?(
    token: string,
    opts?: { signal?: AbortSignal; idempotencyKey?: string },
  ): Promise<AcceptInvitationResult>;
  /** Always LINK_REVIEW_REQUIRED on tip (SEC-013) — UX demonstrates denial. */
  requestSelfLink?(
    body: { studentId?: string; verifiedPhone?: string; verifiedEmail?: string },
    opts?: { signal?: AbortSignal },
  ): Promise<unknown>;
  listPickupPlans?(
    opts?: { schoolDate?: string; signal?: AbortSignal },
  ): Promise<{ plans: PickupPlanDto[]; timezone?: string }>;
  getPickupPlan?(
    studentId: string,
    opts?: { schoolDate?: string; signal?: AbortSignal },
  ): Promise<PickupPlanDto>;
  listPlanChangeRequests?(
    studentId: string,
    opts?: { schoolDate?: string; signal?: AbortSignal },
  ): Promise<{ changeRequests: PickupPlanChangeRequestDto[]; timezone?: string }>;
  createPlanChangeRequest?(
    studentId: string,
    input: CreatePlanChangeInput,
    opts?: { signal?: AbortSignal; idempotencyKey?: string },
  ): Promise<CreatePlanChangeResult>;
  /** Own pending_school_review only. Does not mutate the live plan locally. */
  cancelPlanChangeRequest?(
    changeRequestId: string,
    input: CancelPlanChangeInput,
    opts?: { signal?: AbortSignal; idempotencyKey?: string },
  ): Promise<CancelPlanChangeResult>;
}

