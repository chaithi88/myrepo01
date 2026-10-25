/**
 * Labeled SYNTHETIC mock — explicit fallback only (NEXT_PUBLIC_API_MODE=synthetic or offline).
 * Mirrors P2-012 cloud order: resolve does not mint; approveAccessStep mints; renew after approve.
 * Browser-safe (no node:crypto). Validation ≠ consumption (staff validate is separate).
 */

import { DelegateApiError } from './errors';
import { DEMO_CLAIM_TOKENS, SEED_IDS } from './seedIds';
import type {
  DelegateApiConfig,
  DelegatePassApi,
  DelegatePassSnapshot,
  GrantOutcome,
  PresentationPayload,
} from './types';

const SCHOOL = 'Oakridge Elementary (synthetic)';
const SCHOOL_DATE = '2026-09-17';
const WINDOW_START = '2026-09-17T20:00:00.000Z'; // 3:00 PM CT
const WINDOW_END = '2026-09-17T20:40:00.000Z'; // 3:40 PM CT
const WINDOW_LABEL = 'Thu Sep 17, 2026 · 3:00–3:40 PM CT';
const INSTRUCTIONS = 'Show this QR to pickup staff. Do not forward or screenshot the live pass.';

type MockGrant = {
  outcome: GrantOutcome;
  delegationId: string | null;
  /** When set, first presentation uses this opaque (live seed smoke). */
  seedOpaque?: string;
};

const CLAIM_MAP: Record<string, MockGrant> = {
  [DEMO_CLAIM_TOKENS.active]: {
    outcome: 'eligible',
    delegationId: 'mock-del-active',
  },
  [DEMO_CLAIM_TOKENS.jordanLive]: {
    outcome: 'eligible',
    delegationId: SEED_IDS.delegationJordanActive,
    seedOpaque: SEED_IDS.qrOpaqueTokenJordan,
  },
  [DEMO_CLAIM_TOKENS.expired]: { outcome: 'expired', delegationId: 'mock-del-expired' },
  [DEMO_CLAIM_TOKENS.revoked]: { outcome: 'revoked', delegationId: 'mock-del-revoked' },
  [DEMO_CLAIM_TOKENS.consumed]: { outcome: 'consumed', delegationId: 'mock-del-consumed' },
  [DEMO_CLAIM_TOKENS.wrongWindow]: {
    outcome: 'wrong-window',
    delegationId: 'mock-del-wrong-window',
  },
  [DEMO_CLAIM_TOKENS.unavailable]: {
    outcome: 'unavailable',
    delegationId: null,
  },
  [DEMO_CLAIM_TOKENS.alreadyInProgress]: {
    outcome: 'already-in-progress',
    delegationId: 'mock-del-in-progress',
  },
  [DEMO_CLAIM_TOKENS.invalid]: { outcome: 'invalid', delegationId: null },
};

type SessionState = {
  accessApproved: boolean;
  presentation: PresentationPayload | null;
  invalidated: Set<string>;
  keyVersion: number;
};

const sessions = new Map<string, SessionState>();

/** Short non-secret fingerprint for UI (not a security hash). */
export function fingerprintClaim(claimToken: string): string {
  let h = 2166136261;
  for (let i = 0; i < claimToken.length; i++) {
    h ^= claimToken.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

function getSession(claimToken: string): SessionState {
  let s = sessions.get(claimToken);
  if (!s) {
    s = {
      accessApproved: false,
      presentation: null,
      invalidated: new Set(),
      keyVersion: 0,
    };
    sessions.set(claimToken, s);
  }
  return s;
}

/** Test helper — reset in-memory mint sessions. */
export function resetMockSessions(): void {
  sessions.clear();
}

function mintOpaque(): string {
  const bytes = new Uint8Array(16);
  if (typeof globalThis.crypto?.getRandomValues === 'function') {
    globalThis.crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i++) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `mock-pres-${hex}`;
}

function mintPresentation(
  claimToken: string,
  ttlMs: number,
  preferSeed?: string,
): PresentationPayload {
  const s = getSession(claimToken);
  if (s.presentation) {
    s.invalidated.add(s.presentation.opaqueToken);
  }
  s.keyVersion += 1;
  const useSeed = Boolean(preferSeed) && s.keyVersion === 1;
  const opaqueToken = useSeed && preferSeed ? preferSeed : mintOpaque();
  const expiresAt = new Date(Date.now() + ttlMs).toISOString();
  const presentation: PresentationPayload = {
    opaqueToken,
    expiresAt,
    mockMint: !useSeed,
    keyVersion: s.keyVersion,
  };
  s.presentation = presentation;
  return presentation;
}

function snapshotFor(
  claimToken: string,
  grant: MockGrant,
  ttlMs: number,
  opts?: { renew?: boolean; mint?: boolean; previousOpaque?: string | null },
): DelegatePassSnapshot {
  const s = getSession(claimToken);
  const gaps = [
    'SYNTHETIC mock fallback: resolve=GET-only; approve then mint (P2-012 order)',
    'Staff consume UI is P2-006 — this client does not call reserve/commit',
  ];

  let presentation: PresentationPayload | null = null;
  if (grant.outcome === 'eligible') {
    if (opts?.renew) {
      if (!s.accessApproved) {
        throw new DelegateApiError(
          403,
          'ACCESS_NOT_APPROVED',
          'Confirm possession before a live QR can be minted or renewed.',
        );
      }
      presentation = mintPresentation(claimToken, ttlMs);
      gaps.push('Renew invalidated prior presentation opaque (mock SEC-014 rotate)');
    } else if (opts?.mint) {
      presentation = mintPresentation(claimToken, ttlMs, grant.seedOpaque);
      if (grant.seedOpaque) {
        gaps.push(
          'First presentation uses live seed opaque (P2-004); subsequent renews are mock-only',
        );
      }
    } else if (s.presentation && s.accessApproved) {
      const exp = new Date(s.presentation.expiresAt).getTime();
      if (exp <= Date.now()) {
        presentation = null;
        gaps.push('Presentation TTL elapsed — re-approve or renew required');
      } else {
        presentation = s.presentation;
      }
    }
    // else: resolve eligible → presentation null until approve mints
  }

  return {
    claimTokenFingerprint: fingerprintClaim(claimToken),
    outcome: grant.outcome === 'invalid' ? 'denied' : grant.outcome,
    schoolName: SCHOOL,
    schoolDate: SCHOOL_DATE,
    windowLabel: WINDOW_LABEL,
    windowStart: WINDOW_START,
    windowEnd: WINDOW_END,
    instructions: INSTRUCTIONS,
    childLabel: s.accessApproved ? 'Jordan Q. (synthetic)' : null,
    accessApproved: s.accessApproved,
    presentation,
    source: 'synthetic-mock',
    apiGaps: gaps,
    generatedAt: new Date().toISOString(),
    // Synthetic Oakridge school timezone (mirrors the P2-094 pass field once live).
    timezone: 'America/Chicago',
  };
}

export class MockClaimClient implements DelegatePassApi {
  readonly mode = 'synthetic' as const;

  constructor(private readonly config: DelegateApiConfig) {}

  async resolveClaim(claimToken: string): Promise<DelegatePassSnapshot> {
    const trimmed = claimToken.trim();
    if (!trimmed) {
      return snapshotFor(
        '__empty__',
        { outcome: 'invalid', delegationId: null },
        this.config.presentationTtlMs,
      );
    }
    const grant = CLAIM_MAP[trimmed];
    if (!grant) {
      return snapshotFor(
        trimmed,
        { outcome: 'invalid', delegationId: null },
        this.config.presentationTtlMs,
      );
    }
    return snapshotFor(trimmed, grant, this.config.presentationTtlMs);
  }

  async renewPresentation(
    claimToken: string,
    previousOpaque: string | null,
  ): Promise<DelegatePassSnapshot> {
    const grant = CLAIM_MAP[claimToken.trim()];
    if (!grant || grant.outcome !== 'eligible') {
      return this.resolveClaim(claimToken);
    }
    return snapshotFor(claimToken.trim(), grant, this.config.presentationTtlMs, {
      renew: true,
      previousOpaque,
    });
  }

  async approveAccessStep(claimToken: string): Promise<DelegatePassSnapshot> {
    const grant = CLAIM_MAP[claimToken.trim()];
    if (!grant || grant.outcome !== 'eligible') {
      return this.resolveClaim(claimToken);
    }
    const s = getSession(claimToken.trim());
    s.accessApproved = true;
    return snapshotFor(claimToken.trim(), grant, this.config.presentationTtlMs, {
      mint: true,
    });
  }

  isInvalidated(claimToken: string, opaque: string): boolean {
    return getSession(claimToken).invalidated.has(opaque);
  }
}
