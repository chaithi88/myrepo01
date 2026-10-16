/**
 * P2-070 mocked tests (jsdom; fetch stubbed, no network): close-session acknowledgement fields
 * reasonForRemainingOpen / nextFollowUp capped at 500 (contract maxLength 500, P2-065a on main).
 * Counting rule: Unicode code points. Nothing is truncated anywhere.
 */
import { createRoot } from 'react-dom/client';
import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SessionDto } from '../api/types.js';
import { SessionClosePanel } from '../components/SessionClosePanel.js';
import { useOpsWorkspace } from '../hooks/useOpsWorkspace.js';
import type { ExceptionCaseView } from './exceptions.js';
import {
  ACK_TEXT_HELP,
  ACK_TEXT_MAX_LENGTH,
  ackTextLength,
  ackTooLongMessage,
  planSessionClose,
} from './sessionClose.js';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const SCHOOL = '22222222-2222-4222-8222-222222222201';
const RECON = '0f0f0f0f-0000-4000-8000-000000007001';
const AT_500 = 'r'.repeat(500);
const AT_501 = 'r'.repeat(501);
const FU_500 = 'f'.repeat(500);
const FU_501 = 'f'.repeat(501);

const session = (status = 'active', version = 3): SessionDto =>
  ({ sessionId: 's1', schoolId: SCHOOL, schoolDate: '2027-01-01', mode: 'STANDARD', status, version }) as SessionDto;

function view(extra: Partial<ExceptionCaseView> = {}): ExceptionCaseView {
  return {
    exceptionId: 'case-1', schoolId: SCHOOL, sessionId: 's1', studentId: null, dismissalId: null, visitId: null,
    laneId: null, familyLabel: null, type: 'unknown_tag', severity: 'high', status: 'open',
    fullReason: 'Synthetic.', displayReason: 'Synthetic.', restrictionDetail: null, ownerName: 'Op', ownerUserId: 'u1',
    evidenceSummary: '', policySummary: '', priorActions: [], allowedResolutions: [], secondaryReviewerRequired: false,
    secondaryReviewerName: null, visitDisassociation: null, openedAt: null, source: 'exception_api', version: 2,
    ...extra,
  };
}

function plan(reason: string, followUp: string) {
  return planSessionClose({
    roles: ['school_admin'], sessionId: 's1', sessionStatus: 'active', serverVersion: 3,
    reconciliationReportId: RECON, unresolvedCaseIds: ['case-1'],
    acknowledgements: [{ caseId: 'case-1', reasonForRemainingOpen: reason, nextFollowUp: followUp }],
  });
}

function mount(node: React.ReactNode) {
  const host = document.createElement('div');
  document.body.appendChild(host);
  const root = createRoot(host);
  act(() => root.render(node));
  return {
    host,
    q: (id: string) => host.querySelector(`[data-testid="${id}"]`),
    cleanup() { act(() => root.unmount()); host.remove(); },
  };
}

function type(el: Element | null, value: string) {
  const input = el as HTMLInputElement;
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

async function settle(rounds = 8) {
  for (let i = 0; i < rounds; i++) await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
}

afterEach(() => vi.unstubAllGlobals());

describe('P2-070 planner: 500 cap per field, no truncation', () => {
  it('exactly 500 in both fields is allowed and sent unchanged', () => {
    const p = plan(AT_500, FU_500);
    expect(p.send).toBe(true);
    if (p.send) expect(p.body.unresolvedCaseAcknowledgements[0]).toEqual({ caseId: 'case-1', reasonForRemainingOpen: AT_500, nextFollowUp: FU_500 });
  });

  it('501 in reasonForRemainingOpen alone is blocked with the count and the limit', () => {
    const p = plan(AT_501, 'Front office reviews');
    expect(p.send).toBe(false);
    if (!p.send) {
      expect(p.code).toBe('ACKNOWLEDGEMENT_TOO_LONG');
      expect(p.message).toMatch(/Reason it remains open is 501 characters; the limit is 500/);
      expect(p.message).toMatch(/No request will be sent/);
    }
  });

  it('501 in nextFollowUp alone is blocked with the count and the limit', () => {
    const p = plan('Awaiting staff', FU_501);
    expect(p.send).toBe(false);
    if (!p.send) {
      expect(p.code).toBe('ACKNOWLEDGEMENT_TOO_LONG');
      expect(p.message).toMatch(/Next follow-up is 501 characters; the limit is 500/);
    }
  });

  it('blank is still required (ACKNOWLEDGEMENT_INCOMPLETE), checked before length', () => {
    for (const [r, f] of [['', FU_500], ['  ', 'x'], ['x', ''], ['x', '\t']]) {
      const p = plan(r!, f!);
      expect(p.send).toBe(false);
      if (!p.send) expect(p.code).toBe('ACKNOWLEDGEMENT_INCOMPLETE');
    }
  });

  it('counts Unicode code points (contract maxLength): 500 emoji pass, 501 are blocked; text sent as typed with spaces', () => {
    const emoji500 = '🚗'.repeat(500);
    expect(emoji500.length).toBe(1000);
    expect(ackTextLength(emoji500)).toBe(500);
    expect(plan(emoji500, 'x').send).toBe(true);
    expect(plan('🚗'.repeat(501), 'x').send).toBe(false);
    const padded = `  ${'y'.repeat(496)}  `;
    const p = plan(padded, 'x');
    expect(p.send).toBe(true);
    if (p.send) expect(p.body.unresolvedCaseAcknowledgements[0]!.reasonForRemainingOpen).toBe(padded);
    expect(ACK_TEXT_MAX_LENGTH).toBe(500);
  });
});

describe('P2-070 panel', () => {
  function panel(onClose = vi.fn()) {
    const shown = mount(
      <SessionClosePanel roles={['school_admin']} session={session()} cases={[view()]} onClose={onClose} />,
    );
    type(shown.q('recon-id'), RECON);
    return shown;
  }

  it('no maxLength attribute, single-line inputs, help text; 501 shows the overflow and message, nothing sent', () => {
    const onClose = vi.fn();
    const shown = panel(onClose);
    const reason = shown.q('ack-reason-case-1') as HTMLInputElement;
    expect(reason.tagName).toBe('INPUT');
    expect(reason.hasAttribute('maxlength')).toBe(false);
    expect(shown.host.querySelector('textarea')).toBeNull();
    expect(shown.q('ack-help')?.textContent).toBe(ACK_TEXT_HELP);
    type(reason, AT_501);
    type(shown.q('ack-followup-case-1'), 'Front office reviews');
    expect(reason.value).toBe(AT_501); // not cut on input
    expect(shown.q('ack-reason-case-1-count')?.textContent).toBe('501 / 500');
    expect(shown.q('ack-reason-case-1-over')?.textContent).toContain(ackTooLongMessage('reasonForRemainingOpen', AT_501));
    expect(reason.getAttribute('aria-invalid')).toBe('true');
    expect(shown.q('session-close-block')?.textContent).toMatch(/^ACKNOWLEDGEMENT_TOO_LONG/);
    const btn = shown.q('close-session') as HTMLButtonElement;
    expect(btn.disabled).toBe(true);
    act(() => btn.click());
    expect(onClose).not.toHaveBeenCalled();
    shown.cleanup();
  });

  it('follow-up over the limit blocks independently; trimming back to 500 sends the full text', () => {
    const onClose = vi.fn();
    const shown = panel(onClose);
    type(shown.q('ack-reason-case-1'), AT_500);
    type(shown.q('ack-followup-case-1'), FU_501);
    expect(shown.q('ack-reason-case-1-over')).toBeNull();
    expect(shown.q('ack-followup-case-1-over')?.textContent).toMatch(/Next follow-up is 501 characters; the limit is 500/);
    expect((shown.q('close-session') as HTMLButtonElement).disabled).toBe(true);
    type(shown.q('ack-followup-case-1'), FU_500);
    expect(shown.q('ack-followup-case-1-over')).toBeNull();
    act(() => (shown.q('close-session') as HTMLButtonElement).click());
    expect(onClose).toHaveBeenCalledWith({
      sessionId: 's1',
      body: { expectedVersion: 3, reconciliationReportId: RECON, unresolvedCaseAcknowledgements: [{ caseId: 'case-1', reasonForRemainingOpen: AT_500, nextFollowUp: FU_500 }] },
    });
    shown.cleanup();
  });
});

/** Hook + panel over a strict fetch stub: server 422 display and existing over-500 records. */
describe('P2-070 workspace: 422 and stored records', () => {
  function stub(closeResponse: { status: number; body: unknown }) {
    const posts: unknown[] = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit) => {
      const path = new URL(url).pathname;
      const method = init.method ?? 'GET';
      const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
      const s = session();
      if (path === '/health') return json(200, { ok: true });
      if (path === '/v1/me') return json(200, { actorId: 'admin', displayName: 'Admin', memberships: [{ schoolId: SCHOOL, roles: ['school_admin'], tenantId: 't' }] });
      if (path === '/v1/sessions') return json(200, { sessions: [s] });
      if (path === '/v1/sessions/s1/snapshot') return json(200, { session: s, visits: [], batches: [], dismissals: [], generatedAt: new Date().toISOString(), etag: 'e' });
      if (path === '/v1/exceptions' && method === 'GET') return json(200, { exceptions: [{ exceptionId: 'case-1', schoolId: SCHOOL, sessionId: 's1', type: 'unknown_tag', severity: 'high', status: 'open', reason: 'Synthetic.', ownerUserId: 'u1', ownerName: 'Op', version: 2 }] });
      if (path === '/v1/audit-events') return json(200, { auditEvents: [] });
      if (path === '/v1/exceptions/case-1/eligible-owners') return json(200, { eligibleOwners: [] });
      if (path === '/v1/sessions/s1/close' && method === 'POST') {
        posts.push(JSON.parse(String(init.body)));
        return json(closeResponse.status, closeResponse.body);
      }
      throw new Error(`unexpected request ${method} ${path}`);
    }));
    return posts;
  }

  function Harness() {
    const ops = useOpsWorkspace();
    return (
      <SessionClosePanel roles={ops.roles} session={ops.session} cases={ops.cases} result={ops.sessionResult}
        onClose={(r) => void ops.closeSession(r)} onReopen={(r) => void ops.reopenSession(r)} />
    );
  }

  async function fillAndClose(shown: ReturnType<typeof mount>, reason: string, followUp: string) {
    type(shown.q('recon-id'), RECON);
    type(shown.q('ack-reason-case-1'), reason);
    type(shown.q('ack-followup-case-1'), followUp);
    act(() => (shown.q('close-session') as HTMLButtonElement).click());
    await settle();
  }

  it('a server 422 is shown with its server code in plain words (VALIDATION; no invented code)', async () => {
    const posts = stub({ status: 422, body: { code: 'VALIDATION', message: 'acknowledgement reasonForRemainingOpen must be at most 500 characters' } });
    const shown = mount(<Harness />);
    await settle();
    await fillAndClose(shown, AT_500, 'Front office reviews');
    expect(posts).toHaveLength(1);
    expect((posts[0] as { unresolvedCaseAcknowledgements: Array<{ reasonForRemainingOpen: string }> }).unresolvedCaseAcknowledgements[0]!.reasonForRemainingOpen).toBe(AT_500);
    const result = shown.q('session-result')?.textContent ?? '';
    expect(result).toMatch(/^VALIDATION: The request was rejected as invalid\./);
    expect(result).toContain('at most 500 characters');
    shown.cleanup();
  });

  it('a stored acknowledgement record over 500 in the close response is handled as before, not cut and not rejected', async () => {
    const stored = 's'.repeat(650);
    const posts = stub({
      status: 200,
      body: {
        session: { ...session('closed', 4) },
        closureReport: {
          closureReportId: 'cr-1', sessionId: 's1', closedByActorId: 'admin', closedAt: '2027-01-01T00:00:00.000Z',
          sessionVersionClosed: 3, reconciliationReportId: RECON, studentDispositionCounts: [],
          acknowledgements: [{ caseId: 'case-1', acknowledgingActorId: 'admin', acknowledgedAt: '2027-01-01T00:00:00.000Z', reasonForRemainingOpen: stored, nextFollowUp: stored, clearsHold: false, resolvesCase: false, marksCollected: false }],
          immutable: true, unresolvedCasesRemainOpen: true, clearsHolds: false, marksCollected: false,
        },
        audit: { auditId: 'a1', actorId: 'admin', occurredAt: '2027-01-01T00:00:00.000Z', action: 'session_close', entityType: 'session', entityId: 's1', reason: null, outcome: 'success', beforeState: null, afterState: null },
      },
    });
    const shown = mount(<Harness />);
    await settle();
    await fillAndClose(shown, 'Awaiting staff', 'Front office reviews');
    expect(posts).toHaveLength(1);
    // The existing display reports the closure (count of acknowledgements); it never re-validates or cuts records.
    expect(shown.q('session-result')?.textContent).toMatch(/Closure report cr-1\. 1 unresolved case\(s\) acknowledged and still open/);
    shown.cleanup();
  });
});
