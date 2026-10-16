/**
 * TASK-P2-078 — Teacher checkpoint guardian arrival (Option A / P2-076 ADR-012).
 *
 * Roles: pickup_staff | enhanced_verifier (QR_VALIDATE_ROLES). Standard mode
 * does not surface this action. Arrival grants no pickup authority, handoff,
 * hold clear, exit, or collection — response const-false flags must stay false.
 *
 * Linked guardians for the demo come from a synthetic catalog mirroring seed
 * relationships (name only). No staff list-guardians API yet; report as gap.
 * Restricted relationships show "See office" with no detail (E1).
 */
import { SYNTHETIC_IDS } from './actors';
import type { GuardianArrivalResponse, OperatingMode } from './types';

/** Same role set as OpenAPI QR_VALIDATE_ROLES / confirmGuardianArrival. */
export const GUARDIAN_ARRIVAL_ROLES: readonly string[] = [
  'pickup_staff',
  'enhanced_verifier',
];

export const GUARDIAN_ARRIVAL_CONFIRMED_COPY =
  'Guardian arrival confirmed — verification still required before handoff.';

export const GUARDIAN_ARRIVAL_SEE_OFFICE = 'See office';

export type LinkedGuardianOption = {
  guardianUserId: string;
  /** Display name only — no permission / restriction narrative. */
  displayName: string;
  studentId: string;
  active: boolean;
  /**
   * When true the checkpoint shows See office and offers no confirm control.
   * Mirrors seed restriction_ref / missing pickup permission (Casey→Jordan).
   */
  pickupRestricted: boolean;
};

/**
 * Synthetic active guardian↔student links (seed mirror). Name only.
 * Inactive / other-school / non-linked guardians are omitted.
 */
export const SYNTHETIC_LINKED_GUARDIANS: readonly LinkedGuardianOption[] = [
  {
    guardianUserId: SYNTHETIC_IDS.userOakGuardianAvery,
    displayName: 'Avery Quinn',
    studentId: SYNTHETIC_IDS.studentJordan,
    active: true,
    pickupRestricted: false,
  },
  {
    guardianUserId: SYNTHETIC_IDS.userOakGuardianCasey,
    displayName: 'Casey Quinn',
    studentId: SYNTHETIC_IDS.studentJordan,
    active: true,
    pickupRestricted: true,
  },
  {
    guardianUserId: SYNTHETIC_IDS.userOakGuardianAvery,
    displayName: 'Avery Quinn',
    studentId: SYNTHETIC_IDS.studentRiley,
    active: true,
    pickupRestricted: false,
  },
];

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

/** Active linked guardians for a student — name-only options for the checkpoint. */
export function linkedActiveGuardiansForStudent(
  studentId: string,
  catalog: readonly LinkedGuardianOption[] = SYNTHETIC_LINKED_GUARDIANS,
): LinkedGuardianOption[] {
  return catalog.filter((g) => g.studentId === studentId && g.active);
}

/** True when the UI must show See office and must not offer confirm. */
export function guardianShowsSeeOffice(g: LinkedGuardianOption): boolean {
  return g.pickupRestricted;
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

/** Map server errors to staff-safe copy (no restrictionDetail / custody text). */
export function formatGuardianArrivalError(code: string, message: string): string {
  if (code === 'PICKUP_RESTRICTED') return GUARDIAN_ARRIVAL_SEE_OFFICE;
  if (code === 'VISIT_PARTY_CONFLICT') {
    return 'A different party is already recorded for this student on the visit.';
  }
  if (code === 'ROLE_DENIED') {
    return 'Guardian arrival requires pickup_staff or enhanced_verifier.';
  }
  if (code === 'NETWORK_ERROR' || code === 'HTTP_ERROR') {
    return message || 'Guardian arrival request failed';
  }
  // Strip accidental custody / restriction detail keys from free text.
  const safe = message.replace(/\b(restrictionDetail|custodyNarrative|custodyText)\b[:\s]*\S*/gi, '').trim();
  return `${code}: ${safe || 'Guardian arrival failed'}`;
}
