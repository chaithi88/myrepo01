/**
 * Parent-aligned dismissal outcome mapping for RCC Live (TASK-P2-024).
 * Mirrors server `mapDismissalToBroad` in guardianService.ts — apps stay independent
 * (duplicate switch; do not import cloud-api into the browser bundle).
 *
 * Domain statuses RCC must surface clearly (same semantics as Parent Today):
 * - ready_for_pickup — Ready for pickup (staging only; does NOT imply handoff)
 * - release_authorized — Release authorized (handoff path; NOT physical complete)
 * - handed_over — Handed over (physical handoff confirmed)
 *
 * Consume (delegation reserve→commit) ≠ authorize-release ≠ confirm-physical.
 */

import { dispositionLabel } from './dispositions.js';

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
      // P2-124: absent / dismissed_other_method are dispositions, not releases.
      return 'Disposition (not a release)';
    default:
      return '—';
  }
}

/**
 * Exact Parent Today dismissal chip copy for RCC Live.
 * Keep broadStatusLabel as the secondary broad status (for example, Pickup in progress
 * or Completed); these labels are the primary domain outcome chips.
 */
export function domainOutcomeLabel(
  state: string | null | undefined,
  /** P2-131a: DismissalRow.otherMethod / disposition, so bus and walker are named (never releases). */
  detail?: { otherMethod?: string | null; disposition?: string },
): string {
  if (state === 'dismissed_other_method' || state === 'absent') {
    return dispositionLabel({ state, otherMethod: detail?.otherMethod, disposition: detail?.disposition }) ?? state;
  }
  switch (state) {
    case 'expected':
      return 'Expected';
    case 'staging_requested':
      return 'Staging requested';
    case 'staging_acknowledged':
      return 'Staging acknowledged';
    case 'ready_for_pickup':
      return 'Ready for pickup';
    case 'release_authorized':
      return 'Release authorized';
    case 'handed_over':
      return 'Handed over';
    case 'held':
      return 'Held (not collected; not released)';
    case 'absent':
      return 'Absent (disposition; not a vehicle pickup release)';
    case 'dismissed_other_method':
      return 'Dismissed another way (disposition; not a vehicle pickup release; not collected)';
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
  otherMethod?: string | null;
  disposition?: string;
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
    domainLabel: domainOutcomeLabel(input.state, input),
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
