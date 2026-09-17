import { checkCommonGuards } from '../guards.js';
import type { TransitionContext, TransitionResult, VehicleVisitState } from '../types.js';

const ALLOWED: Record<VehicleVisitState, Partial<Record<string, VehicleVisitState>>> = {
  detected: { resolve: 'queued', needs_resolution: 'needs_resolution', cancel: 'cancelled' },
  needs_resolution: { resolve: 'queued', cancel: 'cancelled' },
  queued: { assign_batch: 'assigned_to_batch', cancel: 'cancelled' },
  assigned_to_batch: { begin_loading: 'loading', cancel: 'cancelled' },
  loading: { resolve_pickup: 'pickup_resolved', cancel: 'cancelled' },
  pickup_resolved: { exit: 'exited' },
  exited: {},
  cancelled: {},
};

export function transitionVehicleVisit(
  current: VehicleVisitState,
  command: string,
  ctx: TransitionContext,
): TransitionResult<VehicleVisitState> {
  const common = checkCommonGuards(ctx);
  if (!common.ok) {
    return { ok: false, from: current, code: common.code, message: common.message };
  }
  const next = ALLOWED[current]?.[command];
  if (!next) {
    return {
      ok: false,
      from: current,
      code: 'INVALID_TRANSITION',
      message: `VehicleVisit cannot '${command}' from '${current}'`,
    };
  }
  return { ok: true, from: current, to: next, version: ctx.currentVersion + 1 };
}
