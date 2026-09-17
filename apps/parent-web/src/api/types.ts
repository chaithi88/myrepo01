/** ParentView Today DTOs — provisional until Architect P2-000 OpenAPI lands. */

export type OperatingMode = 'STANDARD' | 'ENHANCED_SECURITY';

export type RelationshipStatus =
  | 'active'
  | 'pending-school-approval'
  | 'revoked'
  | 'none';

export type PickupMethod =
  | 'car_pickup'
  | 'walker'
  | 'bus'
  | 'other'
  | 'none';

export type BroadPickupStatus =
  | 'expected'
  | 'in_progress'
  | 'completed'
  | 'held'
  | 'other_method'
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

export interface GuardianMe {
  actorId: string;
  displayName: string;
  email?: string | null;
  /** Schools this guardian may switch among (tenant-scoped). */
  schools: Array<{
    schoolId: string;
    schoolName: string;
    timezone: string;
    operatingMode: OperatingMode;
  }>;
  /** Synthetic/demo marker — always true in mock; cloud may omit. */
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
  /** School-observed vs parent self-report — self-report is request only. */
  selfReportPending?: boolean;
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
  /** Linked/authorized children only — never other households. */
  children: TodayChildCard[];
  /** Domain empty: linked but no pickup plan today. */
  emptyDay: boolean;
  /** Account exists but no approved links / pending school approval. */
  pendingLink: boolean;
  synthetic: boolean;
}

export interface GuardianApiConfig {
  baseUrl: string;
  actorId: string;
  schoolId: string;
}

export interface GuardianTodayApi {
  readonly mode: 'synthetic' | 'cloud';
  getMe(signal?: AbortSignal): Promise<GuardianMe>;
  getToday(schoolId: string, opts?: { etag?: string | null; signal?: AbortSignal }): Promise<TodaySnapshot | null>;
}
