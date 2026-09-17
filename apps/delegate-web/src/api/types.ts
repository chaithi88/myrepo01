/**
 * Delegate pass DTOs — presentation mint/renew surfaces are client-modeled
 * until Backend ships claim/mint APIs (SEC-014 / P2-004 handoff gap).
 */

export type ApiMode = 'auto' | 'cloud' | 'synthetic';

/** Spec 09 / delegate-qr.md grant outcome vocabulary (exact keys). */
export type GrantOutcome =
  | 'eligible'
  | 'expired'
  | 'revoked'
  | 'consumed'
  | 'wrong-window'
  | 'unavailable'
  | 'already-in-progress'
  | 'invalid'
  | 'denied';

export type PresentationPayload = {
  /** Opaque presentation secret embedded in QR — never log. */
  opaqueToken: string;
  expiresAt: string;
  /** True when minted by labeled mock (Backend mint missing). */
  mockMint: boolean;
  keyVersion: number;
};

export type DelegatePassSnapshot = {
  claimTokenFingerprint: string;
  outcome: GrantOutcome;
  schoolName: string;
  schoolDate: string;
  windowLabel: string;
  windowStart: string;
  windowEnd: string;
  instructions: string;
  /** Minimal child label only after approved access step. */
  childLabel: string | null;
  accessApproved: boolean;
  presentation: PresentationPayload | null;
  /** Which client produced this snapshot. */
  source: 'synthetic-mock' | 'cloud-hybrid';
  /** Human-readable gap notes for UI banner. */
  apiGaps: string[];
  generatedAt: string;
};

export type DelegateApiConfig = {
  baseUrl: string;
  schoolId: string;
  /** Guardian actor for optional live GET /v1/delegations/:id only — not delegate auth. */
  guardianActorId: string;
  presentationTtlMs: number;
};

export type ValidateQrResult = {
  valid: boolean;
  reasonCode: string | null;
  message: string;
  delegationId: string | null;
  studentId: string | null;
  state: string | null;
  consumed: boolean;
};

export interface DelegatePassApi {
  readonly mode: 'cloud' | 'synthetic';
  resolveClaim(claimToken: string, signal?: AbortSignal): Promise<DelegatePassSnapshot>;
  renewPresentation(
    claimToken: string,
    previousOpaque: string | null,
    signal?: AbortSignal,
  ): Promise<DelegatePassSnapshot>;
  approveAccessStep(claimToken: string): Promise<DelegatePassSnapshot>;
  health?(signal?: AbortSignal): Promise<boolean>;
  /** Staff validate smoke — not used by delegate UI; evidence only. */
  validatePresentation?(
    opaqueToken: string,
    visitId: string,
    signal?: AbortSignal,
  ): Promise<ValidateQrResult>;
}
