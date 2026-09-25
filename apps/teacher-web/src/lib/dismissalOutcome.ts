/**
 * Parent/RCC-aligned dismissal outcome labels for Teacher pickup (TASK-P2-023).
 * Mirrors apps/rcc dismissalOutcome + guardianService.mapDismissalToBroad — duplicated
 * so teacher-web does not import RCC or cloud-api into the Next bundle.
 *
 * Domain statuses for shared demo:
 * - ready_for_pickup — staging only; does NOT imply handoff
 * - release_authorized — Authorized release (after authorize-handoff); NOT physical complete
 * - handed_over — Physical handoff confirmed
 *
 * Consume (validate→reserve→commit) ≠ authorize-release ≠ confirm-physical.
 */

export type BroadPickupStatus =
  | 'expected'
  | 'in-progress'
  | 'completed'
  | 'held'
  | 'other';

export function mapDismissalToBroad(state: string | null | undefined): BroadPickupStatus | null {
  if (!state) return null;
  switch (state) {
    case 'expected':
      return 'expected';
    case 'staging_requested':
    case 'staging_acknowledged':
    case 'ready_for_pickup':
    case 'release_authorized':
      return 'in-progress';
    case 'handed_over':
      return 'completed';
    case 'held':
      return 'held';
    case 'absent':
    case 'dismissed_other_method':
      return 'other';
    default:
      return 'other';
  }
}

export function broadStatusLabel(broad: BroadPickupStatus | null | undefined): string {
  switch (broad) {
    case 'expected':
      return 'Expected';
    case 'in-progress':
      return 'Pickup in progress';
    case 'completed':
      return 'Completed';
    case 'held':
      return 'Held';
    case 'other':
      return 'Other method';
    default:
      return '—';
  }
}

export function domainOutcomeLabel(state: string | null | undefined): string {
  switch (state) {
    case 'expected':
      return 'Expected';
    case 'staging_requested':
      return 'Staging requested';
    case 'staging_acknowledged':
      return 'Staging acknowledged';
    case 'ready_for_pickup':
      return 'Ready for pickup (staging only — not handoff)';
    case 'release_authorized':
      return 'Authorized release';
    case 'handed_over':
      return 'Physical handoff confirmed';
    case 'held':
      return 'Held';
    case 'absent':
      return 'Absent';
    case 'dismissed_other_method':
      return 'Retained / other method (not collected)';
    default:
      return state ? String(state) : '—';
  }
}

export function formatSharedDemoOutcome(input: {
  state: string | null | undefined;
  consumeCommitId?: string | null;
  dismissalReleaseCommitId?: string | null;
}): string {
  const state = input.state ?? '—';
  const domain = domainOutcomeLabel(input.state);
  const broad = broadStatusLabel(mapDismissalToBroad(input.state));
  const consume =
    input.consumeCommitId != null && input.consumeCommitId !== ''
      ? `consumeCommitId=${input.consumeCommitId.slice(0, 8)}…`
      : 'consume pending';
  const release =
    input.dismissalReleaseCommitId != null && input.dismissalReleaseCommitId !== ''
      ? `dismissal.releaseCommitId=${input.dismissalReleaseCommitId.slice(0, 8)}…`
      : 'dismissal.releaseCommitId unset';
  return `${state} · ${domain} · ${broad} · ${consume} · ${release} (consume ≠ physical)`;
}
