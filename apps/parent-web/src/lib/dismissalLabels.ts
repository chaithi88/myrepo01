/**
 * ParentView labels for shared Oakridge Jordan Enhanced dismissal states.
 * Domain chain: ready_for_pickup → release_authorized (authorized) → handed_over (physical handoff).
 * broadStatus from API stays expected | in_progress | completed | held for RCC parity.
 */

export function parentViewDismissalLabel(state: string | null | undefined): string | null {
  if (!state) return null;
  switch (state) {
    case 'ready_for_pickup':
      return 'Ready for pickup';
    case 'release_authorized':
      return 'Release authorized';
    case 'handed_over':
      return 'Handed over';
    case 'held':
      return 'Held';
    case 'expected':
      return 'Expected';
    case 'staging_requested':
    case 'staging_acknowledged':
      return 'Staging';
    case 'absent':
      return 'Absent';
    case 'dismissed_other_method':
      return 'Other method';
    default:
      return null;
  }
}

export function suggestsEnhancedMode(dismissalState: string | null | undefined): boolean {
  return (
    dismissalState === 'ready_for_pickup' ||
    dismissalState === 'release_authorized' ||
    dismissalState === 'handed_over' ||
    dismissalState === 'staging_requested' ||
    dismissalState === 'staging_acknowledged'
  );
}
