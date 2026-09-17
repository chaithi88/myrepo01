/**
 * SIMULATED observation forwarder → cloud-api POST /v1/observations.
 * Persist locally first (caller), then POST with Idempotency-Key + Bearer + X-School-Id.
 * Network failures retry with backoff; adapters must only be acked after local persist,
 * never after a speculative cloud ack.
 */

import type { NormalizedObservation } from '@rideguard/device-adapters';
import type { EventLogPort, LoggedObservation } from './event-log.js';

export interface ObservationRequest {
  sessionId: string;
  deviceId: string;
  deviceSequence: number;
  observedAt: string;
  laneId: string;
  observationType: string;
  credentialRef?: string | null;
  plateNormalized?: string | null;
}

export interface ForwardSuccess {
  ok: true;
  status: number;
  receiptId: string | null;
  duplicateReceipt: boolean;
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

  mapToRequest(obs: NormalizedObservation): ObservationRequest {
    if (!this.sessionId) {
      throw new Error('SIMULATED forwarder: EDGE_SESSION_ID / sessionId not configured');
    }
    return {
      sessionId: this.sessionId,
      deviceId: obs.deviceId,
      deviceSequence: obs.deviceSequence,
      observedAt: obs.observedAt,
      laneId: obs.laneId,
      observationType: obs.observationType,
      credentialRef: obs.credentialRef,
      plateNormalized: obs.plateNormalized,
    };
  }

  /** Stable idempotency key — deviceId + deviceSequence (cloud also dedupes on that pair). */
  idempotencyKey(obs: NormalizedObservation): string {
    return `edge-obs:${obs.deviceId}:${obs.deviceSequence}`;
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
          headers: {
            authorization: `Bearer ${this.bearerToken}`,
            'x-school-id': this.schoolId,
            'idempotency-key': this.idempotencyKey(obs),
            'content-type': 'application/json',
          },
          body: JSON.stringify(body),
        });
        lastStatus = res.status;

        if (res.status === 202) {
          const json = (await res.json()) as {
            receiptId?: string;
            duplicate?: boolean;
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
            eventId,
            simulationMode: true,
          };
        }

        // Non-retryable client errors (except 408/429)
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
        // network — retry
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
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
