/**
 * TASK-P2-131r c4 follow-up (Coordinator, Dec 18): after an answered 409 refusal the RCC must send the
 * mutation exactly once (never auto-resend) and re-read server state so the screen shows the server's
 * current state next to the refusal. VERSION_CONFLICT / STALE_VERSION stay version conflicts.
 * Mounted screens (App) over a mocked synthetic server on http://synthetic.invalid. Synthetic data only.
 */
import { createRoot, type Root } from 'react-dom/client';
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../App.js';
import type { BatchDto, DismissalDto, SessionDto, SessionSnapshotDto, VisitDto } from '../api/types.js';
import { SERVER_CODE_COPY } from './serverCodes.js';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const SCHOOL = '22222222-2222-4222-8222-222222222201';
const SESSION = 'bbbb2222-2222-4222-8222-222222222201'; // OAKRIDGE.sessionOakEnhanced: the ops workspace prefers it
const VISIT = 'aaaaaaaa-0000-4000-8000-0000000118b1';
const BATCH = 'aaaaaaaa-0000-4000-8000-0000000118c1';
const DISMISSAL = 'aaaaaaaa-0000-4000-8000-0000000118d1';
const STUDENT = '44444444-4444-4444-8444-444444444401';
const COMMIT = 'aaaaaaaa-0000-4000-8000-0000000118e1';

type Call = { method: string; url: string };
let calls: Call[] = [];
let root: Root | null = null;
let host: HTMLDivElement | null = null;

const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } });

const session = (over: Partial<SessionDto> = {}): SessionDto =>
  ({ sessionId: SESSION, schoolId: SCHOOL, schoolDate: '2027-05-03', mode: 'STANDARD', status: 'active', version: 2, ...over }) as SessionDto;
const dis = (state: string, extra: Partial<DismissalDto> = {}): DismissalDto =>
  ({ dismissalId: DISMISSAL, sessionId: SESSION, schoolId: SCHOOL, studentId: STUDENT, visitId: VISIT, state, releaseCommitId: null, version: 3, ...extra }) as DismissalDto;

type Snap = { dismissal: DismissalDto; visitState: string; batchState?: string; sessionStatus?: string };
function snapshot(s: Snap): SessionSnapshotDto {
  return {
    session: session({ status: s.sessionStatus ?? 'active' }),
    visits: [{ visitId: VISIT, sessionId: SESSION, schoolId: SCHOOL, laneId: 'L1', vehicleId: null, familyId: null, state: s.visitState, version: 1, studentIds: [STUDENT] } as VisitDto],
    batches: [{ batchId: BATCH, sessionId: SESSION, schoolId: SCHOOL, laneId: 'L1', state: s.batchState ?? 'staging', version: 3, visitIds: [VISIT] } as BatchDto],
    dismissals: [s.dismissal],
    generatedAt: new Date().toISOString(),
    recommendedStaleAfterMs: 600_000,
    etag: '"syn-1"',
  } as SessionSnapshotDto;
}

/**
 * `before` is served until the mutation is answered; `after` afterwards, so a refetch is visible as a
 * state change on screen. `refuse` is the mutation's answer.
 */
function installServer(opts: {
  roles: string[];
  before: Snap;
  after: Snap;
  refuse: { method: 'POST'; path: string; status: number; body: unknown };
}) {
  calls = [];
  let refused = false;
  vi.stubEnv('VITE_CLOUD_API_URL', 'http://synthetic.invalid');
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const method = (init?.method ?? 'GET').toUpperCase();
    calls.push({ method, url });
    if (!url.startsWith('http://synthetic.invalid/')) throw new Error(`unexpected host ${url}`);
    const p = new URL(url).pathname;
    const snap = () => snapshot(refused ? opts.after : opts.before);
    if (p === '/health') return json(200, { ok: true, service: 'synthetic', persistence: 'memory' });
    if (p === '/v1/me') return json(200, { actorId: '33333333-3333-4333-8333-333333333301', memberships: [{ schoolId: SCHOOL, roles: opts.roles, timezone: 'America/Chicago' }] });
    if (p === '/v1/sessions' && method === 'GET') return json(200, { sessions: [snap().session] });
    if (p.endsWith('/snapshot')) return json(200, snap(), { etag: '"syn-1"' });
    if (p === '/v1/exceptions' && method === 'GET') return json(200, { exceptions: [] });
    if (p === '/v1/audit-events') return json(200, { auditEvents: [] });
    if (p.endsWith('/events')) {
      const stream = new ReadableStream<Uint8Array>({
        start(c) { c.enqueue(new TextEncoder().encode('event: hello\ndata: {"recommendedStaleAfterMs":600000,"heartbeatIntervalMs":600000}\n\n')); },
      });
      return new Response(stream, { status: 200, headers: { 'content-type': 'text/event-stream' } });
    }
    if (method === opts.refuse.method && p === opts.refuse.path) {
      refused = true;
      return json(opts.refuse.status, opts.refuse.body);
    }
    return json(404, { code: 'NOT_FOUND', message: `synthetic: ${method} ${p}` });
  }));
}

async function settle(times = 12) {
  for (let i = 0; i < times; i++) await act(async () => { await new Promise((r) => setTimeout(r, 10)); });
}

async function mountApp(waitFor: string) {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => { root!.render(<App />); });
  for (let i = 0; i < 30 && !host.querySelector(`[data-testid="${waitFor}"]`); i++) {
    await act(async () => { await new Promise((r) => setTimeout(r, 10)); });
  }
  expect(host.querySelector(`[data-testid="${waitFor}"]`)).not.toBeNull();
  return host;
}

const posts = () => calls.filter((c) => c.method === 'POST');
const snapshotGets = () => calls.filter((c) => c.method === 'GET' && new URL(c.url).pathname.endsWith('/snapshot')).length;
const q = (h: HTMLElement, id: string) => h.querySelector(`[data-testid="${id}"]`) as HTMLElement | null;

beforeEach(() => { window.location.hash = ''; });
afterEach(async () => {
  await act(async () => { root?.unmount(); });
  host?.remove();
  root = null;
  host = null;
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

async function clickAdvance(h: HTMLElement) {
  const btn = [...h.querySelectorAll('button')].find((b) => b.textContent?.includes('Advance handoff (sim)')) as HTMLButtonElement;
  expect(btn).toBeTruthy();
  expect(btn.disabled).toBe(false);
  await act(async () => { btn.click(); });
  await settle();
}

describe('Live handoff / confirm-physical-handoff: 409 refusal is sent once and the screen re-reads server state', () => {
  it.each([
    ['handoff', 'ready_for_pickup', null, 'INVALID_TRANSITION', 'Visit is exited', 'handed_over'],
    ['handoff', 'ready_for_pickup', null, 'ALREADY_CONSUMED', 'This student already has a release on this school date', 'absent'],
    ['confirm-physical-handoff', 'release_authorized', COMMIT, 'INVALID_TRANSITION', 'Visit is cancelled', 'handed_over'],
  ] as const)('%s from %s → 409 %s: one POST, snapshot re-read, server state shown with the refusal', async (route, from, commit, code, message, serverState) => {
    installServer({
      roles: ['rcc_operator', 'pickup_staff'],
      before: { dismissal: dis(from, { releaseCommitId: commit }), visitState: 'queued' },
      after: { dismissal: dis(serverState, { releaseCommitId: commit, version: 4 }), visitState: 'exited' },
      refuse: { method: 'POST', path: `/v1/dismissals/${DISMISSAL}/${route}`, status: 409, body: { code, message, requestId: 'req_synthetic' } },
    });
    const h = await mountApp(`batch-outcome-${DISMISSAL}`);
    expect(q(h, `batch-outcome-${DISMISSAL}`)?.getAttribute('data-dismissal-state')).toBe(from);
    const snapsBefore = snapshotGets();
    await clickAdvance(h);

    expect(posts().map((c) => new URL(c.url).pathname)).toEqual([`/v1/dismissals/${DISMISSAL}/${route}`]); // (a) exactly once
    expect(snapshotGets()).toBeGreaterThan(snapsBefore); // (b) refetched
    expect(q(h, `batch-outcome-${DISMISSAL}`)?.getAttribute('data-dismissal-state')).toBe(serverState); // server's current state shown
    const banner = h.querySelector('[data-screen-state]')!;
    expect(banner.getAttribute('data-screen-state')).toBe('error');
    expect(banner.textContent).toContain(`${code}: `);
    expect(banner.textContent).toContain(`(${message})`);
    expect(banner.textContent).not.toContain('Refresh before retrying');
    await settle(20);
    expect(posts()).toHaveLength(1); // still once after settling
  });

  it.each(['STALE_VERSION', 'VERSION_CONFLICT'] as const)('(c) %s on handoff stays a version conflict: stale banner, no refetch-driven refusal', async (code) => {
    installServer({
      roles: ['rcc_operator', 'pickup_staff'],
      before: { dismissal: dis('ready_for_pickup'), visitState: 'queued' },
      after: { dismissal: dis('ready_for_pickup'), visitState: 'queued' },
      refuse: { method: 'POST', path: `/v1/dismissals/${DISMISSAL}/handoff`, status: 409, body: { code, message: 'stale' } },
    });
    const h = await mountApp(`batch-outcome-${DISMISSAL}`);
    await clickAdvance(h);
    expect(posts()).toHaveLength(1);
    const banner = h.querySelector('[data-screen-state]')!;
    expect(banner.getAttribute('data-screen-state')).toBe('stale');
    expect(banner.textContent).toContain('Refresh before retrying');
  });
});

describe('Ops reconciliation / dispositions / cancel / discard / close: 409 refusal is sent once and server state is re-read', () => {
  beforeEach(() => { window.location.hash = '#/admin'; });

  async function click(h: HTMLElement, id: string) {
    const b = q(h, id) as HTMLButtonElement;
    expect(b, id).not.toBeNull();
    expect(b.disabled, `${id} enabled`).toBe(false);
    await act(async () => { b.click(); });
    await settle();
  }
  function choose(h: HTMLElement, id: string, value: string) {
    const sel = q(h, id) as HTMLSelectElement;
    act(() => {
      sel.value = value;
      sel.dispatchEvent(new Event('change', { bubbles: true }));
    });
  }

  const RCC = ['rcc_operator', 'pickup_staff'];
  const ADMIN = ['school_admin'];

  it('visit cancel → 409 INVALID_STATE: one POST, re-read, the visit shows the server state beside the refusal', async () => {
    installServer({
      roles: RCC,
      before: { dismissal: dis('absent'), visitState: 'queued', batchState: 'locked' },
      after: { dismissal: dis('absent'), visitState: 'cancelled', batchState: 'locked' },
      refuse: { method: 'POST', path: `/v1/visits/${VISIT}/cancel`, status: 409, body: { code: 'INVALID_STATE', message: 'blocked', details: { blockers: [{ code: 'student_held', studentId: STUDENT }] } } },
    });
    const h = await mountApp(`visit-cancel-${VISIT}`);
    expect(q(h, `recon-visit-${VISIT}`)?.getAttribute('data-visit-state')).toBe('queued');
    choose(h, `visit-cancel-reason-${VISIT}`, 'all_students_non_car');
    const snaps = snapshotGets();
    await click(h, `visit-cancel-${VISIT}`);
    expect(posts().map((c) => new URL(c.url).pathname)).toEqual([`/v1/visits/${VISIT}/cancel`]);
    expect(snapshotGets()).toBeGreaterThan(snaps);
    expect(q(h, `recon-visit-${VISIT}`)).toBeNull(); // cancelled visit is no longer listed as open: server state shown
    expect(q(h, 'recon-result')?.textContent).toMatch(/^INVALID_STATE: /);
  });

  it('batch discard → 409 RECONCILIATION_INCOMPLETE: one POST, re-read, batch shows the server state', async () => {
    installServer({
      roles: RCC,
      before: { dismissal: dis('absent'), visitState: 'cancelled', batchState: 'forming' },
      after: { dismissal: dis('absent'), visitState: 'cancelled', batchState: 'closed' },
      refuse: { method: 'POST', path: `/v1/batches/${BATCH}/discard`, status: 409, body: { code: 'RECONCILIATION_INCOMPLETE', message: 'member not cancelled' } },
    });
    const h = await mountApp(`batch-discard-${BATCH}`);
    const snaps = snapshotGets();
    await click(h, `batch-discard-${BATCH}`);
    expect(posts().map((c) => new URL(c.url).pathname)).toEqual([`/v1/batches/${BATCH}/discard`]);
    expect(snapshotGets()).toBeGreaterThan(snaps);
    expect(q(h, `recon-batch-${BATCH}`)).toBeNull(); // closed batch is no longer listed as open: server state shown
    expect(q(h, 'recon-result')?.textContent).toMatch(/^RECONCILIATION_INCOMPLETE: /);
  });

  it('school_admin record absent → 409 INVALID_TRANSITION: one POST, re-read, the row shows the server state', async () => {
    installServer({
      roles: ADMIN,
      before: { dismissal: dis('expected', { visitId: null }), visitState: 'queued' },
      after: { dismissal: dis('held', { visitId: null }), visitState: 'queued' },
      refuse: { method: 'POST', path: `/v1/dismissals/${DISMISSAL}/mark-absent`, status: 409, body: { code: 'INVALID_TRANSITION', message: 'held' } },
    });
    const h = await mountApp(`record-absent-${DISMISSAL}`);
    choose(h, `record-reason-${DISMISSAL}`, 'school_record');
    const snaps = snapshotGets();
    await click(h, `record-absent-${DISMISSAL}`);
    expect(posts().map((c) => new URL(c.url).pathname)).toEqual([`/v1/dismissals/${DISMISSAL}/mark-absent`]);
    expect(snapshotGets()).toBeGreaterThan(snaps);
    expect(q(h, `recon-student-${DISMISSAL}`)?.getAttribute('data-dismissal-state')).toBe('held');
    expect(q(h, 'recon-result')?.textContent).toMatch(/^INVALID_TRANSITION: /);
  });

  it('school_admin revert → 409 INVALID_STATE: one POST, re-read, the row shows the server state', async () => {
    installServer({
      roles: ADMIN,
      before: { dismissal: dis('absent', { visitId: null }), visitState: 'queued' },
      after: { dismissal: dis('expected', { visitId: null }), visitState: 'queued' },
      refuse: { method: 'POST', path: `/v1/dismissals/${DISMISSAL}/revert`, status: 409, body: { code: 'INVALID_STATE', message: 'blocked', details: { blockers: [{ code: 'already_released_on_date', studentId: STUDENT }] } } },
    });
    const h = await mountApp(`revert-${DISMISSAL}`);
    choose(h, `revert-reason-${DISMISSAL}`, 'recorded_in_error');
    const snaps = snapshotGets();
    await click(h, `revert-${DISMISSAL}`);
    expect(posts().map((c) => new URL(c.url).pathname)).toEqual([`/v1/dismissals/${DISMISSAL}/revert`]);
    expect(snapshotGets()).toBeGreaterThan(snaps);
    expect(q(h, `recon-student-${DISMISSAL}`)?.getAttribute('data-dismissal-state')).toBe('expected');
    expect(q(h, 'recon-result')?.textContent).toMatch(/^INVALID_STATE: /);
  });

  it('session close → 409 DISPOSITION_INCOMPLETE: one POST, re-read, refusal stays visible; one close button', async () => {
    installServer({
      roles: ADMIN,
      before: { dismissal: dis('expected', { visitId: null }), visitState: 'exited' },
      after: { dismissal: dis('absent', { visitId: null }), visitState: 'exited' },
      refuse: { method: 'POST', path: `/v1/sessions/${SESSION}/close`, status: 409, body: { code: 'DISPOSITION_INCOMPLETE', message: 'students remain' } },
    });
    const h = await mountApp('close-session');
    const input = q(h, 'recon-id') as HTMLElement;
    act(() => {
      const proto = input instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
      Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(input, '0f0f0f0f-0000-4000-8000-000000131a07');
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.dispatchEvent(new Event('change', { bubbles: true }));
    });
    expect(q(h, `recon-student-${DISMISSAL}`)?.getAttribute('data-dismissal-state')).toBe('expected');
    const snaps = snapshotGets();
    await click(h, 'close-session');
    expect(posts().map((c) => new URL(c.url).pathname)).toEqual([`/v1/sessions/${SESSION}/close`]);
    expect(snapshotGets()).toBeGreaterThan(snaps);
    expect(q(h, `recon-student-${DISMISSAL}`)?.getAttribute('data-dismissal-state')).toBe('absent');
    expect(q(h, 'session-result')?.textContent).toMatch(/^DISPOSITION_INCOMPLETE: /);
    expect(h.querySelectorAll('[data-testid="close-session"]').length).toBe(1);
  });

  it.each(['STALE_VERSION', 'VERSION_CONFLICT'] as const)('(c) %s on visit cancel stays a conflict: one POST, "Refresh before trying again", no automatic resend', async (code) => {
    installServer({
      roles: RCC,
      before: { dismissal: dis('absent'), visitState: 'queued', batchState: 'locked' },
      after: { dismissal: dis('absent'), visitState: 'queued', batchState: 'locked' },
      refuse: { method: 'POST', path: `/v1/visits/${VISIT}/cancel`, status: 409, body: { code, message: 'stale' } },
    });
    const h = await mountApp(`visit-cancel-${VISIT}`);
    choose(h, `visit-cancel-reason-${VISIT}`, 'all_students_non_car');
    await click(h, `visit-cancel-${VISIT}`);
    expect(posts()).toHaveLength(1);
    expect(q(h, 'recon-result')?.textContent).toMatch(new RegExp(`^${code}: .*Refresh before trying again\\.$`));
    await settle(20);
    expect(posts()).toHaveLength(1);
  });

  it('copy sanity: the INVALID_TRANSITION copy is the existing one', () => {
    expect(SERVER_CODE_COPY.INVALID_TRANSITION).toBeTruthy();
  });
});
