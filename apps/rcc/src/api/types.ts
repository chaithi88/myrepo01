export type OperatingMode = 'STANDARD' | 'ENHANCED_SECURITY';

export type ActionPhase = 'idle' | 'pending' | 'committed' | 'failed';

export interface ApiErrorBody {
  code?: string;
  message?: string;
  requestId?: string;
  /** Code-specific structured detail, when the contract defines one (e.g. DispositionIncompleteError). */
  details?: unknown;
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
    /**
     * P2-097 Part 5 contract (frozen at 1dd6c52, task/P2-097c-me-timezone): optional, nullable
     * IANA name of this membership's school timezone (minLength 1). Display only, never an
     * authorization input. Absent on older servers (including main 1fe6030). If absent, null,
     * empty or not a valid IANA zone, the RCC shows "time zone unavailable" with no fallback.
     */
    timezone?: string | null;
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
  /** Present on close/reopen responses (P2-042). */
  closureReportId?: string;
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
  /** P2-042: true when POST /v1/visits/{id}/resolve (unknown:true) recorded a disassociation. */
  disassociated?: boolean;
  disassociation?: VisitDisassociationDto | null;
}

/** P2-042 visit DTO field `disassociation`. Not exception resolution. */
export interface VisitDisassociationDto {
  disassociationId: string;
  visitId: string;
  actorId: string;
  disassociatedAt: string | null;
  visitVersion: number;
  resolvesException: false;
  marksCollected: false;
  authorizesExit: false;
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
  /** P2-042 hold response: named responsible staff, when the hold carried one. */
  responsibleStaffId?: string | null;
  /** P2-050b hold/retain detail: the reason exactly as the server stored it (null when none). */
  reason?: string | null;
  /**
   * P2-131a (ADR-014, additive) DismissalRow.otherMethod: `bus` | `walker` only on a
   * `dismissed_other_method` row recorded by POST /dismissals/{id}/dismiss-other-method. Null or
   * absent on every other row, including retained rows. Never a vehicle release, never collected.
   * Typed as string so an unknown value is shown raw rather than dropped.
   */
  otherMethod?: string | null;
}

/** P2-131a VisitExitRequest (strict allowlist). physicalExitConfirmed false is 400 EXIT_NOT_CONFIRMED. */
export interface VisitExitBody {
  expectedVersion: number;
  physicalExitConfirmed: true;
}

/** P2-131a BatchBeginClearingRequest (strict allowlist). */
export interface BatchBeginClearingBody {
  expectedVersion: number;
}

/** P2-131a BatchCloseRequest (strict allowlist). physicalExitConfirmed false is 400 EXIT_NOT_CONFIRMED. */
export interface BatchCloseBody {
  expectedVersion: number;
  physicalExitConfirmed: true;
}

/** P2-131a4 DispositionReasonCode (closed; required for school_admin on record routes, optional for classroom_staff). */
export type DispositionReasonCode = 'parent_contacted_school' | 'school_record' | 'classroom_report' | 'other_documented';
/** P2-131a4 DispositionRevertReasonCode (closed; required). */
export type DispositionRevertReasonCode = 'recorded_in_error' | 'plan_changed';
/** P2-131a3 VisitCancelReasonCode (closed; verified by the server). */
export type VisitCancelReasonCode = 'all_students_non_car' | 'false_detection';

/** P2-131a4b MarkAbsentRequest (one shared schema; strict allowlist). */
export interface MarkAbsentBody {
  expectedVersion: number;
  reasonCode?: DispositionReasonCode;
}

/** P2-131a / P2-131a4 DismissOtherMethodRequest (strict allowlist; no vehicle fields). */
export interface DismissOtherMethodBody {
  expectedVersion: number;
  method: 'bus' | 'walker';
  reasonCode?: DispositionReasonCode;
}

/** P2-131a4 DismissalRevertRequest (strict allowlist; reasonCode required). */
export interface DismissalRevertBody {
  expectedVersion: number;
  reasonCode: DispositionRevertReasonCode;
}

/** P2-131a3 VisitCancelRequest (strict allowlist). */
export interface VisitCancelBody {
  expectedVersion: number;
  reasonCode: VisitCancelReasonCode;
}

/** P2-131a3 BatchDiscardRequest (no reason, no physicalExitConfirmed). */
export interface BatchDiscardBody {
  expectedVersion: number;
}

/** P2-131a BatchTransitionResponse (begin-clearing / close). No bay fields; no signal command. */
export interface BatchTransitionResponse {
  batchId: string;
  sessionId: string;
  schoolId: string;
  laneId: string;
  state: string;
  version: number;
  visitIds: string[];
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
  /** P2-041c/P2-042b: uuid, or null for a session-less case (never ''). */
  sessionId: string | null;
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
  secondaryReviewerUserId?: string | null;
  ownerUserId?: string | null;
  delegationId?: string | null;
  /** P2-042: case visit observation disassociated. resolvesException is always false. */
  visitDisassociation?: ExceptionVisitDisassociationDto | null;
  resolutionActions?: ResolutionActionApiDto[] | null;
  openedAt?: string | null;
  version: number;
}

/** P2-042 ExceptionCase.visitDisassociation. */
export interface ExceptionVisitDisassociationDto {
  disassociationId: string;
  visitId: string;
  actorId: string;
  disassociatedAt: string | null;
  resolvesException: false;
}

/** P2-042 ExceptionCase.resolutionActions[] (server C3 map). */
export interface ResolutionActionApiDto {
  exceptionType: string;
  resolution: string | null;
  status: 'executable' | 'blocked' | 'unsupported';
  underlyingWorkflow: string | null;
  blockCode: 'EVIDENCE_REGISTRY_UNAVAILABLE' | 'WORKFLOW_MISSING' | null;
  blockReason: string | null;
  evidenceRequired: boolean;
}

/** POST /v1/sessions/{id}/close body (P2-042). No actor, timestamp, effect, or custody keys. */
export interface CloseSessionBody {
  expectedVersion: number;
  reconciliationReportId: string;
  unresolvedCaseAcknowledgements: Array<{
    caseId: string;
    reasonForRemainingOpen: string;
    nextFollowUp: string;
  }>;
}

export interface CloseSessionResponse {
  session: SessionDto;
  closureReport: {
    closureReportId: string;
    sessionId: string;
    closedByActorId: string;
    closedAt: string;
    sessionVersionClosed: number;
    reconciliationReportId: string;
    studentDispositionCounts: Array<{ disposition: string; count: number }>;
    acknowledgements: Array<{
      caseId: string;
      acknowledgingActorId: string;
      acknowledgedAt: string;
      reasonForRemainingOpen: string;
      nextFollowUp: string;
      clearsHold: false;
      resolvesCase: false;
      marksCollected: false;
    }>;
    immutable: true;
    unresolvedCasesRemainOpen: true;
    clearsHolds: false;
    marksCollected: false;
  };
  audit: AuditEventApiDto;
}

export interface ReopenSessionResponse {
  session: SessionDto;
  closureReportId: string;
  closureReportUnchanged: true;
  replaysCommands: false;
  restoresConsumedAuthorizations: false;
  changesHandoffStatus: false;
  audit?: AuditEventApiDto;
}

/**
 * POST /v1/exceptions/{id}/secondary-approvals body (P2-042d, db97209). Only the stored
 * proposal id and the server case version. The proposal, its proposer, digest, and evidence
 * revision are server-owned (422 PROPOSAL_SERVER_OWNED / EVIDENCE_REVISION_SERVER_OWNED).
 */
export interface SecondaryApprovalBody {
  expectedVersion: number;
  proposalId: string;
}

export interface SecondaryApprovalDto {
  approvalId: string;
  exceptionId: string;
  exceptionType: 'custody_restriction' | 'staff_disagreement';
  reviewerUserId: string;
  reviewerRole: 'exception_operator' | 'school_admin';
  proposerUserId: string;
  proposalId: string;
  proposalRevision: number;
  proposedResolution: string;
  evidenceRevision: string;
  proposalDigest: string;
  approvedAt: string;
  valid: boolean;
  authorizesResolution: false;
  c3Action: 'unsupported';
  clearsHold: false;
  breakGlass: false;
}

/** POST /v1/exceptions/{id}/resolution-proposals body (P2-042d). exception_operator only. */
export interface ResolutionProposalBody {
  expectedVersion: number;
  proposedResolution: string;
}

export interface ResolutionProposalResponse {
  proposal: {
    proposalId: string;
    exceptionId: string;
    proposerUserId: string;
    proposedResolution: string;
    revision: number;
    evidenceRevision: string;
    proposalDigest: string;
    supersedesProposalId: string | null;
    createdAt: string;
    authorizesResolution: false;
  };
  audit: AuditEventApiDto;
}

/** GET /v1/exceptions/{id}/secondary-review (P2-042d item 6). Read-only. */
export interface SecondaryReviewDto {
  exceptionId: string;
  exceptionType: string;
  secondaryReviewerRequired: boolean;
  caseVersion: number;
  currentProposal: {
    proposalId: string;
    proposedResolution: string;
    proposerUserId: string;
    revision: number;
    evidenceRevision: string;
    proposalDigest: string;
    createdAt: string | null;
  } | null;
  proposalHistory: Array<{
    proposalId: string;
    proposedResolution: string;
    proposerUserId: string;
    revision: number;
    evidenceRevision: string;
    createdAt: string | null;
    supersededAt: string | null;
  }>;
  approvals: Array<{
    approvalId: string;
    reviewerUserId: string;
    reviewerRole: string;
    proposalId: string | null;
    proposalRevision: number | null;
    evidenceRevision: string;
    approvedAt: string | null;
    boundToCurrentRevision: boolean;
    valid: boolean;
    invalidatedAt: string | null;
    reviewerStillEligible: boolean;
  }>;
  approvedForCurrentRevision: boolean;
  authorizesResolution: false;
}

export interface SecondaryApprovalResponse {
  approval: SecondaryApprovalDto;
  audit: AuditEventApiDto;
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

/**
 * P2-048a/b POST /v1/exceptions/{exceptionId}/owner (assignExceptionOwner).
 * AssignExceptionOwnerRequest: additionalProperties false; actor is the signed caller.
 */
export interface AssignExceptionOwnerBody {
  expectedVersion: number;
  ownerUserId: string;
  reason: string;
}

export interface ExceptionOwnerAssignmentDto {
  previousOwnerUserId: string | null;
  newOwnerUserId: string;
  actorId: string;
  assignedAt: string;
  reason: string;
  grantsRoles: false;
  grantsReleaseAuthority: false;
  permitsSelfSecondaryApproval: false;
}

export interface AssignExceptionOwnerResponse {
  exception: ExceptionCaseApiDto;
  assignment: ExceptionOwnerAssignmentDto;
  audit: AuditEventApiDto;
}

/** P2-048e/f GET /v1/exceptions/{exceptionId}/eligible-owners (listEligibleExceptionOwners). */
export interface EligibleExceptionOwnerDto {
  userId: string;
  /** Same source and typing as ExceptionCase.ownerName (string or null). */
  displayName: string | null;
  /** The user's staff roles at this school. Informational; not an eligibility rule. */
  roles: string[];
}

export interface EligibleExceptionOwnersResponse {
  /** May be empty. Order is not guaranteed. */
  eligibleOwners: EligibleExceptionOwnerDto[];
}
