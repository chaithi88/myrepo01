import { checkCommonGuards } from '../guards.js';
import type {
  OperatingMode,
  StudentDismissalState,
  TransitionContext,
  TransitionResult,
} from '../types.js';

type Cmd =
  | 'request_staging'
  | 'acknowledge_staging'
  | 'mark_ready'
  | 'authorize_release'
  | 'confirm_handoff'
  | 'hold'
  | 'mark_absent'
  | 'dismiss_other'
  | 'return_to_classroom'
  | 'revert_disposition';

const BASE: Record<StudentDismissalState, Partial<Record<Cmd, StudentDismissalState>>> = {
  expected: {
    request_staging: 'staging_requested',
    hold: 'held',
    mark_absent: 'absent',
    dismiss_other: 'dismissed_other_method',
  },
  staging_requested: {
    acknowledge_staging: 'staging_acknowledged',
    hold: 'held',
    mark_absent: 'absent',
    // retain / split from planned pickup (safe disposition; not collected)
    dismiss_other: 'dismissed_other_method',
  },
  staging_acknowledged: {
    mark_ready: 'ready_for_pickup',
    hold: 'held',
    return_to_classroom: 'expected',
    dismiss_other: 'dismissed_other_method',
  },
  ready_for_pickup: {
    authorize_release: 'release_authorized',
    hold: 'held',
    return_to_classroom: 'expected',
    dismiss_other: 'dismissed_other_method',
  },
  release_authorized: {
    return_to_classroom: 'expected',
    confirm_handoff: 'handed_over',
    hold: 'held',
    dismiss_other: 'dismissed_other_method',
  },
  handed_over: {},
  absent: { revert_disposition: 'expected' },
  held: {
    return_to_classroom: 'expected',
    dismiss_other: 'dismissed_other_method',
  },
  dismissed_other_method: { revert_disposition: 'expected' },
};

/**
 * INV-06: staging readiness never implies physical handoff.
 * INV-05: Standard omits mandatory driver verification.
 * INV-04: Enhanced requires verification + authorization.
 */
export function transitionStudentDismissal(
  current: StudentDismissalState,
  command: Cmd,
  ctx: TransitionContext,
): TransitionResult<StudentDismissalState> {
  const common = checkCommonGuards(ctx);
  if (!common.ok) {
    return { ok: false, from: current, code: common.code, message: common.message };
  }

  if (command === 'authorize_release' || command === 'confirm_handoff') {
    if (ctx.hasReleaseHold) {
      return {
        ok: false,
        from: current,
        code: 'RELEASE_HOLD',
        message: 'Student has an unresolved release hold',
      };
    }
    if (!ctx.associatedWithVisit) {
      return {
        ok: false,
        from: current,
        code: 'NOT_ASSOCIATED',
        message: 'Student is not associated with the active visit',
      };
    }
  }

  if (command === 'authorize_release') {
    if (current !== 'ready_for_pickup') {
      return {
        ok: false,
        from: current,
        code: 'NOT_READY',
        message: 'Student must be ready_for_pickup before release authorization',
      };
    }
    if (ctx.mode === 'ENHANCED_SECURITY') {
      if (!ctx.driverVerified) {
        return {
          ok: false,
          from: current,
          code: 'DRIVER_VERIFICATION_REQUIRED',
          message: 'Enhanced Security requires valid driver verification before handoff authorization',
        };
      }
      if (!ctx.authorizationValid) {
        return {
          ok: false,
          from: current,
          code: 'AUTHORIZATION_INVALID',
          message: 'Enhanced Security requires current per-student authorization',
        };
      }
    }
    // STANDARD: no mandatory driver verification (INV-05)
  }

  if (command === 'confirm_handoff') {
    if (current !== 'release_authorized') {
      return {
        ok: false,
        from: current,
        code: 'NOT_AUTHORIZED',
        message: 'Physical handoff requires prior release_authorized state (INV-06)',
      };
    }
  }

  const next = BASE[current]?.[command];
  if (!next) {
    return {
      ok: false,
      from: current,
      code: 'INVALID_TRANSITION',
      message: `StudentDismissal cannot '${command}' from '${current}'`,
    };
  }
  // P2-131a4b Q-A14: dismissed_other_method is only revertible when other_method is bus or walker
  // (retained rows have other_method NULL and stay INVALID_TRANSITION).
  if (
    command === 'revert_disposition' &&
    current === 'dismissed_other_method' &&
    ctx.otherMethod !== 'bus' &&
    ctx.otherMethod !== 'walker'
  ) {
    return {
      ok: false,
      from: current,
      code: 'INVALID_TRANSITION',
      message: `StudentDismissal cannot '${command}' from '${current}'`,
    };
  }
  return { ok: true, from: current, to: next, version: ctx.currentVersion + 1 };
}

export function requiresDriverVerification(mode: OperatingMode): boolean {
  return mode === 'ENHANCED_SECURITY';
}
