import type { BatchDto, DismissalDto, VisitDto } from '../api/types.js';

/** UI-only eligibility hints — server remains authoritative. */
export function visitQueueable(visit: VisitDto): boolean {
  return visit.state === 'queued';
}

export function batchCanLock(batch: BatchDto): { ok: boolean; reason?: string } {
  if (batch.state === 'held') {
    return { ok: false, reason: 'Batch is held — resume not exposed via HTTP yet' };
  }
  if (batch.state !== 'forming') {
    return { ok: false, reason: `Batch must be forming (now ${batch.state})` };
  }
  return { ok: true };
}

export function batchCanStage(batch: BatchDto): { ok: boolean; reason?: string } {
  if (batch.state === 'held') {
    return { ok: false, reason: 'Batch is held — cannot stage until resumed on server' };
  }
  if (batch.state !== 'locked') {
    return { ok: false, reason: `Lock batch first (now ${batch.state})` };
  }
  return { ok: true };
}

export function batchCanHold(batch: BatchDto): { ok: boolean; reason?: string } {
  const holdable = new Set([
    'forming',
    'locked',
    'staging',
    'loading',
    'release_ready',
    'exit_authorized',
    'clearing',
  ]);
  if (batch.state === 'held') {
    return { ok: false, reason: 'Already held' };
  }
  if (batch.state === 'closed') {
    return { ok: false, reason: 'Batch closed' };
  }
  if (!holdable.has(batch.state)) {
    return { ok: false, reason: `Cannot hold from ${batch.state}` };
  }
  return { ok: true };
}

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
  // Domain allows dismiss_other from mid-flow + held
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

export function batchCanAuthorizeExit(
  batch: BatchDto,
  dismissals: DismissalDto[],
): { ok: boolean; reason?: string } {
  if (batch.state === 'held') {
    return { ok: false, reason: 'Batch is held — cannot authorize exit' };
  }
  const allowed = new Set(['staging', 'loading', 'release_ready']);
  if (!allowed.has(batch.state)) {
    return { ok: false, reason: `Batch must be staged (now ${batch.state})` };
  }
  const batchDismissals = dismissals.filter(
    (d) => d.visitId && batch.visitIds.includes(d.visitId),
  );
  const held = batchDismissals.filter((d) => d.state === 'held');
  if (held.length) {
    return {
      ok: false,
      reason: `${held.length} student(s) held — resolve holds before exit`,
    };
  }
  const incomplete = batchDismissals.filter(
    (d) =>
      d.state !== 'handed_over' &&
      d.state !== 'absent' &&
      d.state !== 'dismissed_other_method',
  );
  if (incomplete.length) {
    return {
      ok: false,
      reason: `${incomplete.length} student(s) not handed over yet`,
    };
  }
  return { ok: true };
}

export function isHeldDismissal(d: DismissalDto): boolean {
  return d.state === 'held';
}

export function isRetainedHint(d: DismissalDto): boolean {
  return (
    d.state === 'held' ||
    d.state === 'absent' ||
    d.state === 'dismissed_other_method' ||
    d.disposition === 'retained'
  );
}
