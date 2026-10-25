/**
 * Live cloud-api claim/mint client (P2-010 / P2-012 / P2-019 / SEC-014).
 *
 * Public (opaque claim token is the credential — no staff Bearer):
 * - GET  /v1/claims/:claimToken
 * - POST /v1/claims/:claimToken/approve-access
 * - POST /v1/claims/:claimToken/presentations
 * - POST /v1/claims/:claimToken/presentations/renew
 *
 * P2-012 / PD-T4: mint and renew require prior approve-access on the server
 * (else 403 ACCESS_NOT_APPROVED). Rate-limit may return 429 RATE_LIMITED.
 *
 * Client order: resolve = GET only (no mint). approveAccessStep = approve then mint.
 * Optional smoke (staff): POST /v1/qr-presentations/validate (validate ≠ consume).
 * Staff smoke uses signed synthetic Bearer (P2-019) — not raw app_user.id.
 * Does not call reserve-release / commit-consumption (Teacher P2-006).
 */

import { resolveLocalSyntheticBearer } from '@rideguard/api-client';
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
  /** null on the invalid-token snapshot (Architect P2-097 flag 1 / Backend emptyInvalidSnapshot). */
  schoolDate?: string | null;
  windowLabel?: string | null;
  /** P2-097: DelegatePassSnapshot.timezone — school IANA zone, optional + nullable, display only. */
  timezone?: string | null;
  windowStart?: string | null;
  windowEnd?: string | null;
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
    // P2-095: keep null / empty as null (no "" → Invalid Date downstream).
    schoolDate: dto.schoolDate || null,
    windowLabel: dto.windowLabel ?? '',
    windowStart: dto.windowStart || null,
    windowEnd: dto.windowEnd || null,
    instructions:
      dto.instructions ??
      'Show this QR to pickup staff. Do not forward or screenshot the live pass.',
    childLabel: dto.childLabel ?? null,
    accessApproved: Boolean(dto.accessApproved),
    presentation: dto.presentation ?? null,
    source: 'cloud',
    apiGaps: Array.isArray(dto.apiGaps) ? dto.apiGaps : [],
    generatedAt: dto.generatedAt ?? new Date().toISOString(),
    timezone: dto.timezone ?? null,
  };
}

function mapHttpError(status: number, json: CloudSnapshotDto): DelegateApiError {
  const code = json.code ?? (status === 429 ? 'RATE_LIMITED' : 'HTTP_ERROR');
  if (code === 'ACCESS_NOT_APPROVED') {
    return new DelegateApiError(
      403,
      'ACCESS_NOT_APPROVED',
      'Confirm possession before a live QR can be minted or renewed.',
    );
  }
  if (code === 'RATE_LIMITED' || status === 429) {
    return new DelegateApiError(
      429,
      'RATE_LIMITED',
      'Too many attempts. Wait a moment and try again.',
    );
  }
  return new DelegateApiError(
    status,
    code,
    json.message ?? `Request failed (${status})`,
  );
}

export class CloudClaimClient implements DelegatePassApi {
  readonly mode = 'cloud' as const;

  /** Live presentation minted this session only after approve (+ mint). */
  private readonly lastPresentation = new Map<string, PresentationPayload>();
  /** Claim tokens that completed approve-access successfully this session. */
  private readonly approvedThisSession = new Set<string>();

  constructor(private readonly config: DelegateApiConfig) {}

  private base(): string {
    return this.config.baseUrl.replace(/\/$/, '');
  }

  private claimPath(claimToken: string, suffix = ''): string {
    return `/v1/claims/${encodeURIComponent(claimToken.trim())}${suffix}`;
  }

  private key(claimToken: string): string {
    return claimToken.trim();
  }

  private rememberPresentation(
    claimToken: string,
    snap: DelegatePassSnapshot,
  ): DelegatePassSnapshot {
    const k = this.key(claimToken);
    if (snap.presentation) {
      this.lastPresentation.set(k, snap.presentation);
      return snap;
    }
    const cached = this.lastPresentation.get(k);
    if (cached && snap.outcome === 'eligible' && this.approvedThisSession.has(k)) {
      const exp = new Date(cached.expiresAt).getTime();
      if (exp > Date.now()) {
        return { ...snap, presentation: cached };
      }
    }
    if (snap.outcome !== 'eligible') {
      this.lastPresentation.delete(k);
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
      throw mapHttpError(res.status, json);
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

  /**
   * POST mint or renew. Exported for live-smoke raw mint-without-approve checks
   * via the same client methods (mint is private — use approveAccessStep / renew).
   */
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
   * Raw mint for evidence/smoke only — bypasses client approve gate so callers
   * can assert server 403 ACCESS_NOT_APPROVED. Not used by UI.
   */
  async mintPresentationRaw(
    claimToken: string,
    signal?: AbortSignal,
  ): Promise<DelegatePassSnapshot> {
    return this.mintPresentation(claimToken, null, false, signal);
  }

  /**
   * Resolve claim via GET only. Does NOT mint.
   * Eligible → presentation null unless already minted this session after approve.
   */
  async resolveClaim(
    claimToken: string,
    signal?: AbortSignal,
  ): Promise<DelegatePassSnapshot> {
    const trimmed = this.key(claimToken);
    if (!trimmed) {
      return mapCloudSnapshot({ outcome: 'invalid', apiGaps: ['Empty claim token'] });
    }

    const resolved = await this.getClaim(trimmed, signal);
    if (resolved.outcome !== 'eligible') {
      this.lastPresentation.delete(trimmed);
      this.approvedThisSession.delete(trimmed);
      return { ...resolved, presentation: null };
    }

    // Server already has access_approved_at — remember for renew gating.
    if (resolved.accessApproved) {
      this.approvedThisSession.add(trimmed);
    }

    // Cached live QR only if minted this session AFTER approve (not on resolve).
    const cached = this.lastPresentation.get(trimmed);
    if (
      cached &&
      this.approvedThisSession.has(trimmed) &&
      new Date(cached.expiresAt).getTime() > Date.now()
    ) {
      return {
        ...resolved,
        presentation: cached,
        accessApproved: true,
      };
    }

    return { ...resolved, presentation: null };
  }

  /**
   * Renew only after approve has succeeded this session (or server already
   * has access_approved_at). On 403 ACCESS_NOT_APPROVED, clears session approve
   * so UI can drive re-approve — does not silently fail.
   */
  async renewPresentation(
    claimToken: string,
    previousOpaque: string | null,
    signal?: AbortSignal,
  ): Promise<DelegatePassSnapshot> {
    const trimmed = this.key(claimToken);
    try {
      const snap = await this.mintPresentation(trimmed, previousOpaque, true, signal);
      if (snap.accessApproved) {
        this.approvedThisSession.add(trimmed);
      }
      return snap;
    } catch (err) {
      if (err instanceof DelegateApiError && err.code === 'ACCESS_NOT_APPROVED') {
        this.approvedThisSession.delete(trimmed);
        this.lastPresentation.delete(trimmed);
      }
      throw err;
    }
  }

  /**
   * Possession step then mint: POST approve-access → POST presentations.
   * Returns snapshot with live presentation (mockMint: false).
   */
  async approveAccessStep(
    claimToken: string,
    signal?: AbortSignal,
  ): Promise<DelegatePassSnapshot> {
    const trimmed = this.key(claimToken);
    const { json } = await this.requestJson(
      'POST',
      this.claimPath(trimmed, '/approve-access'),
      { signal },
    );
    const approved = mapCloudSnapshot(json);
    this.approvedThisSession.add(trimmed);

    // Mint after approve (P2-012 gate). Server approve response has presentation: null.
    const minted = await this.mintPresentation(trimmed, null, false, signal);
    return {
      ...minted,
      accessApproved: true,
      childLabel: minted.childLabel ?? approved.childLabel,
    };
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
          // Signed synthetic JWT for staff smoke (P2-019) — never raw user id.
          Authorization: `Bearer ${resolveLocalSyntheticBearer(SEED_IDS.userOakVerifier, {
            bearerToken: this.config.staffBearerToken,
          })}`,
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
    const json = (await res.json()) as ValidateQrResult & {
      message?: string;
      code?: string;
    };
    if (!res.ok) {
      throw mapHttpError(res.status, json);
    }
    return json;
  }
}
