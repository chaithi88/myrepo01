import type { BatchDto, DismissalDto, VisitDto } from '../api/types.js';

/** UI-only eligibility hints — server remains authoritative. */
export function visitQueueable(visit: VisitDto): boolean {
  return visit.state === 'queued';
}

export function batchCanLock(batch: BatchDto): { ok: boolean; reason?: string } {
  if (batch.state === 'held') {
    return { ok: false, reason: 'Batch is held — hold mutation not exposed by cloud-api (gap)' };
  }
  if (batch.state !== 'forming') {
    return { ok: false, reason: `Batch must be forming (now ${batch.state})` };
  }
  return { ok: true };
}

export function batchCanStage(batch: BatchDto): { ok: boolean; reason?: string } {
  if (batch.state === 'held') {
    return { ok: false, reason: 'Batch is held — server hold API not available to RCC' };
  }
  if (batch.state !== 'locked') {
    return { ok: false, reason: `Lock batch first (now ${batch.state})` };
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
      reason: `${held.length} student(s) held — resolve holds before exit (no hold API in cloud-api)`,
    };
  }
  const incomplete = batchDismissals.filter((d) => d.state !== 'handed_over' && d.state !== 'absent');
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
  return d.state === 'held' || d.state === 'absent';
}
