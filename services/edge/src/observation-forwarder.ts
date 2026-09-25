/**
 * SIMULATED observation forwarder → cloud-api POST /v1/observations (+ /batch).
 * Persist locally first (caller), then POST with Idempotency-Key + signed
 * synthetic Bearer (P2-019d HS256 JWT — never raw app_user.id) +
 * X-School-Id + X-Session-Id. Body may also carry sessionId (W1-006).
 * Network failures retry with backoff; adapters must only be acked after local
 * persist, never after a speculative cloud ack.
 * Plate/RFID evidence is not driver authorization; associationConflict never
 * auto-authorizes (cloud returns autoAuthorize:false).
 */

import type { NormalizedObservation } from '@rideguard/device-adapters';
import type { EventLogPort, LoggedObservation } from './event-log.js';

/** Matches cloud-api ObservationIngestBody (NormalizedObservation fields + optional sessionId). */
export interface ObservationRequest {
  sessionId?: string;
  deviceId: string;
  deviceSequence: number;
  observedAt: string;
  receivedAt?: string;
  laneId: string;
  observationType: string;
  credentialRef?: string | null;
  plateNormalized?: string | null;
  plateJurisdiction?: string | null;
  quality?: number | null;
  evidencePointer?: string | null;
  simulationMode?: true;
  loopOccupied?: boolean;
  rawPayload?: unknown;
}

export interface ForwardSuccess {
  ok: true;
  status: number;
  receiptId: string | null;
  duplicateReceipt: boolean;
  associationConflict?: boolean;
  autoAuthorize?: false;
  eventId: string;
  simulationMode: true;
}

export interface ForwardFailure {
  ok: false;
  status: number | null;
  error: string;
  eventId: string;
  retries: number;
  simulationMode: true;
}

export type ForwardResult = ForwardSuccess | ForwardFailure;

export interface BatchForwardSuccess {
  ok: true;
  status: number;
  receipts: Array<{
    receiptId: string | null;
    duplicate: boolean;
    associationConflict?: boolean;
    autoAuthorize?: false;
    eventId: string;
  }>;
  simulationMode: true;
}

export interface BatchForwardFailure {
  ok: false;
  status: number | null;
  error: string;
  retries: number;
  eventIds: string[];
  simulationMode: true;
}

export type BatchForwardResult = BatchForwardSuccess | BatchForwardFailure;

export interface ObservationForwarderOptions {
  baseUrl: string;
  schoolId: string;
  sessionId: string;
  bearerToken: string;
  maxRetries?: number;
  backoffMs?: number;
  fetchFn?: typeof fetch;
  log?: EventLogPort;
}

export class ObservationForwarder {
  readonly simulationMode = true as const;
  private readonly baseUrl: string;
  private readonly schoolId: string;
  private sessionId: string;
  private readonly bearerToken: string;
  private readonly maxRetries: number;
  private readonly backoffMs: number;
  private readonly fetchFn: typeof fetch;
  private readonly log?: EventLogPort;

  constructor(options: ObservationForwarderOptions) {
    this.baseUrl = options.baseUrl.replace(/\/$/, '');
    this.schoolId = options.schoolId;
    this.sessionId = options.sessionId;
    this.bearerToken = options.bearerToken;
    this.maxRetries = options.maxRetries ?? 3;
    this.backoffMs = options.backoffMs ?? 25;
    this.fetchFn = options.fetchFn ?? fetch;
    this.log = options.log;
  }

  setSessionId(sessionId: string): void {
    this.sessionId = sessionId;
  }

  getSessionId(): string {
    return this.sessionId;
  }

  /** Auth + session headers for W1-006 cloud-api (Bearer must be signed JWT). */
  private cloudHeaders(idempotencyKey: string): Record<string, string> {
    if (!this.sessionId) {
      throw new Error('SIMULATED forwarder: EDGE_SESSION_ID / sessionId not configured');
    }
    return {
      authorization: `Bearer ${this.bearerToken}`,
      'x-school-id': this.schoolId,
      'x-session-id': this.sessionId,
      'idempotency-key': idempotencyKey,
      'content-type': 'application/json',
    };
  }

  mapToRequest(obs: NormalizedObservation): ObservationRequest {
    if (!this.sessionId) {
      throw new Error('SIMULATED forwarder: EDGE_SESSION_ID / sessionId not configured');
    }
    return {
      sessionId: this.sessionId,
      deviceId: obs.deviceId,
      deviceSequence: obs.deviceSequence,
      observedAt: obs.observedAt,
      receivedAt: obs.receivedAt,
      laneId: obs.laneId,
      observationType: obs.observationType,
      credentialRef: obs.credentialRef,
      plateNormalized: obs.plateNormalized,
      plateJurisdiction: obs.plateJurisdiction,
      quality: obs.quality,
      evidencePointer: obs.evidencePointer,
      simulationMode: true,
      loopOccupied: obs.loopOccupied,
      rawPayload: obs.rawPayload,
    };
  }

  /** Stable idempotency key — deviceId + deviceSequence (cloud also dedupes on that pair). */
  idempotencyKey(obs: NormalizedObservation): string {
    return `edge-obs:${obs.deviceId}:${obs.deviceSequence}`;
  }

  batchIdempotencyKey(entries: LoggedObservation[]): string {
    const parts = entries.map((e) => `${e.observation.deviceId}:${e.observation.deviceSequence}`);
    return `edge-obs-batch:${parts.join(',')}`;
  }

  async forwardLogged(entry: LoggedObservation): Promise<ForwardResult> {
    return this.forward(entry.observation, entry.eventId);
  }

  async forward(obs: NormalizedObservation, eventId: string): Promise<ForwardResult> {
    let lastError = 'unknown';
    let lastStatus: number | null = null;
    let attempts = 0;

    for (let attempt = 0; attempt <= this.maxRetries; attempt++) {
      attempts = attempt;
      if (attempt > 0) {
        await sleep(this.backoffMs * attempt);
      }
      try {
        const body = this.mapToRequest(obs);
        const res = await this.fetchFn(`${this.baseUrl}/v1/observations`, {
          method: 'POST',
          headers: this.cloudHeaders(this.idempotencyKey(obs)),
          body: JSON.stringify(body),
        });
        lastStatus = res.status;

        if (res.status === 202) {
          const json = (await res.json()) as {
            receiptId?: string;
            duplicate?: boolean;
            associationConflict?: boolean;
            autoAuthorize?: false;
          };
          const duplicateReceipt = Boolean(json.duplicate);
          this.log?.markForwardResult(eventId, {
            status: 'acked',
            receiptId: json.receiptId,
            duplicateReceipt,
          });
          return {
            ok: true,
            status: 202,
            receiptId: json.receiptId ?? null,
            duplicateReceipt,
            associationConflict: Boolean(json.associationConflict),
            autoAuthorize: false,
            eventId,
            simulationMode: true,
          };
        }

        const text = await res.text().catch(() => '');
        lastError = `HTTP ${res.status}: ${text.slice(0, 200)}`;
        if (res.status >= 400 && res.status < 500 && res.status !== 408 && res.status !== 429) {
          this.log?.markForwardResult(eventId, { status: 'failed', error: lastError });
          return {
            ok: false,
            status: res.status,
            error: lastError,
            eventId,
            retries: attempts,
            simulationMode: true,
          };
        }
      } catch (err) {
        lastError = err instanceof Error ? err.message : String(err);
        lastStatus = null;
      }
    }

    this.log?.markForwardResult(eventId, { status: 'failed', error: lastError });
    return {
      ok: false,
      status: lastStatus,
      error: lastError,
      eventId,
      retries: attempts,
      simulationMode: true,
    };
  }

  /**
   * Batch forward → POST /v1/observations/batch (W1-006).
   * Same auth: Bearer, X-School-Id, X-Session-Id, Idempotency-Key.
   * Body: { sessionId, observations: ObservationIngestBody[] }.
   */
  async forwardBatch(entries: LoggedObservation[]): Promise<BatchForwardResult> {
    const nonDup = entries.filter((e) => !e.duplicate);
    if (nonDup.length === 0) {
      return { ok: true, status: 202, receipts: [], simulationMode: true };
    }

    let lastError = 'unknown';
    let lastStatus: number | null = null;
    let attempts = 0;
    const eventIds = nonDup.map((e) => e.eventId);

    for (let attempt = 0; attempt <= this.maxRetries; attempt++) {
      attempts = attempt;
      if (attempt > 0) {
        await sleep(this.backoffMs * attempt);
      }
      try {
        const observations = nonDup.map((e) => this.mapToRequest(e.observation));
        const res = await this.fetchFn(`${this.baseUrl}/v1/observations/batch`, {
          method: 'POST',
          headers: this.cloudHeaders(this.batchIdempotencyKey(nonDup)),
          body: JSON.stringify({ sessionId: this.sessionId, observations }),
        });
        lastStatus = res.status;

        if (res.status === 202) {
          const json = (await res.json()) as {
            receipts?: Array<{
              receiptId?: string;
              duplicate?: boolean;
              associationConflict?: boolean;
              autoAuthorize?: false;
            }>;
            results?: Array<{
              receiptId?: string;
              duplicate?: boolean;
              associationConflict?: boolean;
              autoAuthorize?: false;
            }>;
          };
          const raw = json.receipts ?? json.results ?? [];
          const receipts = nonDup.map((entry, i) => {
            const r = raw[i] ?? {};
            this.log?.markForwardResult(entry.eventId, {
              status: 'acked',
              receiptId: r.receiptId,
              duplicateReceipt: Boolean(r.duplicate),
            });
            return {
              receiptId: r.receiptId ?? null,
              duplicate: Boolean(r.duplicate),
              associationConflict: Boolean(r.associationConflict),
              autoAuthorize: false as const,
              eventId: entry.eventId,
            };
          });
          return { ok: true, status: 202, receipts, simulationMode: true };
        }

        const text = await res.text().catch(() => '');
        lastError = `HTTP ${res.status}: ${text.slice(0, 200)}`;
        if (res.status >= 400 && res.status < 500 && res.status !== 408 && res.status !== 429) {
          for (const id of eventIds) {
            this.log?.markForwardResult(id, { status: 'failed', error: lastError });
          }
          return {
            ok: false,
            status: res.status,
            error: lastError,
            retries: attempts,
            eventIds,
            simulationMode: true,
          };
        }
      } catch (err) {
        lastError = err instanceof Error ? err.message : String(err);
        lastStatus = null;
      }
    }

    for (const id of eventIds) {
      this.log?.markForwardResult(id, { status: 'failed', error: lastError });
    }
    return {
      ok: false,
      status: lastStatus,
      error: lastError,
      retries: attempts,
      eventIds,
      simulationMode: true,
    };
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
