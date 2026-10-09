/**
 * P2-044 mocked tests (jsdom, no network). Real cloud-api coverage is in
 * apps/rcc/realapi/p2044.realapi.test.ts.
 */
import { createRoot } from 'react-dom/client';
import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import clientSource from '../api/client.ts?raw';
import { CloudApiClient, CloudApiError } from '../api/client.js';
import type { SecondaryApprovalDto, SessionDto } from '../api/types.js';
import { ExceptionCaseDetail } from '../components/ExceptionCaseDetail.js';
import { SessionClosePanel } from '../components/SessionClosePanel.js';
import {
  UNSUPPORTED_EXCEPTION_TYPES,
  classifyExceptionType,
  explainTargetMissing,
  planMismatchedVisitResolve,
} from './c3Actions.js';
import { EXCEPTION_TYPES, type ExceptionCaseView, type ExceptionType } from './exceptions.js';
import { buildDismissalHoldBody } from './holdBody.js';
import {
  EMPTY_EVIDENCE_REVISION,
  explainApprovalError,
  foldApprovals,
  planSecondaryApproval,
} from './secondaryApproval.js';
import {
  NEXT_FOLLOW_UPS,
  REMAINING_OPEN_REASONS,
  REOPEN_REASONS,
  explainSessionError,
  planSessionClose,
  planSessionReopen,
} from './sessionClose.js';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const SCHOOL = '22222222-2222-4222-8222-222222222201';
const ADMIN = '33333333-3333-4333-8333-333333333302';
const OAK_RCC = '33333333-3333-4333-8333-333333333301';
const OP_A = '33333333-3333-4333-8333-333333334401';
const OP_B = '33333333-3333-4333-8333-333333334402';
const RECON = '0f0f0f0f-0000-4000-8000-000000004401';
const NON_ADMIN_ROLE_SETS = [
  ['rcc_operator', 'pickup_staff'],
  ['exception_operator'],
  ['pickup_staff'],
  ['classroom_staff'],
  ['enhanced_verifier'],
];

function view(type: ExceptionType, extra: Partial<ExceptionCaseView> = {}): ExceptionCaseView {
  return {
    exceptionId: 'case-1',
    schoolId: SCHOOL,
    sessionId: 'session-1',
    studentId: null,
    dismissalId: null,
    visitId: null,
    laneId: null,
    familyLabel: null,
    type,
    severity: 'high',
    status: 'in_progress',
    fullReason: 'Synthetic case.',
    displayReason: 'Synthetic case.',
    restrictionDetail: null,
    ownerName: 'Synthetic Owner',
    ownerUserId: OP_A,
    evidenceSummary: '',
    policySummary: '',
    priorActions: [],
    allowedResolutions: [],
    secondaryReviewerRequired: false,
    secondaryReviewerName: null,
    visitDisassociation: null,
    openedAt: null,
    source: 'exception_api',
    version: 3,
    ...extra,
  };
}

function mount(node: React.ReactNode) {
  const host = document.createElement('div');
  document.body.appendChild(host);
  const root = createRoot(host);
  act(() => root.render(node));
  return {
    host,
    q: (id: string) => host.querySelector(`[data-testid="${id}"]`),
    cleanup() {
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

function fetchStub(status: number, body: unknown) {
  const calls: Array<{ url: string; init: RequestInit }> = [];
  const fn = vi.fn(async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  });
  vi.stubGlobal('fetch', fn);
  return calls;
}

function client(actorId = ADMIN) {
  return new CloudApiClient({ baseUrl: 'http://127.0.0.1:9', actorId, schoolId: SCHOOL });
}

afterEach(() => {
  vi.unstubAllGlobals();
});

const session = (status: string, version: number | null): SessionDto => ({
  sessionId: 'session-1',
  schoolId: SCHOOL,
  schoolDate: '2026-10-09',
  mode: 'STANDARD',
  status,
  version: version as number,
});

describe('P2-044 session close/reopen (school_admin only)', () => {
  const ok = {
    sessionId: 'session-1',
    sessionStatus: 'active',
    serverVersion: 4,
    reconciliationReportId: RECON,
    unresolvedCaseIds: [] as string[],
    acknowledgements: [],
  };

  it('never sends close or reopen for any non-admin role, including rcc_operator and exception_operator', () => {
    for (const roles of NON_ADMIN_ROLE_SETS) {
      const close = planSessionClose({ ...ok, roles });
      expect(close.send).toBe(false);
      if (!close.send) expect(close.code).toBe('ROLE_DENIED');
      const reopen = planSessionReopen({
        roles,
        sessionId: 'session-1',
        sessionStatus: 'closed',
        serverVersion: 5,
        reason: REOPEN_REASONS[0],
      });
      expect(reopen.send).toBe(false);
      if (!reopen.send) expect(reopen.code).toBe('ROLE_DENIED');
    }
  });

  it('uses only the server version and blocks VERSION_REQUIRED without one', () => {
    for (const serverVersion of [null, undefined, 0]) {
      const plan = planSessionClose({ ...ok, roles: ['school_admin'], serverVersion });
      expect(plan.send).toBe(false);
      if (!plan.send) {
        expect(plan.code).toBe('VERSION_REQUIRED');
        expect(plan.message).toMatch(/VERSION_REQUIRED/);
      }
    }
    const plan = planSessionClose({ ...ok, roles: ['school_admin'] });
    expect(plan.send).toBe(true);
    if (plan.send) {
      expect(plan.body).toEqual({
        expectedVersion: 4,
        reconciliationReportId: RECON,
        unresolvedCaseAcknowledgements: [],
      });
      expect(plan.path).toBe('/v1/sessions/session-1/close');
    }
  });

  it('needs a reconciliation report id and a fixed-choice acknowledgement for each unresolved case', () => {
    const noRecon = planSessionClose({ ...ok, roles: ['school_admin'], reconciliationReportId: '' });
    expect(noRecon.send).toBe(false);
    if (!noRecon.send) expect(noRecon.code).toBe('RECONCILIATION_REPORT_ID_REQUIRED');
    const missingAck = planSessionClose({ ...ok, roles: ['school_admin'], unresolvedCaseIds: ['c1'] });
    expect(missingAck.send).toBe(false);
    if (!missingAck.send) expect(missingAck.code).toBe('ACKNOWLEDGEMENT_INCOMPLETE');
    const freeText = planSessionClose({
      ...ok,
      roles: ['school_admin'],
      unresolvedCaseIds: ['c1'],
      acknowledgements: [{ caseId: 'c1', reasonForRemainingOpen: 'free narrative', nextFollowUp: NEXT_FOLLOW_UPS[0] }],
    });
    expect(freeText.send).toBe(false);
    const good = planSessionClose({
      ...ok,
      roles: ['school_admin'],
      unresolvedCaseIds: ['c1'],
      acknowledgements: [
        { caseId: 'c1', reasonForRemainingOpen: REMAINING_OPEN_REASONS[1], nextFollowUp: NEXT_FOLLOW_UPS[0] },
      ],
    });
    expect(good.send).toBe(true);
    if (good.send) {
      expect(Object.keys(good.body).sort()).toEqual([
        'expectedVersion',
        'reconciliationReportId',
        'unresolvedCaseAcknowledgements',
      ]);
      expect(Object.keys(good.body.unresolvedCaseAcknowledgements[0]!).sort()).toEqual([
        'caseId',
        'nextFollowUp',
        'reasonForRemainingOpen',
      ]);
    }
  });

  it('requires a reopen reason and a closed session', () => {
    const base = { roles: ['school_admin'], sessionId: 'session-1', sessionStatus: 'closed', serverVersion: 5 };
    const none = planSessionReopen({ ...base, reason: '' });
    expect(none.send).toBe(false);
    if (!none.send) expect(none.code).toBe('REASON_REQUIRED');
    const notClosed = planSessionReopen({ ...base, sessionStatus: 'active', reason: REOPEN_REASONS[0] });
    expect(notClosed.send).toBe(false);
    if (!notClosed.send) expect(notClosed.code).toBe('NOT_CLOSED');
    const noVersion = planSessionReopen({ ...base, serverVersion: null, reason: REOPEN_REASONS[0] });
    expect(noVersion.send).toBe(false);
    if (!noVersion.send) expect(noVersion.code).toBe('VERSION_REQUIRED');
    const good = planSessionReopen({ ...base, reason: REOPEN_REASONS[1] });
    expect(good.send).toBe(true);
    if (good.send) expect(good.body).toEqual({ expectedVersion: 5, reason: REOPEN_REASONS[1] });
  });

  it('shows every server 409 requirement code by name', () => {
    for (const code of [
      'DISPOSITION_INCOMPLETE',
      'HELD_STAFF_REQUIRED',
      'RECONCILIATION_INCOMPLETE',
      'ACKNOWLEDGEMENT_INCOMPLETE',
      'STALE_VERSION',
      'VERSION_REQUIRED',
      'ALREADY_CLOSED',
      'NOT_CLOSED',
      'IDEMPOTENCY_CONFLICT',
    ]) {
      const text = explainSessionError(code, 'server detail');
      expect(text.startsWith(`${code}: `)).toBe(true);
      expect(text).not.toMatch(/The server refused the request/);
    }
  });

  it('panel: admin fills fixed choices and sends the server version; rcc_operator panel stays disabled', () => {
    const onClose = vi.fn();
    const onReopen = vi.fn();
    const open = view('unknown_tag', { exceptionId: 'case-open' });
    const admin = mount(
      <SessionClosePanel
        roles={['school_admin']}
        session={session('active', 7)}
        cases={[open, view('unknown_tag', { exceptionId: 'case-done', status: 'resolved' })]}
        onClose={onClose}
        onReopen={onReopen}
        result="STALE_VERSION: The session changed since it was loaded."
      />,
    );
    expect((admin.q('close-session') as HTMLButtonElement).disabled).toBe(true);
    expect(admin.q('session-close-block')?.textContent).toMatch(/reconciliation report id/);
    type(admin.q('recon-id'), RECON);
    expect(admin.q('session-close-block')?.textContent).toMatch(/ACKNOWLEDGEMENT_INCOMPLETE/);
    expect(admin.q('ack-reason-case-done')).toBeNull();
    choose(admin.q('ack-reason-case-open'), REMAINING_OPEN_REASONS[0]);
    choose(admin.q('ack-followup-case-open'), NEXT_FOLLOW_UPS[2]);
    expect((admin.q('close-session') as HTMLButtonElement).disabled).toBe(false);
    act(() => (admin.q('close-session') as HTMLButtonElement).click());
    expect(onClose).toHaveBeenCalledWith({
      sessionId: 'session-1',
      body: {
        expectedVersion: 7,
        reconciliationReportId: RECON,
        unresolvedCaseAcknowledgements: [
          { caseId: 'case-open', reasonForRemainingOpen: REMAINING_OPEN_REASONS[0], nextFollowUp: NEXT_FOLLOW_UPS[2] },
        ],
      },
    });
    expect(admin.q('session-reopen-block')?.textContent).toMatch(/NOT_CLOSED/);
    expect(admin.q('session-result')?.textContent).toMatch(/STALE_VERSION/);
    expect(admin.host.querySelector('textarea')).toBeNull();
    admin.cleanup();

    const closed = mount(
      <SessionClosePanel roles={['school_admin']} session={session('closed', 8)} onReopen={onReopen} />,
    );
    expect((closed.q('reopen-session') as HTMLButtonElement).disabled).toBe(true);
    expect(closed.q('session-reopen-block')?.textContent).toMatch(/REASON_REQUIRED/);
    choose(closed.q('reopen-reason'), REOPEN_REASONS[2]);
    act(() => (closed.q('reopen-session') as HTMLButtonElement).click());
    expect(onReopen).toHaveBeenCalledWith({
      sessionId: 'session-1',
      body: { expectedVersion: 8, reason: REOPEN_REASONS[2] },
    });
    expect(closed.q('session-close-block')?.textContent).toMatch(/ALREADY_CLOSED/);
    closed.cleanup();

    for (const roles of NON_ADMIN_ROLE_SETS) {
      const rcc = mount(<SessionClosePanel roles={roles} session={session('closed', 8)} onClose={onClose} onReopen={onReopen} />);
      expect((rcc.q('close-session') as HTMLButtonElement).disabled).toBe(true);
      expect((rcc.q('reopen-session') as HTMLButtonElement).disabled).toBe(true);
      expect(rcc.q('recon-id')).toBeNull();
      expect(rcc.q('reopen-reason')).toBeNull();
      rcc.cleanup();
    }
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onReopen).toHaveBeenCalledTimes(1);
  });

  it('client: close/reopen hit the P2-042 routes with Bearer, X-School-Id, Idempotency-Key and surface 409 codes', async () => {
    const calls = fetchStub(409, { code: 'HELD_STAFF_REQUIRED', message: 'Held dismissal needs named responsible staff' });
    await expect(
      client().closeSession('session-1', {
        expectedVersion: 4,
        reconciliationReportId: RECON,
        unresolvedCaseAcknowledgements: [],
      }),
    ).rejects.toMatchObject({ status: 409, code: 'HELD_STAFF_REQUIRED' });
    expect(calls[0]!.url).toBe('http://127.0.0.1:9/v1/sessions/session-1/close');
    const headers = calls[0]!.init.headers as Record<string, string>;
    expect(headers.Authorization).toMatch(/^Bearer [\w-]+\.[\w-]+\.[\w-]+$/);
    expect(headers['X-School-Id']).toBe(SCHOOL);
    expect(headers['Idempotency-Key']).toBeTruthy();
    expect(calls[0]!.url).not.toMatch(/token|access_token/);
    vi.unstubAllGlobals();
    const reopenCalls = fetchStub(409, { code: 'VERSION_REQUIRED', message: 'expectedVersion is required' });
    const err = await client()
      .reopenSession('session-1', { expectedVersion: 5, reason: REOPEN_REASONS[0] })
      .catch((e: unknown) => e);
    expect(err).toBeInstanceOf(CloudApiError);
    expect((err as CloudApiError).code).toBe('VERSION_REQUIRED');
    expect(reopenCalls[0]!.url).toBe('http://127.0.0.1:9/v1/sessions/session-1/reopen');
    expect(JSON.parse(String(reopenCalls[0]!.init.body))).toEqual({ expectedVersion: 5, reason: REOPEN_REASONS[0] });
  });
});

describe('P2-044 secondary approval', () => {
  const base = {
    roles: ['exception_operator'],
    actorId: OP_B,
    type: 'staff_disagreement' as ExceptionType,
    exceptionId: 'case-1',
    status: 'in_progress',
    serverVersion: 3,
    ownerUserId: OP_A,
    proposedResolution: 'retain_missing_student',
  };

  it('sends as the signed-in reviewer with empty evidence and no reviewer field', () => {
    const plan = planSecondaryApproval(base);
    expect(plan.send).toBe(true);
    if (plan.send) {
      expect(plan.body).toEqual({
        expectedVersion: 3,
        proposedResolution: 'retain_missing_student',
        evidenceRevision: EMPTY_EVIDENCE_REVISION,
        evidenceIds: [],
      });
      expect(plan.path).toBe('/v1/exceptions/case-1/secondary-approvals');
      expect(JSON.stringify(plan.body)).not.toMatch(/reviewer|breakGlass|custody|narrative/i);
    }
    const admin = planSecondaryApproval({ ...base, roles: ['school_admin'], type: 'custody_restriction' });
    expect(admin.send).toBe(true);
  });

  it('blocks self-approval, wrong roles, other types, missing version, and evidence ids', () => {
    const self = planSecondaryApproval({ ...base, actorId: OP_A });
    expect(self.send).toBe(false);
    if (!self.send) expect(self.code).toBe('SELF_APPROVAL_FORBIDDEN');
    for (const roles of [['rcc_operator', 'pickup_staff'], ['pickup_staff'], ['classroom_staff']]) {
      const plan = planSecondaryApproval({ ...base, roles, actorId: OAK_RCC });
      expect(plan.send).toBe(false);
      if (!plan.send) expect(plan.code).toBe('ROLE_DENIED');
    }
    for (const t of EXCEPTION_TYPES.filter((x) => x !== 'custody_restriction' && x !== 'staff_disagreement')) {
      const plan = planSecondaryApproval({ ...base, type: t });
      expect(plan.send).toBe(false);
      if (!plan.send) expect(plan.code).toBe('SECONDARY_REVIEW_NOT_APPLICABLE');
    }
    const noVersion = planSecondaryApproval({ ...base, serverVersion: null });
    expect(noVersion.send).toBe(false);
    if (!noVersion.send) expect(noVersion.code).toBe('VERSION_REQUIRED');
    const evidence = planSecondaryApproval({ ...base, evidenceIds: ['ev-1'] });
    expect(evidence.send).toBe(false);
    if (!evidence.send) expect(evidence.code).toBe('EVIDENCE_REGISTRY_UNAVAILABLE');
    const forbidden = planSecondaryApproval({ ...base, proposedResolution: 'mark_collected' });
    expect(forbidden.send).toBe(false);
  });

  it('shows SELF_APPROVAL_FORBIDDEN, NO_ELIGIBLE_REVIEWER, and SECONDARY_APPROVAL_INVALID by name', () => {
    for (const code of ['SELF_APPROVAL_FORBIDDEN', 'NO_ELIGIBLE_REVIEWER', 'SECONDARY_APPROVAL_INVALID', 'STALE_VERSION', 'VERSION_REQUIRED']) {
      const text = explainApprovalError(code);
      expect(text.startsWith(`${code}: `)).toBe(true);
      expect(text).not.toMatch(/The server refused the approval/);
    }
  });

  it('marks an earlier approval invalidated when a later one has a different proposal digest', () => {
    const first: SecondaryApprovalDto = {
      approvalId: 'a1',
      exceptionId: 'case-1',
      exceptionType: 'staff_disagreement',
      reviewerUserId: OP_B,
      reviewerRole: 'exception_operator',
      proposerUserId: OP_A,
      proposedResolution: 'retain_missing_student',
      evidenceRevision: 'evidence:none',
      proposalDigest: 'digest-1',
      approvedAt: '2026-10-09T17:00:00.000Z',
      valid: true,
      authorizesResolution: false,
      c3Action: 'unsupported',
      clearsHold: false,
      breakGlass: false,
    };
    const same = foldApprovals(foldApprovals([], first), { ...first, approvalId: 'a2' });
    expect(same.map((row) => row.valid)).toEqual([true, true]);
    const changed = foldApprovals(foldApprovals([], first), {
      ...first,
      approvalId: 'a3',
      reviewerUserId: ADMIN,
      reviewerRole: 'school_admin',
      proposedResolution: 'reconcile_duplicate_visit',
      proposalDigest: 'digest-2',
    });
    expect(changed.map((row) => [row.approval.approvalId, row.valid])).toEqual([
      ['a1', false],
      ['a3', true],
    ]);
    const other = foldApprovals(changed, { ...first, approvalId: 'a4', exceptionId: 'case-2', proposalDigest: 'digest-9' });
    expect(other.find((row) => row.approval.approvalId === 'a3')!.valid).toBe(true);

    const detail = mount(
      <ExceptionCaseDetail
        item={view('staff_disagreement', { secondaryReviewerRequired: true, secondaryReviewerName: 'Pat Synthetic' })}
        roles={['exception_operator']}
        actorId={OP_B}
        disabled={false}
        phase="idle"
        onDisassociate={() => undefined}
        approvals={changed}
      />,
    );
    const rows = [...detail.host.querySelectorAll('[data-testid="approval-row"]')];
    expect(rows.map((row) => row.getAttribute('data-valid'))).toEqual(['false', 'true']);
    expect(rows[0]!.textContent).toMatch(/^Invalidated/);
    expect(rows[1]!.textContent).toMatch(/does not authorize a resolution/);
    detail.cleanup();
  });

  it('never shows a named reviewer as approval and only enables approval for a different eligible person', () => {
    const onApprove = vi.fn();
    const named = view('staff_disagreement', {
      secondaryReviewerRequired: true,
      secondaryReviewerName: 'Pat Synthetic',
      secondaryReviewerUserId: OP_B,
    } as Partial<ExceptionCaseView>);
    const asOwner = mount(
      <ExceptionCaseDetail item={named} roles={['exception_operator']} actorId={OP_A} disabled={false} phase="idle" onDisassociate={() => undefined} onApprove={onApprove} />,
    );
    expect(asOwner.q('reviewer-note')?.textContent).toMatch(/Naming a reviewer is not approval/);
    expect(asOwner.q('approval-ledger')).toBeNull();
    choose(asOwner.q('approval-proposal'), 'retain_missing_student');
    expect((asOwner.q('approve-secondary') as HTMLButtonElement).disabled).toBe(true);
    expect(asOwner.q('approval-block')?.textContent).toMatch(/SELF_APPROVAL_FORBIDDEN/);
    expect(asOwner.host.textContent).not.toMatch(/\bapproved\b/i);
    asOwner.cleanup();

    const asReviewer = mount(
      <ExceptionCaseDetail item={named} roles={['exception_operator']} actorId={OP_B} disabled={false} phase="idle" onDisassociate={() => undefined} onApprove={onApprove} />,
    );
    expect((asReviewer.q('approve-secondary') as HTMLButtonElement).disabled).toBe(true);
    choose(asReviewer.q('approval-proposal'), 'retain_missing_student');
    act(() => (asReviewer.q('approve-secondary') as HTMLButtonElement).click());
    expect(onApprove).toHaveBeenCalledWith('retain_missing_student');
    asReviewer.cleanup();

    const oak = mount(
      <ExceptionCaseDetail item={named} roles={['rcc_operator', 'pickup_staff']} actorId={OAK_RCC} disabled={false} phase="idle" onDisassociate={() => undefined} onApprove={onApprove} />,
    );
    choose(oak.q('approval-proposal'), 'retain_missing_student');
    expect((oak.q('approve-secondary') as HTMLButtonElement).disabled).toBe(true);
    expect(oak.q('approval-block')?.textContent).toMatch(/ROLE_DENIED/);
    oak.cleanup();
    expect(onApprove).toHaveBeenCalledTimes(1);
  });

  it('client: posts to /secondary-approvals and surfaces NO_ELIGIBLE_REVIEWER', async () => {
    const calls = fetchStub(409, { code: 'NO_ELIGIBLE_REVIEWER', message: 'No other eligible reviewer' });
    await expect(
      client(OP_A).approveSecondary('case-1', {
        expectedVersion: 1,
        proposedResolution: 'retain_missing_student',
        evidenceRevision: EMPTY_EVIDENCE_REVISION,
        evidenceIds: [],
      }),
    ).rejects.toMatchObject({ status: 409, code: 'NO_ELIGIBLE_REVIEWER' });
    expect(calls[0]!.url).toBe('http://127.0.0.1:9/v1/exceptions/case-1/secondary-approvals');
    expect(calls[0]!.init.method).toBe('POST');
  });
});

describe('P2-044 mismatched_tag_plate disassociation and C3 codes', () => {
  it('reads visitDisassociation and says the observation was disassociated, not the exception resolved', () => {
    const item = view('mismatched_tag_plate', {
      visitId: 'visit-9',
      status: 'open',
      visitDisassociation: {
        disassociationId: 'dis-1',
        visitId: 'visit-9',
        actorId: OAK_RCC,
        disassociatedAt: '2026-10-09T17:05:00.000Z',
        resolvesException: false,
      },
    });
    const shown = mount(
      <ExceptionCaseDetail item={item} roles={['rcc_operator', 'pickup_staff']} disabled={false} phase="idle" onDisassociate={() => undefined} />,
    );
    const text = shown.q('visit-disassociated')?.textContent ?? '';
    expect(text).toMatch(/^Visit observation disassociated/);
    expect(text).toMatch(/The exception is not resolved; it remains Open/);
    expect(shown.q('case-status')?.textContent).toBe('Open');
    expect(shown.q('disassociate-visit')).toBeNull();
    expect(shown.host.textContent).not.toMatch(/exception (was |is )?resolved\b(?!;)/i);
    shown.cleanup();

    const fresh = mount(
      <ExceptionCaseDetail item={view('mismatched_tag_plate', { visitId: 'visit-9' })} roles={['rcc_operator', 'pickup_staff']} disabled={false} phase="idle" onDisassociate={() => undefined} />,
    );
    expect(fresh.q('disassociate-visit')?.textContent).toBe('Disassociate visit observation');
    expect(fresh.host.textContent).toMatch(/not exception resolution/);
    fresh.cleanup();
  });

  it('shows WORKFLOW_TARGET_MISSING with a visible reason and does not send', () => {
    const plan = planMismatchedVisitResolve({
      roles: ['exception_operator'],
      type: 'mismatched_tag_plate',
      visitId: 'visit-9',
      visitVersion: null,
    });
    expect(plan.send).toBe(false);
    if (!plan.send) {
      expect(plan.code).toBe('WORKFLOW_TARGET_MISSING');
      expect(plan.message).toMatch(/needs the case visit/);
    }
    const already = planMismatchedVisitResolve({
      roles: ['exception_operator'],
      type: 'mismatched_tag_plate',
      visitId: 'visit-9',
      visitVersion: 3,
      alreadyDisassociated: true,
    });
    expect(already.send).toBe(false);
    expect(explainTargetMissing('Case visit is exited and has no recorded disassociation')).toMatch(
      /^WORKFLOW_TARGET_MISSING: .*Case visit is exited.*The exception stays open\.$/,
    );
  });

  it('shows the server code for each intentionally blocked type with no executable control', () => {
    const expected: Record<string, [string, string]> = {
      unreadable_plate: ['EVIDENCE_REQUIRED', 'EVIDENCE_REGISTRY_UNAVAILABLE'],
      duplicate_active_visit: ['RESOLUTION_ACTION_BLOCKED', 'WORKFLOW_MISSING'],
      missing_student: ['RESOLUTION_ACTION_BLOCKED', 'WORKFLOW_MISSING'],
      invalid_qr: ['RESOLUTION_ACTION_BLOCKED', 'WORKFLOW_MISSING'],
      late_parent: ['RESOLUTION_ACTION_BLOCKED', 'WORKFLOW_MISSING'],
    };
    for (const [t, [code, block]] of Object.entries(expected)) {
      const row = classifyExceptionType(t as ExceptionType);
      expect(row.kind).toBe('blocked');
      if (row.kind === 'blocked') {
        expect(row.code).toBe(code);
        expect(row.blockCode).toBe(block);
      }
      const detail = mount(
        <ExceptionCaseDetail item={view(t as ExceptionType, { visitId: 'visit-1' })} roles={['exception_operator', 'school_admin']} actorId={OP_B} disabled={false} phase="idle" onDisassociate={() => undefined} />,
      );
      expect(detail.q('resolution-code')?.textContent).toBe(`${code} · ${block}`);
      expect(detail.q('resolution-blocked')?.textContent).toMatch(new RegExp(code));
      const enabled = [...detail.host.querySelectorAll('button')].filter((b) => !(b as HTMLButtonElement).disabled);
      expect(enabled).toHaveLength(0);
      detail.cleanup();
    }
  });

  it('shows RESOLUTION_NOT_ALLOWED for the six unsupported types', () => {
    for (const t of UNSUPPORTED_EXCEPTION_TYPES) {
      const row = classifyExceptionType(t);
      expect(row.kind).toBe('unsupported');
      const detail = mount(
        <ExceptionCaseDetail item={view(t)} roles={['exception_operator']} actorId={OP_B} disabled={false} phase="idle" onDisassociate={() => undefined} />,
      );
      expect(detail.q('resolution-unavailable')?.textContent).toMatch(/^RESOLUTION_NOT_ALLOWED/);
      expect(detail.q('disassociate-visit')).toBeNull();
      expect(detail.q('resolve-exception')).toBeNull();
      detail.cleanup();
    }
  });

  it('never calls guardian-only routes: the client has no revoke or pickup change-request call', () => {
    expect(clientSource).not.toMatch(/\/delegations\/[^'"`]*\/revoke/);
    expect(clientSource).not.toMatch(/change-requests/);
    const methods = Object.getOwnPropertyNames(CloudApiClient.prototype).join(' ');
    expect(methods).not.toMatch(/revoke|changeRequest/i);
  });
});

describe('P2-044 hold responsibleStaffId (optional)', () => {
  it('omits responsibleStaffId unless a staff id is given; no narrative key', () => {
    const plain = buildDismissalHoldBody({ expectedVersion: 2, reason: 'RCC operator hold' });
    expect(plain).toEqual({ ok: true, body: { expectedVersion: 2, reason: 'RCC operator hold' } });
    const empty = buildDismissalHoldBody({ expectedVersion: 2, responsibleStaffId: '  ' });
    expect(empty).toEqual({ ok: true, body: { expectedVersion: 2 } });
    const named = buildDismissalHoldBody({ expectedVersion: 2, responsibleStaffId: OP_A });
    expect(named).toEqual({ ok: true, body: { expectedVersion: 2, responsibleStaffId: OP_A } });
    const bad = buildDismissalHoldBody({ expectedVersion: 2, responsibleStaffId: 'Ms. Smith' });
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(bad.code).toBe('RESPONSIBLE_STAFF_INVALID');
  });

  it('client sends responsibleStaffId in the existing hold request only when present', async () => {
    const calls = fetchStub(200, { dismissalId: 'd1', responsibleStaffId: OP_A });
    await client(OAK_RCC).holdDismissal('d1', { expectedVersion: 1, reason: 'hold', responsibleStaffId: OP_A });
    await client(OAK_RCC).holdDismissal('d1', { expectedVersion: 1, reason: 'hold' });
    expect(calls[0]!.url).toBe('http://127.0.0.1:9/v1/dismissals/d1/hold');
    expect(JSON.parse(String(calls[0]!.init.body))).toEqual({ expectedVersion: 1, reason: 'hold', responsibleStaffId: OP_A });
    expect(JSON.parse(String(calls[1]!.init.body))).toEqual({ expectedVersion: 1, reason: 'hold' });
  });
});
