import type { TransitionContext } from '../../packages/domain/src/types.ts';

export function baseCtx(
  overrides: Partial<TransitionContext> = {},
): TransitionContext {
  return {
    tenantId: 'tenant-synth-1',
    schoolId: 'school-synth-1',
    sessionId: 'session-2026-09-17',
    actorId: 'actor-staff-1',
    expectedVersion: 1,
    currentVersion: ofVersion(overrides),
    idempotencyKey: 'idem-test-1',
    mode: 'STANDARD',
    associatedWithVisit: true,
    hasReleaseHold: false,
    allVisitDispositionsResolved: true,
    physicalExitConfirmed: true,
    controllerEpoch: 1,
    activeControllerEpoch: 1,
    commandExpired: false,
    driverVerified: false,
    authorizationValid: false,
    ...overrides,
    expectedVersion: overrides.expectedVersion ?? overrides.currentVersion ?? 1,
    currentVersion: overrides.currentVersion ?? 1,
  };
}

function ofVersion(overrides: Partial<TransitionContext>): number {
  return overrides.currentVersion ?? 1;
}
