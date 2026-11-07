/**
 * P2-124: reopen Other, competing session-start refusal, return-to-class scaffold,
 * absent/dismissed dispositions, Retain collection. Fail-before / pass-after where possible.
 * apps/rcc only. No server changes. Synthetic data only.
 */
import { describe, expect, it, vi } from 'vitest';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { SessionClosePanel } from '../components/SessionClosePanel.js';
import { BatchCard, type RetainDismissalRequest } from '../components/BatchCard.js';
import {
  REOPEN_REASON_OTHER,
  REOPEN_REASONS,
  ACK_TEXT_MAX_LENGTH,
  REOPEN_OTHER_MIN_LENGTH,
  planSessionReopen,
  resolveReopenReason,
} from './sessionClose.js';
import {
  COMPETING_SESSION_REOPEN_POINTER,
  explainCompetingSessionRefusal,
  isSessionStartRefusal,
} from './sessionStartRefusal.js';
import {
  RETURN_TO_CLASS_PENDING_NOTE,
  RETURN_TO_CLASS_ROUTE_IN_CONTRACT,
  isReturnToClassCandidate,
  planReturnToClass,
} from './returnToClass.js';
import { buildRetainDismissalBody } from './retainBody.js';
import {
  countsAsVehiclePickupRelease,
  countVehiclePickupReleases,
  holdReadsAsCollected,
  isAvailableForCarPickup,
  isNonReleaseDisposition,
  retainReadsAsCollected,
} from './releaseAccounting.js';
import { OAKRIDGE } from '../api/oakridge.js';
import type { BatchDto, DismissalDto, SessionDto, VisitDto } from '../api/types.js';
import { explainServerCode } from './serverCodes.js';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function mount(node: React.ReactNode) {
  const host = document.createElement('div');
  document.body.appendChild(host);
  let root: Root;
  act(() => {
    root = createRoot(host);
    root.render(node);
  });
  return {
    host,
    q: (testId: string) => host.querySelector(`[data-testid="${testId}"]`) as HTMLElement | null,
    unmount: () => {
      act(() => root.unmount());
      host.remove();
    },
  };
}

function choose(el: Element | null, value: string) {
  const select = el as HTMLSelectElement;
  act(() => {
    const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!;
    setter.call(select, value);
    select.dispatchEvent(new Event('change', { bubbles: true }));
  });
}

function type(el: Element | null, value: string) {
  const input = el as HTMLInputElement;
  act(() => {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
    setter.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

function session(status: SessionDto['status'], version: number): SessionDto {
  return {
    sessionId: 'bbbb2222-2222-4222-8222-222222222299',
    schoolId: OAKRIDGE.schoolId,
    schoolDate: '2026-11-07',
    mode: 'STANDARD',
    status,
    version,
    policyRevision: 1,
  };
}

function dismissal(state: string, extra: Partial<DismissalDto> = {}): DismissalDto {
  return {
    dismissalId: 'dddd1111-1111-4111-8111-111111111101',
    sessionId: 's1',
    schoolId: OAKRIDGE.schoolId,
    studentId: OAKRIDGE.studentAlice,
    visitId: 'vvvv1111-1111-4111-8111-111111111101',
    state,
    releaseCommitId: state === 'release_authorized' || state === 'handed_over' ? 'rc-1' : null,
    version: 3,
    ...extra,
  };
}

function batch(): BatchDto {
  return {
    batchId: 'bbbb3333-3333-4333-8333-333333333301',
    sessionId: 's1',
    schoolId: OAKRIDGE.schoolId,
    laneId: OAKRIDGE.laneId,
    state: 'locked',
    version: 2,
    visitIds: ['vvvv1111-1111-4111-8111-111111111101'],
  };
}

function visit(): VisitDto {
  return {
    visitId: 'vvvv1111-1111-4111-8111-111111111101',
    sessionId: 's1',
    schoolId: OAKRIDGE.schoolId,
    laneId: OAKRIDGE.laneId,
    state: 'queued',
    version: 1,
    vehicleId: OAKRIDGE.vehicleId,
    familyId: OAKRIDGE.familyId,
    studentIds: [OAKRIDGE.studentAlice],
  };
}

describe('P2-124 reopen: fixed list + Other with meaningful explanation', () => {
  it('accepts each fixed reason unchanged', () => {
    for (const reason of REOPEN_REASONS) {
      const plan = planSessionReopen({
        roles: ['school_admin'],
        sessionId: 's1',
        sessionStatus: 'closed',
        serverVersion: 4,
        reason,
      });
      expect(plan.send).toBe(true);
      if (plan.send) expect(plan.body).toEqual({ expectedVersion: 4, reason });
    }
  });

  it('blocks Other with empty or whitespace-only reasonExplanation (P2-120b)', () => {
    for (const expl of ['', '   ', '\t\n  ']) {
      const plan = planSessionReopen({
        roles: ['school_admin'],
        sessionId: 's1',
        sessionStatus: 'closed',
        serverVersion: 4,
        reason: REOPEN_REASON_OTHER,
        otherExplanation: expl,
      });
      expect(plan.send).toBe(false);
      if (!plan.send) {
        expect(plan.code).toBe('REASON_EXPLANATION_REQUIRED');
        expect(plan.message).toMatch(/empty or only spaces|meaningful explanation/i);
      }
    }
  });

  it('blocks 9 characters after trim; accepts exactly 10 (P2-120b)', () => {
    const nine = '123456789';
    const ten = '1234567890';
    expect(Array.from(nine.trim()).length).toBe(REOPEN_OTHER_MIN_LENGTH - 1);
    expect(Array.from(ten.trim()).length).toBe(REOPEN_OTHER_MIN_LENGTH);

    const blockNine = planSessionReopen({
      roles: ['school_admin'],
      sessionId: 's1',
      sessionStatus: 'closed',
      serverVersion: 4,
      reason: REOPEN_REASON_OTHER,
      otherExplanation: nine,
    });
    expect(blockNine.send).toBe(false);
    if (!blockNine.send) {
      expect(blockNine.code).toBe('REASON_EXPLANATION_REQUIRED');
      expect(blockNine.message).toMatch(/9 characters after trimming/);
    }

    const okTen = planSessionReopen({
      roles: ['school_admin'],
      sessionId: 's1',
      sessionStatus: 'closed',
      serverVersion: 4,
      reason: REOPEN_REASON_OTHER,
      otherExplanation: ten,
    });
    expect(okTen.send).toBe(true);
    if (okTen.send) {
      expect(okTen.body).toEqual({
        expectedVersion: 4,
        reason: REOPEN_REASON_OTHER,
        reasonExplanation: ten,
      });
    }
  });

  it('whitespace padding: trim decides length (padded 9 blocked; padded 10 accepted)', () => {
    const paddedNine = '   123456789   ';
    const paddedTen = '   1234567890   ';
    expect(Array.from(paddedNine.trim()).length).toBe(9);
    expect(Array.from(paddedTen.trim()).length).toBe(10);

    const block = planSessionReopen({
      roles: ['school_admin'],
      sessionId: 's1',
      sessionStatus: 'closed',
      serverVersion: 4,
      reason: REOPEN_REASON_OTHER,
      otherExplanation: paddedNine,
    });
    expect(block.send).toBe(false);
    if (!block.send) expect(block.code).toBe('REASON_EXPLANATION_REQUIRED');

    const ok = planSessionReopen({
      roles: ['school_admin'],
      sessionId: 's1',
      sessionStatus: 'closed',
      serverVersion: 4,
      reason: REOPEN_REASON_OTHER,
      otherExplanation: paddedTen,
    });
    expect(ok.send).toBe(true);
    if (ok.send) {
      expect(ok.body).toEqual({
        expectedVersion: 4,
        reason: REOPEN_REASON_OTHER,
        reasonExplanation: '1234567890',
      });
    }
  });

  it('blocks 501-character input; accepts exactly 500 (P2-120b maxLength)', () => {
    const exact500 = 'x'.repeat(ACK_TEXT_MAX_LENGTH);
    const over501 = 'x'.repeat(ACK_TEXT_MAX_LENGTH + 1);
    expect(Array.from(exact500).length).toBe(500);
    expect(Array.from(over501).length).toBe(501);

    const ok = planSessionReopen({
      roles: ['school_admin'],
      sessionId: 's1',
      sessionStatus: 'closed',
      serverVersion: 4,
      reason: REOPEN_REASON_OTHER,
      otherExplanation: exact500,
    });
    expect(ok.send).toBe(true);
    if (ok.send) {
      expect(ok.body).toEqual({
        expectedVersion: 4,
        reason: REOPEN_REASON_OTHER,
        reasonExplanation: exact500,
      });
    }

    const block = planSessionReopen({
      roles: ['school_admin'],
      sessionId: 's1',
      sessionStatus: 'closed',
      serverVersion: 4,
      reason: REOPEN_REASON_OTHER,
      otherExplanation: over501,
    });
    expect(block.send).toBe(false);
    if (!block.send) {
      expect(block.code).toBe('REASON_EXPLANATION_REQUIRED');
      expect(block.message).toMatch(/501 characters; the limit is 500/);
    }
  });

  it('sends reason=Other with reasonExplanation field (P2-120b); never substitutes explanation for enum', () => {
    const expl = 'Late bus reconciliation needs an audited reopen today';
    const resolved = resolveReopenReason(REOPEN_REASON_OTHER, expl);
    expect(resolved.ok).toBe(true);
    if (resolved.ok) {
      expect(resolved.reason).toBe(REOPEN_REASON_OTHER);
      expect(resolved.reasonExplanation).toBe(expl);
    }
    const plan = planSessionReopen({
      roles: ['school_admin'],
      sessionId: 's1',
      sessionStatus: 'closed',
      serverVersion: 7,
      reason: REOPEN_REASON_OTHER,
      otherExplanation: `  ${expl}  `,
    });
    expect(plan.send).toBe(true);
    if (plan.send) {
      expect(plan.body).toEqual({
        expectedVersion: 7,
        reason: REOPEN_REASON_OTHER,
        reasonExplanation: expl,
      });
    }
  });

  it('panel: Other reveals explanation; submit blocked until meaningful; then sends explanation', () => {
    const onReopen = vi.fn();
    const ui = mount(
      createElement(SessionClosePanel, {
        roles: ['school_admin'],
        session: session('closed', 5),
        onReopen,
      }),
    );
    expect(ui.q('reopen-other-explanation')).toBeNull();
    choose(ui.q('reopen-reason'), REOPEN_REASON_OTHER);
    expect(ui.q('reopen-other-explanation')).toBeTruthy();
    expect((ui.q('reopen-session') as HTMLButtonElement).disabled).toBe(true);
    expect(ui.q('session-reopen-block')?.textContent).toMatch(/REASON_EXPLANATION_REQUIRED/);
    type(ui.q('reopen-other-explanation'), 'Needs audited follow-up after late reconciliation');
    expect((ui.q('reopen-session') as HTMLButtonElement).disabled).toBe(false);
    act(() => (ui.q('reopen-session') as HTMLButtonElement).click());
    expect(onReopen).toHaveBeenCalledWith({
      sessionId: 'bbbb2222-2222-4222-8222-222222222299',
      body: {
        expectedVersion: 5,
        reason: REOPEN_REASON_OTHER,
        reasonExplanation: 'Needs audited follow-up after late reconciliation',
      },
    });
    ui.unmount();
  });

  it('never sends reopen for rcc_operator even with Other filled', () => {
    const plan = planSessionReopen({
      roles: ['rcc_operator', 'pickup_staff'],
      sessionId: 's1',
      sessionStatus: 'closed',
      serverVersion: 4,
      reason: REOPEN_REASON_OTHER,
      otherExplanation: 'A meaningful explanation that is long enough',
    });
    expect(plan.send).toBe(false);
    if (!plan.send) expect(plan.code).toBe('ROLE_DENIED');
  });
});

describe('P2-124 competing same-date session start refusal', () => {
  it('classifies non-version 409 as a session-start refusal', () => {
    expect(isSessionStartRefusal(409, 'SESSION_DATE_ACTIVE')).toBe(true);
    expect(isSessionStartRefusal(409, 'INVALID_STATE')).toBe(true);
    expect(isSessionStartRefusal(409, 'ALREADY_ACTIVE')).toBe(true);
    expect(isSessionStartRefusal(409, 'STALE_VERSION')).toBe(false);
    expect(isSessionStartRefusal(409, 'VERSION_CONFLICT')).toBe(false);
    expect(isSessionStartRefusal(403, 'ROLE_DENIED')).toBe(false);
  });

  it('formats CODE: plain words (server detail) and points to audited reopen, not a replacement', () => {
    const text = explainCompetingSessionRefusal(
      'SESSION_DATE_ACTIVE',
      'active session already exists for 2026-11-07',
    );
    expect(text.startsWith('SESSION_DATE_ACTIVE:')).toBe(true);
    expect(text).toContain('active session already exists for 2026-11-07');
    expect(text).toContain(COMPETING_SESSION_REOPEN_POINTER);
    expect(text).toMatch(/Do not open a replacement session/i);
    expect(text).toMatch(/audited reopen/i);
    // Security N-1: same append shape as explainServerCode
    expect(explainServerCode('SESSION_DATE_ACTIVE', 'active session already exists for 2026-11-07')).toContain(
      '(active session already exists for 2026-11-07)',
    );
  });
});

describe('P2-124 return-to-class scaffolding (route not in contract)', () => {
  it('marks release_authorized as candidate; never handed_over', () => {
    expect(isReturnToClassCandidate(dismissal('release_authorized'))).toBe(true);
    expect(isReturnToClassCandidate(dismissal('handed_over'))).toBe(false);
    expect(isReturnToClassCandidate(dismissal('ready_for_pickup'))).toBe(false);
    expect(isReturnToClassCandidate(dismissal('held'))).toBe(false);
  });

  it('P2-120a contract: plan sends exact body when fields valid (route in OpenAPI)', () => {
    expect(RETURN_TO_CLASS_ROUTE_IN_CONTRACT).toBe(true);
    const plan = planReturnToClass({
      dismissal: dismissal('release_authorized'),
      reason: 'Student returned to classroom after false match',
      responsibleStaffId: OAKRIDGE.actorTeacher,
      roles: ['pickup_staff', 'rcc_operator'],
    });
    expect(plan.send).toBe(true);
    if (plan.send) {
      expect(plan.body).toEqual({
        expectedVersion: 3,
        reason: 'Student returned to classroom after false match',
        responsibleStaffId: OAKRIDGE.actorTeacher,
      });
      expect(plan.path).toContain('/return-to-class');
    }
  });

  it('handed_over is hard-blocked even if fields are filled', () => {
    const plan = planReturnToClass({
      dismissal: dismissal('handed_over'),
      reason: 'should not matter',
      responsibleStaffId: OAKRIDGE.actorTeacher,
    });
    expect(plan.send).toBe(false);
    if (!plan.send) expect(plan.code).toBe('HANDED_OVER');
  });

  it('BatchCard offers Return to class on release_authorized (form+submit); never enables on handed_over', () => {
    const onReturn = vi.fn();
    const d = dismissal('release_authorized');
    const ui = mount(
      createElement(BatchCard, {
        batch: batch(),
        visits: [visit()],
        dismissals: [d],
        actionPhase: 'idle' as const,
        highImpactDisabled: false,
        onStage: () => undefined,
        onAuthorizeExit: () => undefined,
        onHoldBatch: () => undefined,
        onHoldDismissal: () => undefined,
        onRetainDismissal: () => undefined,
        onReturnToClass: onReturn,
        onAdvanceDismissal: () => undefined,
        onDemoStale: () => undefined,
      }),
    );
    const btnWrap = ui.q(`return-to-class-${d.dismissalId}`);
    expect(btnWrap).toBeTruthy();
    const btn = btnWrap!.querySelector('button') as HTMLButtonElement;
    expect(btn.disabled).toBe(false);
    expect(ui.q(`return-to-class-gap-${d.dismissalId}`)?.textContent).toMatch(/P2-123d/);
    act(() => btn.click());
    type(ui.q(`return-reason-${d.dismissalId}`), 'False vehicle match — return to class');
    choose(ui.q(`return-staff-${d.dismissalId}`), OAKRIDGE.actorTeacher);
    const submit = Array.from(ui.host.querySelectorAll('button.chip')).find((b) =>
      b.textContent?.includes('Submit return to class'),
    ) as HTMLButtonElement;
    expect(submit.disabled).toBe(false);
    act(() => submit.click());
    expect(onReturn).toHaveBeenCalledWith({
      dismissal: expect.objectContaining({ dismissalId: d.dismissalId, state: 'release_authorized' }),
      reason: 'False vehicle match — return to class',
      responsibleStaffId: OAKRIDGE.actorTeacher,
    });
    ui.unmount();

    const handed = dismissal('handed_over');
    const ui2 = mount(
      createElement(BatchCard, {
        batch: batch(),
        visits: [visit()],
        dismissals: [handed],
        actionPhase: 'idle' as const,
        highImpactDisabled: false,
        onStage: () => undefined,
        onAuthorizeExit: () => undefined,
        onHoldBatch: () => undefined,
        onHoldDismissal: () => undefined,
        onRetainDismissal: () => undefined,
        onAdvanceDismissal: () => undefined,
        onDemoStale: () => undefined,
      }),
    );
    const wrap2 = ui2.q(`return-to-class-${handed.dismissalId}`);
    expect(wrap2).toBeTruthy();
    expect((wrap2!.querySelector('button') as HTMLButtonElement).disabled).toBe(true);
    expect((wrap2!.querySelector('button') as HTMLButtonElement).title).toMatch(/handed-over/i);
    ui2.unmount();
  });
});

describe('P2-124 absent / dismissed-another-way are dispositions, not releases', () => {
  it('does not count absent or dismissed_other_method as vehicle pickup releases', () => {
    expect(countsAsVehiclePickupRelease('handed_over')).toBe(true);
    expect(countsAsVehiclePickupRelease('release_authorized')).toBe(false);
    expect(countsAsVehiclePickupRelease('absent')).toBe(false);
    expect(countsAsVehiclePickupRelease('dismissed_other_method')).toBe(false);
    expect(isNonReleaseDisposition('absent')).toBe(true);
    expect(isNonReleaseDisposition('dismissed_other_method')).toBe(true);
    expect(
      countVehiclePickupReleases(['handed_over', 'absent', 'dismissed_other_method', 'release_authorized']),
    ).toBe(1);
  });

  it('absent / dismissed_other are not available for car pickup', () => {
    expect(isAvailableForCarPickup('absent')).toBe(false);
    expect(isAvailableForCarPickup('dismissed_other_method')).toBe(false);
    expect(isAvailableForCarPickup('ready_for_pickup')).toBe(true);
    expect(isAvailableForCarPickup('release_authorized')).toBe(true);
    expect(isAvailableForCarPickup('handed_over')).toBe(false);
  });

  it('BatchCard marks absent row unavailable for car pickup and does not offer Advance', () => {
    const d = dismissal('absent');
    const ui = mount(
      createElement(BatchCard, {
        batch: batch(),
        visits: [visit()],
        dismissals: [d],
        actionPhase: 'idle' as const,
        highImpactDisabled: false,
        onStage: () => undefined,
        onAuthorizeExit: () => undefined,
        onHoldBatch: () => undefined,
        onHoldDismissal: () => undefined,
        onRetainDismissal: () => undefined,
        onAdvanceDismissal: () => undefined,
        onDemoStale: () => undefined,
      }),
    );
    const row = ui.q(`batch-outcome-${d.dismissalId}`);
    expect(row?.getAttribute('data-car-pickup')).toBe('unavailable');
    expect(row?.getAttribute('data-counts-as-release')).toBe('no');
    expect(row?.textContent).toMatch(/disposition/i);
    expect(ui.q(`batch-disposition-absent-${d.dismissalId}`)?.textContent).toMatch(/not a vehicle pickup release/i);
    expect(row?.querySelector('button.chip')?.textContent ?? '').not.toMatch(/Advance handoff/);
    ui.unmount();
  });
});

describe('P2-124 Hold/Retain: Retain collects fields; neither reads as collected', () => {
  it('buildRetainDismissalBody requires reason, staff, safe disposition', () => {
    expect(
      buildRetainDismissalBody({
        expectedVersion: 1,
        reason: '',
        responsibleStaffId: OAKRIDGE.actorRcc,
        safeDisposition: 'office_supervised',
      }).ok,
    ).toBe(false);
    expect(
      buildRetainDismissalBody({
        expectedVersion: 1,
        reason: 'Waiting in office',
        responsibleStaffId: '',
        safeDisposition: 'office_supervised',
      }).ok,
    ).toBe(false);
    expect(
      buildRetainDismissalBody({
        expectedVersion: 1,
        reason: 'Waiting in office',
        responsibleStaffId: OAKRIDGE.actorRcc,
        safeDisposition: '',
      }).ok,
    ).toBe(false);
    const good = buildRetainDismissalBody({
      expectedVersion: 2,
      reason: 'Waiting in office',
      responsibleStaffId: OAKRIDGE.actorRcc,
      safeDisposition: 'office_supervised',
    });
    expect(good.ok).toBe(true);
    if (good.ok) {
      expect(good.body).toEqual({
        expectedVersion: 2,
        reason: 'Waiting in office',
        responsibleStaffId: OAKRIDGE.actorRcc,
        safeDisposition: 'office_supervised',
      });
    }
  });

  it('Hold and Retain never read as collected', () => {
    expect(holdReadsAsCollected(dismissal('held'))).toBe(false);
    expect(retainReadsAsCollected(dismissal('dismissed_other_method', { disposition: 'retained' }))).toBe(
      false,
    );
  });

  it('BatchCard Retain form collects fields before calling onRetainDismissal', () => {
    const onRetain = vi.fn();
    const d = dismissal('staging_requested');
    const ui = mount(
      createElement(BatchCard, {
        batch: batch(),
        visits: [visit()],
        dismissals: [d],
        actionPhase: 'idle' as const,
        highImpactDisabled: false,
        onStage: () => undefined,
        onAuthorizeExit: () => undefined,
        onHoldBatch: () => undefined,
        onHoldDismissal: () => undefined,
        onRetainDismissal: onRetain,
        onAdvanceDismissal: () => undefined,
        onDemoStale: () => undefined,
      }),
    );
    // Open retain form via the Retain chip (second-to-relevant chip)
    const chips = Array.from(ui.host.querySelectorAll('button.chip')) as HTMLButtonElement[];
    const retainChip = chips.find((b) => b.textContent?.includes('Retain'));
    expect(retainChip).toBeTruthy();
    act(() => retainChip!.click());
    expect(ui.q(`retain-form-${d.dismissalId}`)).toBeTruthy();
    type(ui.q(`retain-reason-${d.dismissalId}`), 'Guardian delayed — office wait');
    choose(ui.q(`retain-staff-${d.dismissalId}`), OAKRIDGE.actorTeacher);
    type(ui.q(`retain-safe-${d.dismissalId}`), 'office_supervised');
    const submit = Array.from(ui.host.querySelectorAll('button.chip')).find((b) =>
      b.textContent?.includes('Submit retain'),
    ) as HTMLButtonElement;
    expect(submit.disabled).toBe(false);
    act(() => submit.click());
    expect(onRetain).toHaveBeenCalledTimes(1);
    const arg = onRetain.mock.calls[0]![0] as RetainDismissalRequest;
    expect(arg.reason).toBe('Guardian delayed — office wait');
    expect(arg.responsibleStaffId).toBe(OAKRIDGE.actorTeacher);
    expect(arg.safeDisposition).toBe('office_supervised');
    expect(arg.dismissal.dismissalId).toBe(d.dismissalId);
    ui.unmount();
  });
});

describe('P2-124 Security N-1 unchanged', () => {
  it('explainServerCode still appends the raw server message in parentheses', () => {
    expect(explainServerCode('SESSION_DATE_ACTIVE', 'raw server detail here')).toBe(
      'SESSION_DATE_ACTIVE: An active session already exists for this school date. (raw server detail here)',
    );
    expect(explainServerCode('REASON_EXPLANATION_REQUIRED')).toMatch(/^REASON_EXPLANATION_REQUIRED: Other requires/);
    expect(explainServerCode('STUDENT_UNAVAILABLE')).toMatch(/not available for car pickup/i);
    expect(explainServerCode('HANDOFF_ALREADY_CONFIRMED')).toMatch(/Physical handoff already recorded/);
    expect(explainServerCode('TAKEOVER_NOT_ELIGIBLE')).toMatch(/can still complete/i);
  });
});

describe('P2-120a / ADR-013 code mapping (plain words)', () => {
  it('maps the five new codes via explainServerCode (Security N-1 append)', () => {
    expect(explainServerCode('SESSION_DATE_ACTIVE', 'detail')).toBe(
      'SESSION_DATE_ACTIVE: An active session already exists for this school date. (detail)',
    );
    expect(explainServerCode('REASON_EXPLANATION_REQUIRED', 'detail')).toBe(
      'REASON_EXPLANATION_REQUIRED: Other requires a meaningful explanation. (detail)',
    );
    expect(explainServerCode('STUDENT_UNAVAILABLE', 'detail')).toMatch(/^STUDENT_UNAVAILABLE: .* \(detail\)$/);
    expect(explainServerCode('HANDOFF_ALREADY_CONFIRMED', 'detail')).toBe(
      'HANDOFF_ALREADY_CONFIRMED: Physical handoff already recorded. (detail)',
    );
    expect(explainServerCode('TAKEOVER_NOT_ELIGIBLE', 'detail')).toBe(
      'TAKEOVER_NOT_ELIGIBLE: Delegate pass or release can still complete. (detail)',
    );
  });
});
