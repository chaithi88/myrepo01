/**
 * Enhanced verification chip / denial helpers (P2-006).
 * Chips reflect server truth only — no optimistic success.
 * QR validated ≠ durable permission; recheck at commit.
 * Vehicle match ≠ driver identity.
 */

import { GUARDIAN_PICKUP_NOT_MEMBER, NOTHING_RECORDED, VISIT_NOT_ACTIVE_COPY } from './guardianPickup';

/** P2-093c: CROSS_SCHOOL_DENIED = not a member of the selected school (X-School-Id). */
export const CROSS_SCHOOL_DENIED_NOT_MEMBER_COPY = `${GUARDIAN_PICKUP_NOT_MEMBER} ${NOTHING_RECORDED}`;

/**
 * P2-112t2: the only WRONG_SCOPE copy. Backend P2-112b sends one neutral server message
 * ("Visit not found in school scope") for every wrong-visit refusal; it is never shown.
 */
export const WRONG_SCOPE_COPY = 'Not valid for this visit — not verified, nothing recorded';

export type EnhancedChipId =
  | 'qr_validated'
  | 'driver_verified'
  | 'release_commit_pending'
  | 'physical_completed';

export type EnhancedChipStatus = 'idle' | 'active' | 'pending' | 'done' | 'denied';

export interface EnhancedChip {
  id: EnhancedChipId;
  label: string;
  status: EnhancedChipStatus;
}

export interface EnhancedFlowSnapshot {
  qrValidated: boolean;
  driverVerified: boolean;
  releaseCommitPending: boolean;
  releaseCommitDone: boolean;
  physicalCompleted: boolean;
  denied?: boolean;
}

export function buildEnhancedChips(snap: EnhancedFlowSnapshot): EnhancedChip[] {
  return [
    {
      id: 'qr_validated',
      label: 'QR validated',
      status: snap.denied && !snap.qrValidated
        ? 'denied'
        : snap.qrValidated
          ? 'done'
          : 'idle',
    },
    {
      id: 'driver_verified',
      label: 'Driver verified',
      status: snap.driverVerified ? 'done' : 'idle',
    },
    {
      id: 'release_commit_pending',
      label: snap.releaseCommitDone ? 'Release commit done' : 'Release commit pending',
      status: snap.releaseCommitDone
        ? 'done'
        : snap.releaseCommitPending
          ? 'pending'
          : 'idle',
    },
    {
      id: 'physical_completed',
      label: 'Physical completed',
      status: snap.physicalCompleted ? 'done' : 'idle',
    },
  ];
}

/** Classroom consequence-only chips — no Verify / Scan controls. */
export type AuthzConsequence =
  | 'pending'
  | 'verified'
  | 'expired'
  | 'revoked'
  | 'blocked'
  | 'consumed';

export function authzConsequenceLabel(c: AuthzConsequence): string {
  switch (c) {
    case 'pending':
      return 'Verification pending';
    case 'verified':
      return 'Driver verified';
    case 'expired':
      return 'Verification expired';
    case 'revoked':
      return 'Revoked';
    case 'blocked':
      return 'Release blocked';
    case 'consumed':
      return 'Grant consumed';
    default:
      return c;
  }
}

export function mapValidateReasonToConsequence(
  reasonCode: string | null | undefined,
  valid: boolean,
  consumed: boolean,
): AuthzConsequence {
  if (consumed) return 'consumed';
  if (valid) return 'verified';
  switch (reasonCode) {
    case 'GRANT_REVOKED':
      return 'revoked';
    case 'GRANT_EXPIRED':
    case 'QR_EXPIRED':
      return 'expired';
    case 'ALREADY_CONSUMED':
      return 'consumed';
    case 'GRANT_NOT_ACTIVE':
    case 'WRONG_SCOPE':
    case 'QR_UNKNOWN':
      return 'blocked';
    default:
      // P2-112t: fail closed. ValidateQrResult.reasonCode is an open string
      // (openapi.yaml, P2-097p); an unknown or missing code on an invalid
      // result must never read as pending/progress.
      return 'blocked';
  }
}

/** Human-readable denial copy for Enhanced protocol codes. */
export function formatEnhancedDenial(code: string, message?: string): string {
  const base = message?.trim() || code;
  switch (code) {
    case 'QR_EXPIRED':
    case 'GRANT_EXPIRED':
      return `Expired — ${base}`;
    case 'GRANT_REVOKED':
      return `Revoked — ${base}`;
    case 'WRONG_WINDOW':
      return `Wrong window — ${base}`;
    case 'WRONG_SCOPE':
      // P2-112t: neutral copy (since P2-111 also covers "pass student not on this visit").
      // P2-112t2: fixed copy only; the server message is never appended.
      return WRONG_SCOPE_COPY;
    case 'INVALID_TRANSITION':
      // P2-131a6 / NF-33: terminal visit (cancelled/exited/pickup_resolved) → 409, was 200 WRONG_SCOPE for QR validate.
      return `${VISIT_NOT_ACTIVE_COPY} ${NOTHING_RECORDED}`;
    case 'CROSS_SCHOOL_DENIED':
      // P2-093c: X-School-Id membership check (same N1 copy as guardianPickup); another school's records are a 404.
      return CROSS_SCHOOL_DENIED_NOT_MEMBER_COPY;
    case 'ROLE_DENIED':
      return `Role denied — ${base}`;
    case 'DRIVER_PERSON_MISMATCH':
      // P2-127t: 422 from recordDriverVerification — the claimed person is not the recorded party.
      return `Driver not verified — not the recorded pickup person on this visit. Nothing recorded. (${base})`;
    case 'AUTHORIZATION_INVALID':
      return `Not authorized — ${base}. Not verified, nothing recorded.`;
    case 'MODE_NOT_ENHANCED':
      return `Mode not Enhanced — ${base}`;
    case 'RESERVATION_EXPIRED':
      return `Reservation expired — ${base}`;
    case 'STALE_AUTHORIZATION':
    case 'STALE_EPOCH':
      return `Stale revision/epoch — ${base}`;
    case 'ALREADY_CONSUMED':
      return `Already consumed — ${base}`;
    case 'ALREADY_COMMITTED':
      return `Already committed — staff alert recommended — ${base}`;
    case 'NETWORK_ERROR':
      return `Offline/network — release/consume will not queue for background replay. ${base}`;
    default:
      return `${code}: ${base}`;
  }
}

export function canUseEnhancedVerifierControls(roles: string[]): boolean {
  return roles.includes('pickup_staff') || roles.includes('enhanced_verifier');
}

export function canReserveAndCommit(roles: string[]): boolean {
  return roles.includes('pickup_staff');
}

export function canWriteDriverVerification(roles: string[]): boolean {
  // Backend VERIFICATION_WRITE_ROLES = enhanced_verifier only.
  return roles.includes('enhanced_verifier');
}
