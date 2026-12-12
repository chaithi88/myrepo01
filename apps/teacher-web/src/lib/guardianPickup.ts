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
  ctx: { blocked: string | null; dismissal: DismissalDto | null; busy: boolean; nowMs: number; visitId?: string },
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
      // N2: derived from server state so it survives a reload (see recoverGuardianStep).
      // P2-093e: recovery requires the server-recorded party to be a guardian.
      return (
        recoverGuardianStep(d, ctx.visitId ?? d.visitId ?? '', p.commit, guardianPanelParty(p)) === 'physical'
      );
    default:
      return false;
  }
}

function serverPastCommit(d: DismissalDto | null): boolean {
  return (d?.state === 'release_authorized' && Boolean(d.releaseCommitId)) || d?.state === 'handed_over';
}

export type RecoveredGuardianStep = 'physical' | 'done' | null;

/**
 * P2-093e (QA P2-091 O-5): which party the SERVER has recorded for this visit + student.
 * Source: GET /v1/visits/{visitId}/students/{studentId}/guardians `partyRecorded`
 * ('delegate' when the visit_party row carries a delegation_id, else 'guardian'), plus the
 * partyType the server returned on a reserve/commit made from this panel. A delegate on either
 * wins (fail closed). 'unknown' = not loaded yet or the GET failed.
 */
export type GuardianPanelParty = 'guardian' | 'delegate' | 'none' | 'unknown';
export function guardianPanelParty(p: GuardianPickupProgress): GuardianPanelParty {
  if (p.partyRecorded === 'delegate' || p.reservation?.partyType === 'delegate' || p.commit?.partyType === 'delegate') {
    return 'delegate';
  }
  return p.partyRecorded;
}

/**
 * N2 (P2-097 Part 2): recover the physical-handoff step from SERVER state after a reload.
 * - release_authorized + releaseCommitId on THIS visit → physical is next. The server only
 *   sets that releaseCommitId on authorize after matching a committed reservation for this
 *   student + visit (dismissalService authorize), so no local commit is needed.
 * - handed_over on this visit → done.
 * - If a local commit IS held and its releaseCommitId differs from the server's → null
 *   (do not hand over; the release belongs to a different commit).
 * - P2-093e: only when the server-recorded party is a GUARDIAN. A delegate (QR) handoff also
 *   reaches release_authorized / handed_over, so dismissal state alone never proves the
 *   guardian path. 'delegate' / 'none' / 'unknown' → null (fail closed).
 * Local state alone never yields a step.
 */
export function recoverGuardianStep(
  d: DismissalDto | null,
  visitId: string,
  localCommit: GuardianCommit | null,
  party: GuardianPanelParty,
): RecoveredGuardianStep {
  if (party !== 'guardian') return null;
  if (localCommit && localCommit.partyType !== 'guardian') return null;
  if (!d || !visitId || d.visitId !== visitId) return null;
  if (d.state === 'handed_over') return 'done';
  if (d.state !== 'release_authorized' || !d.releaseCommitId) return null;
  if (localCommit && localCommit.releaseCommitId !== d.releaseCommitId) return null;
  return 'physical';
}

export const GUARDIAN_PICKUP_RECOVERED_NOTICE =
  'Recovered from server: release is authorized, physical handoff is next. The student is NOT handed over yet.';

export function guardianStepDone(
  step: GuardianPickupStepId,
  p: GuardianPickupProgress,
  d: DismissalDto | null,
): boolean {
  // P2-093e: a step is shown done only on the GUARDIAN path. Dismissal state is party-agnostic
  // (a delegate handoff reaches the same states), so server-derived completion needs the
  // server-recorded party to be a guardian; a local reserve/commit counts only when the server
  // returned partyType guardian for it.
  const guardian = guardianPanelParty(p) === 'guardian';
  switch (step) {
    case 'arrival':
      return guardian;
    // Server-derived too: Enhanced authorize requires a committed consumption, so a
    // release_authorized / handed_over row with a guardian party proves reserve + commit (N2).
    case 'reserve':
      return guardian && (p.reservation?.partyType === 'guardian' || serverPastCommit(d));
    case 'commit':
      return guardian && (p.commit?.partyType === 'guardian' || serverPastCommit(d));
    case 'authorize':
      return guardian && (d?.state === 'release_authorized' || d?.state === 'handed_over');
    case 'physical':
      return guardian && d?.state === 'handed_over';
    default:
      return false;
  }
}

export const GUARDIAN_PICKUP_DELEGATE_NOTE =
  'Pickup handled via delegation; guardian steps not used.';

export interface GuardianPanelStepView {
  step: GuardianPickupStepId;
  done: boolean;
  enabled: boolean;
}
export type GuardianPanelView =
  | { kind: 'delegate'; note: string }
  | { kind: 'steps'; party: GuardianPanelParty; steps: GuardianPanelStepView[]; recovered: boolean };

/**
 * P2-093e: display model for GuardianPickupPanel (pure; makes no requests).
 * - Server-recorded party is a delegate → neutral note, no steps, no checkmarks, no buttons.
 * - Otherwise the five steps; done/enabled exactly as guardianStepDone / guardianStepEnabled.
 */
export function guardianPanelView(
  p: GuardianPickupProgress,
  ctx: { blocked: string | null; dismissal: DismissalDto | null; busy: boolean; nowMs: number; visitId: string },
): GuardianPanelView {
  const party = guardianPanelParty(p);
  if (party === 'delegate') return { kind: 'delegate', note: GUARDIAN_PICKUP_DELEGATE_NOTE };
  return {
    kind: 'steps',
    party,
    steps: GUARDIAN_PICKUP_STEPS.map((step) => ({
      step,
      done: guardianStepDone(step, p, ctx.dismissal),
      enabled: guardianStepEnabled(step, p, ctx),
    })),
    recovered: !p.commit && recoverGuardianStep(ctx.dismissal, ctx.visitId, null, party) === 'physical',
  };
}

export const NOTHING_RECORDED = 'Nothing was recorded.';
export const GUARDIAN_PICKUP_NOT_FOUND = 'Not found or unavailable for this school.';
/**
 * N1 (P2-097 Part 2): CROSS_SCHOOL_DENIED is the X-School-Id membership check — the signed-in
 * user is not a member of the selected school. Another school's records are an opaque 404
 * (GUARDIAN_PICKUP_NOT_FOUND), never this code.
 */
export const GUARDIAN_PICKUP_NOT_MEMBER =
  'Not a member of this school — you are not a member of the selected school (X-School-Id). Switch to a school you belong to.';

/**
 * Plain refusal copy. 4xx refusals write nothing (contract); the copy says so.
 * Network errors are an unknown outcome — never claimed as nothing recorded.
 * Server message text is not echoed (no restriction detail can leak).
 */
/**
 * P2-131a6 / NF-33 (INV-TERMINAL-VISIT-NO-AUTH): a visit that is cancelled, exited or
 * pickup_resolved can never authorize anything. The server answers 409 INVALID_TRANSITION
 * (QR validate included — it used to be 200 WRONG_SCOPE) and writes nothing. Fixed copy only;
 * the server message ("Visit is cancelled") is never appended. No success state, no
 * "verified" wording, and no suggestion that anything was authorized.
 */
export const VISIT_NOT_ACTIVE_COPY =
  'Not verified — this visit is no longer active (cancelled, exited or already resolved), or the record is not in a state that allows this step. Refresh the board.';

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
    CROSS_SCHOOL_DENIED: GUARDIAN_PICKUP_NOT_MEMBER,
    MODE_NOT_ENHANCED: 'Mode not Enhanced — guardian reserve/commit is Enhanced Security only.',
    STALE_EPOCH: 'Stale edge epoch — refresh and retry.',
    VISIT_SESSION_MISMATCH: 'Visit is not in this session.',
    VISIT_DISASSOCIATED: 'Visit disassociated — this visit cannot be released.',
    NOT_ASSOCIATED: 'Student is not associated with this visit.',
    VERSION_CONFLICT: 'Version conflict — refresh and retry.',
    STALE_VERSION: 'Version conflict — refresh and retry.',
    INVALID_TRANSITION: VISIT_NOT_ACTIVE_COPY,
    // P2-131a: absent / bus / walker today blocks every pickup step.
    STUDENT_UNAVAILABLE:
      'Student unavailable — recorded absent, bus or walker today, so no car pickup can be recorded.',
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
