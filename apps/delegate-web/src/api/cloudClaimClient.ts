/**
 * Live cloud-api claim/mint client (P2-010 / SEC-014).
 *
 * Public (opaque claim token is the credential — no staff Bearer):
 * - GET  /v1/claims/:claimToken
 * - POST /v1/claims/:claimToken/approve-access
 * - POST /v1/claims/:claimToken/presentations
 * - POST /v1/claims/:claimToken/presentations/renew
 *
 * Optional smoke (staff): POST /v1/qr-presentations/validate (validate ≠ consume).
 * Resolve returns presentation: null — eligible path mints immediately after resolve.
 * Does not call reserve-release / commit-consumption (Teacher P2-006).
 */

import { DelegateApiError, sanitizeErrorMessage } from './errors';
import { SEED_IDS } from './seedIds';
import type {
  DelegateApiConfig,
  DelegatePassApi,
  DelegatePassSnapshot,
  GrantOutcome,
  PresentationPayload,
  ValidateQrResult,
} from './types';

type CloudSnapshotDto = {
  claimTokenFingerprint?: string;
  outcome?: string;
  schoolName?: string;
  schoolDate?: string;
  windowLabel?: string;
  windowStart?: string;
  windowEnd?: string;
  instructions?: string;
  childLabel?: string | null;
  accessApproved?: boolean;
  presentation?: PresentationPayload | null;
  source?: string;
  apiGaps?: string[];
  generatedAt?: string;
  code?: string;
  message?: string;
};

const OUTCOMES: ReadonlySet<string> = new Set([
  'eligible',
  'expired',
  'revoked',
  'consumed',
  'wrong-window',
  'unavailable',
  'already-in-progress',
  'invalid',
  'denied',
]);

/** Map cloud DTO → client snapshot; normalize terminal outcomes. */
export function mapCloudSnapshot(dto: CloudSnapshotDto): DelegatePassSnapshot {
  const raw = dto.outcome ?? 'unavailable';
  const outcome: GrantOutcome = OUTCOMES.has(raw)
    ? (raw as GrantOutcome)
    : 'unavailable';

  return {
    claimTokenFingerprint: dto.claimTokenFingerprint ?? 'unknown',
    outcome,
    schoolName: dto.schoolName ?? '',
    schoolDate: dto.schoolDate ?? '',
    windowLabel: dto.windowLabel ?? '',
    windowStart: dto.windowStart ?? '',
    windowEnd: dto.windowEnd ?? '',
    instructions:
      dto.instructions ??
      'Show this QR to pickup staff. Do not forward or screenshot the live pass.',
    childLabel: dto.childLabel ?? null,
    accessApproved: Boolean(dto.accessApproved),
    presentation: dto.presentation ?? null,
    source: 'cloud',
    apiGaps: Array.isArray(dto.apiGaps) ? dto.apiGaps : [],
    generatedAt: dto.generatedAt ?? new Date().toISOString(),
  };
}

export class CloudClaimClient implements DelegatePassApi {
  readonly mode = 'cloud' as const;

  /** Keep last live presentation so approve-access (null presentation) does not blank the QR. */
  private readonly lastPresentation = new Map<string, PresentationPayload>();

  constructor(private readonly config: DelegateApiConfig) {}

  private base(): string {
    return this.config.baseUrl.replace(/\/$/, '');
  }

  private claimPath(claimToken: string, suffix = ''): string {
    return `/v1/claims/${encodeURIComponent(claimToken.trim())}${suffix}`;
  }

  private rememberPresentation(
    claimToken: string,
    snap: DelegatePassSnapshot,
  ): DelegatePassSnapshot {
    if (snap.presentation) {
      this.lastPresentation.set(claimToken.trim(), snap.presentation);
      return snap;
    }
    const cached = this.lastPresentation.get(claimToken.trim());
    if (cached && snap.outcome === 'eligible') {
      const exp = new Date(cached.expiresAt).getTime();
      if (exp > Date.now()) {
        return { ...snap, presentation: cached };
      }
    }
    if (snap.outcome !== 'eligible') {
      this.lastPresentation.delete(claimToken.trim());
    }
    return snap;
  }

  async health(signal?: AbortSignal): Promise<boolean> {
    try {
      const res = await fetch(`${this.base()}/health`, { signal, cache: 'no-store' });
      if (!res.ok) return false;
      const body = (await res.json()) as { ok?: boolean };
      return Boolean(body.ok);
    } catch {
      return false;
    }
  }

  private async requestJson(
    method: string,
    path: string,
    opts?: {
      signal?: AbortSignal;
      body?: unknown;
      headers?: Record<string, string>;
    },
  ): Promise<{ status: number; json: CloudSnapshotDto }> {
    const url = `${this.base()}${path}`;
    let res: Response;
    try {
      res = await fetch(url, {
        method,
        headers: {
          Accept: 'application/json',
          ...(opts?.body !== undefined
            ? { 'Content-Type': 'application/json' }
            : {}),
          ...opts?.headers,
        },
        body: opts?.body !== undefined ? JSON.stringify(opts.body) : undefined,
        signal: opts?.signal,
        cache: 'no-store',
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Network error';
      throw new DelegateApiError(0, 'OFFLINE', sanitizeErrorMessage(message));
    }

    const text = await res.text();
    let json: CloudSnapshotDto = {};
    if (text) {
      try {
        json = JSON.parse(text) as CloudSnapshotDto;
      } catch {
        json = { message: text.slice(0, 200) };
      }
    }

    if (!res.ok) {
      throw new DelegateApiError(
        res.status,
        json.code ?? 'HTTP_ERROR',
        json.message ?? res.statusText,
      );
    }
    return { status: res.status, json };
  }

  private async getClaim(
    claimToken: string,
    signal?: AbortSignal,
  ): Promise<DelegatePassSnapshot> {
    const { json } = await this.requestJson('GET', this.claimPath(claimToken), {
      signal,
    });
    return mapCloudSnapshot(json);
  }

  private async mintPresentation(
    claimToken: string,
    previousOpaque: string | null,
    renew: boolean,
    signal?: AbortSignal,
  ): Promise<DelegatePassSnapshot> {
    const suffix = renew ? '/presentations/renew' : '/presentations';
    const { json } = await this.requestJson(
      'POST',
      this.claimPath(claimToken, suffix),
      {
        signal,
        body: { previousOpaque },
      },
    );
    return this.rememberPresentation(claimToken, mapCloudSnapshot(json));
  }

  /**
   * Resolve claim then mint when eligible (GET never returns a presentation).
   */
  async resolveClaim(
    claimToken: string,
    signal?: AbortSignal,
  ): Promise<DelegatePassSnapshot> {
    const trimmed = claimToken.trim();
    if (!trimmed) {
      return mapCloudSnapshot({ outcome: 'invalid', apiGaps: ['Empty claim token'] });
    }

    const resolved = await this.getClaim(trimmed, signal);
    if (resolved.outcome !== 'eligible') {
      this.lastPresentation.delete(trimmed);
      return resolved;
    }

    // Eligible: mint (or remint if prior cache expired)
    const cached = this.lastPresentation.get(trimmed);
    if (cached && new Date(cached.expiresAt).getTime() > Date.now()) {
      return { ...resolved, presentation: cached };
    }

    return this.mintPresentation(trimmed, null, false, signal);
  }

  async renewPresentation(
    claimToken: string,
    previousOpaque: string | null,
    signal?: AbortSignal,
  ): Promise<DelegatePassSnapshot> {
    return this.mintPresentation(claimToken, previousOpaque, true, signal);
  }

  async approveAccessStep(
    claimToken: string,
    signal?: AbortSignal,
  ): Promise<DelegatePassSnapshot> {
    const { json } = await this.requestJson(
      'POST',
      this.claimPath(claimToken, '/approve-access'),
      { signal },
    );
    const approved = mapCloudSnapshot(json);
    // Server returns presentation: null — restore cached live QR when still eligible.
    return this.rememberPresentation(claimToken, approved);
  }

  async validatePresentation(
    opaqueToken: string,
    visitId: string,
    signal?: AbortSignal,
  ): Promise<ValidateQrResult> {
    const url = `${this.base()}/v1/qr-presentations/validate`;
    let res: Response;
    try {
      res = await fetch(url, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${SEED_IDS.userOakVerifier}`,
          'X-School-Id': this.config.schoolId,
          Accept: 'application/json',
          'Content-Type': 'application/json',
          'Idempotency-Key': `delegate-smoke-${Date.now()}`,
        },
        body: JSON.stringify({ opaqueToken, visitId }),
        signal,
        cache: 'no-store',
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Network error';
      throw new DelegateApiError(0, 'OFFLINE', sanitizeErrorMessage(message));
    }
    const json = (await res.json()) as ValidateQrResult & { message?: string };
    if (!res.ok) {
      throw new DelegateApiError(
        res.status,
        'VALIDATE_FAILED',
        json.message ?? res.statusText,
      );
    }
    return json;
  }
}
