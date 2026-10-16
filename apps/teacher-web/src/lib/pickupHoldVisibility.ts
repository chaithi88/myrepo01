/**
 * TASK-P2-067 — pickup workspace Hold status visibility (read-only).
 *
 * Roles: pickup_staff | rcc_operator within their school (same set as
 * DISMISSAL_HOLD_RETAIN_ROLES / GET /v1/me). classroom_staff alone sees nothing new.
 *
 * Visibility only: no create / clear / override hold controls. Authorize-release
 * / handoff stays blocked while state === 'held' (domain: held has no
 * authorize_release transition).
 *
 * DTO fields used (DismissalRow / toDto after P2-050b): state, disposition?,
 * reason?, responsibleStaffId?. No heldAt / timing on the server DTO — show
 * unavailable and report as a gap. Never render custody-narrative keys (E1).
 */
import { isHeldDismissal } from './eligibility';
import { DISMISSAL_HOLD_RETAIN_ROLES } from './holdRetainRoles';
import { HOLD_REASON_UNAVAILABLE } from './holdDisplay';
import type { DismissalDto } from './types';

export const HOLD_STAFF_UNAVAILABLE =
  'Responsible staff unavailable (not in server list)';
export const HOLD_TIMING_UNAVAILABLE =
  'Hold timing unavailable (not in server list)';

/** Client must never surface these as hold "detail" (E1 custody narrative). */
export const FORBIDDEN_HOLD_NARRATIVE_KEYS = [
  'custodyNarrative',
  'custodyText',
  'custodyDetail',
  'narrative',
  'restrictionDetail',
] as const;

export type HoldDetailValue =
  | { kind: 'known'; text: string }
  | { kind: 'unavailable'; text: string };

export type PickupHoldStatusView =
  | { kind: 'none' }
  | {
      kind: 'held';
      /** Chip / status — held is never collected. */
      statusLabel: string;
      reason: HoldDetailValue;
      responsibleStaffId: HoldDetailValue;
      /** Server DTO has no heldAt / timing today. */
      timing: HoldDetailValue;
    };

function detail(raw: unknown, unavailable: string): HoldDetailValue {
  if (typeof raw === 'string' && raw.trim()) return { kind: 'known', text: raw.trim() };
  return { kind: 'unavailable', text: unavailable };
}

/** Pickup Hold status panel: pickup_staff | rcc_operator only. */
export function canViewPickupHoldStatus(roles: readonly string[]): boolean {
  return roles.some((r) => DISMISSAL_HOLD_RETAIN_ROLES.includes(r));
}

/**
 * Operational Hold status from the live-board dismissal row.
 * Status from `state`. Reason / staff only when the server row carries them.
 * Timing is always unavailable until the DTO adds a timestamp field.
 */
export function pickupHoldStatusView(d: DismissalDto): PickupHoldStatusView {
  if (!isHeldDismissal(d)) return { kind: 'none' };
  return {
    kind: 'held',
    statusLabel: 'Held — not collected',
    reason: detail(d.reason, HOLD_REASON_UNAVAILABLE),
    responsibleStaffId: detail(d.responsibleStaffId, HOLD_STAFF_UNAVAILABLE),
    timing: { kind: 'unavailable', text: HOLD_TIMING_UNAVAILABLE },
  };
}

/** Held rows on the current board for the pickup Hold visibility list. */
export function heldDismissalsForPickup(
  dismissals: readonly DismissalDto[],
): DismissalDto[] {
  return dismissals.filter(isHeldDismissal);
}

/**
 * True when Hold status shown on pickup may not match the server right now.
 * Uses the existing live-board freshness / connection signals — no new mode.
 */
export function pickupHoldStatusMayBeStale(opts: {
  dataStale: boolean;
  online: boolean;
}): boolean {
  return opts.dataStale || !opts.online;
}

export const PICKUP_HOLD_STALE_MESSAGE =
  'Hold status may be out of date — live board is stale or disconnected.';

/**
 * Authorize-release / physical handoff must stay disabled while held.
 * Matches domain: held → no authorize_release / confirm_handoff transition.
 */
export function handoffBlockedByActiveHold(d: DismissalDto): boolean {
  return isHeldDismissal(d);
}

/** Pickup Hold UI never offers create / clear / override hold mutations. */
export const PICKUP_HOLD_MUTATION_CONTROL_IDS = [
  'create-hold',
  'clear-hold',
  'override-hold',
  'mark-held',
  'hold-control',
] as const;

/**
 * Labels of operational fields the pickup Hold row is allowed to render.
 * Tests assert narrative keys are not in this set.
 */
export function pickupHoldRenderedFieldKeys(
  view: PickupHoldStatusView,
): readonly string[] {
  if (view.kind !== 'held') return [];
  return ['statusLabel', 'reason', 'responsibleStaffId', 'timing'] as const;
}

/** True if a raw DTO / payload key is a forbidden custody-narrative field. */
export function isForbiddenHoldNarrativeKey(key: string): boolean {
  return (FORBIDDEN_HOLD_NARRATIVE_KEYS as readonly string[]).includes(key);
}
