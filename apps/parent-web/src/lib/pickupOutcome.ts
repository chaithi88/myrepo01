/**
 * P2-095(3) — consistent Parent outcome after an Enhanced pickup.
 *
 * GET /v1/parent/today exposes only `dismissalState` + `broadStatus` per child; it never
 * carries the release party (D7: the reserve/commit `partyType` is staff-side only). So Parent
 * must not attribute a pickup to a delegate/pass unless a delegation for that student/date is
 * actually `consumed` (the commit consumes a delegation only for partyType=delegate). For a
 * guardian pickup (partyType guardian, no delegation) Today shows "Completed" + "Handed over"
 * and the delegation list shows no "Completed (used)" outcome.
 */
import type { DelegationDto, TodayChildCard } from '../api/types';

export type PickupParty = 'delegate' | 'not-delegate' | 'unknown';

/** Broad status implied by a dismissal state (mirrors cloud-api mapDismissalToBroad). */
export function broadFromDismissal(
  state: string | null | undefined,
): 'expected' | 'in_progress' | 'completed' | 'held' | 'other_method' | null {
  switch (state) {
    case null:
    case undefined:
    case '':
      return null;
    case 'expected':
      return 'expected';
    case 'staging_requested':
    case 'staging_acknowledged':
    case 'ready_for_pickup':
    case 'release_authorized':
      return 'in_progress';
    case 'handed_over':
      return 'completed';
    case 'held':
      return 'held';
    default:
      return 'other_method';
  }
}

/**
 * Who picked up, as far as Parent can know. `delegate` only when a same-day delegation for
 * the student is consumed. Handed over with no consumed delegation → `not-delegate`
 * (guardian path). Anything not yet handed over → `unknown`.
 */
export function pickupParty(
  child: Pick<TodayChildCard, 'studentId' | 'dismissalState'>,
  delegations: Array<Pick<DelegationDto, 'studentId' | 'schoolDate' | 'state'>>,
  schoolDate: string,
): PickupParty {
  const consumed = delegations.some(
    (d) => d.studentId === child.studentId && d.schoolDate === schoolDate && d.state === 'consumed',
  );
  if (consumed) return 'delegate';
  if (child.dismissalState === 'handed_over') return 'not-delegate';
  return 'unknown';
}

/**
 * Extra note for a delegation row so the list agrees with Today: an `active` same-day grant
 * whose child is already handed over was not used (a delegate commit would have consumed it).
 */
export function delegationOutcomeNote(
  d: Pick<DelegationDto, 'studentId' | 'schoolDate' | 'state'>,
  children: Array<Pick<TodayChildCard, 'studentId' | 'dismissalState'>>,
  schoolDate: string,
): string | null {
  if (d.state !== 'active' || d.schoolDate !== schoolDate) return null;
  const child = children.find((c) => c.studentId === d.studentId);
  if (child?.dismissalState === 'handed_over') {
    return 'Not used — child already handed over without this pass';
  }
  return null;
}
