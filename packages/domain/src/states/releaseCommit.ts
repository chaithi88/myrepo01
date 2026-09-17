/**
 * Deterministic helpers for Enhanced reservation → cloud commit → consume
 * (ADR-008 / specs/05). Pure decisions only — persistence lives in cloud-api.
 */

export type ReservationDecisionCode =
  | 'OK'
  | 'STALE_EPOCH'
  | 'STALE_AUTHORIZATION'
  | 'WRONG_SCOPE'
  | 'GRANT_UNKNOWN'
  | 'GRANT_NOT_ACTIVE'
  | 'ALREADY_CONSUMED'
  | 'MODE_NOT_ENHANCED';

export type CommitDecisionCode =
  | 'OK'
  | 'RESERVATION_UNKNOWN'
  | 'WRONG_SCOPE'
  | 'RESERVATION_EXPIRED'
  | 'ALREADY_CONSUMED'
  | 'GRANT_UNKNOWN'
  | 'GRANT_REVOKED'
  | 'GRANT_NOT_ACTIVE'
  | 'STALE_AUTHORIZATION'
  | 'MODE_NOT_ENHANCED'
  | 'IDEMPOTENT_REPLAY';

export type RevokeDecisionCode =
  | 'CONFIRMED'
  | 'ALREADY_COMMITTED'
  | 'GRANT_UNKNOWN'
  | 'NOT_ACTIVE';

/** Grant states relevant to reserve/commit linearization. */
export type ProtocolGrantState =
  | 'proposed'
  | 'pending_guardian_approval'
  | 'pending_school_approval'
  | 'active'
  | 'revoked'
  | 'expired'
  | 'consumed';

export interface ReserveDecisionInput {
  grantState: ProtocolGrantState | null;
  grantSchoolId: string | null;
  grantSessionSchoolOk: boolean;
  grantAuthorizationRevision: number | null;
  requestSchoolId: string;
  requestAuthorizationRevision: number;
  edgeEpoch: number;
  activeEdgeEpoch: number;
  sessionMode: 'STANDARD' | 'ENHANCED_SECURITY' | string;
}

export interface CommitDecisionInput {
  reservationFound: boolean;
  reservationSchoolId: string | null;
  reservationExpired: boolean;
  reservationAlreadyCommitted: boolean;
  existingCommitForIdempotency: boolean;
  grantState: ProtocolGrantState | null;
  grantAuthorizationRevision: number | null;
  reservationAuthorizationRevision: number | null;
  requestSchoolId: string;
  sessionMode: 'STANDARD' | 'ENHANCED_SECURITY' | string;
}

export interface RevokeDecisionInput {
  grantState: ProtocolGrantState | null;
}

export function decideReserve(input: ReserveDecisionInput): {
  ok: boolean;
  code: ReservationDecisionCode;
  message: string;
} {
  if (input.sessionMode !== 'ENHANCED_SECURITY') {
    return {
      ok: false,
      code: 'MODE_NOT_ENHANCED',
      message: 'Reservation/commit protocol is Enhanced-only',
    };
  }
  if (input.edgeEpoch !== input.activeEdgeEpoch) {
    return { ok: false, code: 'STALE_EPOCH', message: 'Edge epoch mismatch' };
  }
  if (input.grantState == null || input.grantSchoolId == null) {
    return { ok: false, code: 'GRANT_UNKNOWN', message: 'Unknown grant' };
  }
  if (input.grantSchoolId !== input.requestSchoolId || !input.grantSessionSchoolOk) {
    return { ok: false, code: 'WRONG_SCOPE', message: 'Reservation scope mismatch' };
  }
  if (input.grantAuthorizationRevision !== input.requestAuthorizationRevision) {
    return {
      ok: false,
      code: 'STALE_AUTHORIZATION',
      message: 'Authorization revision mismatch',
    };
  }
  if (input.grantState === 'consumed') {
    return { ok: false, code: 'ALREADY_CONSUMED', message: 'Grant already consumed' };
  }
  if (input.grantState !== 'active') {
    return {
      ok: false,
      code: 'GRANT_NOT_ACTIVE',
      message: `Grant state is ${input.grantState}`,
    };
  }
  return { ok: true, code: 'OK', message: 'Reservation allowed' };
}

export function decideCommit(input: CommitDecisionInput): {
  ok: boolean;
  code: CommitDecisionCode;
  message: string;
} {
  if (input.existingCommitForIdempotency) {
    return {
      ok: true,
      code: 'IDEMPOTENT_REPLAY',
      message: 'Returning existing releaseCommitId for idempotency key',
    };
  }
  if (input.sessionMode !== 'ENHANCED_SECURITY') {
    return {
      ok: false,
      code: 'MODE_NOT_ENHANCED',
      message: 'Reservation/commit protocol is Enhanced-only',
    };
  }
  if (!input.reservationFound) {
    return { ok: false, code: 'RESERVATION_UNKNOWN', message: 'Unknown reservation' };
  }
  if (input.reservationSchoolId !== input.requestSchoolId) {
    return { ok: false, code: 'WRONG_SCOPE', message: 'Commit school mismatch' };
  }
  if (input.reservationExpired) {
    return { ok: false, code: 'RESERVATION_EXPIRED', message: 'Reservation expired' };
  }
  if (input.reservationAlreadyCommitted) {
    return {
      ok: false,
      code: 'ALREADY_CONSUMED',
      message: 'Reservation already committed',
    };
  }
  if (input.grantState == null) {
    return { ok: false, code: 'GRANT_UNKNOWN', message: 'Unknown grant' };
  }
  if (input.grantState === 'revoked') {
    return {
      ok: false,
      code: 'GRANT_REVOKED',
      message: 'Revocation won before commit',
    };
  }
  if (input.grantState === 'consumed') {
    return { ok: false, code: 'ALREADY_CONSUMED', message: 'Grant already consumed' };
  }
  if (input.grantState !== 'active') {
    return {
      ok: false,
      code: 'GRANT_NOT_ACTIVE',
      message: `Grant state ${input.grantState}`,
    };
  }
  if (input.grantAuthorizationRevision !== input.reservationAuthorizationRevision) {
    return {
      ok: false,
      code: 'STALE_AUTHORIZATION',
      message: 'Revision changed before commit',
    };
  }
  return { ok: true, code: 'OK', message: 'Commit allowed' };
}

/** Linearization against revoke: consumed wins as already_committed (not silent cancel). */
export function decideRevoke(input: RevokeDecisionInput): {
  ok: boolean;
  code: RevokeDecisionCode;
  message: string;
  staffAlertRecommended: boolean;
} {
  if (input.grantState == null) {
    return {
      ok: false,
      code: 'GRANT_UNKNOWN',
      message: 'Unknown grant',
      staffAlertRecommended: false,
    };
  }
  if (input.grantState === 'consumed') {
    return {
      ok: false,
      code: 'ALREADY_COMMITTED',
      message:
        'Cannot revoke after release commit; alert staff if physical handoff is still pending',
      staffAlertRecommended: true,
    };
  }
  if (input.grantState === 'revoked' || input.grantState === 'expired') {
    return {
      ok: false,
      code: 'NOT_ACTIVE',
      message: `Grant already ${input.grantState}`,
      staffAlertRecommended: false,
    };
  }
  return {
    ok: true,
    code: 'CONFIRMED',
    message: 'Revocation confirmed',
    staffAlertRecommended: false,
  };
}
