/**
 * P2-048c mocked tests (jsdom, no network): owner assign planner/panel/client/idempotency and
 * VISIT_DISASSOCIATED on the RCC handoff path. Real cloud-api coverage is in
 * apps/rcc/realapi/p2048c.realapi.test.ts.
 */
import { createRoot } from 'react-dom/client';
import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import clientSource from '../api/client.ts?raw';
import { CloudApiClient, CloudApiError } from '../api/client.js';
import type { BatchDto, DismissalDto, MeResponse, VisitDto } from '../api/types.js';
import { BatchCard } from '../components/BatchCard.js';
import { OwnerAssignPanel } from '../components/OwnerAssignPanel.js';
import type { ExceptionCaseView } from './exceptions.js';
import {
  HANDOFF_VISIT_DISASSOCIATED_COPY,
  HandoffVisitDisassociatedError,
  handoffBlockText,
  handoffOrBlock,
} from './handoffBlock.js';
import {
  OWNER_GRANTS_NOTHING,
  OWNER_REASON_HELP,
  OWNER_REASON_MAX_LENGTH,
  STAFF_READ_GAP,
  canAssignOwner,
  explainOwnerError,
  nextOwnerAttempt,
  ownerAttemptRetryable,
  ownerChoicesFromMe,
  ownerReasonMissing,
  ownerSuccessText,
  planOwnerAssign,
} from './ownerAssign.js';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const SCHOOL = '22222222-2222-4222-8222-222222222201';
const OTHER_SCHOOL = '22222222-2222-4222-8222-222222222202';
const ADMIN = '33333333-3333-4333-8333-333333333302';
const OAK_RCC = '33333333-3333-4333-8333-333333333301';
const OP_A = '33333333-3333-4333-8333-33333348c201';
const R1 = 'Covering while the previous owner is off shift';
const R2 = 'Workload balancing';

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

const me = (actorId: string, roles: string[], schoolId = SCHOOL): MeResponse => ({
  actorId,
  displayName: 'Synthetic Me',
  memberships: [{ schoolId, roles, tenantId: 't' }],
});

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

function typeInto(el: Element | null, value: string) {
  const input = el as HTMLInputElement;
  act(() => {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
    setter.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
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

describe('P2-048c owner choices (contracted reads only)', () => {
  it('only the signed-in user from GET /v1/me, when they hold a staff role at this school', () => {
    expect(ownerChoicesFromMe(me(ADMIN, ['school_admin']), SCHOOL)).toEqual([
      { userId: ADMIN, label: 'Me (Synthetic Me)', source: 'GET /v1/me' },
    ]);
    expect(ownerChoicesFromMe(me(OP_A, ['guardian']), SCHOOL)).toEqual([]);
    expect(ownerChoicesFromMe(me(OP_A, ['exception_operator'], OTHER_SCHOOL), SCHOOL)).toEqual([]);
    expect(ownerChoicesFromMe(null, SCHOOL)).toEqual([]);
    expect(STAFF_READ_GAP).toMatch(/No contracted same-school staff list/);
  });
});

describe('P2-048c owner planner', () => {
  const choices = ownerChoicesFromMe(me(OP_A, ['exception_operator']), SCHOOL);
  const base = { item: view(), ownerUserId: OP_A, reason: R1, choices };

  it('school_admin and exception_operator send exactly {expectedVersion, ownerUserId, reason}', () => {
    for (const roles of [['school_admin'], ['exception_operator']]) {
      const plan = planOwnerAssign({ ...base, roles });
      expect(plan.send).toBe(true);
      if (!plan.send) continue;
      expect(plan.path).toBe('/v1/exceptions/case-1/owner');
      expect(plan.body).toEqual({ expectedVersion: 4, ownerUserId: OP_A, reason: R1 });
    }
  });

  it('rcc_operator and other roles never send', () => {
    for (const roles of [['rcc_operator', 'pickup_staff'], ['pickup_staff'], ['classroom_staff'], ['enhanced_verifier'], ['guardian']]) {
      expect(canAssignOwner(roles)).toBe(false);
      const plan = planOwnerAssign({ ...base, roles });
      expect(plan.send).toBe(false);
      if (!plan.send) expect(plan.code).toBe('ROLE_DENIED');
    }
  });

  it('blocks derived rows, offline, missing version, no owner, owner not offered, already owner, missing/unlisted reason', () => {
    const r = ['exception_operator'];
    const cases: Array<[Partial<Parameters<typeof planOwnerAssign>[0]>, string]> = [
      [{ item: view({ source: 'dismissal_derived' as ExceptionCaseView['source'] }) }, 'NOT_SERVER_CASE'],
      [{ offline: true }, 'OFFLINE'],
      [{ item: view({ version: null as unknown as number }) }, 'VERSION_REQUIRED'],
      [{ item: view({ version: 0 }) }, 'VERSION_REQUIRED'],
      [{ ownerUserId: '' }, 'OWNER_REQUIRED'],
      [{ ownerUserId: ADMIN }, 'OWNER_NOT_OFFERED'],
      [{ item: view({ ownerUserId: OP_A }) }, 'ALREADY_OWNER'],
      [{ reason: '' }, 'REASON_REQUIRED'],
      [{ reason: '   ' }, 'REASON_REQUIRED'],
      [{ reason: '\t\n ' }, 'REASON_REQUIRED'],
    ];
    for (const [extra, code] of cases) {
      const plan = planOwnerAssign({ ...base, roles: r, ...extra });
      expect(plan.send, code).toBe(false);
      if (!plan.send) expect(plan.code).toBe(code);
    }
  });
});

describe('P2-048c free-text reason (contract shape)', () => {
  const choices = ownerChoicesFromMe(me(OP_A, ['exception_operator']), SCHOOL);
  it('any non-blank text is sent exactly as typed (the server does not trim); blank/whitespace is REASON_REQUIRED', () => {
    for (const reason of [R1, '  padded reason  ', 'x']) {
      const plan = planOwnerAssign({ roles: ['school_admin'], item: view(), ownerUserId: OP_A, reason, choices });
      expect(plan.send).toBe(true);
      if (plan.send) expect(plan.body.reason).toBe(reason);
    }
    for (const reason of ['', ' ', '\t', '\n  ']) {
      expect(ownerReasonMissing(reason)).toBe(true);
      const plan = planOwnerAssign({ roles: ['school_admin'], item: view(), ownerUserId: OP_A, reason, choices });
      expect(plan.send).toBe(false);
      if (!plan.send) {
        expect(plan.code).toBe('REASON_REQUIRED');
        expect(plan.message).toMatch(/^REASON_REQUIRED: A reason is required/);
      }
    }
  });
  it('no length limit exists in the contract or server, so none is enforced', () => {
    expect(OWNER_REASON_MAX_LENGTH).toBeNull();
    const plan = planOwnerAssign({ roles: ['school_admin'], item: view(), ownerUserId: OP_A, reason: 'r'.repeat(2000), choices });
    expect(plan.send).toBe(true);
  });
});

describe('P2-048c idempotency key per attempt', () => {
  const body = { expectedVersion: 4, ownerUserId: OP_A, reason: R1 };
  it('reuses the key for a retry of the same open attempt; a new body or a closed attempt gets a new key', () => {
    let n = 0;
    const gen = () => `k-${++n}`;
    const a = nextOwnerAttempt(null, 'case-1', body, gen);
    expect(a.key).toBe('k-1');
    expect(nextOwnerAttempt(a, 'case-1', body, gen).key).toBe('k-1');
    expect(nextOwnerAttempt(a, 'case-1', { ...body, reason: R2 }, gen).key).toBe('k-2');
    expect(nextOwnerAttempt(a, 'case-2', body, gen).key).toBe('k-3');
    expect(nextOwnerAttempt({ ...a, open: false }, 'case-1', body, gen).key).toBe('k-4');
    // Tied to the free-text reason as typed: a whitespace change is a different attempt.
    expect(nextOwnerAttempt(a, 'case-1', { ...body, reason: `${body.reason} ` }, gen).key).toBe('k-5');
  });
  it('only transport failures and 5xx keep the attempt open', () => {
    expect(ownerAttemptRetryable({ status: 0, code: 'OFFLINE' })).toBe(true);
    expect(ownerAttemptRetryable({ status: 503, code: 'UNAVAILABLE' })).toBe(true);
    for (const [status, code] of [[409, 'STALE_VERSION'], [409, 'VERSION_REQUIRED'], [422, 'OWNER_NOT_ELIGIBLE'], [422, 'REASON_REQUIRED'], [403, 'ROLE_DENIED']] as const) {
      expect(ownerAttemptRetryable({ status, code })).toBe(false);
    }
    expect(ownerAttemptRetryable(null)).toBe(false);
  });
});

describe('P2-048c readable owner codes', () => {
  it.each(['STALE_VERSION', 'VERSION_REQUIRED', 'OWNER_NOT_ELIGIBLE', 'REASON_REQUIRED', 'IDEMPOTENCY_CONFLICT', 'ROLE_DENIED', 'NOT_FOUND'])(
    '%s shows the code next to plain words',
    (code) => {
      const text = explainOwnerError(code, 'server text');
      expect(text.startsWith(`${code}: `)).toBe(true);
      expect(text).toMatch(/\(server text\)$/);
      expect(text.length).toBeGreaterThan(code.length + 20);
    },
  );
  it('success text names the returned owner and says ownership grants nothing', () => {
    const t = ownerSuccessText({ previousOwnerUserId: null, newOwnerUserId: OP_A, ownerName: 'Op A', version: 5 });
    expect(t).toMatch(/^Owner is now Op A/);
    expect(t).toMatch(/release authority/);
    expect(t).toMatch(/self-approval/);
  });
});

describe('P2-048c owner panel', () => {
  it('rcc_operator sees the owner read-only; no select, no button, no input', () => {
    const shown = mount(
      <OwnerAssignPanel item={view({ ownerName: 'Synthetic Owner', ownerUserId: OP_A })} roles={['rcc_operator', 'pickup_staff']} choices={[]} disabled={false} onAssign={() => undefined} />,
    );
    expect(shown.q('owner-current')?.textContent).toBe('Owner: Synthetic Owner');
    expect(shown.q('owner-read-only')?.textContent).toMatch(/Only school_admin or exception_operator/);
    expect(shown.host.querySelectorAll('select, button, input, textarea')).toHaveLength(0);
    shown.cleanup();
  });

  it('school_admin: grants-nothing copy, visible picker gap, single-line free-text reason with E1 helper text; blank/whitespace blocked', () => {
    const onAssign = vi.fn();
    const choices = ownerChoicesFromMe(me(ADMIN, ['school_admin']), SCHOOL);
    const shown = mount(<OwnerAssignPanel item={view()} roles={['school_admin']} choices={choices} disabled={false} onAssign={onAssign} />);
    expect(shown.q('owner-grants-nothing')?.textContent).toBe(OWNER_GRANTS_NOTHING);
    expect(OWNER_GRANTS_NOTHING).toMatch(/does not grant release authority/);
    expect(OWNER_GRANTS_NOTHING).toMatch(/self-approval/);
    expect(shown.q('owner-picker-gap')?.textContent).toMatch(/Other staff: blocked/);
    // Reason: one single-line text input, no textarea, no fixed list.
    const reasonInput = shown.q('owner-reason') as HTMLInputElement;
    expect(reasonInput.tagName).toBe('INPUT');
    expect(reasonInput.type).toBe('text');
    expect(reasonInput.hasAttribute('maxlength')).toBe(false);
    expect(shown.host.querySelectorAll('textarea')).toHaveLength(0);
    expect(shown.host.querySelectorAll('select')).toHaveLength(1); // owner choice only
    expect(shown.q('owner-reason-help')?.textContent).toBe('Operational reason only, no custody details');
    expect(OWNER_REASON_HELP).toBe('Operational reason only, no custody details');
    expect(reasonInput.getAttribute('aria-describedby')).toBe('owner-reason-help');

    const btn = () => shown.q('owner-assign') as HTMLButtonElement;
    expect(btn().disabled).toBe(true);
    expect(shown.q('owner-block')?.textContent).toMatch(/^OWNER_REQUIRED/);
    choose(shown.q('owner-choice'), ADMIN);
    expect(btn().disabled).toBe(true);
    expect(shown.q('owner-block')?.textContent).toMatch(/^REASON_REQUIRED: A reason is required/);
    typeInto(shown.q('owner-reason'), '    ');
    expect(btn().disabled).toBe(true);
    expect(shown.q('owner-block')?.textContent).toMatch(/^REASON_REQUIRED: A reason is required/);
    act(() => btn().click());
    expect(onAssign).not.toHaveBeenCalled();
    typeInto(shown.q('owner-reason'), R1);
    expect(btn().disabled).toBe(false);
    act(() => btn().click());
    expect(onAssign).toHaveBeenCalledWith(ADMIN, R1);
    shown.cleanup();
  });

  it('shows the server result line (e.g. a refusal code) when provided', () => {
    const shown = mount(
      <OwnerAssignPanel item={view()} roles={['exception_operator']} choices={[]} disabled={false} result={explainOwnerError('STALE_VERSION', 'x')} onAssign={() => undefined} />,
    );
    expect(shown.q('owner-result')?.textContent).toMatch(/^STALE_VERSION: /);
    shown.cleanup();
  });
});

describe('P2-048c client owner route (fetch stub)', () => {
  it('POSTs /v1/exceptions/{id}/owner with the caller-supplied Idempotency-Key and the exact body', async () => {
    const calls = fetchStub(200, { exception: {}, assignment: {}, audit: {} });
    await client().assignExceptionOwner('case-1', { expectedVersion: 4, ownerUserId: OP_A, reason: R1 }, 'exception-owner-k1');
    expect(calls[0]!.url).toBe('http://127.0.0.1:9/v1/exceptions/case-1/owner');
    expect(calls[0]!.init.method).toBe('POST');
    const h = new Headers(calls[0]!.init.headers);
    expect(h.get('idempotency-key')).toBe('exception-owner-k1');
    expect(h.get('authorization')).toMatch(/^Bearer /);
    expect(h.get('x-school-id')).toBe(SCHOOL);
    expect(calls[0]!.url).not.toMatch(/token/);
    expect(JSON.parse(String(calls[0]!.init.body))).toEqual({ expectedVersion: 4, ownerUserId: OP_A, reason: R1 });
  });
  it('surfaces 422 OWNER_NOT_ELIGIBLE as a CloudApiError', async () => {
    fetchStub(422, { code: 'OWNER_NOT_ELIGIBLE', message: 'not eligible' });
    const err = await client()
      .assignExceptionOwner('case-1', { expectedVersion: 4, ownerUserId: OP_A, reason: R1 }, 'k')
      .catch((e: unknown) => e);
    expect((err as CloudApiError).code).toBe('OWNER_NOT_ELIGIBLE');
  });
});

describe('P2-048c VISIT_DISASSOCIATED on handoff', () => {
  it('handoffOrBlock maps 409 VISIT_DISASSOCIATED to a visit-observation disassociation; other errors pass through', async () => {
    fetchStub(409, { code: 'VISIT_DISASSOCIATED', message: 'the visit has a recorded disassociation' });
    const err = await handoffOrBlock(client(OAK_RCC), { dismissalId: 'd1', version: 1 }, 'v1').catch((e: unknown) => e);
    expect(err).toBeInstanceOf(HandoffVisitDisassociatedError);
    const msg = (err as Error).message;
    expect(msg).toMatch(/^VISIT_DISASSOCIATED: Handoff refused/);
    expect(msg).toMatch(/not an exception resolution/);
    expect(msg).toMatch(/no re-link workflow/);
    expect(msg).toMatch(/stays blocked/);

    fetchStub(409, { code: 'STALE_VERSION', message: 'stale' });
    const stale = await handoffOrBlock(client(OAK_RCC), { dismissalId: 'd1', version: 1 }, 'v1').catch((e: unknown) => e);
    expect(stale).toBeInstanceOf(CloudApiError);
    expect(stale).not.toBeInstanceOf(HandoffVisitDisassociatedError);
  });

  it('handoffBlockText prefers the server refusal, else the visit read; null otherwise', () => {
    expect(handoffBlockText(undefined, 'VISIT_DISASSOCIATED: x')).toBe('VISIT_DISASSOCIATED: x');
    expect(handoffBlockText({ disassociated: true }, undefined)).toContain(HANDOFF_VISIT_DISASSOCIATED_COPY);
    expect(handoffBlockText({ disassociated: false }, undefined)).toBeNull();
  });

  const batch: BatchDto = { batchId: 'batch-0001', sessionId: 's', schoolId: SCHOOL, laneId: 'lane-1', state: 'released', version: 2, visitIds: ['v1'] };
  const visit = (disassociated: boolean): VisitDto => ({
    visitId: 'v1', sessionId: 's', schoolId: SCHOOL, laneId: 'lane-1', vehicleId: null, familyId: null, state: 'queued', version: 2, studentIds: [], disassociated,
  });
  const dismissal: DismissalDto = { dismissalId: 'd1', sessionId: 's', schoolId: SCHOOL, studentId: 'stu', visitId: 'v1', state: 'ready_for_pickup', releaseCommitId: null, version: 3 };
  const card = (v: VisitDto, blocks?: Record<string, string>) => (
    <BatchCard
      batch={batch}
      visits={[v]}
      dismissals={[dismissal]}
      actionPhase="idle"
      highImpactDisabled={false}
      onStage={() => undefined}
      onAuthorizeExit={() => undefined}
      onHoldBatch={() => undefined}
      onHoldDismissal={() => undefined}
      onRetainDismissal={() => undefined}
      onAdvanceDismissal={() => undefined}
      onDemoStale={() => undefined}
      handoffBlocks={blocks}
    />
  );
  const advance = (host: HTMLElement) =>
    [...host.querySelectorAll('button')].find((b) => b.textContent?.startsWith('Advance handoff')) as HTMLButtonElement | undefined;

  it('BatchCard shows the block and does not offer handoff for a disassociated visit; no re-link control', () => {
    const shown = mount(card(visit(true)));
    expect(shown.q('handoff-blocked-d1')?.textContent).toMatch(/^VISIT_DISASSOCIATED/);
    expect(advance(shown.host)?.disabled).toBe(true);
    expect([...shown.host.querySelectorAll('button')].some((b) => /re-?link/i.test(b.textContent ?? ''))).toBe(false);
    shown.cleanup();

    const refused = mount(card(visit(false), { d1: 'VISIT_DISASSOCIATED: Handoff refused …' }));
    expect(refused.q('handoff-blocked-d1')?.textContent).toMatch(/Handoff refused/);
    expect(advance(refused.host)?.disabled).toBe(true);
    refused.cleanup();

    const normal = mount(card(visit(false)));
    expect(normal.q('handoff-blocked-d1')).toBeNull();
    expect(advance(normal.host)?.disabled).toBe(false);
    normal.cleanup();
  });

  it('the client has no re-link method and no guardian-only route', () => {
    expect(clientSource).not.toMatch(/re-?link/i);
    expect(clientSource).not.toMatch(/\/v1\/delegations\/[^'"`]*\/revoke/);
    expect(clientSource).not.toMatch(/change-requests/);
  });
});
