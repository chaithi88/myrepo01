/**
 * Delegate pass DTOs — aligned with OpenAPI DelegatePassSnapshot (P2-010).
 * Live mint uses source "cloud"; SYNTHETIC mock remains explicit fallback only.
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
  /** True when minted by labeled mock; always false for live cloud mint. */
  mockMint: boolean;
  keyVersion: number;
};

export type DelegatePassSnapshot = {
  claimTokenFingerprint: string;
  outcome: GrantOutcome;
  schoolName: string;
  /** null on the invalid-token snapshot. */
  schoolDate: string | null;
  /** Server-preformatted window (currently hard-coded CT server-side). Not displayed (P2-095). */
  windowLabel: string;
  /** null on the invalid-token snapshot. */
  windowStart: string | null;
  windowEnd: string | null;
  instructions: string;
  /** Minimal child label only after approved access step. */
  childLabel: string | null;
  accessApproved: boolean;
  presentation: PresentationPayload | null;
  /** Which client produced this snapshot. */
  source: 'synthetic-mock' | 'cloud';
  /** Human-readable gap notes for UI banner. */
  apiGaps: string[];
  generatedAt: string;
  /**
   * School IANA timezone — contract `DelegatePassSnapshot.timezone` in
   * packages/contracts/openapi/openapi.yaml (P2-097 Part 1 + amendment 9b2f228; on main at
   * eb15169). Optional, nullable, display only. TS mirror of the OpenAPI schema (contracts ship
   * no TS types); pinned by test/contractFixtures.test.ts against main's fixtures. Backend P2-094
   * emits it (not on main yet). Missing / null / invalid → "Time zone unavailable";
   * never device time (P2-095). Never used to decide validity or expiry.
   */
  timezone?: string | null;
};

export type DelegateApiConfig = {
  baseUrl: string;
  schoolId: string;
  /**
   * Guardian actor retained for env compatibility / optional tooling.
   * Live claim routes are public (opaque claim token credential) — not used by CloudClaimClient.
   */
  guardianActorId: string;
  presentationTtlMs: number;
  /**
   * Optional pre-minted signed synthetic Bearer for staff validate smoke (P2-019).
   * When omit, client mints for Oak verifier seed via @rideguard/api-client.
   */
  staffBearerToken?: string | null;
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
  approveAccessStep(claimToken: string, signal?: AbortSignal): Promise<DelegatePassSnapshot>;
  health?(signal?: AbortSignal): Promise<boolean>;
  /** Staff validate smoke — not used by delegate UI; evidence only. */
  validatePresentation?(
    opaqueToken: string,
    visitId: string,
    signal?: AbortSignal,
  ): Promise<ValidateQrResult>;
}
