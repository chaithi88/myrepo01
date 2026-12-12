/**
 * P2-131r: absent / bus / walker dispositions in Live and the reconciliation list; visit exit and
 * batch begin-clearing / close from the EXISTING SessionClosePanel (rcc_operator only); no RCC
 * disposition recording control (Q1 OPEN). Bound to packages/contracts fixtures on main d15d9b75.
 * Synthetic data only. Mocks are labelled; the live routes are covered by realapi/p2131rpending.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { CloudApiClient, CloudApiError } from '../api/client.js';
import type { BatchDto, DismissalDto, SessionDto, VisitDto } from '../api/types.js';
import { SessionClosePanel } from '../components/SessionClosePanel.js';
import { RosterDispositions } from '../components/RosterDispositions.js';
import { BatchCard } from '../components/BatchCard.js';
import {
  DISPOSITION_RECORD_ROLES,
  RCC_RENDERS_DISPOSITION_RECORDING,
  canRecordDispositionInRcc,
  countDispositions,
  dispositionKind,
  dispositionLabel,
  otherMethodOf,
} from './dispositions.js';
import { dismissalOutcomeView, domainOutcomeLabel } from './dismissalOutcome.js';
import { countVehiclePickupReleases, dispositionTagLabel, isAvailableForCarPickup } from './releaseAccounting.js';
import {
  RECON_CONFLICT_CODES,
  classifyReconError,
  explainReconError,
  nextReconAttempt,
  planBatchBeginClearing,
  planBatchClose,
  planVisitExit,
  reconAttemptRetryable,
  summarizeReconciliation,
} from './reconciliation.js';
import { SERVER_CODE_COPY, isRefusalNotConflict } from './serverCodes.js';
import { classifyLiveError } from './liveErrorClass.js';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// Tests run from apps/rcc (vitest root).
const FIX = `${resolve(process.cwd(), '../../packages/contracts/fixtures/responses')}/`;
const fixture = <T,>(name: string): T => JSON.parse(readFileSync(`${FIX}${name}`, 'utf8')) as T;

const SID = 'bbbb2222-2222-4222-8222-222222222231';
const SCHOOL = '22222222-2222-4222-8222-222222222201';
const ALL_ROLES = ['school_admin', 'rcc_operator', 'pickup_staff', 'classroom_staff', 'exception_operator', 'enhanced_verifier', 'guardian'];
const NON_OPS = ALL_ROLES.filter((r) => r !== 'rcc_operator');

function session(status = 'active'): SessionDto {
  return { sessionId: SID, schoolId: SCHOOL, schoolDate: '2028-01-10', mode: 'STANDARD', status, version: 3 };
}
function visit(id: string, state: string, extra: Partial<VisitDto> = {}): VisitDto {
  return { visitId: id, sessionId: SID, schoolId: SCHOOL, laneId: 'lane-1', vehicleId: null, familyId: null, state, version: 5, studentIds: [], ...extra };
}
function batch(id: string, state: string, visitIds: string[]): BatchDto {
  return { batchId: id, sessionId: SID, schoolId: SCHOOL, laneId: 'lane-1', state, version: 6, visitIds };
}
function row(id: string, state: string, extra: Partial<DismissalDto> = {}): DismissalDto {
  return {
    dismissalId: id,
    sessionId: SID,
    schoolId: SCHOOL,
    studentId: `44444444-4444-4444-8444-4444444444${id.slice(-2)}`,
    visitId: null,
    state,
    releaseCommitId: null,
    version: 2,
    ...extra,
  };
}

const V1 = '66666666-6666-4666-8666-666666666601';
const V2 = '66666666-6666-4666-8666-666666666602';
const B1 = '77777777-7777-4777-8777-777777777701';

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

/** Wording must never imply a release, a cleared hold, or granted authority. */
const IMPLIES_RELEASE = /\b(released|collected|picked up|cleared hold|holds? cleared|authori[sz]ed|grants? (pickup )?authority)\b/i;
function assertNoReleaseImplication(text: string) {
  const stripped = text
    .replace(/not (a )?vehicle pickup release/gi, '')
    .replace(/not collected/gi, '')
    .replace(/not released/gi, '')
    .replace(/do not clear holds or give anyone pickup authority/gi, '')
    .replace(/nobody was marked collected/gi, '');
  expect(stripped).not.toMatch(IMPLIES_RELEASE);
}

describe('P2-131r dispositions (contract fixtures)', () => {
  const bus = fixture<DismissalDto>('dismissal-row.bus.response.json');
  const walker = fixture<DismissalDto>('dismissal-row.walker.response.json');
  const absent = fixture<DismissalDto>('dismissal-row.absent.response.json');
  const retained = fixture<DismissalDto>('dismissal-row.retained-null-method.response.json');

  it('names absent, bus, walker and retained from the contract rows', () => {
    expect(dispositionKind(absent)).toBe('absent');
    expect(dispositionKind(bus)).toBe('bus');
    expect(dispositionKind(walker)).toBe('walker');
    expect(dispositionKind(retained)).toBe('retained');
    expect(dispositionLabel(bus)).toBe('Bus (disposition; not a vehicle pickup release; not collected)');
    expect(dispositionLabel(walker)).toBe('Walker (disposition; not a vehicle pickup release; not collected)');
    expect(dispositionLabel(absent)).toBe('Absent (disposition; not a vehicle pickup release)');
    expect(dispositionLabel(retained)).toBe('Dismissed another way (disposition; not a vehicle pickup release; not collected)');
    expect(domainOutcomeLabel(bus.state, bus)).toBe(dispositionLabel(bus));
    expect(dismissalOutcomeView(walker).domainLabel).toBe(dispositionLabel(walker));
    expect(dispositionTagLabel(bus.state, bus)).toBe(dispositionLabel(bus));
    // P2-124 callers without detail keep their label.
    expect(dispositionTagLabel('dismissed_other_method')).toMatch(/^Dismissed another way/);
    for (const d of [bus, walker, absent, retained]) assertNoReleaseImplication(dispositionLabel(d)!);
  });

  it('otherMethod counts only on dismissed_other_method; unknown values are shown raw', () => {
    expect(otherMethodOf({ state: 'absent', otherMethod: 'bus' })).toBeNull();
    expect(dispositionKind({ state: 'handed_over', otherMethod: 'bus' })).toBeNull();
    expect(dispositionKind({ state: 'dismissed_other_method' })).toBe('other_method_unspecified');
    const odd = { state: 'dismissed_other_method', otherMethod: 'car' };
    expect(dispositionKind(odd)).toBe('other_method_unrecognized');
    expect(dispositionLabel(odd)).toContain('"car" not recognized');
  });

  it('dispositions are not releases and never available for car pickup', () => {
    for (const d of [bus, walker, absent, retained]) expect(isAvailableForCarPickup(d.state)).toBe(false);
    expect(countVehiclePickupReleases([bus.state, walker.state, absent.state, 'handed_over'])).toBe(1);
    expect(countDispositions([bus, walker, absent, retained, row('x1', 'handed_over')])).toEqual({
      absent: 1,
      bus: 1,
      walker: 1,
      retained: 1,
      otherUnspecified: 0,
    });
  });

  it('Q1 (P2-131a4): RCC recording gate is school_admin only; contract roles are classroom_staff + school_admin', () => {
    expect(RCC_RENDERS_DISPOSITION_RECORDING).toBe(true);
    expect(DISPOSITION_RECORD_ROLES).toEqual(['classroom_staff', 'school_admin']);
    for (const r of ALL_ROLES) expect(canRecordDispositionInRcc([r])).toBe(r === 'school_admin');
    expect(canRecordDispositionInRcc(['rcc_operator', 'pickup_staff'])).toBe(false);
  });

  it('Live roster list shows bus / walker / absent as dispositions with no recording button', () => {
    const rows = [
      { ...bus, dismissalId: 'd-bus' },
      { ...walker, dismissalId: 'd-walk' },
      { ...absent, dismissalId: 'd-abs' },
      row('d-exp01', 'expected'),
      row('d-car02', 'ready_for_pickup', { visitId: V1 }),
    ];
    const ui = mount(createElement(RosterDispositions, { dismissals: rows }));
    expect(ui.q('roster-row-d-bus')?.textContent).toContain('Bus (disposition; not a vehicle pickup release; not collected)');
    expect(ui.q('roster-row-d-walk')?.textContent).toContain('Walker (disposition');
    expect(ui.q('roster-row-d-abs')?.textContent).toContain('Absent (disposition');
    for (const id of ['d-bus', 'd-walk', 'd-abs']) {
      expect(ui.q(`roster-row-${id}`)?.dataset.carPickup).toBe('unavailable');
      expect(ui.q(`roster-row-${id}`)?.dataset.countsAsRelease).toBe('no');
    }
    expect(ui.q('roster-row-d-exp01')?.textContent).toContain('needs a final disposition');
    expect(ui.q('roster-row-d-car02')).toBeNull(); // car-visit row stays on its visit/batch card
    expect(ui.host.querySelectorAll('button').length).toBe(0);
    assertNoReleaseImplication(ui.host.textContent ?? '');
    ui.unmount();
  });

  it('BatchCard: an absent row on a car visit offers no Advance and reads as a disposition', () => {
    const d = row('d-abs03', 'absent', { visitId: V1 });
    const ui = mount(
      createElement(BatchCard, {
        batch: batch(B1, 'locked', [V1]),
        visits: [visit(V1, 'queued', { studentIds: [d.studentId] })],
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
    const out = ui.q(`batch-outcome-${d.dismissalId}`)!;
    expect(out.dataset.carPickup).toBe('unavailable');
    expect(out.textContent).toContain('Absent (disposition; not a vehicle pickup release)');
    expect(out.textContent).not.toContain('Advance handoff');
    expect(ui.host.textContent).not.toMatch(/mark absent|record (bus|walker|absent)/i);
    ui.unmount();
  });
});

describe('P2-131r visit exit / batch begin-clearing / close plans', () => {
  const resolved = visit(V1, 'pickup_resolved');
  const exitBatch = batch(B1, 'exit_authorized', [V1]);
  const handed = row('d-h04', 'handed_over', { visitId: V1 });
  const base = {
    roles: ['rcc_operator'],
    sessionStatus: 'active',
    visit: resolved,
    batches: [exitBatch],
    dismissals: [handed],
    physicalExitConfirmed: true,
  };

  it('visit exit sends exactly the contract body for rcc_operator', () => {
    const plan = planVisitExit(base);
    expect(plan.send).toBe(true);
    if (!plan.send) return;
    expect(plan.body).toEqual({ expectedVersion: 5, physicalExitConfirmed: true });
    expect(Object.keys(plan.body).sort()).toEqual(Object.keys(fixture('visit-exit-request.valid.json')).sort());
    expect(planVisitExit({ ...base, sessionStatus: 'reopened' }).send).toBe(true);
    expect(planVisitExit({ ...base, batches: [batch(B1, 'clearing', [V1])] }).send).toBe(true);
  });

  it('visit exit refusals use contract codes and send nothing', () => {
    const code = (p: ReturnType<typeof planVisitExit>) => (p.send ? 'OK' : p.code);
    for (const r of NON_OPS) expect(code(planVisitExit({ ...base, roles: [r] }))).toBe('ROLE_DENIED');
    expect(code(planVisitExit({ ...base, roles: ['pickup_staff', 'school_admin'] }))).toBe('ROLE_DENIED');
    expect(code(planVisitExit({ ...base, sessionStatus: 'closed' }))).toBe('SESSION_CLOSED');
    expect(code(planVisitExit({ ...base, sessionStatus: 'draft' }))).toBe('SESSION_NOT_ACTIVE');
    expect(code(planVisitExit({ ...base, visit: visit(V1, 'loading') }))).toBe('INVALID_TRANSITION');
    expect(code(planVisitExit({ ...base, visit: visit(V1, 'exited') }))).toBe('INVALID_TRANSITION');
    expect(code(planVisitExit({ ...base, batches: [batch(B1, 'held', [V1])] }))).toBe('INVALID_STATE');
    expect(code(planVisitExit({ ...base, batches: [] }))).toBe('INVALID_STATE');
    expect(code(planVisitExit({ ...base, dismissals: [row('d-r05', 'ready_for_pickup', { visitId: V1 })] }))).toBe('BATCH_UNRESOLVED');
    expect(code(planVisitExit({ ...base, dismissals: [row('d-h06', 'held', { visitId: V1 })] }))).toBe('BATCH_UNRESOLVED');
    expect(code(planVisitExit({ ...base, physicalExitConfirmed: false }))).toBe('EXIT_NOT_CONFIRMED');
    expect(code(planVisitExit({ ...base, offline: true }))).toBe('OFFLINE');
    // Absent / bus / walker bound students count as resolved for exit (INV-07 set).
    for (const s of ['absent', 'dismissed_other_method']) {
      expect(code(planVisitExit({ ...base, dismissals: [row('d-x07', s, { visitId: V1 })] }))).toBe('OK');
    }
    const blocked = planVisitExit({ ...base, physicalExitConfirmed: false });
    expect(blocked.send ? '' : blocked.message).toMatch(/^EXIT_NOT_CONFIRMED: .*No request will be sent\.$/);
  });

  it('begin clearing and batch close follow the contract order and bodies', () => {
    const b = { roles: ['rcc_operator'], sessionStatus: 'active', visits: [visit(V1, 'exited'), visit(V2, 'cancelled')] };
    const clear = planBatchBeginClearing({ ...b, batch: batch(B1, 'exit_authorized', [V1, V2]) });
    expect(clear.send && clear.body).toEqual({ expectedVersion: 6 });
    expect(Object.keys(fixture('batch-begin-clearing-request.valid.json'))).toEqual(['expectedVersion']);
    const close = planBatchClose({ ...b, batch: batch(B1, 'clearing', [V1, V2]), physicalExitConfirmed: true });
    expect(close.send && close.body).toEqual({ expectedVersion: 6, physicalExitConfirmed: true });
    expect(Object.keys(fixture('batch-close-request.valid.json')).sort()).toEqual(['expectedVersion', 'physicalExitConfirmed']);

    const code = (p: { send: boolean; code: string }) => (p.send ? 'OK' : p.code);
    for (const r of NON_OPS) {
      expect(code(planBatchBeginClearing({ ...b, roles: [r], batch: batch(B1, 'exit_authorized', [V1]) }))).toBe('ROLE_DENIED');
      expect(code(planBatchClose({ ...b, roles: [r], batch: batch(B1, 'clearing', [V1]), physicalExitConfirmed: true }))).toBe('ROLE_DENIED');
    }
    expect(code(planBatchBeginClearing({ ...b, batch: batch(B1, 'release_ready', [V1]) }))).toBe('INVALID_TRANSITION');
    expect(code(planBatchBeginClearing({ ...b, visits: [visit(V1, 'exited', { disassociated: true })], batch: batch(B1, 'exit_authorized', [V1]) }))).toBe('VISIT_DISASSOCIATED');
    expect(code(planBatchClose({ ...b, batch: batch(B1, 'exit_authorized', [V1]), physicalExitConfirmed: true }))).toBe('INVALID_TRANSITION');
    expect(code(planBatchClose({ ...b, visits: [visit(V1, 'pickup_resolved')], batch: batch(B1, 'clearing', [V1]), physicalExitConfirmed: true }))).toBe('RECONCILIATION_INCOMPLETE');
    expect(code(planBatchClose({ ...b, batch: batch(B1, 'clearing', [V1]), physicalExitConfirmed: false }))).toBe('EXIT_NOT_CONFIRMED');
    expect(code(planBatchClose({ ...b, sessionStatus: 'closed', batch: batch(B1, 'clearing', [V1]), physicalExitConfirmed: true }))).toBe('SESSION_CLOSED');
  });
});

describe('P2-131r errors: every contract code is "CODE: plain words (server detail)"; conflict split kept', () => {
  const NEW_ROUTE_CODES = [
    'VALIDATION', 'PAYLOAD_TOO_LARGE', 'CROSS_SCHOOL_DENIED', 'ROLE_DENIED', 'IDEMPOTENCY_KEY_MISSING',
    'IDEMPOTENCY_KEY_REUSE', 'EXIT_NOT_CONFIRMED', 'VISIT_NOT_FOUND', 'BATCH_NOT_FOUND', 'DISMISSAL_NOT_FOUND',
    'CLASSROOM_DENIED', 'SESSION_CLOSED', 'SESSION_NOT_ACTIVE', 'VERSION_CONFLICT', 'STALE_VERSION',
    'INVALID_TRANSITION', 'INVALID_STATE', 'BATCH_UNRESOLVED', 'VISIT_DISASSOCIATED', 'RECONCILIATION_INCOMPLETE',
    'METHOD_MISMATCH', 'STUDENT_UNAVAILABLE',
  ];

  it('has plain words for every code the five P2-131a routes return', () => {
    for (const c of NEW_ROUTE_CODES) expect(SERVER_CODE_COPY[c], c).toBeTruthy();
  });

  it('formats fixture errors with the server detail in parentheses', () => {
    for (const [name, status] of [
      ['batch-reconciliation-incomplete.error.json', 409],
      ['visit-batch-unresolved.error.json', 409],
      ['method-mismatch.error.json', 409],
      ['exit-not-confirmed.error.json', 400],
    ] as const) {
      const body = fixture<{ code: string; message: string }>(name);
      const err = new CloudApiError(status, body, 'x');
      expect(explainReconError(err)).toBe(`${body.code}: ${SERVER_CODE_COPY[body.code]} (${body.message})`);
      expect(classifyReconError(err)).toBe('refusal');
    }
  });

  it('STALE_VERSION / VERSION_CONFLICT are conflicts; other contract 409s are refusals', () => {
    expect([...RECON_CONFLICT_CODES].sort()).toEqual(['STALE_VERSION', 'VERSION_CONFLICT']);
    for (const c of ['STALE_VERSION', 'VERSION_CONFLICT']) {
      const err = new CloudApiError(409, { code: c, message: 'stale' }, 'x');
      expect(classifyReconError(err)).toBe('conflict');
      expect(explainReconError(err)).toMatch(new RegExp(`^${c}: .*\\(stale\\) Refresh before trying again\\.$`));
    }
    for (const c of ['INVALID_TRANSITION', 'INVALID_STATE', 'BATCH_UNRESOLVED', 'SESSION_CLOSED', 'SESSION_NOT_ACTIVE', 'RECONCILIATION_INCOMPLETE', 'VISIT_DISASSOCIATED', 'METHOD_MISMATCH', 'IDEMPOTENCY_KEY_REUSE']) {
      expect(classifyReconError(new CloudApiError(409, { code: c }, 'x')), c).toBe('refusal');
    }
    // New global refusals. INVALID_TRANSITION joined NON_CONFLICT_409 in the c4 round (P2-131a8:
    // terminal-visit refusal on the handoff routes), so it is a global refusal too.
    for (const c of ['BATCH_UNRESOLVED', 'METHOD_MISMATCH', 'SESSION_CLOSED', 'SESSION_NOT_ACTIVE', 'IDEMPOTENCY_KEY_REUSE']) {
      expect(isRefusalNotConflict(409, c)).toBe(true);
    }
    expect(isRefusalNotConflict(409, 'INVALID_TRANSITION')).toBe(true);
    expect(classifyLiveError(new CloudApiError(409, { code: 'STALE_VERSION' }, 'x'))).toBe('conflict');
    expect(classifyReconError(new CloudApiError(403, { code: 'ROLE_DENIED' }, 'x'))).toBe('denied');
    expect(classifyReconError(new CloudApiError(0, { code: 'OFFLINE', message: 'fetch failed' }, 'x'))).toBe('offline');
    expect(explainReconError(new CloudApiError(0, { code: 'OFFLINE', message: 'fetch failed' }, 'x'))).toMatch(/^Network error \(fetch failed\): no answer/);
  });

  it('one Idempotency-Key per attempt; reused only to retry the same body after no answer', () => {
    let n = 0;
    const key = () => `k${++n}`;
    const a = nextReconAttempt(null, 'visit-exit', V1, { expectedVersion: 5, physicalExitConfirmed: true }, key);
    expect(nextReconAttempt(a, 'visit-exit', V1, { expectedVersion: 5, physicalExitConfirmed: true }, key).key).toBe(a.key);
    expect(nextReconAttempt(a, 'visit-exit', V1, { expectedVersion: 6, physicalExitConfirmed: true }, key).key).not.toBe(a.key);
    expect(nextReconAttempt({ ...a, open: false }, 'visit-exit', V1, { expectedVersion: 5, physicalExitConfirmed: true }, key).key).not.toBe(a.key);
    expect(reconAttemptRetryable(new CloudApiError(0, { code: 'OFFLINE' }, 'x'))).toBe(true);
    expect(reconAttemptRetryable(new CloudApiError(503, { code: 'X' }, 'x'))).toBe(true);
    expect(reconAttemptRetryable(new CloudApiError(409, { code: 'STALE_VERSION' }, 'x'))).toBe(false);
  });
});

describe('P2-131r client binds to the exact contract routes (fetch MOCK)', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('POSTs visit exit, begin-clearing and close with X-School-Id and the caller Idempotency-Key', async () => {
    const calls: Array<{ url: string; init: RequestInit }> = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
        calls.push({ url: String(url), init: init! });
        return new Response(JSON.stringify(fixture('batch-transition.clearing.response.json')), { status: 200 });
      }),
    );
    const client = new CloudApiClient({ baseUrl: 'http://127.0.0.1:1', actorId: '33333333-3333-4333-8333-333333333301', schoolId: SCHOOL });
    await client.exitVisit(V1, { expectedVersion: 5, physicalExitConfirmed: true }, 'visit-exit-k1');
    await client.beginBatchClearing(B1, { expectedVersion: 6 }, 'batch-begin-clearing-k2');
    await client.closeBatch(B1, { expectedVersion: 7, physicalExitConfirmed: true }, 'batch-close-k3');
    expect(calls.map((c) => [c.init.method, c.url.replace('http://127.0.0.1:1', '')])).toEqual([
      ['POST', `/v1/visits/${V1}/exit`],
      ['POST', `/v1/batches/${B1}/begin-clearing`],
      ['POST', `/v1/batches/${B1}/close`],
    ]);
    const headers = calls.map((c) => c.init.headers as Record<string, string>);
    expect(headers.map((h) => h['Idempotency-Key'])).toEqual(['visit-exit-k1', 'batch-begin-clearing-k2', 'batch-close-k3']);
    for (const h of headers) expect(h['X-School-Id']).toBe(SCHOOL);
    expect(calls.map((c) => JSON.parse(String(c.init.body)))).toEqual([
      { expectedVersion: 5, physicalExitConfirmed: true },
      { expectedVersion: 6 },
      { expectedVersion: 7, physicalExitConfirmed: true },
    ]);
  });
});

describe('P2-131r SessionClosePanel drives reconciliation (no duplicate close)', () => {
  const visits = [visit(V1, 'pickup_resolved'), visit(V2, 'exited')];
  const batches = [batch(B1, 'exit_authorized', [V1, V2])];
  const dismissals = [
    row('d-h11', 'handed_over', { visitId: V1 }),
    row('d-b12', 'dismissed_other_method', { otherMethod: 'bus' }),
    row('d-w13', 'dismissed_other_method', { otherMethod: 'walker' }),
    row('d-a14', 'absent'),
    row('d-e15', 'expected'),
    row('d-held16', 'held'),
  ];
  const recon = { visits, batches, dismissals };

  it('summarises what blocks close', () => {
    const s = summarizeReconciliation(recon);
    expect(s.vehiclePickupReleases).toBe(1);
    expect(s.dispositions).toMatchObject({ absent: 1, bus: 1, walker: 1 });
    expect(s.needingDisposition.map((d) => d.dismissalId)).toEqual(['d-e15']);
    expect(s.heldWithoutStaff.map((d) => d.dismissalId)).toEqual(['d-held16']);
    expect(s.openVisits.map((v) => v.visitId)).toEqual([V1]);
    expect(s.openBatches.map((b) => b.batchId)).toEqual([B1]);
    expect(s.looksReconciled).toBe(false);
  });

  it('rcc_operator (userOakRcc roles) sees exit / clearing / close controls; session close stays school_admin only', () => {
    const onExitVisit = vi.fn();
    const onBeginClearing = vi.fn();
    const onClose = vi.fn();
    const ui = mount(
      createElement(SessionClosePanel, {
        roles: ['rcc_operator', 'pickup_staff'],
        session: session(),
        recon,
        onExitVisit,
        onBeginClearing,
        onClose,
      }),
    );
    expect(ui.host.querySelectorAll('[data-testid="session-close-panel"]').length).toBe(1);
    expect(ui.q('reconciliation')).toBeTruthy();
    expect(ui.q(`recon-student-d-b12`)?.textContent).toContain('Bus (disposition; not a vehicle pickup release; not collected)');
    expect(ui.q(`recon-student-d-w13`)?.textContent).toContain('Walker (disposition');
    expect(ui.q(`recon-student-d-a14`)?.textContent).toContain('Absent (disposition');
    expect(ui.q(`recon-student-d-e15`)?.dataset.needsDisposition).toBe('yes');
    expect(ui.q(`recon-student-d-b12`)?.dataset.needsDisposition).toBe('no');
    expect(ui.q('recon-needs-disposition')?.textContent).toMatch(/^DISPOSITION_INCOMPLETE: 1 student/);
    expect(ui.q('recon-held-staff')?.textContent).toMatch(/^HELD_STAFF_REQUIRED: 1 held/);
    // Close session button exists once and is disabled for rcc_operator (school_admin only).
    expect(ui.host.querySelectorAll('[data-testid="close-session"]').length).toBe(1);
    expect((ui.q('close-session') as HTMLButtonElement).disabled).toBe(true);
    expect(ui.q('session-close-form')).toBeNull();
    // No disposition recording control.
    const buttons = Array.from(ui.host.querySelectorAll('button')).map((b) => b.textContent ?? '');
    expect(buttons.filter((t) => /absent|bus|walker/i.test(t))).toEqual([]);

    const exitBtn = ui.q(`visit-exit-${V1}`) as HTMLButtonElement;
    expect(exitBtn.disabled).toBe(true);
    expect(ui.q(`visit-exit-block-${V1}`)?.textContent).toMatch(/EXIT_NOT_CONFIRMED/);
    act(() => (ui.q(`visit-exit-confirm-${V1}`) as HTMLInputElement).click());
    expect(exitBtn.disabled).toBe(false);
    act(() => exitBtn.click());
    expect(onExitVisit).toHaveBeenCalledWith({ visitId: V1, body: { expectedVersion: 5, physicalExitConfirmed: true } });

    const clearBtn = ui.q(`batch-begin-clearing-${B1}`) as HTMLButtonElement;
    expect(clearBtn.disabled).toBe(false);
    act(() => clearBtn.click());
    expect(onBeginClearing).toHaveBeenCalledWith({ batchId: B1, body: { expectedVersion: 6 } });
    expect((ui.q(`batch-close-${B1}`) as HTMLButtonElement).disabled).toBe(true);
    expect(onClose).not.toHaveBeenCalled();
    ui.unmount();
  });

  it('school_admin and pickup_staff see the reconciliation summary but no exit / clearing / close-batch controls', () => {
    for (const roles of [['school_admin'], ['pickup_staff'], ['exception_operator']]) {
      const ui = mount(createElement(SessionClosePanel, { roles, session: session(), recon }));
      expect(ui.q('reconciliation')).toBeTruthy();
      expect(ui.q(`visit-exit-${V1}`)).toBeNull();
      expect(ui.q(`batch-begin-clearing-${B1}`)).toBeNull();
      expect(ui.q(`batch-close-${B1}`)).toBeNull();
      expect(ui.q('recon-ops-role-note')?.textContent).toMatch(/rcc_operator only/);
      if (roles[0] === 'school_admin') expect(ui.q('session-close-form')).toBeTruthy();
      ui.unmount();
    }
  });

  it('a clearing batch with every visit exited can be closed after the physical confirmation', () => {
    const onCloseBatch = vi.fn();
    const ui = mount(
      createElement(SessionClosePanel, {
        roles: ['rcc_operator'],
        session: session('reopened'),
        recon: { visits: [visit(V2, 'exited')], batches: [batch(B1, 'clearing', [V2])], dismissals: [] },
        onCloseBatch,
      }),
    );
    const closeBtn = ui.q(`batch-close-${B1}`) as HTMLButtonElement;
    expect(closeBtn.disabled).toBe(true);
    act(() => (ui.q(`batch-close-confirm-${B1}`) as HTMLInputElement).click());
    expect(closeBtn.disabled).toBe(false);
    act(() => closeBtn.click());
    expect(onCloseBatch).toHaveBeenCalledWith({ batchId: B1, body: { expectedVersion: 6, physicalExitConfirmed: true } });
    ui.unmount();
  });

  it('without snapshot rows the panel is unchanged (no reconciliation section)', () => {
    const ui = mount(createElement(SessionClosePanel, { roles: ['school_admin'], session: session() }));
    expect(ui.q('reconciliation')).toBeNull();
    expect(ui.q('close-session')).toBeTruthy();
    ui.unmount();
  });
});
