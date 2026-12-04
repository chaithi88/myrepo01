/**
 * P2-131a3 / P2-131c: optional RECONCILIATION_INCOMPLETE.details.
 * Roster / close / unresolved stay driven by student_dismissal (S1 / Q-A10a),
 * never by leftover visit_student or Visit.studentIds.
 */
import type { DbClient } from '../db/client.js';
import type { ActorContext } from '../auth/actor.js';
import { ApiError } from '../util/errors.js';

export type ReconciliationVisitState =
  | 'detected'
  | 'needs_resolution'
  | 'queued'
  | 'assigned_to_batch'
  | 'loading'
  | 'pickup_resolved';

export type ReconciliationBatchState =
  | 'forming'
  | 'locked'
  | 'staging'
  | 'loading'
  | 'release_ready'
  | 'exit_authorized'
  | 'clearing'
  | 'held';

export interface ReconciliationVisitRemaining {
  visitId: string;
  state: ReconciliationVisitState;
  version: number;
  batchId: string | null;
  blockingCode: 'hold_resolution_required' | 'exit_required' | 'cancel_or_complete_required';
}

export interface ReconciliationBatchRemaining {
  batchId: string;
  state: ReconciliationBatchState;
  version: number;
  blockingCode: 'begin_clearing_required' | 'close_required' | 'discard_or_complete_required' | 'hold_resolution_required';
}

export interface ReconciliationIncompleteDetails {
  remainingCount: number;
  remainingVisits: ReconciliationVisitRemaining[];
  remainingBatches: ReconciliationBatchRemaining[];
}

function utf16Sort(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function visitBlockingCode(state: string, batchState?: string | null): ReconciliationVisitRemaining['blockingCode'] {
  // P2-131a5: a visit in a held batch has no cancel/exit/discard path (Q-A1 stays OPEN).
  if (batchState === 'held') return 'hold_resolution_required';
  return state === 'pickup_resolved' ? 'exit_required' : 'cancel_or_complete_required';
}

function batchBlockingCode(state: string): ReconciliationBatchRemaining['blockingCode'] {
  if (state === 'held') return 'hold_resolution_required';
  if (state === 'exit_authorized') return 'begin_clearing_required';
  if (state === 'clearing') return 'close_required';
  return 'discard_or_complete_required';
}

/**
 * Session close: every visit not exited|cancelled and every batch not closed.
 * Batch close / discard: that batch's member visits; remainingBatches is empty.
 */
export async function collectReconciliationDetails(
  db: DbClient,
  actor: ActorContext,
  opts: { sessionId: string; batchId?: string },
): Promise<ReconciliationIncompleteDetails | null> {
  const remainingVisits: ReconciliationVisitRemaining[] = [];
  const remainingBatches: ReconciliationBatchRemaining[] = [];

  if (opts.batchId) {
    const visits = await db.all<{ id: string; state: string; version: number; batch_state: string | null }>(
      `SELECT v.id, v.state, v.version, b.state AS batch_state FROM vehicle_visit v
       JOIN batch_visit bv ON bv.visit_id = v.id
       JOIN batch b ON b.id = bv.batch_id
       WHERE bv.batch_id = ? AND v.school_id = ? AND v.tenant_id = ?`,
      [opts.batchId, actor.schoolId, actor.tenantId],
    );
    for (const v of visits) {
      const state = String(v.state);
      if (state === 'exited' || state === 'cancelled') continue;
      remainingVisits.push({
        visitId: String(v.id),
        state: state as ReconciliationVisitState,
        version: Number(v.version),
        batchId: opts.batchId,
        blockingCode: visitBlockingCode(state, v.batch_state == null ? null : String(v.batch_state)),
      });
    }
  } else {
    const visits = await db.all<{ id: string; state: string; version: number; batch_id: string | null; batch_state: string | null }>(
      `SELECT v.id, v.state, v.version, bv.batch_id AS batch_id, b.state AS batch_state
       FROM vehicle_visit v
       LEFT JOIN batch_visit bv ON bv.visit_id = v.id
       LEFT JOIN batch b ON b.id = bv.batch_id
       WHERE v.session_id = ? AND v.school_id = ? AND v.tenant_id = ?`,
      [opts.sessionId, actor.schoolId, actor.tenantId],
    );
    for (const v of visits) {
      const state = String(v.state);
      if (state === 'exited' || state === 'cancelled') continue;
      remainingVisits.push({
        visitId: String(v.id),
        state: state as ReconciliationVisitState,
        version: Number(v.version),
        batchId: v.batch_id == null ? null : String(v.batch_id),
        blockingCode: visitBlockingCode(state, v.batch_state == null ? null : String(v.batch_state)),
      });
    }
    const batches = await db.all<{ id: string; state: string; version: number }>(
      `SELECT id, state, version FROM batch
       WHERE session_id = ? AND school_id = ? AND tenant_id = ?`,
      [opts.sessionId, actor.schoolId, actor.tenantId],
    );
    for (const b of batches) {
      const state = String(b.state);
      if (state === 'closed') continue;
      remainingBatches.push({
        batchId: String(b.id),
        state: state as ReconciliationBatchState,
        version: Number(b.version),
        blockingCode: batchBlockingCode(state),
      });
    }
  }

  remainingVisits.sort((a, b) => utf16Sort(a.visitId, b.visitId));
  remainingBatches.sort((a, b) => utf16Sort(a.batchId, b.batchId));
  const remainingCount = remainingVisits.length + remainingBatches.length;
  if (remainingCount === 0) return null;
  return { remainingCount, remainingVisits, remainingBatches };
}

export function throwReconciliationIncomplete(
  message: string,
  details: ReconciliationIncompleteDetails,
): never {
  throw new ApiError(409, 'RECONCILIATION_INCOMPLETE', message, undefined, details as unknown as Record<string, unknown>);
}
