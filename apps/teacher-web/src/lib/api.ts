/**
 * TeacherView API client — talks to real local cloud-api.
 * Auth: Authorization: Bearer <signed synthetic HS256 JWT> + X-School-Id
 * (TASK-P2-019 / post P2-018 — never raw app_user.id under default AUTH_MODE)
 * Mutations: Idempotency-Key required
 */
import type {
  ApiErrorBody,
  CommitReservationResponse,
  ReserveVisitReleaseResponse,
  DismissalDto,
  GuardianArrivalRequest,
  GuardianArrivalResponse,
  MeResponse,
  SessionDto,
  SessionSnapshotDto,
  VisitDto,
  VisitStudentGuardiansResponse,
} from './types';
import {
  buildDismissOtherMethodBody,
  buildMarkAbsentBody,
  dismissOtherMethodPath,
  markAbsentPath,
  type DispositionReasonCode,
  type OtherMethod,
} from './classroomDisposition';

export const DEFAULT_API_BASE = 'http://127.0.0.1:4000';

/** Hold/retain routes exist on cloud-api (W1-012). */
export const HOLD_API_AVAILABLE = true;
export const RETAIN_API_AVAILABLE = true;

export function getApiBaseUrl(): string {
  if (typeof process !== 'undefined' && process.env.NEXT_PUBLIC_API_BASE_URL) {
    return process.env.NEXT_PUBLIC_API_BASE_URL.replace(/\/$/, '');
  }
  return DEFAULT_API_BASE;
}

export class ApiClientError extends Error {
  readonly status: number;
  readonly code: string;
  readonly requestId?: string;
  readonly body: unknown;

  constructor(status: number, body: unknown) {
    const parsed = (body ?? {}) as ApiErrorBody;
    super(parsed.message ?? `HTTP ${status}`);
    this.name = 'ApiClientError';
    this.status = status;
    this.code = parsed.code ?? 'HTTP_ERROR';
    this.requestId = parsed.requestId;
    this.body = body;
  }

  get isConflict(): boolean {
    return this.status === 409 || this.code === 'VERSION_CONFLICT';
  }
}

export interface ActorAuth {
  /** Synthetic app_user id (UI / role mapping). Not sent as Bearer. */
  actorId: string;
  schoolId: string;
  /** Signed synthetic HS256 JWT — Authorization: Bearer value. */
  accessToken: string;
}


/** Build ActorAuth from a stored session (requires accessToken). */
export function authFromSession(actor: {
  actorId: string;
  schoolId: string;
  accessToken?: string;
}): ActorAuth {
  const token = String(actor.accessToken ?? '').trim();
  if (!token) {
    throw new Error('ActorSession missing accessToken — re-sign-in to mint a signed synthetic JWT');
  }
  return { actorId: actor.actorId, schoolId: actor.schoolId, accessToken: token };
}

export interface RequestOptions {
  auth: ActorAuth;
  method?: string;
  body?: unknown;
  idempotencyKey?: string;
  signal?: AbortSignal;
}

export async function apiRequest<T>(path: string, opts: RequestOptions): Promise<T> {
  const base = getApiBaseUrl();
  const headers: Record<string, string> = {
    authorization: `Bearer ${opts.auth.accessToken}`,
    'x-school-id': opts.auth.schoolId,
    accept: 'application/json',
  };
  if (opts.body !== undefined) {
    headers['content-type'] = 'application/json';
  }
  if (opts.idempotencyKey) {
    headers['idempotency-key'] = opts.idempotencyKey;
  }

  let res: Response;
  try {
    res = await fetch(`${base}${path}`, {
      method: opts.method ?? (opts.body !== undefined ? 'POST' : 'GET'),
      headers,
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
      signal: opts.signal,
      cache: 'no-store',
    });
  } catch (err) {
    const e = err as Error;
    throw new ApiClientError(0, {
      code: 'NETWORK_ERROR',
      message: e.message || 'Network request failed',
    });
  }

  const text = await res.text();
  let json: unknown = null;
  if (text) {
    try {
      json = JSON.parse(text);
    } catch {
      json = { message: text };
    }
  }

  if (!res.ok) {
    throw new ApiClientError(res.status, json);
  }
  return json as T;
}

export function getHealth(signal?: AbortSignal): Promise<{ ok: boolean; service: string }> {
  const base = getApiBaseUrl();
  return fetch(`${base}/health`, { signal, cache: 'no-store' }).then(async (res) => {
    if (!res.ok) throw new ApiClientError(res.status, await res.json().catch(() => ({})));
    return res.json() as Promise<{ ok: boolean; service: string }>;
  });
}

export function getMe(auth: ActorAuth, signal?: AbortSignal): Promise<MeResponse> {
  return apiRequest<MeResponse>('/v1/me', { auth, signal });
}

export function listSessions(
  auth: ActorAuth,
  signal?: AbortSignal,
): Promise<{ sessions: SessionDto[] }> {
  return apiRequest<{ sessions: SessionDto[] }>('/v1/sessions', { auth, signal });
}

export function dismissalListPath(sessionId: string, classroomId?: string | null): string {
  const params = new URLSearchParams({ sessionId });
  const room = classroomId?.trim();
  if (room) params.set('classroomId', room);
  return `/v1/dismissals?${params.toString()}`;
}

export function sessionSnapshotPath(sessionId: string, classroomId?: string | null): string {
  const params = new URLSearchParams();
  const room = classroomId?.trim();
  if (room) params.set('classroomId', room);
  const qs = params.toString();
  return `/v1/sessions/${encodeURIComponent(sessionId)}/snapshot${qs ? `?${qs}` : ''}`;
}

export function listDismissals(
  auth: ActorAuth,
  sessionId: string,
  signal?: AbortSignal,
  classroomId?: string | null,
): Promise<{ dismissals: DismissalDto[] }> {
  return apiRequest<{ dismissals: DismissalDto[] }>(dismissalListPath(sessionId, classroomId), {
    auth,
    signal,
  });
}

export function listVisits(
  auth: ActorAuth,
  sessionId: string,
  signal?: AbortSignal,
): Promise<{ visits: VisitDto[] }> {
  return apiRequest<{ visits: VisitDto[] }>(
    `/v1/visits?sessionId=${encodeURIComponent(sessionId)}`,
    { auth, signal },
  );
}

export function acknowledgeStaging(
  auth: ActorAuth,
  dismissalId: string,
  expectedVersion: number,
  idempotencyKey: string,
): Promise<DismissalDto> {
  return apiRequest<DismissalDto>(`/v1/dismissals/${dismissalId}/acknowledge-staging`, {
    auth,
    method: 'POST',
    body: { expectedVersion },
    idempotencyKey,
  });
}

export function markReady(
  auth: ActorAuth,
  dismissalId: string,
  expectedVersion: number,
  idempotencyKey: string,
): Promise<DismissalDto> {
  return apiRequest<DismissalDto>(`/v1/dismissals/${dismissalId}/ready`, {
    auth,
    method: 'POST',
    body: { expectedVersion },
    idempotencyKey,
  });
}

export function authorizeHandoff(
  auth: ActorAuth,
  dismissalId: string,
  body: { expectedVersion: number; visitId: string; verificationId?: string | null },
  idempotencyKey: string,
): Promise<DismissalDto> {
  return apiRequest<DismissalDto>(`/v1/dismissals/${dismissalId}/handoff`, {
    auth,
    method: 'POST',
    body,
    idempotencyKey,
  });
}

export function confirmPhysicalHandoff(
  auth: ActorAuth,
  dismissalId: string,
  body: { expectedVersion: number; releaseCommitId: string },
  idempotencyKey: string,
): Promise<DismissalDto> {
  return apiRequest<DismissalDto>(`/v1/dismissals/${dismissalId}/confirm-physical-handoff`, {
    auth,
    method: 'POST',
    body,
    idempotencyKey,
  });
}

/** POST /v1/dismissals/:id/hold — server-authoritative; do not optimistic-success. */
export function holdDismissal(
  auth: ActorAuth,
  dismissalId: string,
  body: { expectedVersion: number; reason?: string },
  idempotencyKey: string,
): Promise<DismissalDto> {
  return apiRequest<DismissalDto>(`/v1/dismissals/${dismissalId}/hold`, {
    auth,
    method: 'POST',
    body,
    idempotencyKey,
  });
}

/**
 * POST /v1/dismissals/:id/retain → dismissed_other_method (disposition retained).
 * Never marks collected / handed_over.
 */
export function retainDismissal(
  auth: ActorAuth,
  dismissalId: string,
  body: {
    expectedVersion: number;
    reason: string;
    responsibleStaffId: string;
    safeDisposition: string;
  },
  idempotencyKey: string,
): Promise<DismissalDto> {
  return apiRequest<DismissalDto>(`/v1/dismissals/${dismissalId}/retain`, {
    auth,
    method: 'POST',
    body,
    idempotencyKey,
  });
}

/**
 * P2-131t / P2-131a §2.1 — POST /v1/dismissals/:id/mark-absent (classroom_staff, assigned only).
 * Body is exactly MarkAbsentRequest. Server-authoritative; never a release; no optimistic success.
 */
export function markDismissalAbsent(
  auth: ActorAuth,
  dismissal: Pick<DismissalDto, 'dismissalId' | 'version'>,
  idempotencyKey: string,
  signal?: AbortSignal,
  reasonCode?: DispositionReasonCode | null,
): Promise<DismissalDto> {
  return apiRequest<DismissalDto>(markAbsentPath(dismissal.dismissalId), {
    auth,
    method: 'POST',
    body: buildMarkAbsentBody(dismissal, reasonCode),
    idempotencyKey,
    signal,
  });
}

/**
 * P2-131t / P2-131a §2.2 — POST /v1/dismissals/:id/dismiss-other-method (bus | walker).
 * Body is exactly DismissOtherMethodRequest: no vehicle, visit, QR or release field.
 */
export function dismissOtherMethod(
  auth: ActorAuth,
  dismissal: Pick<DismissalDto, 'dismissalId' | 'version'>,
  method: OtherMethod,
  idempotencyKey: string,
  signal?: AbortSignal,
  reasonCode?: DispositionReasonCode | null,
): Promise<DismissalDto> {
  return apiRequest<DismissalDto>(dismissOtherMethodPath(dismissal.dismissalId), {
    auth,
    method: 'POST',
    body: buildDismissOtherMethodBody(dismissal, method, reasonCode),
    idempotencyKey,
    signal,
  });
}

/** P2-006 / RG-011 — Enhanced QR validate (does NOT consume). */
export interface QrValidateResponse {
  valid: boolean;
  reasonCode: string | null;
  message: string;
  delegationId: string | null;
  studentId: string | null;
  state: string | null;
  authorizationRevision: number | null;
  consumed: boolean;
  visitId?: string;
  sessionId?: string;
}

export interface ReserveReleaseResponse {
  reservationId: string;
  delegationId: string;
  studentId: string;
  visitId: string | null;
  sessionId: string;
  authorizationRevision: number;
  edgeEpoch: number;
  expiresAt: string;
  releaseCommitId: string | null;
  replay: boolean;
}

export interface CommitConsumptionResponse {
  releaseCommitId: string;
  reservationId: string;
  delegationId: string;
  studentId: string;
  authorizationRevision: number;
  delegationState: string;
  replay: boolean;
  staffAlertRecommended: boolean;
}

export interface DriverVerificationResponse {
  verificationId: string;
  visitId: string;
  driverPersonId: string;
  approvedMethod: string;
  authorizationRevision: number;
  evidenceReference: string | null;
  sessionMode: string;
  inferredFromObservation: boolean;
}

/** POST /v1/qr-presentations/validate — eligibility only; never consumes. */
export function validateQrPresentation(
  auth: ActorAuth,
  body: { opaqueToken: string; visitId: string },
  idempotencyKey: string,
): Promise<QrValidateResponse> {
  return apiRequest<QrValidateResponse>('/v1/qr-presentations/validate', {
    auth,
    method: 'POST',
    body,
    idempotencyKey,
  });
}

/** POST /v1/delegations/:id/reserve-release — short-lived reservation (Enhanced only). */
export function reserveRelease(
  auth: ActorAuth,
  delegationId: string,
  body: {
    studentId: string;
    sessionId: string;
    /** P2-131t2: optional per contract/P2-120f — omit unless an observed value exists; never guessed. */
    authorizationRevision?: number;
    edgeEpoch: number;
    visitId?: string | null;
    ttlMs?: number;
  },
  idempotencyKey: string,
): Promise<ReserveReleaseResponse> {
  return apiRequest<ReserveReleaseResponse>(
    `/v1/delegations/${delegationId}/reserve-release`,
    { auth, method: 'POST', body, idempotencyKey },
  );
}

/** POST /v1/delegations/:id/commit-consumption — linearize consume; separate from physical handoff. */
export function commitConsumption(
  auth: ActorAuth,
  delegationId: string,
  body: { reservationId: string },
  idempotencyKey: string,
): Promise<CommitConsumptionResponse> {
  return apiRequest<CommitConsumptionResponse>(
    `/v1/delegations/${delegationId}/commit-consumption`,
    { auth, method: 'POST', body, idempotencyKey },
  );
}

/**
 * P2-093 / P2-088c reserveVisitRelease — POST /v1/visits/{visitId}/students/{studentId}/reserve-release.
 * pickup_staff only. No party field (the recorded visit_party row is the party). Reservation ≠ consumption.
 */
export function reserveVisitRelease(
  auth: ActorAuth,
  visitId: string,
  studentId: string,
  body: { sessionId: string; edgeEpoch: number },
  idempotencyKey: string,
): Promise<ReserveVisitReleaseResponse> {
  return apiRequest<ReserveVisitReleaseResponse>(
    `/v1/visits/${encodeURIComponent(visitId)}/students/${encodeURIComponent(studentId)}/reserve-release`,
    { auth, method: 'POST', body, idempotencyKey },
  );
}

/**
 * P2-093 / P2-088c commitReservation — POST /v1/release-reservations/{reservationId}/commit-consumption.
 * pickup_staff only. Body is `{}`. Commit ≠ authorize-release ≠ physical handoff.
 */
export function commitReservation(
  auth: ActorAuth,
  reservationId: string,
  idempotencyKey: string,
): Promise<CommitReservationResponse> {
  return apiRequest<CommitReservationResponse>(
    `/v1/release-reservations/${encodeURIComponent(reservationId)}/commit-consumption`,
    { auth, method: 'POST', body: {}, idempotencyKey },
  );
}

/**
 * POST /v1/visits/:visitId/driver-verifications — Enhanced driver evidence write.
 * Vehicle/LPR match is never treated as driver identity.
 */
export function recordDriverVerification(
  auth: ActorAuth,
  visitId: string,
  body: {
    /** P2-127t: recorded pickup person (guardian user id or actual delegation id); never a placeholder. */
    driverPersonId: string;
    approvedMethod: string;
    /** Optional per contract (P2-120f); server defaults to the grant's revision. */
    authorizationRevision?: number;
    evidenceReference?: string | null;
    expectedVersion?: number;
  },
  idempotencyKey: string,
): Promise<DriverVerificationResponse> {
  return apiRequest<DriverVerificationResponse>(
    `/v1/visits/${visitId}/driver-verifications`,
    { auth, method: 'POST', body, idempotencyKey },
  );
}

/**
 * P2-076 / ADR-012 — POST /v1/visits/{visitId}/guardian-arrival.
 * Requires Idempotency-Key. Typed to OpenAPI; Backend P2-077 implements the write.
 * Arrival grants no authority (response const-false flags).
 */
/** GET /v1/visits/{visitId}/students/{studentId}/guardians (P2-076b / P2-077b). */
export function listVisitStudentGuardians(
  auth: ActorAuth,
  visitId: string,
  studentId: string,
  signal?: AbortSignal,
): Promise<VisitStudentGuardiansResponse> {
  return apiRequest<VisitStudentGuardiansResponse>(
    `/v1/visits/${visitId}/students/${studentId}/guardians`,
    { auth, method: 'GET', signal },
  );
}

/**
 * P2-076 / ADR-012 — POST /v1/visits/{visitId}/guardian-arrival.
 * Contract has no Idempotency-Key; optional header accepted when provided.
 * Arrival grants no authority (response const-false flags).
 */
export function confirmGuardianArrival(
  auth: ActorAuth,
  visitId: string,
  body: GuardianArrivalRequest,
  idempotencyKey?: string,
): Promise<GuardianArrivalResponse> {
  return apiRequest<GuardianArrivalResponse>(`/v1/visits/${visitId}/guardian-arrival`, {
    auth,
    method: 'POST',
    body: { studentId: body.studentId, guardianUserId: body.guardianUserId },
    idempotencyKey,
  });
}

/** GET /v1/sessions/:sessionId/snapshot — poll aggregate with freshness fields (W1-017). */
export async function getSessionSnapshot(
  auth: ActorAuth,
  sessionId: string,
  opts?: { etag?: string | null; signal?: AbortSignal; classroomId?: string | null },
): Promise<SessionSnapshotDto | null> {
  const base = getApiBaseUrl();
  const headers: Record<string, string> = {
    authorization: `Bearer ${auth.accessToken}`,
    'x-school-id': auth.schoolId,
    accept: 'application/json',
  };
  if (opts?.etag) {
    headers['if-none-match'] = opts.etag;
  }
  let res: Response;
  try {
    res = await fetch(`${base}${sessionSnapshotPath(sessionId, opts?.classroomId)}`, {
      method: 'GET',
      headers,
      signal: opts?.signal,
      cache: 'no-store',
    });
  } catch (err) {
    const e = err as Error;
    throw new ApiClientError(0, {
      code: 'NETWORK_ERROR',
      message: e.message || 'Network request failed',
    });
  }
  if (res.status === 304) return null;
  const text = await res.text();
  let json: unknown = null;
  if (text) {
    try {
      json = JSON.parse(text);
    } catch {
      json = { message: text };
    }
  }
  if (!res.ok) {
    throw new ApiClientError(res.status, json);
  }
  return json as SessionSnapshotDto;
}

export type { SessionEventsQuery, SseHandlers } from './sse';
export { openFetchSse, sessionEventsPath, dispatchSseBuffer } from './sse';

/** Open SSE live stream for a session (Bearer + X-School-Id; no tokens in query). */
export async function openSessionEvents(
  auth: ActorAuth,
  sessionId: string,
  opts?: {
    query?: import('./sse').SessionEventsQuery;
    signal?: AbortSignal;
    handlers?: import('./sse').SseHandlers;
  },
): Promise<void> {
  const { openFetchSse, sessionEventsPath } = await import('./sse');
  const base = getApiBaseUrl();
  const path = sessionEventsPath(sessionId, opts?.query);
  return openFetchSse({
    url: `${base}${path}`,
    headers: {
      Authorization: `Bearer ${auth.accessToken}`,
      'X-School-Id': auth.schoolId,
    },
    signal: opts?.signal,
    handlers: opts?.handlers,
  });
}
