export type OperatingMode = 'STANDARD' | 'ENHANCED_SECURITY';

export type ActionPhase = 'idle' | 'pending' | 'committed' | 'failed';

export interface ApiErrorBody {
  code?: string;
  message?: string;
  requestId?: string;
}

export interface MeResponse {
  actorId: string;
  displayName: string;
  memberships: Array<{
    schoolId: string;
    roles: string[];
    tenantId: string;
    /** Present when the server includes membership version. Do not invent one. */
    version?: number;
  }>;
}

export interface SessionDto {
  sessionId: string;
  schoolId: string;
  schoolDate: string;
  mode: OperatingMode;
  status: string;
  version: number;
  policyRevision?: number;
}

export interface VisitDto {
  visitId: string;
  sessionId: string;
  schoolId: string;
  laneId: string | null;
  vehicleId: string | null;
  familyId: string | null;
  state: string;
  version: number;
  studentIds: string[];
}

export interface BatchDto {
  batchId: string;
  sessionId: string;
  schoolId: string;
  laneId: string;
  state: string;
  version: number;
  visitIds: string[];
}

export interface DismissalDto {
  dismissalId: string;
  sessionId: string;
  schoolId: string;
  studentId: string;
  visitId: string | null;
  state: string;
  releaseCommitId: string | null;
  version: number;
  /** Present after retain (dismiss_other) — never means collected. */
  disposition?: string;
  safeDisposition?: string;
}

export interface SignalCommandDto {
  commandId: string;
  state: string;
  note?: string;
}

export interface AuthorizeExitResponse {
  batch: BatchDto;
  signalCommand: SignalCommandDto;
}

export interface StageBatchResponse {
  batch: BatchDto;
  dismissals: DismissalDto[];
}

/** GET /v1/sessions/:id/snapshot + SSE snapshot (W1-012 / W1-017). */
export interface SessionSnapshotDto {
  session: SessionDto;
  visits: VisitDto[];
  batches: BatchDto[];
  dismissals: DismissalDto[];
  /** ISO when aggregate was computed (stale age base). */
  generatedAt: string;
  /** ISO server wall clock at emit/response. */
  serverTime?: string;
  /** Client stale banner when age of generatedAt exceeds this (default 10000). */
  recommendedStaleAfterMs?: number;
  etag: string;
}

/** ExceptionCase from GET /v1/exceptions (OpenAPI ExceptionCase). */
export interface ExceptionCaseApiDto {
  exceptionId: string;
  schoolId: string;
  sessionId: string;
  studentId?: string | null;
  dismissalId?: string | null;
  visitId?: string | null;
  laneId?: string | null;
  familyLabel?: string | null;
  type: string;
  severity?: 'low' | 'medium' | 'high' | 'critical';
  status?: 'open' | 'in_progress' | 'pending_secondary' | 'deferred' | 'resolved';
  reason: string;
  restrictionDetail?: string | null;
  ownerName?: string | null;
  evidenceSummary?: string | null;
  policySummary?: string | null;
  priorActions?: string[] | null;
  allowedResolutions?: string[] | null;
  secondaryReviewerRequired?: boolean;
  secondaryReviewerName?: string | null;
  openedAt?: string | null;
  version: number;
}

export interface AuditEventApiDto {
  auditId: string;
  actorId: string;
  occurredAt: string;
  action: string;
  entityType: string;
  entityId: string;
  reason?: string | null;
  outcome: string;
  beforeState?: string | null;
  afterState?: string | null;
}
