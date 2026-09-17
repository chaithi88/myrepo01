import { checkCommonGuards } from '../guards.js';
import type { AuthorizationState, TransitionContext, TransitionResult } from '../types.js';

type Cmd =
  | 'submit'
  | 'guardian_approve'
  | 'school_approve'
  | 'activate'
  | 'revoke'
  | 'expire'
  | 'consume';

const ALLOWED: Record<AuthorizationState, Partial<Record<Cmd, AuthorizationState>>> = {
  proposed: { submit: 'pending_guardian_approval', revoke: 'revoked', expire: 'expired' },
  pending_guardian_approval: {
    guardian_approve: 'pending_school_approval',
    revoke: 'revoked',
    expire: 'expired',
  },
  pending_school_approval: {
    school_approve: 'active',
    activate: 'active',
    revoke: 'revoked',
    expire: 'expired',
  },
  active: { revoke: 'revoked', expire: 'expired', consume: 'consumed' },
  revoked: {},
  expired: {},
  consumed: {},
};

/** INV-02: at most one consumption of a delegation. */
export function transitionAuthorization(
  current: AuthorizationState,
  command: Cmd,
  ctx: TransitionContext,
): TransitionResult<AuthorizationState> {
  const common = checkCommonGuards(ctx);
  if (!common.ok) {
    return { ok: false, from: current, code: common.code, message: common.message };
  }
  if (command === 'consume' && current === 'consumed') {
    return {
      ok: false,
      from: current,
      code: 'ALREADY_CONSUMED',
      message: 'Delegation already consumed (INV-02)',
    };
  }
  if (command === 'consume' && current === 'revoked') {
    return {
      ok: false,
      from: current,
      code: 'GRANT_REVOKED',
      message: 'Cannot consume a revoked authorization',
    };
  }
  const next = ALLOWED[current]?.[command];
  if (!next) {
    return {
      ok: false,
      from: current,
      code: 'INVALID_TRANSITION',
      message: `Authorization cannot '${command}' from '${current}'`,
    };
  }
  return { ok: true, from: current, to: next, version: ctx.currentVersion + 1 };
}
