/**
 * Thin live cloud-api bridge for surfaces P2-004 actually exposes.
 * Does NOT invent claim/mint routes — those stay on MockClaimClient.
 *
 * Live endpoints used:
 * - GET /health
 * - GET /v1/delegations/:delegationId (guardian) — grant state probe for synth-claim-jordan
 * - POST /v1/qr-presentations/validate (staff) — smoke only; validation ≠ consumption
 *
 * Not called from delegate UI: reserve-release, commit-consumption (P2-006 Teacher).
 */

import { DelegateApiError, sanitizeErrorMessage } from './errors';
import { MockClaimClient } from './mockClaimClient';
import { DEMO_CLAIM_TOKENS, SEED_IDS } from './seedIds';
import type {
  DelegateApiConfig,
  DelegatePassApi,
  DelegatePassSnapshot,
  GrantOutcome,
  ValidateQrResult,
} from './types';

type DelegationDto = {
  delegationId: string;
  studentId: string;
  schoolId: string;
  schoolDate: string;
  windowStart: string;
  windowEnd: string;
  delegateName: string;
  state: string;
  authorizationRevision: number;
  version: number;
};

function mapDelegationState(state: string, now = Date.now()): GrantOutcome {
  if (state === 'revoked') return 'revoked';
  if (state === 'expired') return 'expired';
  if (state === 'consumed') return 'consumed';
  if (state === 'active') return 'eligible';
  return 'unavailable';
}

export class CloudHybridClient implements DelegatePassApi {
  readonly mode = 'cloud' as const;
  private readonly mock: MockClaimClient;

  constructor(private readonly config: DelegateApiConfig) {
    this.mock = new MockClaimClient(config);
  }

  private base(): string {
    return this.config.baseUrl.replace(/\/$/, '');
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

  private async guardianGetDelegation(
    delegationId: string,
    signal?: AbortSignal,
  ): Promise<DelegationDto> {
    const url = `${this.base()}/v1/delegations/${delegationId}`;
    let res: Response;
    try {
      res = await fetch(url, {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${this.config.guardianActorId}`,
          'X-School-Id': this.config.schoolId,
          Accept: 'application/json',
        },
        signal,
        cache: 'no-store',
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Network error';
      throw new DelegateApiError(0, 'OFFLINE', sanitizeErrorMessage(message));
    }
    const text = await res.text();
    let json: unknown = null;
    if (text) {
      try {
        json = JSON.parse(text);
      } catch {
        json = { message: text.slice(0, 200) };
      }
    }
    if (!res.ok) {
      const body = (json ?? {}) as { code?: string; message?: string };
      throw new DelegateApiError(
        res.status,
        body.code ?? 'HTTP_ERROR',
        body.message ?? res.statusText,
      );
    }
    return json as DelegationDto;
  }

  async resolveClaim(
    claimToken: string,
    signal?: AbortSignal,
  ): Promise<DelegatePassSnapshot> {
    const snap = await this.mock.resolveClaim(claimToken);
    if (claimToken.trim() !== DEMO_CLAIM_TOKENS.jordanLive) {
      return {
        ...snap,
        source: 'cloud-hybrid',
        apiGaps: [
          ...snap.apiGaps,
          'Live cloud probed only for synth-claim-jordan; other claims remain SYNTHETIC mock',
        ],
      };
    }

    try {
      const del = await this.guardianGetDelegation(
        SEED_IDS.delegationJordanActive,
        signal,
      );
      const outcome = mapDelegationState(del.state);
      const now = Date.now();
      const ws = new Date(del.windowStart).getTime();
      const we = new Date(del.windowEnd).getTime();
      let finalOutcome = outcome;
      if (outcome === 'eligible' && (now < ws || now > we)) {
        // Window check for demo honesty — seed window may be wide; only flag when clearly out
        // Seed window is 14:00–23:00Z on school date — usually eligible during demo day.
        if (now > we) finalOutcome = 'wrong-window';
      }
      return {
        ...snap,
        outcome: finalOutcome,
        schoolDate: del.schoolDate,
        windowStart: del.windowStart,
        windowEnd: del.windowEnd,
        source: 'cloud-hybrid',
        presentation:
          finalOutcome === 'eligible' ? snap.presentation : null,
        apiGaps: [
          'Claim/mint/renew: SYNTHETIC mock (no Backend public claim API)',
          `Live GET /v1/delegations/${SEED_IDS.delegationJordanActive} → state=${del.state}`,
          'Presentation first mint uses seed opaque for validate smoke; renew is mock',
          'Does not call reserve-release / commit-consumption (Teacher P2-006)',
        ],
        generatedAt: new Date().toISOString(),
      };
    } catch (err) {
      if (err instanceof DelegateApiError && err.code === 'OFFLINE') {
        throw err;
      }
      // Fall back to mock snapshot with gap note
      return {
        ...snap,
        source: 'cloud-hybrid',
        apiGaps: [
          ...snap.apiGaps,
          `Live grant probe failed: ${err instanceof Error ? sanitizeErrorMessage(err.message) : 'error'} — showing mock`,
        ],
      };
    }
  }

  async renewPresentation(
    claimToken: string,
    previousOpaque: string | null,
    signal?: AbortSignal,
  ): Promise<DelegatePassSnapshot> {
    await this.mock.renewPresentation(claimToken, previousOpaque);
    return this.resolveClaim(claimToken, signal);
  }

  async approveAccessStep(claimToken: string): Promise<DelegatePassSnapshot> {
    await this.mock.approveAccessStep(claimToken);
    return this.resolveClaim(claimToken);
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
    const json = (await res.json()) as ValidateQrResult;
    if (!res.ok) {
      throw new DelegateApiError(
        res.status,
        'VALIDATE_FAILED',
        (json as { message?: string }).message ?? res.statusText,
      );
    }
    return json;
  }
}
