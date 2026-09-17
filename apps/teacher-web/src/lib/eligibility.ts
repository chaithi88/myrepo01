import type { DismissalDto } from './types';

/** UI-only eligibility hints — server remains authoritative. */

export function dismissalCanHold(d: DismissalDto): { ok: boolean; reason?: string } {
  if (d.state === 'held') return { ok: false, reason: 'Already held' };
  if (d.state === 'handed_over' || d.state === 'dismissed_other_method' || d.state === 'absent') {
    return { ok: false, reason: `Terminal/outcome state ${d.state}` };
  }
  const holdable = new Set([
    'not_requested',
    'staging_requested',
    'staging_acknowledged',
    'ready_for_pickup',
    'release_authorized',
  ]);
  if (!holdable.has(d.state)) {
    return { ok: false, reason: `Cannot hold from ${d.state}` };
  }
  return { ok: true };
}

export function dismissalCanRetain(d: DismissalDto): { ok: boolean; reason?: string } {
  if (d.state === 'dismissed_other_method') {
    return { ok: false, reason: 'Already retained (dismissed_other_method)' };
  }
  if (d.state === 'handed_over') {
    return { ok: false, reason: 'Already handed over — retain cannot mark collected' };
  }
  const retainable = new Set([
    'not_requested',
    'staging_requested',
    'staging_acknowledged',
    'ready_for_pickup',
    'release_authorized',
    'held',
  ]);
  if (!retainable.has(d.state)) {
    return { ok: false, reason: `Cannot retain from ${d.state}` };
  }
  return { ok: true };
}

export function isHeldDismissal(d: DismissalDto): boolean {
  return d.state === 'held';
}

/** Retained / supervised leftover — NEVER treat as collected / handed_over. */
export function isRetainedDismissal(d: DismissalDto): boolean {
  return (
    d.state === 'dismissed_other_method' ||
    d.state === 'absent' ||
    d.disposition === 'retained'
  );
}

export function isSupervisedNotCollected(d: DismissalDto): boolean {
  return isHeldDismissal(d) || isRetainedDismissal(d);
}
