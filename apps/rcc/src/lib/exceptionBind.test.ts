import { describe, expect, it } from 'vitest';
import type { DismissalDto } from '../api/types.js';
import { OAKRIDGE } from '../api/oakridge.js';
import { decideRoleAssignment } from './auditTrail.js';
import {
  AUDIT_EVENTS_PATH,
  EXCEPTION_LIST_PATH,
  MEMBERSHIPS_PATH,
  auditEventsPath,
  exceptionItemPath,
  exceptionListPath,
  exceptionResolvePath,
  interpretScopedRead,
  mayAssignMembership,
  mayResolveExceptions,
} from './exceptionBind.js';
import { decideExceptionResolve, deriveExceptionsFromDismissals } from './exceptions.js';

const dismissal: DismissalDto = {
  dismissalId: 'd-held',
  sessionId: OAKRIDGE.sessionOakEnhanced,
  schoolId: OAKRIDGE.schoolId,
  studentId: OAKRIDGE.studentJordan,
  visitId: null,
  state: 'held',
  releaseCommitId: null,
  version: 4,
};

function resolvable() {
  return {
    ...deriveExceptionsFromDismissals([dismissal])[0]!,
    secondaryReviewerRequired: false,
    secondaryReviewerName: 'Reviewer Synthetic',
    allowedResolutions: ['retain_missing_student' as const],
  };
}

describe('P2-031c route binding', () => {
  it('list and audit paths are the real routes', () => {
    const sessionId = OAKRIDGE.sessionOakEnhanced;
    expect(EXCEPTION_LIST_PATH).toBe('/v1/exceptions');
    expect(exceptionListPath(sessionId)).toBe(`/v1/exceptions?sessionId=${sessionId}`);
    expect(AUDIT_EVENTS_PATH).toBe('/v1/audit-events');
    expect(auditEventsPath(sessionId)).toBe(`/v1/audit-events?sessionId=${sessionId}`);
    expect(auditEventsPath()).toBe('/v1/audit-events');
    expect(MEMBERSHIPS_PATH).toBe('/v1/memberships');
    const id = 'other-school-case';
    expect(exceptionItemPath(id)).toBe('/v1/exceptions/other-school-case');
    expect(exceptionResolvePath(id)).toBe('/v1/exceptions/other-school-case/resolve');
  });

  it('does not send resolve for rcc_operator or pickup_staff', () => {
    const item = resolvable();
    for (const roles of [['rcc_operator'], ['pickup_staff'], ['rcc_operator', 'pickup_staff'], ['school_admin']]) {
      const plan = decideExceptionResolve({
        roles,
        item,
        resolution: 'retain_missing_student',
        reason: 'supervised',
      });
      expect(plan.send).toBe(false);
      expect(mayResolveExceptions(roles)).toBe(false);
      if (!plan.send) expect(plan.code).toBe('ROLE_DENIED');
    }
  });

  it('sends resolve only for exception_operator', () => {
    const item = resolvable();
    const plan = decideExceptionResolve({
      roles: ['exception_operator'],
      item,
      resolution: 'retain_missing_student',
      reason: 'supervised in the office',
    });
    expect(mayResolveExceptions(['exception_operator'])).toBe(true);
    expect(plan.send).toBe(true);
    if (plan.send) {
      expect(plan.path).toBe(exceptionResolvePath(item.exceptionId));
      expect(plan.path).not.toMatch(/handoff|signal|memberships/);
    }
  });

  it('sends membership writes only for school_admin', () => {
    for (const roles of [['rcc_operator'], ['pickup_staff'], ['exception_operator'], ['rcc_operator', 'pickup_staff']]) {
      const plan = decideRoleAssignment(roles);
      expect(plan.send).toBe(false);
      expect(mayAssignMembership(roles)).toBe(false);
      expect(plan.path).toBe('/v1/memberships');
    }
    const admin = decideRoleAssignment(['school_admin']);
    expect(admin.send).toBe(true);
    expect(mayAssignMembership(['school_admin'])).toBe(true);
    expect(admin.path).toBe(MEMBERSHIPS_PATH);
  });

  it('shows other-school 404 as not found, not an empty list', () => {
    const missing = interpretScopedRead(404, null);
    expect(missing.kind).toBe('not_found');
    if (missing.kind === 'not_found') {
      expect(missing.message).toMatch(/not found/i);
      expect(missing.message).toMatch(/404/);
      expect(missing.message).not.toMatch(/No open exceptions|empty list is a real/i);
    }
    const empty = interpretScopedRead(200, 0);
    expect(empty).toEqual({ kind: 'ok', empty: true });
    expect(empty.kind).not.toBe('not_found');
    const denied = interpretScopedRead(403, 0);
    expect(denied.kind).toBe('denied');
  });
});
