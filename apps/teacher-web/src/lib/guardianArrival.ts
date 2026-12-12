/**
 * TASK-P2-078 / P2-078b — Teacher checkpoint guardian arrival (Option A).
 *
 * Roles: pickup_staff | enhanced_verifier. Enhanced mode only.
 * Guardians come from GET /v1/visits/{visitId}/students/{studentId}/guardians
 * (listVisitStudentGuardians). No synthetic catalog. Confirm only when
 * confirmable:true. Restricted → displayHint "See office" (no detail).
 * Drive UI from partyRecorded + arrivalConfirmed. Arrival grants no authority.
 */
import { NOTHING_RECORDED, VISIT_NOT_ACTIVE_COPY } from './guardianPickup';
import type {
  EligibleGuardian,
  GuardianArrivalResponse,
  OperatingMode,
  VisitStudentGuardiansResponse,
} from './types';

/** Same role set as OpenAPI QR_VALIDATE_ROLES / confirmGuardianArrival. */
export const GUARDIAN_ARRIVAL_ROLES: readonly string[] = [
  'pickup_staff',
  'enhanced_verifier',
];

export const GUARDIAN_ARRIVAL_CONFIRMED_COPY =
  'Guardian arrival confirmed — verification still required before handoff.';

export const GUARDIAN_ARRIVAL_SEE_OFFICE = 'See office';

/** P2-093: plain arrival refusal copy for 409 PICKUP_RESTRICTED (no restriction detail). */
export const GUARDIAN_ARRIVAL_RESTRICTED_REFUSAL =
  'See office — pickup restricted for this guardian. Nothing was recorded.';

export const GUARDIAN_LIST_UNAVAILABLE =
  'Guardian list unavailable — server could not load linked guardians for this visit/student.';

export function canConfirmGuardianArrival(roles: readonly string[]): boolean {
  return roles.some((r) => GUARDIAN_ARRIVAL_ROLES.includes(r));
}

/** Enhanced sessions only — Standard does not get this action (P2-076). */
export function guardianArrivalActionVisible(opts: {
  roles: readonly string[];
  mode: OperatingMode | null | undefined;
}): boolean {
  if (opts.mode !== 'ENHANCED_SECURITY') return false;
  return canConfirmGuardianArrival(opts.roles);
}

/** Restricted row → See office (prefer server displayHint; never invent detail). */
export function guardianShowsSeeOffice(g: EligibleGuardian): boolean {
  return g.restricted === true;
}

export function guardianSeeOfficeLabel(g: EligibleGuardian): string {
  if (!g.restricted) return GUARDIAN_ARRIVAL_SEE_OFFICE;
  const hint = typeof g.displayHint === 'string' ? g.displayHint.trim() : '';
  return hint || GUARDIAN_ARRIVAL_SEE_OFFICE;
}

/** Only confirmable rows may offer the POST (advisory; still handle POST errors). */
export function guardianMayConfirm(g: EligibleGuardian): boolean {
  return g.confirmable === true && g.restricted !== true;
}

/** Show post-confirm copy from server arrivalConfirmed (or local success). */
export function guardianArrivalConfirmed(g: EligibleGuardian, locallyConfirmedId?: string | null): boolean {
  if (g.arrivalConfirmed) return true;
  return Boolean(locallyConfirmedId && locallyConfirmedId === g.guardianUserId);
}

export type GuardianListLoadState =
  | { kind: 'idle' }
  | { kind: 'loading' }
  | { kind: 'ready'; data: VisitStudentGuardiansResponse }
  | { kind: 'unavailable'; reason: string };

/**
 * Map listVisitStudentGuardians failures to an honest unavailable state.
 * 404 / 5xx / network → unavailable. Never invent a synthetic guardian list.
 */
export function guardianListLoadFromError(opts: {
  status: number;
  code?: string;
  message?: string;
}): GuardianListLoadState {
  const status = opts.status;
  if (status === 404 || status >= 500 || status === 0) {
    return { kind: 'unavailable', reason: GUARDIAN_LIST_UNAVAILABLE };
  }
  const code = opts.code ?? 'HTTP_ERROR';
  const msg = (opts.message ?? '').replace(
    /\b(restrictionDetail|custodyNarrative|custodyText)\b[:\s]*\S*/gi,
    '',
  ).trim();
  return {
    kind: 'unavailable',
    reason: `${GUARDIAN_LIST_UNAVAILABLE} (${code}${msg ? `: ${msg}` : ''})`,
  };
}

/**
 * Contract guarantees on a successful response. Arrival must not enable handoff
 * or clear holds — if any flag is true the client treats the payload as invalid.
 */
export function arrivalGrantsNoAuthority(res: GuardianArrivalResponse): boolean {
  return (
    res.grantsPickupAuthority === false &&
    res.confirmsHandoff === false &&
    res.clearsHolds === false &&
    res.authorizesExit === false &&
    res.marksCollected === false
  );
}

/** Arrival confirmation never enables physical handoff on its own. */
export function arrivalEnablesHandoff(_res: GuardianArrivalResponse | null): boolean {
  return false;
}

/** Arrival confirmation never clears or hides active holds. */
export function arrivalClearsHolds(_res: GuardianArrivalResponse | null): boolean {
  return false;
}

/** Map POST errors to staff-safe copy (no restrictionDetail / custody text). */
export function formatGuardianArrivalError(code: string, message: string): string {
  if (code === 'PICKUP_RESTRICTED') return GUARDIAN_ARRIVAL_RESTRICTED_REFUSAL;
  if (code === 'VISIT_PARTY_CONFLICT') {
    return 'A different party is already recorded for this student on the visit. Nothing was recorded.';
  }
  if (code === 'INVALID_TRANSITION') return `${VISIT_NOT_ACTIVE_COPY} ${NOTHING_RECORDED}`;
  if (code === 'ROLE_DENIED') {
    return 'Guardian arrival requires pickup_staff or enhanced_verifier.';
  }
  if (code === 'NETWORK_ERROR' || code === 'HTTP_ERROR') {
    return message || 'Guardian arrival request failed';
  }
  const safe = message
    .replace(/\b(restrictionDetail|custodyNarrative|custodyText)\b[:\s]*\S*/gi, '')
    .trim();
  return `${code}: ${safe || 'Guardian arrival failed'}`;
}
