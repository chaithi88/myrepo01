import { checkCommonGuards } from '../guards.js';
import type { BatchState, TransitionContext, TransitionResult } from '../types.js';

type Cmd =
  | 'lock'
  | 'stage'
  | 'begin_loading'
  | 'mark_release_ready'
  | 'authorize_exit'
  | 'begin_clearing'
  | 'close'
  | 'hold'
  | 'resume_forming'
  | 'discard';

const ALLOWED: Record<BatchState, Partial<Record<Cmd, BatchState>>> = {
  forming: { lock: 'locked', hold: 'held', discard: 'closed' },
  locked: { stage: 'staging', hold: 'held', discard: 'closed' },
  staging: { begin_loading: 'loading', hold: 'held', discard: 'closed' },
  loading: { mark_release_ready: 'release_ready', hold: 'held', discard: 'closed' },
  release_ready: { authorize_exit: 'exit_authorized', hold: 'held', discard: 'closed' },
  exit_authorized: { begin_clearing: 'clearing', hold: 'held' },
  clearing: { close: 'closed', hold: 'held' },
  closed: {},
  held: { resume_forming: 'forming' },
};

/** INV-07: exit authorization cannot bypass unresolved dispositions. */
export function transitionBatch(
  current: BatchState,
  command: Cmd,
  ctx: TransitionContext,
): TransitionResult<BatchState> {
  const common = checkCommonGuards(ctx);
  if (!common.ok) {
    return { ok: false, from: current, code: common.code, message: common.message };
  }

  if (command === 'authorize_exit') {
    if (!ctx.allVisitDispositionsResolved) {
      return {
        ok: false,
        from: current,
        code: 'BATCH_UNRESOLVED',
        message: 'All visit dispositions must be resolved before exit authorization (INV-07)',
      };
    }
  }

  if (command === 'close') {
    if (!ctx.physicalExitConfirmed) {
      return {
        ok: false,
        from: current,
        code: 'EXIT_NOT_CONFIRMED',
        message: 'Clearing/close depends on confirmed physical exit, not timeout alone',
      };
    }
  }

  const next = ALLOWED[current]?.[command];
  if (!next) {
    return {
      ok: false,
      from: current,
      code: 'INVALID_TRANSITION',
      message: `Batch cannot '${command}' from '${current}'`,
    };
  }
  // P2-131a3 / P2-131a5: discard is allowed only when every member visit is cancelled (or there are none).
  // Evaluated after the source-state check so held|exit_authorized|clearing|closed stay INVALID_TRANSITION.
  if (command === 'discard' && ctx.allMemberVisitsCancelled !== true) {
    return {
      ok: false,
      from: current,
      code: 'RECONCILIATION_INCOMPLETE',
      message: 'Every member visit must be cancelled before the batch can be discarded',
    };
  }
  return { ok: true, from: current, to: next, version: ctx.currentVersion + 1 };
}
