import type {
  ApiErrorBody,
  AssignExceptionOwnerBody,
  AssignExceptionOwnerResponse,
  EligibleExceptionOwnersResponse,
  AuthorizeExitResponse,
  BatchDto,
  BatchBeginClearingBody,
  BatchCloseBody,
  BatchTransitionResponse,
  DismissalDto,
  VisitExitBody,
  MarkAbsentBody,
  DismissOtherMethodBody,
  DismissalRevertBody,
  VisitCancelBody,
  BatchDiscardBody,
  MeResponse,
  OperatingMode,
  SessionDto,
  AuditEventApiDto,
  ExceptionCaseApiDto,
  SessionSnapshotDto,
  StageBatchResponse,
  VisitDto,
  CloseSessionBody,
  CloseSessionResponse,
  ReopenSessionResponse,
  SecondaryApprovalBody,
  SecondaryApprovalResponse,
  ResolutionProposalBody,
  ResolutionProposalResponse,
  SecondaryReviewDto,
} from './types.js';
import {
  openFetchSse,
  sessionEventsPath,
  type SessionEventsQuery,
  type SseHandlers,
} from './sse.js';
import { resolveSyntheticBearerToken } from './syntheticAuth.js';
import {
  auditEventsPath,
  exceptionItemPath,
  exceptionListPath,
  exceptionResolvePath,
  MEMBERSHIPS_PATH,
} from '../lib/exceptionBind.js';

export class CloudApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly requestId?: string;
  readonly retryable: boolean;
  /** Structured `details` from the error body, untouched (validated by the consumer). */
  readonly details?: unknown;
  /** The server's own `message`, when the body carried one (P2-096f); undefined otherwise. */
  readonly serverMessage?: string;

  constructor(status: number, body: ApiErrorBody, fallback: string) {
    super(body.message ?? fallback);
    this.serverMessage = typeof body.message === 'string' && body.message.trim() ? body.message : undefined;
    this.name = 'CloudApiError';
    this.status = status;
    this.code = body.code ?? 'UNKNOWN';
    this.requestId = body.requestId;
    this.details = body.details;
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
  /** app_user id — JWT `sub` for local synthetic mint (LOCAL DEMO ONLY). */
  actorId: string;
  schoolId: string;
  /**
   * Optional pre-minted compact HS256 JWT (e.g. VITE_SYNTHETIC_TOKEN).
   * When omitted, client mints via Web Crypto using syntheticSecret/Aud.
   */
  accessToken?: string;
  /** LOCAL DEMO ONLY — align with API SYNTHETIC_AUTH_HMAC_SECRET. */
  syntheticSecret?: string;
  /** LOCAL DEMO ONLY — align with API SYNTHETIC_AUTH_AUD (default rideguard-local). */
  syntheticAud?: string;
}

function newIdempotencyKey(prefix: string): string {
  return `${prefix}-${crypto.randomUUID()}`;
}

export class CloudApiClient {
  private bearerPromise: Promise<string> | null = null;

  constructor(private readonly config: CloudApiConfig) {}

  get baseUrl(): string {
    return this.config.baseUrl.replace(/\/$/, '');
  }

  get actorId(): string {
    return this.config.actorId;
  }

  get schoolId(): string {
    return this.config.schoolId;
  }

  /**
   * Reader for a different synthetic subject. Does not copy a pre-minted
   * token (that JWT belongs to the signed actor) and does not change this
   * client's actor. Not a role switcher.
   */
  forActor(actorId: string): CloudApiClient {
    return new CloudApiClient({
      baseUrl: this.config.baseUrl,
      actorId,
      schoolId: this.config.schoolId,
      syntheticSecret: this.config.syntheticSecret,
      syntheticAud: this.config.syntheticAud,
    });
  }

  /** Resolve Authorization Bearer JWT (never raw actor UUID). Cached after first mint. */
  async getAccessToken(): Promise<string> {
    if (!this.bearerPromise) {
      this.bearerPromise = resolveSyntheticBearerToken({
        actorId: this.config.actorId,
        preMintedToken: this.config.accessToken,
        secret: this.config.syntheticSecret,
        aud: this.config.syntheticAud,
      });
    }
    return this.bearerPromise;
  }

  private async headers(opts?: {
    idempotencyKey?: string;
    ifNoneMatch?: string;
  }): Promise<Record<string, string>> {
    const token = await this.getAccessToken();
    const h: Record<string, string> = {
      Authorization: `Bearer ${token}`,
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
        headers: await this.headers({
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

  /**
   * POST /v1/sessions/{sessionId}/close (P2-042). school_admin only on the server.
   * Call only after planSessionClose says send. expectedVersion is the server session version.
   */
  closeSession(sessionId: string, body: CloseSessionBody): Promise<CloseSessionResponse> {
    return this.request('POST', `/v1/sessions/${encodeURIComponent(sessionId)}/close`, {
      body,
      idempotencyKey: newIdempotencyKey('session-close'),
    });
  }

  /**
   * POST /v1/sessions/{sessionId}/reopen (P2-042). school_admin only; reason required.
   * Does not replay commands, restore authorizations, or change handoff status.
   */
  /**
   * POST /v1/sessions/{sessionId}/reopen (P2-042 / P2-120a). school_admin only.
   * P2-120a: reason is the enum (RCC list + Other); when Other, body also carries
   * reasonExplanation (P2-120b: trimmed length >= 10, maxLength 500). Does not replay commands or change handoffs.
   */
  reopenSession(
    sessionId: string,
    body: { expectedVersion: number; reason: string; reasonExplanation?: string },
  ): Promise<ReopenSessionResponse> {
    return this.request('POST', `/v1/sessions/${encodeURIComponent(sessionId)}/reopen`, {
      body,
      idempotencyKey: newIdempotencyKey('session-reopen'),
    });
  }

  /**
   * POST /v1/dismissals/{dismissalId}/return-to-class (P2-120a item 15, ADR-013).
   * Roles: classroom_staff | pickup_staff. Body: expectedVersion, reason, responsibleStaffId.
   * Idempotency-Key required. Backend P2-123d implements; until then the server may 404.
   */
  returnToClass(
    dismissalId: string,
    body: { expectedVersion: number; reason: string; responsibleStaffId: string },
  ): Promise<{
    dismissalId: string;
    state: string;
    releasePermissionInvalidated: true;
    responsibleStaffId: string;
    reason: string;
  }> {
    return this.request('POST', `/v1/dismissals/${encodeURIComponent(dismissalId)}/return-to-class`, {
      body,
      idempotencyKey: newIdempotencyKey('return-to-class'),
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

  /**
   * Existing visit resolve. Unknown outcome only: no selected vehicle and no
   * evidence refs. Not an exception-case resolve and not a signal write.
   */
  resolveVisitUnknown(visitId: string, expectedVersion: number): Promise<VisitDto> {
    return this.request('POST', `/v1/visits/${encodeURIComponent(visitId)}/resolve`, {
      body: { expectedVersion, unknown: true },
      idempotencyKey: newIdempotencyKey('visit-resolve-unknown'),
    });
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

  /**
   * P2-131a POST /v1/visits/{visitId}/exit (operationId exitVisit). rcc_operator only on the server.
   * Body {expectedVersion, physicalExitConfirmed: true}. A staff confirmation, not a sensor; never
   * changes a dismissal, never marks a student collected, never writes a signal command.
   * The caller passes the Idempotency-Key (one per attempt, reused only to retry that attempt).
   */
  exitVisit(visitId: string, body: VisitExitBody, idempotencyKey: string): Promise<VisitDto> {
    return this.request('POST', `/v1/visits/${encodeURIComponent(visitId)}/exit`, { body, idempotencyKey });
  }

  /**
   * P2-131a POST /v1/batches/{batchId}/begin-clearing (beginBatchClearing). rcc_operator only.
   * exit_authorized -> clearing. No visit or dismissal change; no signal command.
   */
  beginBatchClearing(
    batchId: string,
    body: BatchBeginClearingBody,
    idempotencyKey: string,
  ): Promise<BatchTransitionResponse> {
    return this.request('POST', `/v1/batches/${encodeURIComponent(batchId)}/begin-clearing`, {
      body,
      idempotencyKey,
    });
  }

  /**
   * P2-131a POST /v1/batches/{batchId}/close (closeBatch). rcc_operator only. clearing -> closed,
   * needs physicalExitConfirmed. Never exits visits (each visit is exited explicitly first).
   * Not the session close (that stays POST /v1/sessions/{id}/close, school_admin only).
   */
  closeBatch(batchId: string, body: BatchCloseBody, idempotencyKey: string): Promise<BatchTransitionResponse> {
    return this.request('POST', `/v1/batches/${encodeURIComponent(batchId)}/close`, { body, idempotencyKey });
  }

  /**
   * P2-131a / P2-131a4 POST /v1/dismissals/{id}/mark-absent and /dismiss-other-method. Roles (Q1
   * approved, as reported by Coordinator): classroom_staff (assigned classroom; reasonCode optional)
   * and school_admin (own school; reasonCode required). rcc_operator stays 403 ROLE_DENIED. The RCC
   * control is school_admin only (lib/dispositions.ts canRecordDispositionInRcc). Never a release.
   */
  markDismissalAbsent(
    dismissalId: string,
    body: MarkAbsentBody,
    idempotencyKey: string,
  ): Promise<DismissalDto> {
    return this.request('POST', `/v1/dismissals/${encodeURIComponent(dismissalId)}/mark-absent`, {
      body,
      idempotencyKey,
    });
  }

  dismissOtherMethod(
    dismissalId: string,
    body: DismissOtherMethodBody,
    idempotencyKey: string,
  ): Promise<DismissalDto> {
    return this.request('POST', `/v1/dismissals/${encodeURIComponent(dismissalId)}/dismiss-other-method`, {
      body,
      idempotencyKey,
    });
  }

  /**
   * P2-131a4b POST /v1/dismissals/{dismissalId}/revert (revertDismissalDisposition). school_admin only.
   * absent / bus / walker -> expected; visitId cleared; never clears a hold, never releases, never
   * re-binds a visit (INV-REVERT-1). 409 INVALID_STATE carries details.blockers.
   */
  revertDismissal(dismissalId: string, body: DismissalRevertBody, idempotencyKey: string): Promise<DismissalDto> {
    return this.request('POST', `/v1/dismissals/${encodeURIComponent(dismissalId)}/revert`, { body, idempotencyKey });
  }

  /**
   * P2-131a3 POST /v1/visits/{visitId}/cancel (cancelVisit). rcc_operator only. Server-verified
   * reasonCode. 409 INVALID_STATE carries details.blockers. Never a release.
   */
  cancelVisit(visitId: string, body: VisitCancelBody, idempotencyKey: string): Promise<VisitDto> {
    return this.request('POST', `/v1/visits/${encodeURIComponent(visitId)}/cancel`, { body, idempotencyKey });
  }

  /**
   * P2-131a3 POST /v1/batches/{batchId}/discard (discardBatch). rcc_operator only. Every member visit
   * must be cancelled (else 409 RECONCILIATION_INCOMPLETE with optional details). Nothing physical claimed.
   */
  discardBatch(batchId: string, body: BatchDiscardBody, idempotencyKey: string): Promise<BatchTransitionResponse> {
    return this.request('POST', `/v1/batches/${encodeURIComponent(batchId)}/discard`, { body, idempotencyKey });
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

  /**
   * POST /v1/dismissals/{id}/hold. responsibleStaffId is optional (P2-042); omit it
   * rather than sending null or an empty string. Server rejects non-staff with
   * 422 RESPONSIBLE_STAFF_INVALID.
   */
  holdDismissal(
    dismissalId: string,
    body: { expectedVersion: number; reason?: string; responsibleStaffId?: string },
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
   * GET /v1/exceptions (P2-031b). School scope is X-School-Id.
   * HTTP 200 with an empty array is a real empty list.
   * HTTP 404 is not found (do not treat it as empty success).
   * Bearer is a signed synthetic JWT, never a query token.
   */
  listExceptions(sessionId: string): Promise<{ exceptions: ExceptionCaseApiDto[] }> {
    return this.request('GET', exceptionListPath(sessionId));
  }

  /** GET /v1/exceptions/{id}. Other-school and unknown ids are 404. */
  getException(exceptionId: string): Promise<ExceptionCaseApiDto> {
    return this.request('GET', exceptionItemPath(exceptionId));
  }

  /**
   * POST /v1/exceptions. Create roles are exception_operator, rcc_operator,
   * or school_admin. Does not resolve the case.
   */
  createException(body: {
    sessionId: string;
    type: string;
    severity: string;
    reason: string;
    ownerUserId?: string;
    studentId?: string;
    dismissalId?: string;
    visitId?: string;
    laneId?: string;
    familyLabel?: string;
    secondaryReviewerUserId?: string;
  }): Promise<ExceptionCaseApiDto> {
    return this.request('POST', '/v1/exceptions', {
      body,
      idempotencyKey: newIdempotencyKey('exception-create'),
    });
  }

  resolveException(
    exceptionId: string,
    body: { expectedVersion: number; resolution: string; reason: string },
  ): Promise<{
    exception: ExceptionCaseApiDto;
    audit: AuditEventApiDto;
  }> {
    return this.request('POST', exceptionResolvePath(exceptionId), {
      body,
      idempotencyKey: newIdempotencyKey('exception-resolve'),
    });
  }

  /**
   * POST /v1/exceptions/{id}/resolution-proposals (P2-042d). exception_operator only on the
   * server. Body is {expectedVersion, proposedResolution}; the revision, evidence revision,
   * digest, and proposer are server-owned and never sent.
   */
  proposeResolution(
    exceptionId: string,
    body: ResolutionProposalBody,
  ): Promise<ResolutionProposalResponse> {
    return this.request(
      'POST',
      `/v1/exceptions/${encodeURIComponent(exceptionId)}/resolution-proposals`,
      { body, idempotencyKey: newIdempotencyKey('exception-resolution-proposal') },
    );
  }

  /**
   * POST /v1/exceptions/{id}/secondary-approvals (P2-042d). The signed-in caller is the
   * reviewer. Body is only {expectedVersion, proposalId}. 201 records an approval that does
   * not authorize resolution (authorizesResolution=false, c3Action=unsupported).
   */
  /** P2-048e/f GET /v1/exceptions/{exceptionId}/eligible-owners. Read-only; no Idempotency-Key. */
  listEligibleOwners(exceptionId: string): Promise<EligibleExceptionOwnersResponse> {
    return this.request('GET', `/v1/exceptions/${encodeURIComponent(exceptionId)}/eligible-owners`);
  }

  /**
   * P2-048a POST /v1/exceptions/{exceptionId}/owner. The caller supplies the Idempotency-Key
   * (one per submit attempt, reused on retry of that same attempt; see lib/ownerAssign.ts).
   * Same key + same body replays the stored 200; same key + different body is 409
   * IDEMPOTENCY_CONFLICT.
   */
  assignExceptionOwner(
    exceptionId: string,
    body: AssignExceptionOwnerBody,
    idempotencyKey: string,
  ): Promise<AssignExceptionOwnerResponse> {
    return this.request(
      'POST',
      `/v1/exceptions/${encodeURIComponent(exceptionId)}/owner`,
      { body, idempotencyKey },
    );
  }

  approveSecondary(
    exceptionId: string,
    body: SecondaryApprovalBody,
  ): Promise<SecondaryApprovalResponse> {
    return this.request(
      'POST',
      `/v1/exceptions/${encodeURIComponent(exceptionId)}/secondary-approvals`,
      { body, idempotencyKey: newIdempotencyKey('exception-secondary-approval') },
    );
  }

  /** GET /v1/exceptions/{id}/secondary-review (P2-042d). Read-only approval state. */
  getSecondaryReview(exceptionId: string): Promise<SecondaryReviewDto> {
    return this.request('GET', `/v1/exceptions/${encodeURIComponent(exceptionId)}/secondary-review`);
  }

  /** GET /v1/audit-events. 404 is not found, not an empty export. */
  listAuditEvents(sessionId?: string): Promise<{ auditEvents: AuditEventApiDto[] }> {
    return this.request('GET', auditEventsPath(sessionId));
  }

  /**
   * POST /v1/memberships. Call only after decideRoleAssignment says send
   * (school_admin only). expectedVersion is required by the server when the
   * membership already exists; omit it only for create. A 404 leaves roles unchanged.
   */
  assignMembershipRole(body: {
    userId: string;
    schoolId: string;
    role: string;
    reason: string;
    expectedVersion?: number;
  }): Promise<{ roles?: string[]; audit?: AuditEventApiDto; membership?: { version: number; roles: string[] } }> {
    return this.request('POST', MEMBERSHIPS_PATH, {
      body,
      idempotencyKey: newIdempotencyKey('membership-assign'),
    });
  }

  /**
   * SSE live stream (W1-017). Uses fetch+ReadableStream so Bearer + X-School-Id
   * headers can be sent (browser EventSource cannot). Does not put tokens in query.
   * Bearer is a signed synthetic JWT (P2-019), never raw actor UUID.
   */
  async openSessionEvents(
    sessionId: string,
    opts?: {
      query?: SessionEventsQuery;
      signal?: AbortSignal;
      handlers?: SseHandlers;
    },
  ): Promise<void> {
    const path = sessionEventsPath(sessionId, opts?.query);
    const token = await this.getAccessToken();
    return openFetchSse({
      url: `${this.baseUrl}${path}`,
      headers: {
        Authorization: `Bearer ${token}`,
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
    accessToken: import.meta.env.VITE_SYNTHETIC_TOKEN || undefined,
    syntheticSecret: import.meta.env.VITE_SYNTHETIC_AUTH_HMAC_SECRET || undefined,
    syntheticAud: import.meta.env.VITE_SYNTHETIC_AUTH_AUD || undefined,
  };
}
