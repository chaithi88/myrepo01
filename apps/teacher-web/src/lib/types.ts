/** API and UI types for TeacherView (synthetic only). */

export type OperatingMode = 'STANDARD' | 'ENHANCED_SECURITY';

export type WorkspaceRole = 'classroom' | 'pickup';

export interface ClassroomAssignmentDto {
  classroomId: string;
}

export interface Membership {
  schoolId: string;
  roles: string[];
  tenantId: string;
  /** Staff classrooms from GET /v1/me. Absent on older payloads. */
  classroomAssignments?: ClassroomAssignmentDto[];
}

export interface MeResponse {
  actorId: string;
  displayName: string;
  memberships: Membership[];
}

export interface SessionDto {
  sessionId: string;
  schoolId: string;
  schoolDate: string;
  mode: OperatingMode;
  status: string;
  version: number;
  policyRevision: number;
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
  /** After hold — never means collected. */
  disposition?: string | null;
  /** After retain (dismiss_other) — never means collected. */
  safeDisposition?: string | null;
  /**
   * Hold/retain operational reason (E1 — not custody narrative). Present on
   * held/retained list/snapshot/SSE rows when the server stored it (P2-050b);
   * otherwise absent — never invent one.
   */
  reason?: string | null;
  /** Named responsible staff on held/retained rows when the server stored it. */
  responsibleStaffId?: string | null;
  /** student.classroom_id published on the dismissal DTO (P2-030a). */
  classroomId?: string | null;
  /**
   * P2-131a / ADR-014 R1 — method tag on a classroom-recorded
   * `dismissed_other_method` row (`bus` | `walker`); null/absent otherwise
   * (incl. retained). Read-only; never a vehicle field.
   */
  otherMethod?: 'bus' | 'walker' | null;
}

export interface VisitDto {
  visitId: string;
  sessionId: string;
  schoolId: string;
  laneId: string;
  vehicleId: string | null;
  state: string;
  version: number;
  studentIds: string[];
}

export interface ApiErrorBody {
  code?: string;
  message?: string;
  requestId?: string;
}

export interface ActorSession {
  actorId: string;
  schoolId: string;
  displayName: string;
  roles: string[];
  schoolLabel: string;
  /** Signed synthetic JWT for API calls (LOCAL DEMO). Reminted on restore if missing. */
  accessToken?: string;
  /** Copied from the active membership on GET /v1/me. Not a local seed. */
  classroomAssignments?: ClassroomAssignmentDto[];
}

export type ConnectionStatus = 'online' | 'offline' | 'unknown';

export type ScreenState = 'normal' | 'stale' | 'error' | 'denied' | 'offline' | 'loading';

/** GET /v1/sessions/:id/snapshot + SSE `snapshot` (W1-017 freshness). */
export interface SessionSnapshotDto {
  session: SessionDto;
  visits: VisitDto[];
  batches?: unknown[];
  dismissals: DismissalDto[];
  /** ISO when aggregate was computed (stale age base). */
  generatedAt: string;
  /** ISO server wall clock at emit/response. */
  serverTime?: string;
  /** Client stale banner when age of generatedAt exceeds this (default 10000). */
  recommendedStaleAfterMs?: number;
  etag: string;
  classroomAssignments?: ClassroomAssignmentDto[];
  classroomScope?: { mode: string; classroomId: string | null };
}

/** Live transport used by classroom/pickup boards. */
export type LiveTransport = 'sse' | 'poll' | 'none';


/** P2-076b / P2-077b — one linked active guardian on a visit/student (names only). */
export interface EligibleGuardian {
  guardianUserId: string;
  displayName: string;
  restricted: boolean;
  confirmable: boolean;
  arrivalConfirmed: boolean;
  /** Present only when restricted — opaque "See office". */
  displayHint?: 'See office' | string;
}

/** GET /v1/visits/{visitId}/students/{studentId}/guardians */
export interface VisitStudentGuardiansResponse {
  visitId: string;
  studentId: string;
  partyRecorded: 'none' | 'guardian' | 'delegate';
  guardians: EligibleGuardian[];
}

/** P2-076 / ADR-012 — POST /v1/visits/{visitId}/guardian-arrival request. */
export interface GuardianArrivalRequest {
  studentId: string;
  guardianUserId: string;
}

/** Guardian visit_party row returned by confirmGuardianArrival. */
export interface GuardianVisitPartyDto {
  id: string;
  visitId: string;
  studentId: string;
  guardianUserId: string;
  delegationId: null;
  recordedAt: string;
  actorId: string;
  actorRole: 'pickup_staff' | 'enhanced_verifier';
  /** Optional until Backend adds visit_party.source. */
  source?: 'checkpoint_confirm';
}

/**
 * P2-076 GuardianArrivalResponse. Const-false flags are contract guarantees:
 * arrival grants no authority, handoff, hold clear, exit, or collection.
 */
export interface GuardianArrivalResponse {
  visitParty: GuardianVisitPartyDto;
  created: boolean;
  grantsPickupAuthority: false;
  confirmsHandoff: false;
  clearsHolds: false;
  authorizesExit: false;
  marksCollected: false;
}


/** P2-088c ReserveVisitReleaseResponse (D7: partyType only; never a guardian user id). */
export interface ReserveVisitReleaseResponse {
  reservationId: string;
  partyType: 'guardian' | 'delegate';
  delegationId: string | null;
  studentId: string;
  visitId: string | null;
  sessionId: string;
  edgeEpoch: number;
  expiresAt: string;
  releaseCommitId: string | null;
  replay: boolean;
}

/** P2-088c CommitReservationResponse (D7). delegationState null for a guardian party. */
export interface CommitReservationResponse {
  releaseCommitId: string;
  reservationId: string;
  partyType: 'guardian' | 'delegate';
  delegationId: string | null;
  studentId: string;
  visitId: string;
  delegationState: 'consumed' | null;
  replay: boolean;
  staffAlertRecommended?: boolean;
}
