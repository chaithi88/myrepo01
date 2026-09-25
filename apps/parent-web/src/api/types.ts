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
  memberships: Array<{ schoolId: string; roles: string[]; tenantId?: string }>;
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
    timezone: string;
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
  /**
   * Optional pre-minted signed synthetic Bearer (CLI/env).
   * When null/omit, client mints via @rideguard/api-client (local demo only).
   */
  bearerToken?: string | null;
}

export interface GuardianTodayApi {
  readonly mode: 'synthetic' | 'cloud';
  getMe(signal?: AbortSignal): Promise<GuardianMe>;
  getToday(
    schoolId: string,
    opts?: { etag?: string | null; signal?: AbortSignal; schoolDate?: string | null },
  ): Promise<TodaySnapshot | null>;
  getRelationships?(signal?: AbortSignal): Promise<{ relationships: RelationshipDto[] }>;
}
