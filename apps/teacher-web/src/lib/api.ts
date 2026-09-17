/**
 * TeacherView API client — talks to real local cloud-api.
 * Auth: Authorization: Bearer <app_user_id> + X-School-Id
 * Mutations: Idempotency-Key required
 */
import type {
  ApiErrorBody,
  DismissalDto,
  MeResponse,
  SessionDto,
  VisitDto,
} from './types';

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
  actorId: string;
  schoolId: string;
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
    authorization: `Bearer ${opts.auth.actorId}`,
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

export function listDismissals(
  auth: ActorAuth,
  sessionId: string,
  signal?: AbortSignal,
): Promise<{ dismissals: DismissalDto[] }> {
  return apiRequest<{ dismissals: DismissalDto[] }>(
    `/v1/dismissals?sessionId=${encodeURIComponent(sessionId)}`,
    { auth, signal },
  );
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
