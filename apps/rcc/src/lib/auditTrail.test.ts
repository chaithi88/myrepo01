import { describe, expect, it } from 'vitest';
import type { DismissalDto } from '../api/types.js';
import {
  applyResolveAttempt,
  applyRoleAssignmentAttempt,
  decideRoleAssignment,
  resolvedCasesHaveSuccessAudit,
} from './auditTrail.js';
import { decideExceptionResolve, deriveExceptionsFromDismissals } from './exceptions.js';
import type { OpsAuditState } from './auditTrail.js';

const dismissal: DismissalDto = {
  dismissalId: 'd-held',
  sessionId: 'sess',
  schoolId: 'school',
  studentId: 'student',
  visitId: null,
  state: 'held',
  releaseCommitId: null,
  version: 1,
};

function openState(): OpsAuditState {
  const item = {
    ...deriveExceptionsFromDismissals([dismissal])[0]!,
    secondaryReviewerRequired: false,
    secondaryReviewerName: 'Rivera Synthetic',
    allowedResolutions: ['retain_missing_student' as const],
  };
  return { cases: [item], audit: [] };
}


function sentRetain(item: { exceptionId: string; version: number }) {
  return {
    send: true as const,
    code: 'OK' as const,
    message: 'folder fixture only; the C3 gate does not produce this plan',
    exceptionId: item.exceptionId,
    path: `/v1/exceptions/${item.exceptionId}/resolve`,
    body: {
      expectedVersion: item.version,
      resolution: 'retain_missing_student' as const,
      reason: 'supervised',
    },
  };
}
describe('applyResolveAttempt', () => {
  it('records a blocked audit and leaves the case open when the role is wrong', () => {
    const state = openState();
    const plan = decideExceptionResolve({
      roles: ['classroom_staff'],
      item: state.cases[0]!,
      resolution: 'retain_missing_student',
      reason: 'no',
    });
    const next = applyResolveAttempt(state, {
      actorId: 'actor-class',
      now: '2026-10-02T22:00:00.000Z',
      localAuditId: 'local-1',
      plan,
    });
    expect(next.resolved).toBe(false);
    expect(next.state.cases[0]?.status).toBe('open');
    expect(next.state.audit[0]?.outcome).toBe('blocked');
    expect(next.state.audit[0]?.actorId).toBe('actor-class');
    expect(resolvedCasesHaveSuccessAudit(next.state)).toBe(true);
  });

  it('does not resolve on 403 or 404', () => {
    const state = openState();
    const plan = decideExceptionResolve({
      roles: ['exception_operator'],
      item: state.cases[0]!,
      resolution: 'retain_missing_student',
      reason: 'supervised in room 12',
    });
    expect(plan.send).toBe(false);
    const sent = sentRetain(state.cases[0]!);
    for (const status of [403, 404]) {
      const next = applyResolveAttempt(state, {
        actorId: 'actor-ex',
        now: '2026-10-02T22:01:00.000Z',
        localAuditId: `local-${status}`,
        plan: sent,
        server: { status, body: null },
      });
      expect(next.resolved).toBe(false);
      expect(next.state.cases[0]?.status).toBe('open');
      expect(next.state.audit[0]?.outcome).toBe(status === 404 ? 'not_found' : 'denied');
      if (status === 404) {
        expect(next.message).toMatch(/not found/i);
        expect(next.message).not.toMatch(/not implemented|No open exceptions|empty success/i);
      }
    }
  });

  it('rejects a 200 that has no success audit', () => {
    const state = openState();
    const plan = sentRetain(state.cases[0]!);
    const next = applyResolveAttempt(state, {
      actorId: 'client-clock-actor',
      now: '2026-10-02T22:02:00.000Z',
      localAuditId: 'local-200',
      plan,
      server: { status: 200, body: { exception: { status: 'resolved' } } },
    });
    expect(next.resolved).toBe(false);
    expect(next.state.cases[0]?.status).toBe('open');
    expect(next.state.audit[0]?.outcome).toBe('blocked');
  });

  it('resolves only with server who/when/what and does not use the client clock', () => {
    const state = openState();
    const plan = sentRetain(state.cases[0]!);
    const next = applyResolveAttempt(state, {
      actorId: 'client-should-not-win',
      now: '2026-10-02T22:03:00.000Z',
      localAuditId: 'local-ignore',
      plan,
      server: {
        status: 200,
        body: {
          exception: { exceptionId: state.cases[0]!.exceptionId, status: 'resolved' },
          audit: {
            auditId: 'aud-9',
            actorId: 'server-actor',
            occurredAt: '2026-10-02T21:00:00.000Z',
            action: 'exception_resolve',
            outcome: 'success',
            beforeState: 'open',
            afterState: 'resolved',
            reason: 'supervised',
          },
        },
      },
    });
    expect(next.resolved).toBe(true);
    expect(next.state.cases[0]?.status).toBe('resolved');
    expect(next.state.audit[0]).toMatchObject({
      source: 'server',
      actorId: 'server-actor',
      occurredAt: '2026-10-02T21:00:00.000Z',
      action: 'exception_resolve',
      outcome: 'success',
    });
    expect(next.state.audit[0]?.occurredAt).not.toBe('2026-10-02T22:03:00.000Z');
    expect(resolvedCasesHaveSuccessAudit(next.state)).toBe(true);
  });
});

describe('role assignment', () => {
  it('does not send or change roles for a non-admin', () => {
    const plan = decideRoleAssignment(['rcc_operator']);
    expect(plan.send).toBe(false);
    const result = applyRoleAssignmentAttempt({
      actorId: 'rcc',
      now: '2026-10-02T22:04:00.000Z',
      localAuditId: 'local-role',
      plan,
      currentRoles: ['rcc_operator'],
    });
    expect(result.committed).toBe(false);
    expect(result.roles).toEqual(['rcc_operator']);
    expect(result.audit.outcome).toBe('blocked');
  });

  it('leaves roles unchanged when membership is not found', () => {
    const plan = decideRoleAssignment(['school_admin']);
    expect(plan.send).toBe(true);
    expect(plan.path).toBe('/v1/memberships');
    const result = applyRoleAssignmentAttempt({
      actorId: 'admin',
      now: '2026-10-02T22:05:00.000Z',
      localAuditId: 'local-404',
      plan,
      currentRoles: ['school_admin'],
      server: { status: 404, body: null },
    });
    expect(result.committed).toBe(false);
    expect(result.roles).toEqual(['school_admin']);
    expect(result.audit.outcome).toBe('not_found');
    expect(result.message).toMatch(/not found/i);
    expect(result.message).not.toMatch(/not implemented|empty success/i);
  });
});
