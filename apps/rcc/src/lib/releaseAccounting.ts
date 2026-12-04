/**
 * P2-124 (Chandra decision 15, 2026-11-07): release accounting vs dispositions.
 *
 * - Actual physical releases (`handed_over`) in closed sessions still count as vehicle pickup releases.
 * - `absent` and `dismissed_other_method` are explicit dispositions: they do NOT count as vehicle
 *   pickup releases and must NOT leave the student available for car pickup.
 * - Hold (`held`) and Retain (→ `dismissed_other_method`) never read as collected/released.
 * - `release_authorized` is a committed authorization, not a physical release yet.
 *
 * Pure helpers. No invented endpoints. RG-016 stays open.
 */
import type { DismissalDto } from '../api/types.js';
import { dispositionLabel } from './dispositions.js';

/** Physical vehicle-pickup release (confirm-physical-handoff completed). */
export function countsAsVehiclePickupRelease(state: string | null | undefined): boolean {
  return state === 'handed_over';
}

/** Explicit non-release dispositions (absent / dismissed another way). */
export function isNonReleaseDisposition(state: string | null | undefined): boolean {
  return state === 'absent' || state === 'dismissed_other_method';
}

/**
 * Whether the student may still be offered for car / lane pickup in the RCC.
 * Absent and dismissed-another-way must not stay available; handed_over and held likewise.
 */
export function isAvailableForCarPickup(state: string | null | undefined): boolean {
  if (!state) return false;
  if (state === 'handed_over') return false;
  if (state === 'held') return false;
  if (isNonReleaseDisposition(state)) return false;
  return true;
}

/** Hold never reads as collected or released. */
export function holdReadsAsCollected(_d?: Pick<DismissalDto, 'state' | 'disposition'> | null): false {
  return false;
}

/** Retain / dismissed_other_method never reads as collected or released. */
export function retainReadsAsCollected(_d?: Pick<DismissalDto, 'state' | 'disposition'> | null): false {
  return false;
}

export function dispositionTagLabel(
  state: string,
  /** P2-131a: otherMethod bus / walker names the disposition; retained / missing keeps the P2-124 label. */
  detail?: { otherMethod?: string | null; disposition?: string },
): string {
  switch (state) {
    case 'absent':
    case 'dismissed_other_method':
      return dispositionLabel({ state, otherMethod: detail?.otherMethod, disposition: detail?.disposition }) ?? state;
    case 'held':
      return 'Held (not collected; not released)';
    case 'handed_over':
      return 'Handed over (vehicle pickup release)';
    default:
      return state;
  }
}

/** Count only actual physical releases among a list of dismissal states. */
export function countVehiclePickupReleases(states: readonly (string | null | undefined)[]): number {
  return states.reduce((n, s) => n + (countsAsVehiclePickupRelease(s) ? 1 : 0), 0);
}
