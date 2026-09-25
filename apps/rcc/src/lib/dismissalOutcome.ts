/**
 * Parent-aligned dismissal outcome mapping for RCC Live (TASK-P2-024).
 * Mirrors server `mapDismissalToBroad` in guardianService.ts — apps stay independent
 * (duplicate switch; do not import cloud-api into the browser bundle).
 *
 * Domain statuses RCC must surface clearly (same semantics as Parent Today):
 * - ready_for_pickup — staging only; does NOT imply handoff
 * - release_authorized — authorized release (handoff path); NOT physical complete
 * - handed_over — physical handoff confirmed
 *
 * Consume (delegation reserve→commit) ≠ authorize-release ≠ confirm-physical.
 */

export type BroadPickupStatus =
  | 'expected'
  | 'in-progress'
  | 'completed'
  | 'held'
  | 'other';

/** Same switch as Parent / guardianService.mapDismissalToBroad. */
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

/** Parent ChildCard broadStatus wording. */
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

/**
 * Exact-domain outcome copy for RCC Live.
 * Prefer these strings so Live and Parent agree on authorized vs handed-over vs staging.
 */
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

export type DismissalOutcomeView = {
  state: string;
  broad: BroadPickupStatus | null;
  broadLabel: string;
  domainLabel: string;
  /** True when releaseCommitId is present (minted at authorize-release/handoff). */
  hasReleaseCommit: boolean;
  /** Badge tone for UI tokens. */
  tone: 'ok' | 'progress' | 'held' | 'done' | 'muted';
};

export function dismissalOutcomeView(input: {
  state: string;
  releaseCommitId?: string | null;
}): DismissalOutcomeView {
  const broad = mapDismissalToBroad(input.state);
  const hasReleaseCommit = Boolean(input.releaseCommitId);
  let tone: DismissalOutcomeView['tone'] = 'muted';
  if (input.state === 'handed_over') tone = 'done';
  else if (input.state === 'release_authorized') tone = 'ok';
  else if (input.state === 'held') tone = 'held';
  else if (broad === 'in-progress') tone = 'progress';
  else if (broad === 'expected') tone = 'muted';
  else if (broad === 'other') tone = 'held';

  return {
    state: input.state,
    broad,
    broadLabel: broadStatusLabel(broad),
    domainLabel: domainOutcomeLabel(input.state),
    hasReleaseCommit,
    tone,
  };
}

/** Compact single-line summary for BatchCard / VisitCard rows. */
export function formatOutcomeSummary(input: {
  state: string;
  releaseCommitId?: string | null;
}): string {
  const v = dismissalOutcomeView(input);
  const commitNote =
    input.state === 'release_authorized' && v.hasReleaseCommit
      ? ' · releaseCommitId set'
      : input.state === 'release_authorized' && !v.hasReleaseCommit
        ? ' · releaseCommitId missing'
        : '';
  return `${v.state} · ${v.domainLabel} · ${v.broadLabel}${commitNote}`;
}
