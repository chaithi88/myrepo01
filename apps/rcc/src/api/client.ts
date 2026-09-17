import type {
  ApiErrorBody,
  AuthorizeExitResponse,
  BatchDto,
  DismissalDto,
  MeResponse,
  OperatingMode,
  SessionDto,
  SessionSnapshotDto,
  StageBatchResponse,
  VisitDto,
} from './types.js';
import {
  openFetchSse,
  sessionEventsPath,
  type SessionEventsQuery,
  type SseHandlers,
} from './sse.js';

export class CloudApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly requestId?: string;
  readonly retryable: boolean;

  constructor(status: number, body: ApiErrorBody, fallback: string) {
    super(body.message ?? fallback);
    this.name = 'CloudApiError';
    this.status = status;
    this.code = body.code ?? 'UNKNOWN';
    this.requestId = body.requestId;
    this.retryable = status >= 500 || status === 408 || status === 429;
  }

  get isConflict(): boolean {
    return this.status === 409 || this.code === 'VERSION_CONFLICT';
  }

  get isDenied(): boolean {
    return this.status === 401 || this.status === 403 || this.code.includes('DENIED');
  }

  get isNotModified(): boolean {
    return this.status === 304;
  }
}

export interface CloudApiConfig {
  baseUrl: string;
  actorId: string;
  schoolId: string;
}

function newIdempotencyKey(prefix: string): string {
  return `${prefix}-${crypto.randomUUID()}`;
}

export class CloudApiClient {
  constructor(private readonly config: CloudApiConfig) {}

  get baseUrl(): string {
    return this.config.baseUrl.replace(/\/$/, '');
  }

  private headers(opts?: {
    idempotencyKey?: string;
    ifNoneMatch?: string;
  }): HeadersInit {
    const h: Record<string, string> = {
      Authorization: `Bearer ${this.config.actorId}`,
      'X-School-Id': this.config.schoolId,
      Accept: 'application/json',
      'Content-Type': 'application/json',
    };
    if (opts?.idempotencyKey) h['Idempotency-Key'] = opts.idempotencyKey;
    if (opts?.ifNoneMatch) h['If-None-Match'] = opts.ifNoneMatch;
    return h;
  }

  async request<T>(
    method: string,
    path: string,
    opts?: {
      body?: unknown;
      idempotencyKey?: string;
      ifNoneMatch?: string;
      signal?: AbortSignal;
      /** When true, 304 returns null instead of throwing. */
      allowNotModified?: boolean;
    },
  ): Promise<T> {
    const url = `${this.baseUrl}${path}`;
    let res: Response;
    try {
      res = await fetch(url, {
        method,
        headers: this.headers({
          idempotencyKey: opts?.idempotencyKey,
          ifNoneMatch: opts?.ifNoneMatch,
        }),
        body: opts?.body !== undefined ? JSON.stringify(opts.body) : undefined,
        signal: opts?.signal,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Network error';
      throw new CloudApiError(0, { code: 'OFFLINE', message }, message);
    }

    if (res.status === 304 && opts?.allowNotModified) {
      return null as T;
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
      throw new CloudApiError(res.status, (json as ApiErrorBody) ?? {}, res.statusText);
    }
    return json as T;
  }

  health(): Promise<{ ok: boolean; service: string; persistence: string }> {
    return this.request('GET', '/health');
  }

  me(): Promise<MeResponse> {
    return this.request('GET', '/v1/me');
  }

  listSessions(): Promise<{ sessions: SessionDto[] }> {
    return this.request('GET', '/v1/sessions');
  }

  createSession(body: {
    schoolId: string;
    schoolDate: string;
    mode: OperatingMode;
    policyRevision: number;
  }): Promise<SessionDto> {
    return this.request('POST', '/v1/sessions', {
      body,
      idempotencyKey: newIdempotencyKey('session-create'),
    });
  }

  startSession(sessionId: string, expectedVersion: number): Promise<SessionDto> {
    return this.request('POST', `/v1/sessions/${sessionId}/start`, {
      body: { expectedVersion },
      idempotencyKey: newIdempotencyKey('session-start'),
    });
  }

  listVisits(sessionId: string): Promise<{ visits: VisitDto[] }> {
    return this.request('GET', `/v1/visits?sessionId=${encodeURIComponent(sessionId)}`);
  }

  createVisit(body: {
    sessionId: string;
    laneId: string;
    vehicleId?: string | null;
    studentIds: string[];
    queueImmediately?: boolean;
  }): Promise<VisitDto> {
    return this.request('POST', '/v1/visits', {
      body,
      idempotencyKey: newIdempotencyKey('visit-create'),
    });
  }

  listBatches(sessionId: string): Promise<{ batches: BatchDto[] }> {
    return this.request('GET', `/v1/batches?sessionId=${encodeURIComponent(sessionId)}`);
  }

  createBatch(body: {
    sessionId: string;
    laneId: string;
    visitIds: string[];
  }): Promise<BatchDto> {
    return this.request('POST', '/v1/batches', {
      body,
      idempotencyKey: newIdempotencyKey('batch-create'),
    });
  }

  lockBatch(
    batchId: string,
    body: { expectedVersion: number; physicalOrderConfirmed: boolean },
  ): Promise<BatchDto> {
    return this.request('POST', `/v1/batches/${batchId}/lock`, {
      body,
      idempotencyKey: newIdempotencyKey('batch-lock'),
    });
  }

  stageBatch(
    batchId: string,
    body: { expectedVersion: number; studentIds: string[] },
  ): Promise<StageBatchResponse> {
    return this.request('POST', `/v1/batches/${batchId}/stage`, {
      body,
      idempotencyKey: newIdempotencyKey('batch-stage'),
    });
  }

  authorizeExit(
    batchId: string,
    body: { expectedVersion: number; staffMovementConfirmation: boolean },
  ): Promise<AuthorizeExitResponse> {
    return this.request('POST', `/v1/batches/${batchId}/authorize-exit`, {
      body,
      idempotencyKey: newIdempotencyKey('batch-exit'),
    });
  }

  holdBatch(
    batchId: string,
    body: { expectedVersion: number; reason?: string },
  ): Promise<BatchDto> {
    return this.request('POST', `/v1/batches/${batchId}/hold`, {
      body,
      idempotencyKey: newIdempotencyKey('batch-hold'),
    });
  }

  listDismissals(sessionId: string): Promise<{ dismissals: DismissalDto[] }> {
    return this.request('GET', `/v1/dismissals?sessionId=${encodeURIComponent(sessionId)}`);
  }

  acknowledgeStaging(dismissalId: string, expectedVersion: number): Promise<DismissalDto> {
    return this.request('POST', `/v1/dismissals/${dismissalId}/acknowledge-staging`, {
      body: { expectedVersion },
      idempotencyKey: newIdempotencyKey('dismissal-ack'),
    });
  }

  markReady(dismissalId: string, expectedVersion: number): Promise<DismissalDto> {
    return this.request('POST', `/v1/dismissals/${dismissalId}/ready`, {
      body: { expectedVersion },
      idempotencyKey: newIdempotencyKey('dismissal-ready'),
    });
  }

  handoff(
    dismissalId: string,
    body: { expectedVersion: number; visitId: string; verificationId?: string | null },
  ): Promise<DismissalDto> {
    return this.request('POST', `/v1/dismissals/${dismissalId}/handoff`, {
      body,
      idempotencyKey: newIdempotencyKey('dismissal-handoff'),
    });
  }

  confirmPhysicalHandoff(
    dismissalId: string,
    body: { expectedVersion: number; releaseCommitId: string },
  ): Promise<DismissalDto> {
    return this.request('POST', `/v1/dismissals/${dismissalId}/confirm-physical-handoff`, {
      body,
      idempotencyKey: newIdempotencyKey('dismissal-physical'),
    });
  }

  holdDismissal(
    dismissalId: string,
    body: { expectedVersion: number; reason?: string },
  ): Promise<DismissalDto> {
    return this.request('POST', `/v1/dismissals/${dismissalId}/hold`, {
      body,
      idempotencyKey: newIdempotencyKey('dismissal-hold'),
    });
  }

  retainDismissal(
    dismissalId: string,
    body: {
      expectedVersion: number;
      reason: string;
      responsibleStaffId: string;
      safeDisposition: string;
    },
  ): Promise<DismissalDto> {
    return this.request('POST', `/v1/dismissals/${dismissalId}/retain`, {
      body,
      idempotencyKey: newIdempotencyKey('dismissal-retain'),
    });
  }

  /**
   * Poll aggregate. Sends If-None-Match when etag provided.
   * Returns null on 304 (not modified).
   */
  async getSessionSnapshot(
    sessionId: string,
    etag?: string | null,
  ): Promise<SessionSnapshotDto | null> {
    return this.request<SessionSnapshotDto | null>(
      'GET',
      `/v1/sessions/${encodeURIComponent(sessionId)}/snapshot`,
      {
        ifNoneMatch: etag ?? undefined,
        allowNotModified: true,
      },
    );
  }
  /**
   * SSE live stream (W1-017). Uses fetch+ReadableStream so Bearer + X-School-Id
   * headers can be sent (browser EventSource cannot). Does not put tokens in query.
   */
  openSessionEvents(
    sessionId: string,
    opts?: {
      query?: SessionEventsQuery;
      signal?: AbortSignal;
      handlers?: SseHandlers;
    },
  ): Promise<void> {
    const path = sessionEventsPath(sessionId, opts?.query);
    return openFetchSse({
      url: `${this.baseUrl}${path}`,
      headers: {
        Authorization: `Bearer ${this.config.actorId}`,
        'X-School-Id': this.config.schoolId,
      },
      signal: opts?.signal,
      handlers: opts?.handlers,
    });
  }

}

export function defaultConfigFromEnv(): CloudApiConfig {
  return {
    baseUrl: import.meta.env.VITE_CLOUD_API_URL ?? 'http://127.0.0.1:4000',
    actorId: import.meta.env.VITE_ACTOR_ID ?? '33333333-3333-4333-8333-333333333301',
    schoolId: import.meta.env.VITE_SCHOOL_ID ?? '22222222-2222-4222-8222-222222222201',
  };
}
