import { createRoot } from 'react-dom/client';
import { act } from 'react';
import { describe, expect, it } from 'vitest';
import { ExceptionCaseDetail } from '../components/ExceptionCaseDetail.js';
import { SessionClosePanel } from '../components/SessionClosePanel.js';
import { OAKRIDGE } from '../api/oakridge.js';
import {
  ACKNOWLEDGEMENT_COPY,
  classifyExceptionType,
  decideSessionClosure,
  planMismatchedVisitResolve,
  UNSUPPORTED_EXCEPTION_TYPES,
} from './c3Actions.js';
import { decideExceptionResolve, deriveExceptionsFromDismissals, type ExceptionCaseView, type ExceptionType } from './exceptions.js';
import type { DismissalDto } from '../api/types.js';

const dismissal: DismissalDto = {
  dismissalId: 'd-held',
  sessionId: OAKRIDGE.sessionOakEnhanced,
  schoolId: OAKRIDGE.schoolId,
  studentId: OAKRIDGE.studentJordan,
  visitId: null,
  state: 'held',
  releaseCommitId: null,
  version: 2,
};

function sample(type: ExceptionType, extra: Partial<ExceptionCaseView> = {}): ExceptionCaseView {
  const base = deriveExceptionsFromDismissals([dismissal])[0]!;
  return {
    ...base,
    type,
    secondaryReviewerRequired: false,
    secondaryReviewerName: null,
    restrictionDetail: 'synthetic custody story that must not render',
    fullReason: 'synthetic custody story that must not render',
    evidenceSummary: 'narrative evidence that must not render for custody',
    ...extra,
  };
}

function renderDetail(item: ExceptionCaseView, roles: string[]) {
  const host = document.createElement('div');
  document.body.appendChild(host);
  const root = createRoot(host);
  act(() => {
    root.render(
      <ExceptionCaseDetail
        item={item}
        roles={roles}
        disabled={false}
        phase="idle"
        onDisassociate={() => undefined}
      />,
    );
  });
  return {
    host,
    cleanup() {
      act(() => root.unmount());
      host.remove();
    },
  };
}

describe('P2-043 frozen C3 map', () => {
  it('offers no resolution action for the six unsupported types', () => {
    for (const type of UNSUPPORTED_EXCEPTION_TYPES) {
      expect(classifyExceptionType(type).kind).toBe('unsupported');
      const view = renderDetail(sample(type), ['exception_operator']);
      expect(view.host.querySelector('[data-testid="disassociate-visit"]')).toBeNull();
      expect(view.host.querySelector('[data-testid="resolve-exception"]')).toBeNull();
      if (type !== 'custody_restriction') {
        expect(view.host.querySelector('[data-testid="resolution-unavailable"]')?.textContent).toMatch(
          /No resolution action/,
        );
      }
      view.cleanup();
    }
  });

  it('shows E1 blocked status and owner only for custody_restriction', () => {
    const view = renderDetail(
      sample('custody_restriction', { ownerName: 'A. Rivera (synthetic)' }),
      ['school_admin'],
    );
    expect(view.host.querySelector('[data-testid="e1-blocked-status"]')?.textContent).toBe(
      'Release blocked',
    );
    expect(view.host.querySelector('[data-testid="e1-owner"]')?.textContent).toBe(
      'Responsible owner: A. Rivera (synthetic)',
    );
    expect(view.host.textContent).not.toMatch(/custody story|narrative evidence/i);
    expect(view.host.querySelector('textarea')).toBeNull();
    expect(view.host.querySelector('[data-testid="disassociate-visit"]')).toBeNull();
    view.cleanup();
  });

  it('blocks unreadable plate with both evidence codes and no executable control', () => {
    const plan = decideExceptionResolve({
      roles: ['exception_operator'],
      item: sample('unreadable_plate'),
      resolution: 'correct_misread_plate',
      reason: 'crop',
    });
    expect(plan.send).toBe(false);
    if (!plan.send) {
      expect(plan.code).toBe('EVIDENCE_REQUIRED');
      expect(plan.message).toMatch(/EVIDENCE_REGISTRY_UNAVAILABLE/);
      expect(plan.message).toMatch(/EVIDENCE_REQUIRED/);
    }
    const view = renderDetail(sample('unreadable_plate', { visitId: 'visit-1' }), ['exception_operator']);
    expect(view.host.querySelector('[data-testid="resolution-blocked"]')?.textContent).toMatch(
      /EVIDENCE_REGISTRY_UNAVAILABLE/,
    );
    expect(view.host.querySelector('[data-testid="resolution-blocked"]')?.textContent).toMatch(
      /EVIDENCE_REQUIRED/,
    );
    expect(view.host.querySelector('[data-testid="disassociate-visit"]')).toBeNull();
    const enabled = [...view.host.querySelectorAll('button')].filter(
      (button) => !(button as HTMLButtonElement).disabled,
    );
    expect(enabled).toHaveLength(0);
    view.cleanup();
  });

  it('blocks duplicate reconcile and missing-student retain as WORKFLOW_MISSING', () => {
    for (const [type, resolution] of [
      ['duplicate_active_visit', 'reconcile_duplicate_visit'],
      ['missing_student', 'retain_missing_student'],
    ] as const) {
      const plan = decideExceptionResolve({
        roles: ['exception_operator'],
        item: sample(type),
        resolution,
        reason: 'no',
      });
      expect(plan.send).toBe(false);
      if (!plan.send) {
        expect(plan.code).toBe('WORKFLOW_MISSING');
        expect(plan.message).toMatch(/WORKFLOW_MISSING/);
      }
      const view = renderDetail(sample(type), ['rcc_operator', 'pickup_staff']);
      expect(view.host.querySelector('[data-testid="resolution-blocked"]')?.textContent).toMatch(
        /WORKFLOW_MISSING/,
      );
      expect(view.host.querySelector('[data-testid="disassociate-visit"]')).toBeNull();
      view.cleanup();
    }
  });

  it('offers visit resolve only for mismatched tag/plate and omits evidence refs', () => {
    const oak = planMismatchedVisitResolve({
      roles: ['rcc_operator', 'pickup_staff'],
      type: 'mismatched_tag_plate',
      visitId: 'visit-9',
      visitVersion: 4,
    });
    expect(oak.send).toBe(true);
    if (oak.send) {
      expect(oak.path).toBe('/v1/visits/visit-9/resolve');
      expect(oak.body).toEqual({ expectedVersion: 4, unknown: true });
      expect(oak.body).not.toHaveProperty('evidenceRefs');
      expect(oak.body).not.toHaveProperty('selectedVehicleId');
    }
    const denied = decideExceptionResolve({
      roles: ['exception_operator'],
      item: sample('mismatched_tag_plate', { visitId: 'visit-9' }),
      resolution: 'disassociate_false_observation',
      reason: 'false read',
    });
    expect(denied.send).toBe(false);
    if (!denied.send) expect(denied.message).toMatch(/POST \/v1\/exceptions/);

    const refs = planMismatchedVisitResolve({
      roles: ['exception_operator'],
      type: 'mismatched_tag_plate',
      visitId: 'visit-9',
      visitVersion: 4,
      evidenceRefs: ['evidence-1'],
    });
    expect(refs.send).toBe(false);
    if (!refs.send) expect(refs.code).toBe('EVIDENCE_REGISTRY_UNAVAILABLE');

    const missing = planMismatchedVisitResolve({
      roles: ['exception_operator'],
      type: 'mismatched_tag_plate',
      visitId: null,
      visitVersion: null,
    });
    expect(missing.send).toBe(false);
    if (!missing.send) expect(missing.code).toBe('WORKFLOW_TARGET_MISSING');

    const shown = renderDetail(
      sample('mismatched_tag_plate', { visitId: 'visit-9' }),
      ['exception_operator'],
    );
    expect(shown.host.querySelector('[data-testid="disassociate-visit"]')).not.toBeNull();
    expect((shown.host.querySelector('[data-testid="disassociate-visit"]') as HTMLButtonElement).disabled).toBe(
      false,
    );
    shown.cleanup();

    const hidden = renderDetail(sample('mismatched_tag_plate', { visitId: null }), ['exception_operator']);
    expect(hidden.host.querySelector('[data-testid="disassociate-visit"]')).toBeNull();
    expect(hidden.host.textContent).toMatch(/WORKFLOW_TARGET_MISSING/);
    hidden.cleanup();
  });

  it('leaves invalid QR and late parent blocked because those routes are not RCC calls', () => {
    const qr = renderDetail(sample('invalid_qr', { visitId: null }), ['exception_operator']);
    expect(qr.host.textContent).toMatch(/POST \/v1\/delegations\/\{delegationId\}\/revoke/);
    expect(qr.host.textContent).toMatch(/guardian/);
    expect(qr.host.querySelector('[data-testid="disassociate-visit"]')).toBeNull();
    qr.cleanup();
    const late = renderDetail(sample('late_parent'), ['school_admin']);
    expect(late.host.textContent).toMatch(/POST \/v1\/pickup-plans\/\{studentId\}\/change-requests/);
    expect(late.host.textContent).toMatch(/not available to RCC/);
    expect(late.host.textContent).toMatch(/No late-parent endpoint/);
    expect(late.host.querySelector('[data-testid="disassociate-visit"]')).toBeNull();
    late.cleanup();
    const named = renderDetail(
      sample('staff_disagreement', { secondaryReviewerRequired: true, secondaryReviewerName: 'Pat Synthetic' }),
      ['exception_operator'],
    );
    expect(named.host.querySelector('[data-testid="reviewer-note"]')?.textContent).toMatch(
      /Naming a reviewer is not approval/,
    );
    expect(named.host.textContent).not.toMatch(/\bapproved\b/i);
    expect(named.host.querySelector('[data-testid="disassociate-visit"]')).toBeNull();
    named.cleanup();
  });

  it('keeps close and reopen school_admin-only and does not send', () => {
    expect(ACKNOWLEDGEMENT_COPY).not.toMatch(/hold is cleared|hold cleared|cleared a hold/i);
    expect(ACKNOWLEDGEMENT_COPY).not.toMatch(/case resolved|case is resolved/i);
    expect(ACKNOWLEDGEMENT_COPY).not.toMatch(/student collected|mark collected|marked collected/i);
    const rcc = decideSessionClosure({ roles: ['rcc_operator', 'pickup_staff'], action: 'close' });
    expect(rcc.send).toBe(false);
    expect(rcc.code).toBe('ROLE_DENIED');
    const admin = decideSessionClosure({ roles: ['school_admin'], action: 'reopen' });
    expect(admin.send).toBe(false);
    expect(admin.code).toBe('ENDPOINT_ABSENT');
    expect(admin.message).toMatch(/school_admin|contract-only|rcc_operator/);
    const host = document.createElement('div');
    document.body.appendChild(host);
    const root = createRoot(host);
    act(() => {
      root.render(<SessionClosePanel roles={['school_admin']} />);
    });
    expect(host.querySelector('[data-testid="session-ack"]')?.textContent).toBe(ACKNOWLEDGEMENT_COPY);
    for (const id of ['close-session', 'reopen-session']) {
      const button = host.querySelector(`[data-testid="${id}"]`) as HTMLButtonElement;
      expect(button.disabled).toBe(true);
    }
    act(() => root.unmount());
    host.remove();
  });

  it('does not let Oak rcc_operator send exception resolve', () => {
    expect(OAKRIDGE.actorRcc).toBe('33333333-3333-4333-8333-333333333301');
    const plan = decideExceptionResolve({
      roles: ['rcc_operator', 'pickup_staff'],
      item: sample('mismatched_tag_plate', { visitId: 'visit-9' }),
      resolution: 'disassociate_false_observation',
      reason: 'false read',
    });
    expect(plan.send).toBe(false);
    if (!plan.send) expect(plan.code).toBe('ROLE_DENIED');
  });
});
