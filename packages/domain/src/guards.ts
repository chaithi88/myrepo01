import type { TransitionContext } from './types.js';

export function checkCommonGuards(
  ctx: TransitionContext,
): { ok: true } | { ok: false; code: string; message: string } {
  if (!ctx.tenantId || !ctx.schoolId || !ctx.sessionId) {
    return { ok: false, code: 'SCOPE_MISSING', message: 'tenant, school, and session are required' };
  }
  if (!ctx.actorId) {
    return { ok: false, code: 'ACTOR_MISSING', message: 'actor identity is required' };
  }
  if (!ctx.idempotencyKey) {
    return { ok: false, code: 'IDEMPOTENCY_KEY_MISSING', message: 'Idempotency-Key is required' };
  }
  if (ctx.expectedVersion !== ctx.currentVersion) {
    return {
      ok: false,
      code: 'VERSION_CONFLICT',
      message: `expected version ${ctx.expectedVersion} but aggregate is at ${ctx.currentVersion}`,
    };
  }
  return { ok: true };
}

export function assertNoBayField(payload: Record<string, unknown>): void {
  if ('bayId' in payload || 'pickupBay' in payload || 'bayAssignment' in payload) {
    throw new Error('PRD-004: pickup-bay assignment fields are forbidden');
  }
}
