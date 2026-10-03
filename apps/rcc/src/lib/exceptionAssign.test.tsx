import { createRoot } from 'react-dom/client';
import { act } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { AuditStrip } from '../components/AuditStrip.js';
import { CloudApiClient } from '../api/client.js';
import { OAKRIDGE } from '../api/oakridge.js';
import type { DismissalDto } from '../api/types.js';
import { mintSyntheticTokenWeb } from '../api/syntheticAuth.js';
import { applyResolveAttempt, applyRoleAssignmentAttempt, decideRoleAssignment } from './auditTrail.js';
import {
  SYNTHETIC_EXCEPTION_COVER_USER_ID,
  grantTargetsOakRcc,
  planExceptionOperatorGrant,
  submitExceptionOperatorGrant,
} from './exceptionAssign.js';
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

describe('P2-036 exception operator assignment', () => {
  it('does not send resolve for the Oak rcc_operator', async () => {
    expect(OAKRIDGE.actorRcc).toBe('33333333-3333-4333-8333-333333333301');
    expect(['rcc_operator', 'pickup_staff']).not.toContain('exception_operator');
    const post = vi.fn();
    const plan = decideExceptionResolve({
      roles: ['rcc_operator', 'pickup_staff'],
      item: resolvable(),
      resolution: 'retain_missing_student',
      reason: 'supervised',
    });
    expect(plan.send).toBe(false);
    if (plan.send) await post(plan.body);
    expect(post).not.toHaveBeenCalled();
  });

  it('sends resolve for exception_operator', async () => {
    const post = vi.fn(async (_body: unknown) => ({ ok: true }));
    const plan = decideExceptionResolve({
      roles: ['exception_operator'],
      item: resolvable(),
      resolution: 'retain_missing_student',
      reason: 'supervised in the office',
    });
    expect(plan.send).toBe(true);
    if (plan.send) {
      expect(plan.path).toContain('/resolve');
      await post(plan.body);
    }
    expect(post).toHaveBeenCalledOnce();
  });

  it('school_admin assignment uses expectedVersion from the separate user GET /v1/me', async () => {
    const readTargetMe = vi.fn(async () => ({
      actorId: SYNTHETIC_EXCEPTION_COVER_USER_ID,
      displayName: 'Synthetic Exception Operator',
      memberships: [
        {
          schoolId: OAKRIDGE.schoolId,
          roles: ['pickup_staff'],
          tenantId: OAKRIDGE.tenant,
          version: 4,
        },
      ],
    }));
    const postGrant = vi.fn(async (body: { userId: string; expectedVersion: number; role: string }) => body);
    const outcome = await submitExceptionOperatorGrant({
      signerRoles: ['school_admin'],
      schoolId: OAKRIDGE.schoolId,
      reason: 'cover exceptions without changing Oak RCC',
      readTargetMe,
      postGrant,
    });
    expect(readTargetMe).toHaveBeenCalledOnce();
    expect(outcome.sent).toBe(true);
    if (!outcome.sent) return;
    expect(outcome.plan.body.expectedVersion).toBe(4);
    expect(outcome.plan.body.userId).toBe(SYNTHETIC_EXCEPTION_COVER_USER_ID);
    expect(outcome.plan.body.userId).not.toBe(OAKRIDGE.actorRcc);
    expect(outcome.plan.body.role).toBe('exception_operator');
    expect(postGrant).toHaveBeenCalledWith(outcome.plan.body);
    expect(grantTargetsOakRcc(outcome.plan.body)).toBe(false);
  });

  it('does not invent a version or post when GET /v1/me omits membership.version', async () => {
    const postGrant = vi.fn();
    const outcome = await submitExceptionOperatorGrant({
      signerRoles: ['school_admin'],
      schoolId: OAKRIDGE.schoolId,
      reason: 'cover',
      readTargetMe: async () => ({
        actorId: SYNTHETIC_EXCEPTION_COVER_USER_ID,
        displayName: 'Synthetic Exception Operator',
        memberships: [
          { schoolId: OAKRIDGE.schoolId, roles: ['pickup_staff'], tenantId: OAKRIDGE.tenant },
        ],
      }),
      postGrant,
    });
    expect(outcome.sent).toBe(false);
    if (outcome.sent) return;
    expect(outcome.plan.code).toBe('VERSION_UNAVAILABLE');
    expect(postGrant).not.toHaveBeenCalled();
  });

  it('never grants exception_operator to userOakRcc', async () => {
    const postGrant = vi.fn();
    const readTargetMe = vi.fn();
    const oak = await submitExceptionOperatorGrant({
      signerRoles: ['rcc_operator', 'pickup_staff'],
      schoolId: OAKRIDGE.schoolId,
      reason: 'must not assign',
      readTargetMe,
      postGrant,
    });
    expect(oak.sent).toBe(false);
    expect(readTargetMe).not.toHaveBeenCalled();
    expect(postGrant).not.toHaveBeenCalled();

    const forbidden = planExceptionOperatorGrant({
      signerRoles: ['school_admin'],
      schoolId: OAKRIDGE.schoolId,
      reason: 'no',
      targetUserId: OAKRIDGE.actorRcc,
      targetMe: {
        memberships: [
          {
            schoolId: OAKRIDGE.schoolId,
            roles: ['rcc_operator', 'pickup_staff'],
            tenantId: OAKRIDGE.tenant,
            version: 1,
          },
        ],
      },
    });
    expect(forbidden.send).toBe(false);
    if (!forbidden.send) {
      expect(forbidden.code).toBe('TARGET_FORBIDDEN');
      expect(forbidden.userId).toBe(OAKRIDGE.actorRcc);
    }
    expect(postGrant).not.toHaveBeenCalled();
    expect(SYNTHETIC_EXCEPTION_COVER_USER_ID).not.toBe(OAKRIDGE.actorRcc);
  });

  it('reads the cover user /v1/me with that subject, not the admin token', async () => {
    const adminToken = await mintSyntheticTokenWeb(OAKRIDGE.actorAdmin);
    let meAuth = '';
    const fetchMock = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      meAuth = (init?.headers as Record<string, string>).Authorization ?? '';
      expect(String(url)).toContain('/v1/me');
      return new Response(
        JSON.stringify({
          actorId: SYNTHETIC_EXCEPTION_COVER_USER_ID,
          displayName: 'Synthetic Exception Operator',
          memberships: [
            {
              schoolId: OAKRIDGE.schoolId,
              roles: ['pickup_staff'],
              tenantId: OAKRIDGE.tenant,
              version: 2,
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    });
    vi.stubGlobal('fetch', fetchMock);
    const admin = new CloudApiClient({
      baseUrl: 'http://127.0.0.1:4099',
      actorId: OAKRIDGE.actorAdmin,
      schoolId: OAKRIDGE.schoolId,
      accessToken: adminToken,
    });
    const targetMe = await admin.forActor(SYNTHETIC_EXCEPTION_COVER_USER_ID).me();
    expect(meAuth).not.toBe(`Bearer ${adminToken}`);
    const payload = JSON.parse(
      atob(meAuth.slice('Bearer '.length).split('.')[1]!.replace(/-/g, '+').replace(/_/g, '/')),
    ) as { sub: string };
    expect(payload.sub).toBe(SYNTHETIC_EXCEPTION_COVER_USER_ID);
    expect(payload.sub).not.toBe(OAKRIDGE.actorRcc);
    const plan = planExceptionOperatorGrant({
      signerRoles: ['school_admin'],
      schoolId: OAKRIDGE.schoolId,
      reason: 'cover',
      targetMe,
    });
    expect(plan.send).toBe(true);
    if (plan.send) expect(plan.body.expectedVersion).toBe(2);
    vi.unstubAllGlobals();
  });

  it('renders a success audit for assignment and for resolve', async () => {
    const item = resolvable();
    const assignPlan = decideRoleAssignment(['school_admin']);
    const assigned = applyRoleAssignmentAttempt({
      actorId: OAKRIDGE.actorAdmin,
      entityId: SYNTHETIC_EXCEPTION_COVER_USER_ID,
      now: '2026-10-03T18:00:00.000Z',
      localAuditId: 'local-assign',
      plan: assignPlan,
      currentRoles: ['school_admin'],
      server: {
        status: 200,
        body: {
          roles: ['pickup_staff', 'exception_operator'],
          audit: {
            auditId: 'audit-assign',
            actorId: OAKRIDGE.actorAdmin,
            occurredAt: '2026-10-03T18:00:01.000Z',
            action: 'assign_role',
            entityType: 'membership',
            entityId: SYNTHETIC_EXCEPTION_COVER_USER_ID,
            outcome: 'success',
            beforeState: 'pickup_staff',
            afterState: 'pickup_staff,exception_operator',
            reason: 'cover exceptions without changing Oak RCC',
          },
        },
      },
    });
    expect(assigned.committed).toBe(true);
    expect(assigned.audit.entityId).toBe(SYNTHETIC_EXCEPTION_COVER_USER_ID);
    expect(assigned.audit.entityId).not.toBe(OAKRIDGE.actorRcc);
    expect(assigned.roles).toEqual(['pickup_staff', 'exception_operator']);
    expect(assigned.roles).not.toEqual(['rcc_operator', 'pickup_staff', 'exception_operator']);

    const resolvePlan = decideExceptionResolve({
      roles: ['exception_operator'],
      item,
      resolution: 'retain_missing_student',
      reason: 'supervised in the office',
    });
    expect(resolvePlan.send).toBe(true);
    const resolved = applyResolveAttempt(
      { cases: [item], audit: [] },
      {
        actorId: SYNTHETIC_EXCEPTION_COVER_USER_ID,
        now: '2026-10-03T18:05:00.000Z',
        localAuditId: 'local-resolve',
        plan: resolvePlan,
        server: {
          status: 200,
          body: {
            exception: { exceptionId: item.exceptionId, status: 'resolved' },
            audit: {
              auditId: 'audit-resolve',
              actorId: SYNTHETIC_EXCEPTION_COVER_USER_ID,
              occurredAt: '2026-10-03T18:05:01.000Z',
              action: 'exception_resolve',
              entityType: 'exception_case',
              entityId: item.exceptionId,
              outcome: 'success',
              beforeState: 'open',
              afterState: 'resolved',
              reason: 'supervised in the office',
            },
          },
        },
      },
    );
    expect(resolved.resolved).toBe(true);

    const host = document.createElement('div');
    document.body.appendChild(host);
    const root = createRoot(host);
    await act(async () => {
      root.render(<AuditStrip rows={[assigned.audit, resolved.state.audit[0]!]} />);
    });
    const rows = [...host.querySelectorAll('[data-testid="audit-row"]')];
    expect(rows).toHaveLength(2);
    expect(rows.map((row) => row.getAttribute('data-action'))).toEqual([
      'assign_role',
      'exception_resolve',
    ]);
    expect(rows.every((row) => row.getAttribute('data-outcome') === 'success')).toBe(true);
    expect(host.textContent).toContain('pickup_staff → pickup_staff,exception_operator');
    expect(host.textContent).toContain('open → resolved');
    expect(host.textContent).not.toContain(OAKRIDGE.actorRcc);
    root.unmount();
    host.remove();
  });
});
