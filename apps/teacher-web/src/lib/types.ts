/** API and UI types for TeacherView (synthetic only). */

export type OperatingMode = 'STANDARD' | 'ENHANCED_SECURITY';

export type WorkspaceRole = 'classroom' | 'pickup';

export interface Membership {
  schoolId: string;
  roles: string[];
  tenantId: string;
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
  reason?: string | null;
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
}

export type ConnectionStatus = 'online' | 'offline' | 'unknown';

export type ScreenState = 'normal' | 'stale' | 'error' | 'denied' | 'offline' | 'loading';
