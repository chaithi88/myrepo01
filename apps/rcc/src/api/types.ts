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
  memberships: Array<{ schoolId: string; roles: string[]; tenantId: string }>;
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
