/**
 * TASK-P2-093 — Enhanced guardian pickup with no delegation (pickup_staff only).
 *
 * Distinct, explicit steps (never auto-chained):
 *   1. arrival   — POST /v1/visits/{visitId}/guardian-arrival (GuardianArrivalPanel, P2-078b)
 *   2. reserve   — POST /v1/visits/{visitId}/students/{studentId}/reserve-release (reserveVisitRelease)
 *   3. commit    — POST /v1/release-reservations/{reservationId}/commit-consumption (commitReservation)
 *   4. authorize — POST /v1/dismissals/{dismissalId}/handoff (authorizeHandoff; electronic release)
 *   5. physical  — POST /v1/dismissals/{dismissalId}/confirm-physical-handoff
 *
 * D7: only `partyType` is kept/shown from reserve/commit responses — never a
 * guardian user id or any other party detail. Holds block every step. A stale
 * or disconnected board blocks every step. No role expansion: pickup_staff only
 * (server RELEASE_COMMIT_ROLES / HANDOFF_ROLES = pickup_staff).
 */
import { handoffBlockedByActiveHold } from './pickupHoldVisibility';
import type { DismissalDto, OperatingMode } from './types';

export const GUARDIAN_PICKUP_ROLE = 'pickup_staff' as const;

export type GuardianPickupStepId = 'arrival' | 'reserve' | 'commit' | 'authorize' | 'physical';
export const GUARDIAN_PICKUP_STEPS: readonly GuardianPickupStepId[] = [
  'arrival',
  'reserve',
  'commit',
  'authorize',
  'physical',
];

export type PartyType = 'guardian' | 'delegate';
export type PartyRecorded = 'none' | PartyType | 'unknown';

/** Exact subset kept from ReserveVisitReleaseResponse (D7). */
export interface GuardianReservation {
  reservationId: string;
  partyType: PartyType;
  expiresAt: string;
}
/** Exact subset kept from CommitReservationResponse (D7). */
export interface GuardianCommit {
  reservationId: string;
  releaseCommitId: string;
  partyType: PartyType;
}

export interface GuardianPickupProgress {
  partyRecorded: PartyRecorded;
  reservation: GuardianReservation | null;
  commit: GuardianCommit | null;
}

export const EMPTY_GUARDIAN_PICKUP: GuardianPickupProgress = {
  partyRecorded: 'unknown',
  reservation: null,
  commit: null,
};

/** pickup_staff only — enhanced_verifier / rcc_operator / classroom_staff alone do not qualify. */
export function canUseGuardianPickup(roles: readonly string[]): boolean {
  return roles.includes(GUARDIAN_PICKUP_ROLE);
}

export function guardianPickupVisible(opts: {
  roles: readonly string[];
  mode: OperatingMode | null | undefined;
}): boolean {
  return opts.mode === 'ENHANCED_SECURITY' && canUseGuardianPickup(opts.roles);
}

function isPartyType(v: unknown): v is PartyType {
  return v === 'guardian' || v === 'delegate';
}

/** Strict pick — drops every other response field (no guardian id / party detail). */
export function pickReservation(res: unknown): GuardianReservation {
  const r = (res ?? {}) as Record<string, unknown>;
  if (typeof r.reservationId !== 'string' || !isPartyType(r.partyType)) {
    throw new Error('Reserve response missing reservationId/partyType');
  }
  return {
    reservationId: r.reservationId,
    partyType: r.partyType,
    expiresAt: typeof r.expiresAt === 'string' ? r.expiresAt : '',
  };
}

export function pickCommit(res: unknown): GuardianCommit {
  const r = (res ?? {}) as Record<string, unknown>;
  if (
    typeof r.reservationId !== 'string' ||
    typeof r.releaseCommitId !== 'string' ||
    !isPartyType(r.partyType)
  ) {
    throw new Error('Commit response missing reservationId/releaseCommitId/partyType');
  }
  return { reservationId: r.reservationId, releaseCommitId: r.releaseCommitId, partyType: r.partyType };
}

/** Rendered party fields — partyType only. */
export function partyDisplayFields(p: { partyType: PartyType } | null): Record<string, string> {
  return p ? { partyType: p.partyType } : {};
}

export function reservationExpired(r: GuardianReservation | null, nowMs: number): boolean {
  if (!r || !r.expiresAt) return false;
  const t = Date.parse(r.expiresAt);
  return Number.isFinite(t) && t <= nowMs;
}

export const GUARDIAN_PICKUP_HELD =
  'Held — guardian pickup is blocked while a hold is active. Nothing can be recorded until the hold is resolved.';
export const GUARDIAN_PICKUP_STALE =
  'Live board is stale or disconnected — guardian pickup steps are paused until it is fresh.';
export const GUARDIAN_PICKUP_ROLE_REQUIRED = 'Guardian pickup requires pickup_staff.';
export const GUARDIAN_PICKUP_NO_DISMISSAL =
  'No dismissal for this student on this visit — stage/ready the student first.';

/** Board-level block shared by every step (role, hold, stale/offline, dismissal). */
export function guardianPickupBlock(opts: {
  roles: readonly string[];
  online: boolean;
  dataStale: boolean;
  dismissal: DismissalDto | null;
}): string | null {
  if (!canUseGuardianPickup(opts.roles)) return GUARDIAN_PICKUP_ROLE_REQUIRED;
  if (opts.dismissal && handoffBlockedByActiveHold(opts.dismissal)) return GUARDIAN_PICKUP_HELD;
  if (!opts.online || opts.dataStale) return GUARDIAN_PICKUP_STALE;
  if (!opts.dismissal) return GUARDIAN_PICKUP_NO_DISMISSAL;
  return null;
}

/**
 * Whether a single step's button is enabled. Each step depends only on the
 * server-confirmed result of the previous one; nothing is chained.
 * `arrival` is performed in GuardianArrivalPanel; here it is status only.
 */
export function guardianStepEnabled(
  step: GuardianPickupStepId,
  p: GuardianPickupProgress,
  ctx: { blocked: string | null; dismissal: DismissalDto | null; busy: boolean; nowMs: number },
): boolean {
  if (ctx.blocked || ctx.busy || !ctx.dismissal) return false;
  const d = ctx.dismissal;
  switch (step) {
    case 'arrival':
      return false;
    case 'reserve':
      return (
        p.partyRecorded === 'guardian' &&
        !p.commit &&
        (!p.reservation || reservationExpired(p.reservation, ctx.nowMs)) &&
        d.state === 'ready_for_pickup'
      );
    case 'commit':
      return Boolean(p.reservation) && !p.commit && !reservationExpired(p.reservation, ctx.nowMs);
    case 'authorize':
      return Boolean(p.commit) && d.state === 'ready_for_pickup';
    case 'physical':
      return (
        d.state === 'release_authorized' &&
        Boolean(d.releaseCommitId) &&
        Boolean(p.commit) &&
        p.commit!.releaseCommitId === d.releaseCommitId
      );
    default:
      return false;
  }
}

export function guardianStepDone(
  step: GuardianPickupStepId,
  p: GuardianPickupProgress,
  d: DismissalDto | null,
): boolean {
  switch (step) {
    case 'arrival':
      return p.partyRecorded === 'guardian';
    case 'reserve':
      return Boolean(p.reservation);
    case 'commit':
      return Boolean(p.commit);
    case 'authorize':
      return d?.state === 'release_authorized' || d?.state === 'handed_over';
    case 'physical':
      return d?.state === 'handed_over';
    default:
      return false;
  }
}

export const NOTHING_RECORDED = 'Nothing was recorded.';
export const GUARDIAN_PICKUP_NOT_FOUND = 'Not found or unavailable for this school.';

/**
 * Plain refusal copy. 4xx refusals write nothing (contract); the copy says so.
 * Network errors are an unknown outcome — never claimed as nothing recorded.
 * Server message text is not echoed (no restriction detail can leak).
 */
export function formatGuardianPickupRefusal(status: number, code: string): string {
  if (status === 0 || code === 'NETWORK_ERROR') {
    return 'Unknown outcome — network error. Retrying this step reuses the same Idempotency-Key, so it cannot record twice.';
  }
  if (status >= 500) return `Server error (${code}) — outcome unknown; refresh before retrying.`;
  // Any 404 (incl. another school's visit / reservation / dismissal): never echo server detail.
  if (status === 404) return `${GUARDIAN_PICKUP_NOT_FOUND} ${NOTHING_RECORDED}`;
  const copy: Record<string, string> = {
    VISIT_MISMATCH:
      'Visit mismatch — no eligible guardian is recorded on this visit for this student, or the recorded party changed.',
    ALREADY_CONSUMED: 'Already consumed — a release is already committed for this student on this visit.',
    PICKUP_RESTRICTED: 'Pickup restricted — see the school office.',
    AUTHORIZATION_INVALID:
      'Authorization invalid — there is no current committed guardian release for this student and visit.',
    RESERVATION_EXPIRED: 'Reservation expired — reserve again.',
    DELEGATION_MISMATCH:
      'Delegation mismatch — this reservation does not belong to a delegation (a guardian reservation is committed only on the guardian commit step).',
    DRIVER_VERIFICATION_REQUIRED:
      'Driver verification required — an enhanced_verifier must record a verification on this visit first.',
    RELEASE_HOLD: 'Held — an active hold blocks release.',
    ROLE_DENIED: 'Role denied — guardian pickup requires pickup_staff.',
    CROSS_SCHOOL_DENIED: 'Cross-school denied — this visit belongs to another school.',
    MODE_NOT_ENHANCED: 'Mode not Enhanced — guardian reserve/commit is Enhanced Security only.',
    STALE_EPOCH: 'Stale edge epoch — refresh and retry.',
    VISIT_SESSION_MISMATCH: 'Visit is not in this session.',
    VISIT_DISASSOCIATED: 'Visit disassociated — this visit cannot be released.',
    NOT_ASSOCIATED: 'Student is not associated with this visit.',
    VERSION_CONFLICT: 'Version conflict — refresh and retry.',
    STALE_VERSION: 'Version conflict — refresh and retry.',
    INVALID_TRANSITION: 'Not allowed from the current state — refresh.',
    RELEASE_COMMIT_MISMATCH: 'Release commit does not match the authorized release — refresh.',
    IDEMPOTENCY_KEY_REUSE: 'Request key reused with a different body — refresh and retry.',
  };
  return `${copy[code] ?? `Refused (${code}).`} ${NOTHING_RECORDED}`;
}

/** Refusals P2-093 must show explicitly (task + Architect contract review). */
export const GUARDIAN_PICKUP_REQUIRED_REFUSALS = [
  { status: 409, code: 'VISIT_MISMATCH' },
  { status: 409, code: 'ALREADY_CONSUMED' },
  { status: 409, code: 'PICKUP_RESTRICTED' },
  { status: 403, code: 'AUTHORIZATION_INVALID' },
  { status: 409, code: 'DELEGATION_MISMATCH' },
  { status: 409, code: 'NOT_ASSOCIATED' },
  { status: 404, code: 'NOT_FOUND' },
] as const;

export const GUARDIAN_PICKUP_REPLAY_NOTE = '(idempotent replay — same result; nothing recorded twice)';

/**
 * Apply a reserve response. `replay: true` is the same success: if it matches the
 * reservation already held, progress is returned unchanged (no double-advance).
 */
export function applyReserveResult(
  p: GuardianPickupProgress,
  res: unknown,
): { progress: GuardianPickupProgress; replay: boolean } {
  const replay = Boolean((res as { replay?: unknown } | null)?.replay === true);
  const r = pickReservation(res);
  if (p.reservation && p.reservation.reservationId === r.reservationId) return { progress: p, replay };
  return { progress: { ...p, reservation: r, commit: null }, replay };
}

/** Apply a commit response; a replay of the commit already held leaves progress unchanged. */
export function applyCommitResult(
  p: GuardianPickupProgress,
  res: unknown,
): { progress: GuardianPickupProgress; replay: boolean } {
  const replay = Boolean((res as { replay?: unknown } | null)?.replay === true);
  const c = pickCommit(res);
  if (p.commit && p.commit.releaseCommitId === c.releaseCommitId) return { progress: p, replay };
  return { progress: { ...p, commit: c }, replay };
}
