import { checkCommonGuards } from '../guards.js';
import type { SignalCommandState, TransitionContext, TransitionResult } from '../types.js';

type Cmd = 'dispatch' | 'acknowledge' | 'observe' | 'fail' | 'expire';

const ALLOWED: Record<SignalCommandState, Partial<Record<Cmd, SignalCommandState>>> = {
  proposed: { dispatch: 'dispatched', expire: 'expired', fail: 'failed' },
  dispatched: { acknowledge: 'acknowledged', expire: 'expired', fail: 'failed' },
  acknowledged: { observe: 'observed', expire: 'expired', fail: 'failed' },
  observed: {},
  failed: {},
  expired: {},
};

/** INV-09 / INV-10: stale epochs and expired commands cannot actuate. */
export function transitionSignalCommand(
  current: SignalCommandState,
  command: Cmd,
  ctx: TransitionContext,
): TransitionResult<SignalCommandState> {
  const common = checkCommonGuards(ctx);
  if (!common.ok) {
    return { ok: false, from: current, code: common.code, message: common.message };
  }

  if (command === 'dispatch' || command === 'acknowledge') {
    if (ctx.commandExpired) {
      return {
        ok: false,
        from: current,
        code: 'COMMAND_EXPIRED',
        message: 'Expired signal commands must not actuate (INV-10)',
      };
    }
    if (
      ctx.controllerEpoch !== undefined &&
      ctx.activeControllerEpoch !== undefined &&
      ctx.controllerEpoch !== ctx.activeControllerEpoch
    ) {
      return {
        ok: false,
        from: current,
        code: 'STALE_EPOCH',
        message: 'Stale controller epoch cannot actuate outputs (INV-09)',
      };
    }
  }

  const next = ALLOWED[current]?.[command];
  if (!next) {
    return {
      ok: false,
      from: current,
      code: 'INVALID_TRANSITION',
      message: `SignalCommand cannot '${command}' from '${current}'`,
    };
  }
  return { ok: true, from: current, to: next, version: ctx.currentVersion + 1 };
}
