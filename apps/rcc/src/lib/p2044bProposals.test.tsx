/**
 * P2-044b mocked tests (jsdom, no network): proposal → approval binding to the db97209 contract,
 * server-review rendering, readable reasons, nullable sessionId. Real cloud-api coverage is in
 * apps/rcc/realapi/p2044.realapi.test.ts.
 */
import { createRoot } from 'react-dom/client';
import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import clientSource from '../api/client.ts?raw';
import { CloudApiClient, CloudApiError } from '../api/client.js';
import type { SecondaryReviewDto } from '../api/types.js';
import { ExceptionCaseDetail } from '../components/ExceptionCaseDetail.js';
import { SecondaryApprovalPanel } from '../components/SecondaryApprovalPanel.js';
import { planMismatchedVisitResolve } from './c3Actions.js';
import { apiExceptionToView, type ExceptionCaseView, type ExceptionType } from './exceptions.js';
import {
  approvalStatusText,
  explainApprovalError,
  planResolutionProposal,
  planSecondaryApproval,
} from './secondaryApproval.js';
import { NON_CONFLICT_409, SERVER_CODE_COPY, explainServerCode, isRefusalNotConflict } from './serverCodes.js';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const SCHOOL = '22222222-2222-4222-8222-222222222201';
const ADMIN = '33333333-3333-4333-8333-333333333302';
const OAK_RCC = '33333333-3333-4333-8333-333333333301';
const OP_A = '33333333-3333-4333-8333-333333334401';
const OP_B = '33333333-3333-4333-8333-333333334402';
const SERVER_OWNED = ['proposedResolution', 'proposerUserId', 'proposalDigest', 'evidenceRevision', 'revision', 'evidenceIds'];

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
    ownerName: null,
    ownerUserId: null,
    evidenceSummary: '',
    policySummary: '',
    priorActions: [],
    allowedResolutions: [],
    secondaryReviewerRequired: true,
    secondaryReviewerName: 'Synthetic Named Reviewer',
    visitDisassociation: null,
    openedAt: null,
    source: 'exception_api',
    version: 3,
    ...extra,
  };
}

function review(extra: Partial<SecondaryReviewDto> = {}): SecondaryReviewDto {
  return {
    exceptionId: 'case-1',
    exceptionType: 'staff_disagreement',
    secondaryReviewerRequired: true,
    caseVersion: 5,
    currentProposal: {
      proposalId: 'prop-2',
      proposedResolution: 'reconcile_duplicate_visit',
      proposerUserId: OP_A,
      revision: 2,
      evidenceRevision: 'r2:evidence:none',
      proposalDigest: 'digest-2',
      createdAt: '2026-10-09T17:00:00.000Z',
    },
    proposalHistory: [],
    approvals: [],
    approvedForCurrentRevision: false,
    authorizesResolution: false,
    ...extra,
  };
}

const invalidatedRow = {
  approvalId: 'appr-1',
  reviewerUserId: OP_B,
  reviewerRole: 'exception_operator',
  proposalId: 'prop-1',
  proposalRevision: 1,
  evidenceRevision: 'r1:evidence:none',
  approvedAt: '2026-10-09T16:00:00.000Z',
  boundToCurrentRevision: false,
  valid: false,
  invalidatedAt: '2026-10-09T17:00:00.000Z',
  reviewerStillEligible: true,
};

function mount(node: React.ReactNode) {
  const host = document.createElement('div');
  document.body.appendChild(host);
  const root = createRoot(host);
  act(() => root.render(node));
  return {
    host,
    q: (id: string) => host.querySelector(`[data-testid="${id}"]`),
    qa: (id: string) => [...host.querySelectorAll(`[data-testid="${id}"]`)],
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

function fetchStub(status: number, body: unknown) {
  const calls: Array<{ url: string; init: RequestInit }> = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
    }),
  );
  return calls;
}

const client = (actorId = OP_A) => new CloudApiClient({ baseUrl: 'http://127.0.0.1:9', actorId, schoolId: SCHOOL });

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('P2-044b propose planner', () => {
  const base = {
    type: 'staff_disagreement' as ExceptionType,
    exceptionId: 'case-1',
    status: 'in_progress',
    serverVersion: 3,
    proposedResolution: 'retain_missing_student',
  };

  it('only exception_operator sends; body is {expectedVersion, proposedResolution} only', () => {
    const plan = planResolutionProposal({ ...base, roles: ['exception_operator'] });
    expect(plan.send).toBe(true);
    if (!plan.send) return;
    expect(plan.path).toBe('/v1/exceptions/case-1/resolution-proposals');
    expect(plan.body).toEqual({ expectedVersion: 3, proposedResolution: 'retain_missing_student' });
    for (const roles of [['school_admin'], ['rcc_operator', 'pickup_staff'], ['pickup_staff']]) {
      const refused = planResolutionProposal({ ...base, roles });
      expect(refused.send).toBe(false);
      if (!refused.send) expect(refused.code).toBe('ROLE_DENIED');
    }
  });

  it('blocks other types, resolved, missing version, missing choice, offline', () => {
    const r = ['exception_operator'];
    const cases: Array<[Partial<typeof base> & { offline?: boolean }, string]> = [
      [{ type: 'unknown_tag' }, 'SECONDARY_REVIEW_NOT_APPLICABLE'],
      [{ status: 'resolved' }, 'ALREADY_RESOLVED'],
      [{ serverVersion: null as unknown as number }, 'VERSION_REQUIRED'],
      [{ proposedResolution: '' }, 'PROPOSAL_REQUIRED'],
      [{ offline: true }, 'OFFLINE'],
    ];
    for (const [extra, code] of cases) {
      const plan = planResolutionProposal({ ...base, roles: r, ...extra });
      expect(plan.send).toBe(false);
      if (!plan.send) expect(plan.code).toBe(code);
    }
  });
});

describe('P2-044b approval planner', () => {
  const base = { type: 'staff_disagreement' as ExceptionType, exceptionId: 'case-1', status: 'in_progress', ownerUserId: null };

  it('sends exactly {expectedVersion, proposalId} from the server review; no server-owned field', () => {
    const plan = planSecondaryApproval({ ...base, roles: ['exception_operator'], actorId: OP_B, review: review() });
    expect(plan.send).toBe(true);
    if (!plan.send) return;
    expect(plan.path).toBe('/v1/exceptions/case-1/secondary-approvals');
    expect(plan.body).toEqual({ expectedVersion: 5, proposalId: 'prop-2' });
    for (const key of SERVER_OWNED) expect(Object.keys(plan.body)).not.toContain(key);
    const admin = planSecondaryApproval({ ...base, roles: ['school_admin'], actorId: ADMIN, review: review() });
    expect(admin.send).toBe(true);
  });

  it('blocks proposer, owner, rcc_operator, no review, no current proposal', () => {
    const cases: Array<[Parameters<typeof planSecondaryApproval>[0], string]> = [
      [{ ...base, roles: ['exception_operator'], actorId: OP_A, review: review() }, 'SELF_APPROVAL_FORBIDDEN'],
      [{ ...base, ownerUserId: ADMIN, roles: ['school_admin'], actorId: ADMIN, review: review() }, 'SELF_APPROVAL_FORBIDDEN'],
      [{ ...base, roles: ['rcc_operator', 'pickup_staff'], actorId: OAK_RCC, review: review() }, 'ROLE_DENIED'],
      [{ ...base, roles: ['exception_operator'], actorId: OP_B, review: null }, 'REVIEW_NOT_LOADED'],
      [{ ...base, roles: ['exception_operator'], actorId: OP_B, review: review({ currentProposal: null }) }, 'PROPOSAL_NOT_FOUND'],
      [{ ...base, type: 'unknown_tag', roles: ['exception_operator'], actorId: OP_B, review: review() }, 'SECONDARY_REVIEW_NOT_APPLICABLE'],
    ];
    for (const [input, code] of cases) {
      const plan = planSecondaryApproval(input);
      expect(plan.send).toBe(false);
      if (!plan.send) expect(plan.code).toBe(code);
    }
  });
});

describe('P2-044b panel renders the server review (survives reload)', () => {
  it('shows the current proposal, server revision, an invalidated approval, and never treats a named reviewer as approval', () => {
    const r = review({ approvals: [invalidatedRow], proposalHistory: [] });
    const shown = mount(
      <SecondaryApprovalPanel
        item={view('staff_disagreement')}
        roles={['exception_operator']}
        actorId={OP_B}
        disabled={false}
        review={r}
        onPropose={() => undefined}
        onApprove={() => undefined}
      />,
    );
    expect(shown.q('current-proposal')?.textContent).toMatch(/reconcile_duplicate_visit/);
    expect(shown.q('current-proposal')?.textContent).toMatch(/2/);
    const rows = shown.qa('approval-row');
    expect(rows).toHaveLength(1);
    expect(rows[0]!.getAttribute('data-valid')).toBe('false');
    expect(rows[0]!.textContent).toMatch(/^Invalidated/);
    expect(shown.q('review-summary')?.textContent).toMatch(/No independent valid approval/);
    expect(shown.host.textContent).not.toMatch(/Synthetic Named Reviewer approved/);
    expect(shown.q('approval-explainer')?.textContent).toMatch(/named reviewer/i);
    expect((shown.q('approve-secondary') as HTMLButtonElement).disabled).toBe(false);
    shown.cleanup();
  });

  it('a named reviewer with no approvals shows no approval row and the summary says none', () => {
    const shown = mount(
      <SecondaryApprovalPanel
        item={view('custody_restriction')}
        roles={['school_admin']}
        actorId={ADMIN}
        disabled={false}
        review={review({ currentProposal: null })}
        onPropose={() => undefined}
        onApprove={() => undefined}
      />,
    );
    expect(shown.q('approval-ledger')).toBeNull();
    expect(shown.q('review-summary')?.textContent).toMatch(/No independent valid approval/);
    expect(shown.q('approval-block')?.textContent).toMatch(/^PROPOSAL_NOT_FOUND/);
    // school_admin is not offered propose.
    expect(shown.q('propose-resolution')).toBeNull();
    expect(shown.q('propose-block')?.textContent).toMatch(/Only exception_operator/);
    shown.cleanup();
  });

  it('exception_operator proposes via the fixed list; the proposer sees approval blocked', () => {
    const onPropose = vi.fn();
    const onApprove = vi.fn();
    const shown = mount(
      <SecondaryApprovalPanel
        item={view('staff_disagreement')}
        roles={['exception_operator']}
        actorId={OP_A}
        disabled={false}
        review={review()}
        onPropose={onPropose}
        onApprove={onApprove}
      />,
    );
    const btn = shown.q('propose-resolution') as HTMLButtonElement;
    expect(btn.disabled).toBe(true);
    choose(shown.q('proposal-choice'), 'retain_missing_student');
    act(() => (shown.q('propose-resolution') as HTMLButtonElement).click());
    expect(onPropose).toHaveBeenCalledWith('retain_missing_student');
    expect((shown.q('approve-secondary') as HTMLButtonElement).disabled).toBe(true);
    expect(shown.q('approval-block')?.textContent).toMatch(/^SELF_APPROVAL_FORBIDDEN/);
    expect(onApprove).not.toHaveBeenCalled();
    shown.cleanup();
  });

  it('valid row text comes from server fields', () => {
    expect(approvalStatusText({ ...invalidatedRow, valid: true, boundToCurrentRevision: true, invalidatedAt: null, proposalId: 'prop-2', proposalRevision: 2 })).toMatch(/^Valid/);
    expect(approvalStatusText({ ...invalidatedRow, valid: true, boundToCurrentRevision: true, invalidatedAt: null, reviewerStillEligible: false })).toMatch(/^Not counted/);
  });
});

describe('P2-044b readable server codes', () => {
  const required = [
    'PROPOSAL_SERVER_OWNED',
    'EVIDENCE_REVISION_SERVER_OWNED',
    'PROPOSAL_NOT_FOUND',
    'PROPOSAL_SUPERSEDED',
    'SECONDARY_APPROVAL_STALE',
    'RESOLVER_IS_APPROVER',
    'RECONCILIATION_INCOMPLETE',
    'VISIT_DISASSOCIATED',
    'SELF_APPROVAL_FORBIDDEN',
    'NO_ELIGIBLE_REVIEWER',
    'DISPOSITION_INCOMPLETE',
    'HELD_STAFF_REQUIRED',
    'ACKNOWLEDGEMENT_INCOMPLETE',
    'ALREADY_CLOSED',
    'NOT_CLOSED',
    'STALE_VERSION',
    'VERSION_REQUIRED',
    'WORKFLOW_TARGET_MISSING',
  ];
  it.each(required)('%s has a readable reason shown with the code first', (code) => {
    expect(SERVER_CODE_COPY[code]).toBeTruthy();
    expect(explainServerCode(code, 'server text')).toBe(`${code}: ${SERVER_CODE_COPY[code]} (server text)`);
  });

  it('RECONCILIATION_INCOMPLETE says reconciliation is server-computed; RESOLVER_IS_APPROVER / SECONDARY_APPROVAL_STALE (mock-only) read clearly', () => {
    expect(explainServerCode('RECONCILIATION_INCOMPLETE')).toMatch(/computed by the server/);
    expect(explainApprovalError('RESOLVER_IS_APPROVER')).toMatch(/^RESOLVER_IS_APPROVER: .*cannot also resolve/);
    expect(explainApprovalError('SECONDARY_APPROVAL_STALE')).toMatch(/new approval of the current proposal/);
  });

  it('business 409s are not shown as refresh conflicts', () => {
    expect(isRefusalNotConflict(409, 'VISIT_DISASSOCIATED')).toBe(true);
    expect(isRefusalNotConflict(409, 'RECONCILIATION_INCOMPLETE')).toBe(true);
    expect(isRefusalNotConflict(409, 'STALE_VERSION')).toBe(false);
    expect(NON_CONFLICT_409.has('VERSION_REQUIRED')).toBe(false);
  });
});

describe('P2-044b client routes (fetch stub)', () => {
  it('proposeResolution POSTs resolution-proposals with an Idempotency-Key and only the contract body', async () => {
    const calls = fetchStub(201, { proposal: { proposalId: 'p' }, audit: {} });
    await client().proposeResolution('case-1', { expectedVersion: 3, proposedResolution: 'retain_missing_student' });
    expect(calls[0]!.url).toBe('http://127.0.0.1:9/v1/exceptions/case-1/resolution-proposals');
    expect(calls[0]!.init.method).toBe('POST');
    const headers = new Headers(calls[0]!.init.headers);
    expect(headers.get('idempotency-key')).toBeTruthy();
    expect(headers.get('authorization')).toMatch(/^Bearer /);
    expect(headers.get('x-school-id')).toBe(SCHOOL);
    expect(calls[0]!.url).not.toMatch(/token|access_token/);
    expect(JSON.parse(String(calls[0]!.init.body))).toEqual({ expectedVersion: 3, proposedResolution: 'retain_missing_student' });
  });

  it('approveSecondary sends exactly {expectedVersion, proposalId}', async () => {
    const calls = fetchStub(201, { approval: {}, audit: {} });
    await client(OP_B).approveSecondary('case-1', { expectedVersion: 5, proposalId: 'prop-2' });
    expect(calls[0]!.url).toBe('http://127.0.0.1:9/v1/exceptions/case-1/secondary-approvals');
    expect(JSON.parse(String(calls[0]!.init.body))).toEqual({ expectedVersion: 5, proposalId: 'prop-2' });
  });

  it('getSecondaryReview GETs secondary-review and surfaces server codes', async () => {
    let calls = fetchStub(200, review());
    const r = await client(OAK_RCC).getSecondaryReview('case-1');
    expect(calls[0]!.url).toBe('http://127.0.0.1:9/v1/exceptions/case-1/secondary-review');
    expect(calls[0]!.init.method).toBe('GET');
    expect(r.currentProposal?.proposalId).toBe('prop-2');
    calls = fetchStub(409, { code: 'PROPOSAL_SUPERSEDED', message: 'superseded' });
    const err = await client(OP_B)
      .approveSecondary('case-1', { expectedVersion: 5, proposalId: 'prop-1' })
      .catch((e: unknown) => e);
    expect(err).toBeInstanceOf(CloudApiError);
    expect((err as CloudApiError).code).toBe('PROPOSAL_SUPERSEDED');
    expect(calls).toHaveLength(1);
  });

  it('the client source never sends exception resolve from the proposal / approval paths and has no guardian routes', () => {
    expect(clientSource).not.toMatch(/\/v1\/delegations\/[^'"`]*\/revoke/);
    expect(clientSource).not.toMatch(/change-requests/);
    expect(clientSource).toMatch(/resolution-proposals/);
    expect(clientSource).toMatch(/secondary-review/);
  });
});

describe('P2-044b nullable sessionId', () => {
  it('maps sessionId null (never "") and shows a session-less case; the visit action is blocked', () => {
    const dto = {
      exceptionId: 'case-x',
      schoolId: SCHOOL,
      sessionId: null,
      type: 'mismatched_tag_plate',
      severity: 'high',
      status: 'open',
      reason: 'Synthetic.',
      version: 1,
      visitId: 'visit-1',
    };
    const item = apiExceptionToView(dto as unknown as Parameters<typeof apiExceptionToView>[0]);
    expect(item).not.toBeNull();
    expect(item!.sessionId).toBeNull();
    expect(apiExceptionToView({ ...dto, sessionId: '' } as unknown as Parameters<typeof apiExceptionToView>[0])!.sessionId).toBeNull();
    const plan = planMismatchedVisitResolve({
      roles: ['rcc_operator'],
      type: 'mismatched_tag_plate',
      visitId: 'visit-1',
      sessionId: null,
      visitVersion: 1,
    });
    expect(plan.send).toBe(false);
    if (!plan.send) expect(plan.code).toBe('WORKFLOW_TARGET_MISSING');
    const shown = mount(
      <ExceptionCaseDetail
        item={view('mismatched_tag_plate', { sessionId: null, visitId: 'visit-1', secondaryReviewerRequired: false, secondaryReviewerName: null })}
        roles={['rcc_operator', 'pickup_staff']}
        disabled={false}
        phase="idle"
        onDisassociate={() => undefined}
      />,
    );
    expect(shown.q('case-session')?.textContent).toBe('No session (session-less case)');
    expect(shown.q('disassociate-visit')).toBeNull();
    shown.cleanup();
    const withSession = mount(
      <ExceptionCaseDetail item={view('unknown_tag')} roles={['rcc_operator']} disabled={false} phase="idle" onDisassociate={() => undefined} />,
    );
    expect(withSession.q('case-session')?.textContent).toBe('Session session-1');
    withSession.cleanup();
  });
});
