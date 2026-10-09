/**
 * P2-048h mocked tests (jsdom; fetch stubbed, no network, no port opened): owner choices bound to
 * GET /v1/exceptions/{id}/eligible-owners. Real cloud-api coverage is in
 * apps/rcc/realapi/p2048h.realapi.test.ts.
 */
import { createRoot } from 'react-dom/client';
import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import clientSource from '../api/client.ts?raw';
import { CloudApiClient } from '../api/client.js';
import type { EligibleExceptionOwnerDto } from '../api/types.js';
import { ExceptionsWorkspace } from '../components/ExceptionsWorkspace.js';
import { OwnerAssignPanel } from '../components/OwnerAssignPanel.js';
import { useOpsWorkspace } from '../hooks/useOpsWorkspace.js';
import type { ExceptionCaseView } from './exceptions.js';
import {
  NO_ELIGIBLE_OWNERS,
  OWNER_REASON_HELP,
  explainEligibleOwnersError,
  ownerChoicesFromEligible,
  planOwnerAssign,
  shouldFetchEligibleOwners,
} from './ownerAssign.js';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const SCHOOL = '22222222-2222-4222-8222-222222222201';
const SIGNED_IN = '33333333-3333-4333-8333-333333333301'; // the hook's default actor (env default)
const U1 = '33333333-3333-4333-8333-33333348a201';
const U2 = '33333333-3333-4333-8333-33333348a202';
const U3 = '33333333-3333-4333-8333-33333348a203';

// Deliberately not sorted, with a null displayName and a multi-role entry: shown exactly as returned.
const SERVER_LIST: EligibleExceptionOwnerDto[] = [
  { userId: U3, displayName: 'Zed Operator', roles: ['exception_operator'] },
  { userId: U1, displayName: null, roles: ['classroom_staff'] },
  { userId: U2, displayName: 'Ada Admin', roles: ['school_admin', 'exception_operator'] },
];

function view(extra: Partial<ExceptionCaseView> = {}): ExceptionCaseView {
  return {
    exceptionId: 'case-1',
    schoolId: SCHOOL,
    sessionId: 'session-1',
    studentId: null,
    dismissalId: null,
    visitId: null,
    laneId: null,
    familyLabel: null,
    type: 'unknown_tag',
    severity: 'high',
    status: 'open',
    fullReason: 'Synthetic case.',
    displayReason: 'Synthetic case.',
    restrictionDetail: null,
    ownerName: null,
    ownerUserId: null,
    evidenceSummary: '',
    policySummary: '',
    priorActions: [],
    allowedResolutions: [],
    secondaryReviewerRequired: false,
    secondaryReviewerName: null,
    visitDisassociation: null,
    openedAt: null,
    source: 'exception_api',
    version: 4,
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

function typeInto(el: Element | null, value: string) {
  const input = el as HTMLInputElement;
  act(() => {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
    setter.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

async function settle(rounds = 8) {
  for (let i = 0; i < rounds; i++) {
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
  }
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('P2-048h eligible-owner list binding', () => {
  it('choices are exactly the server list: same order, same entries, displayName and roles kept', () => {
    const choices = ownerChoicesFromEligible(SERVER_LIST);
    expect(choices.map((c) => c.userId)).toEqual([U3, U1, U2]);
    expect(choices.map((c) => c.displayName)).toEqual(['Zed Operator', null, 'Ada Admin']);
    expect(choices.map((c) => c.roles)).toEqual([['exception_operator'], ['classroom_staff'], ['school_admin', 'exception_operator']]);
    expect(choices[1]!.label).toBe(`(no display name) ${U1} · classroom_staff`);
    expect(ownerChoicesFromEligible([])).toEqual([]);
  });

  it('only school_admin / exception_operator fetch, and only for server cases', () => {
    expect(shouldFetchEligibleOwners(['school_admin'], view())).toBe(true);
    expect(shouldFetchEligibleOwners(['exception_operator'], view())).toBe(true);
    for (const roles of [['rcc_operator', 'pickup_staff'], ['pickup_staff'], ['classroom_staff'], ['enhanced_verifier'], ['guardian'], []]) {
      expect(shouldFetchEligibleOwners(roles, view())).toBe(false);
    }
    expect(shouldFetchEligibleOwners(['school_admin'], view({ source: 'dismissal_derived' as ExceptionCaseView['source'] }))).toBe(false);
  });

  it('403 and 404 in plain words with the code visible; 404 is not an empty list', () => {
    const nf = explainEligibleOwnersError(404, 'NOT_FOUND', 'Exception not found');
    expect(nf).toMatch(/^NOT_FOUND: /);
    expect(nf).toMatch(/unknown id or another school/);
    expect(nf).toMatch(/not an empty owner list/);
    const rd = explainEligibleOwnersError(403, 'ROLE_DENIED', 'denied');
    expect(rd).toMatch(/^ROLE_DENIED: /);
    expect(rd).toMatch(/Only school_admin or exception_operator/);
  });

  it('planner: not loaded → OWNERS_NOT_LOADED; empty → NO_ELIGIBLE_OWNERS; off-list owner → OWNER_NOT_OFFERED; listed owner sends', () => {
    const base = { roles: ['school_admin'], item: view(), reason: 'Covering', ownerUserId: U2 };
    const cases: Array<[ReturnType<typeof ownerChoicesFromEligible> | null, string, string]> = [
      [null, U2, 'OWNERS_NOT_LOADED'],
      [[], SIGNED_IN, 'NO_ELIGIBLE_OWNERS'],
      [ownerChoicesFromEligible(SERVER_LIST), SIGNED_IN, 'OWNER_NOT_OFFERED'],
    ];
    for (const [choices, ownerUserId, code] of cases) {
      const plan = planOwnerAssign({ ...base, ownerUserId, choices });
      expect(plan.send).toBe(false);
      if (!plan.send) expect(plan.code).toBe(code);
    }
    const ok = planOwnerAssign({ ...base, choices: ownerChoicesFromEligible(SERVER_LIST) });
    expect(ok.send).toBe(true);
    if (ok.send) expect(ok.body).toEqual({ expectedVersion: 4, ownerUserId: U2, reason: 'Covering' });
  });
});

describe('P2-048h owner panel', () => {
  const panel = (extra: Partial<React.ComponentProps<typeof OwnerAssignPanel>> = {}) => (
    <OwnerAssignPanel item={view()} roles={['school_admin']} choices={ownerChoicesFromEligible(SERVER_LIST)} disabled={false} onAssign={() => undefined} {...extra} />
  );

  it('shows exactly the returned list (order, displayName, roles) and the select offers the same entries only', () => {
    const shown = mount(panel());
    const rows = shown.qa('eligible-owner');
    expect(rows.map((r) => r.getAttribute('data-user-id'))).toEqual([U3, U1, U2]);
    expect(shown.qa('eligible-owner-name').map((n) => n.textContent)).toEqual(['Zed Operator', `(no display name) ${U1}`, 'Ada Admin']);
    expect(shown.qa('eligible-owner-roles').map((n) => n.textContent)).toEqual(['exception_operator', 'classroom_staff', 'school_admin, exception_operator']);
    const opts = [...(shown.q('owner-choice') as HTMLSelectElement).options].map((o) => o.value).filter(Boolean);
    expect(opts).toEqual([U3, U1, U2]);
    expect(opts).not.toContain(SIGNED_IN);
    expect(shown.q('owner-reason-help')?.textContent).toBe(OWNER_REASON_HELP);
    expect(shown.q('owner-grants-nothing')?.textContent).toMatch(/does not grant release authority/);
    expect(shown.q('owner-picker-gap')).toBeNull();
    shown.cleanup();
  });

  it('empty list: plain message, no select, nothing assignable, the signed-in user is not added', () => {
    const onAssign = vi.fn();
    const shown = mount(panel({ choices: [], onAssign }));
    expect(shown.q('owner-eligible-empty')?.textContent).toBe(NO_ELIGIBLE_OWNERS);
    expect(NO_ELIGIBLE_OWNERS).toMatch(/No eligible owners were returned/);
    expect(shown.q('owner-choice')).toBeNull();
    expect(shown.q('eligible-owners')).toBeNull();
    typeInto(shown.q('owner-reason'), 'Covering');
    const btn = shown.q('owner-assign') as HTMLButtonElement;
    expect(btn.disabled).toBe(true);
    expect(shown.q('owner-block')?.textContent).toMatch(/^NO_ELIGIBLE_OWNERS/);
    act(() => btn.click());
    expect(onAssign).not.toHaveBeenCalled();
    shown.cleanup();
  });

  it('read error (404) shows the plain-words error, no list, nothing assignable; loading state before the read', () => {
    const err = explainEligibleOwnersError(404, 'NOT_FOUND', 'x');
    const shown = mount(panel({ choices: null, eligibleError: err }));
    expect(shown.q('owner-eligible-error')?.textContent).toBe(err);
    expect(shown.q('owner-eligible-empty')).toBeNull();
    expect(shown.q('owner-choice')).toBeNull();
    expect((shown.q('owner-assign') as HTMLButtonElement).disabled).toBe(true);
    shown.cleanup();
    const loading = mount(panel({ choices: null }));
    expect(loading.q('owner-eligible-loading')).not.toBeNull();
    expect(loading.q('owner-block')?.textContent).toMatch(/^OWNERS_NOT_LOADED/);
    loading.cleanup();
  });

  it('rcc_operator: read-only, no list', () => {
    const shown = mount(panel({ roles: ['rcc_operator', 'pickup_staff'] }));
    expect(shown.q('owner-read-only')).not.toBeNull();
    expect(shown.q('eligible-owners')).toBeNull();
    expect(shown.host.querySelectorAll('select, button, input')).toHaveLength(0);
    shown.cleanup();
  });
});

describe('P2-048h client', () => {
  it('GET /v1/exceptions/{id}/eligible-owners with Bearer + X-School-Id and no Idempotency-Key', async () => {
    const calls: Array<{ url: string; init: RequestInit }> = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init: RequestInit) => {
        calls.push({ url, init });
        return new Response(JSON.stringify({ eligibleOwners: SERVER_LIST }), { status: 200, headers: { 'content-type': 'application/json' } });
      }),
    );
    const c = new CloudApiClient({ baseUrl: 'http://127.0.0.1:9', actorId: SIGNED_IN, schoolId: SCHOOL });
    const res = await c.listEligibleOwners('case-1');
    expect(res.eligibleOwners).toEqual(SERVER_LIST);
    expect(calls[0]!.url).toBe('http://127.0.0.1:9/v1/exceptions/case-1/eligible-owners');
    expect(calls[0]!.init.method).toBe('GET');
    const h = new Headers(calls[0]!.init.headers);
    expect(h.get('authorization')).toMatch(/^Bearer /);
    expect(h.get('x-school-id')).toBe(SCHOOL);
    expect(h.get('idempotency-key')).toBeNull();
    expect(calls[0]!.url).not.toMatch(/token/);
    expect(clientSource).toMatch(/eligible-owners/);
  });
});

/**
 * Hook-level: useOpsWorkspace + ExceptionsWorkspace over a strict fetch stub (any unexpected
 * request fails the test). Proves who calls eligible-owners and when it is re-read.
 */
describe('P2-048h workspace: who fetches and when it re-reads', () => {
  function stubServer(roles: string[], ownerResponses: Array<{ status: number; body: unknown }> = []) {
    const calls: Array<{ method: string; path: string; body?: unknown }> = [];
    let version = 4;
    let listReads = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init: RequestInit) => {
        const u = new URL(url);
        const method = init.method ?? 'GET';
        const path = u.pathname;
        calls.push({ method, path, body: init.body ? JSON.parse(String(init.body)) : undefined });
        const json = (status: number, body: unknown) =>
          new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
        const session = { sessionId: 's1', schoolId: SCHOOL, schoolDate: '2027-01-01', mode: 'STANDARD', status: 'active', version: 2 };
        const caseDto = {
          exceptionId: 'case-1', schoolId: SCHOOL, sessionId: 's1', type: 'unknown_tag', severity: 'high', status: 'open',
          reason: 'Synthetic.', ownerUserId: null, ownerName: null, version,
        };
        if (path === '/health') return json(200, { ok: true, service: 'cloud-api', persistence: 'stub' });
        if (path === '/v1/me') return json(200, { actorId: SIGNED_IN, displayName: 'Signed In', memberships: [{ schoolId: SCHOOL, roles, tenantId: 't' }] });
        if (path === '/v1/sessions') return json(200, { sessions: [session] });
        if (path === '/v1/sessions/s1/snapshot') return json(200, { session, visits: [], batches: [], dismissals: [], generatedAt: new Date().toISOString(), etag: 'e1' });
        if (path === '/v1/exceptions' && method === 'GET') return json(200, { exceptions: [caseDto] });
        if (path === '/v1/audit-events') return json(200, { auditEvents: [] });
        if (path === '/v1/exceptions/case-1/eligible-owners') {
          listReads += 1;
          return json(200, { eligibleOwners: SERVER_LIST });
        }
        if (path === '/v1/exceptions/case-1/owner' && method === 'POST') {
          const next = ownerResponses.shift() ?? { status: 500, body: { code: 'UNEXPECTED', message: 'no stub' } };
          if (next.status === 200) version += 1;
          return json(next.status, next.body);
        }
        throw new Error(`unexpected request ${method} ${path}`);
      }),
    );
    return { calls, reads: () => listReads };
  }

  function Harness() {
    const ops = useOpsWorkspace();
    return <ExceptionsWorkspace ops={ops} />;
  }

  it('rcc_operator never calls eligible-owners and sees the owner read-only', async () => {
    const server = stubServer(['rcc_operator', 'pickup_staff']);
    const shown = mount(<Harness />);
    await settle();
    expect(shown.q('owner-read-only')).not.toBeNull();
    expect(server.calls.some((c) => c.path.endsWith('/eligible-owners'))).toBe(false);
    expect(server.calls.some((c) => c.path.endsWith('/owner'))).toBe(false);
    shown.cleanup();
  });

  it('school_admin: reads the list and shows exactly it; re-reads after a successful assign and after STALE_VERSION', async () => {
    const server = stubServer(['school_admin'], [
      {
        status: 200,
        body: {
          exception: { exceptionId: 'case-1', ownerUserId: U2, ownerName: 'Ada Admin', version: 5 },
          assignment: { previousOwnerUserId: null, newOwnerUserId: U2, actorId: SIGNED_IN, assignedAt: '2027-01-01T00:00:00.000Z', reason: 'Covering', grantsRoles: false, grantsReleaseAuthority: false, permitsSelfSecondaryApproval: false },
          audit: { auditId: 'a1', actorId: SIGNED_IN, occurredAt: '2027-01-01T00:00:00.000Z', action: 'exception_owner_assign', entityType: 'exception_case', entityId: 'case-1', reason: 'Covering', outcome: 'success', beforeState: null, afterState: U2 },
        },
      },
      { status: 409, body: { code: 'STALE_VERSION', message: 'stale' } },
    ]);
    const shown = mount(<Harness />);
    await settle();
    expect(server.reads()).toBe(1);
    expect(shown.qa('eligible-owner').map((r) => r.getAttribute('data-user-id'))).toEqual([U3, U1, U2]);
    expect(shown.qa('eligible-owner').map((r) => r.getAttribute('data-user-id'))).not.toContain(SIGNED_IN);

    choose(shown.q('owner-choice'), U2);
    typeInto(shown.q('owner-reason'), 'Covering');
    act(() => (shown.q('owner-assign') as HTMLButtonElement).click());
    await settle();
    const post = server.calls.find((c) => c.method === 'POST' && c.path.endsWith('/owner'));
    expect(post?.body).toEqual({ expectedVersion: 4, ownerUserId: U2, reason: 'Covering' });
    const afterSuccess = server.reads();
    expect(afterSuccess).toBeGreaterThanOrEqual(2);

    choose(shown.q('owner-choice'), U3);
    typeInto(shown.q('owner-reason'), 'Covering again');
    act(() => (shown.q('owner-assign') as HTMLButtonElement).click());
    await settle();
    expect(server.reads()).toBeGreaterThan(afterSuccess);
    expect(shown.q('owner-result')?.textContent).toMatch(/^STALE_VERSION: /);
    shown.cleanup();
  });
});
