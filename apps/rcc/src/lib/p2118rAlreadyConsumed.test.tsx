/**
 * TASK-P2-118r: 409 ALREADY_CONSUMED ("This student already has a release on this school date",
 * contract P2-097s, server P2-115b / NF-18) on the RCC's handoff and confirm-physical-handoff calls.
 * jsdom + mocked fetch on a synthetic host (no network, never ports 4000/5173). Synthetic data only.
 */
import { createRoot, type Root } from 'react-dom/client';
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import clientSource from '../api/client.ts?raw';
import hookSource from '../hooks/useLiveWorkspace.ts?raw';
import { CloudApiError } from '../api/client.js';
import type { BatchDto, DismissalDto, SessionSnapshotDto, VisitDto } from '../api/types.js';
import App from '../App.js';
import { BatchCard } from '../components/BatchCard.js';
import { handoffOrBlock } from './handoffBlock.js';
import { classifyLiveError } from './liveErrorClass.js';
import { resolveScreenState } from './screenState.js';
import {
  NON_CONFLICT_409,
  SERVER_CODE_COPY,
  explainAlreadyConsumed,
  explainServerCode,
  isAlreadyConsumed,
  isBusinessRefusal,
  isRefusalNotConflict,
} from './serverCodes.js';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const SERVER_MSG = 'This student already has a release on this school date';
const EXPECTED_NO_DETAIL = 'ALREADY_CONSUMED: Already released today. This student already has a release on this school date.';
const EXPECTED = `${EXPECTED_NO_DETAIL} (${SERVER_MSG})`;

const SCHOOL = '22222222-2222-4222-8222-222222222201';
const SESSION = 'aaaaaaaa-0000-4000-8000-0000000118a1';
const VISIT = 'aaaaaaaa-0000-4000-8000-0000000118b1';
const BATCH = 'aaaaaaaa-0000-4000-8000-0000000118c1';
const DISMISSAL = 'aaaaaaaa-0000-4000-8000-0000000118d1';
const STUDENT = '44444444-4444-4444-8444-444444444401';
const COMMIT = 'aaaaaaaa-0000-4000-8000-0000000118e1';

const consumed = (message: string | undefined = SERVER_MSG) =>
  new CloudApiError(409, { code: 'ALREADY_CONSUMED', ...(message ? { message } : {}), requestId: 'req_synthetic_p2_118r' }, 'Conflict');

describe('P2-118r mapping: "CODE: plain words (server detail)"', () => {
  it('exact operator text, with and without the server detail', () => {
    expect(SERVER_CODE_COPY.ALREADY_CONSUMED).toBe('Already released today. This student already has a release on this school date.');
    expect(explainServerCode('ALREADY_CONSUMED', SERVER_MSG)).toBe(EXPECTED);
    expect(explainAlreadyConsumed(SERVER_MSG)).toBe(EXPECTED);
    expect(explainAlreadyConsumed(undefined)).toBe(EXPECTED_NO_DETAIL);
    expect(explainAlreadyConsumed('   ')).toBe(EXPECTED_NO_DETAIL);
    expect(explainAlreadyConsumed(consumed('').serverMessage)).toBe(EXPECTED_NO_DETAIL);
  });

  it('isAlreadyConsumed matches only 409 + ALREADY_CONSUMED', () => {
    expect(isAlreadyConsumed(consumed())).toBe(true);
    expect(isAlreadyConsumed(new CloudApiError(409, { code: 'STALE_VERSION' }, 'x'))).toBe(false);
    expect(isAlreadyConsumed(new CloudApiError(403, { code: 'ALREADY_CONSUMED' }, 'x'))).toBe(false);
    expect(isAlreadyConsumed(null)).toBe(false);
  });
});

describe('P2-118r classification: a refusal (NON_CONFLICT_409), not a conflict, not denied', () => {
  it('ALREADY_CONSUMED is in NON_CONFLICT_409 and classifies as refusal', () => {
    expect(NON_CONFLICT_409.has('ALREADY_CONSUMED')).toBe(true);
    expect(isRefusalNotConflict(409, 'ALREADY_CONSUMED')).toBe(true);
    expect(isBusinessRefusal(409, 'ALREADY_CONSUMED')).toBe(true);
    const e = consumed();
    expect(e.isConflict).toBe(true); // raw 409 …
    expect(classifyLiveError(e)).toBe('refusal'); // … but the shared classifier says refusal
    expect(classifyLiveError(e)).not.toBe('conflict');
    expect(classifyLiveError(e)).not.toBe('denied');
  });

  it('true version conflicts are unchanged', () => {
    expect(classifyLiveError(new CloudApiError(409, { code: 'STALE_VERSION' }, 'x'))).toBe('conflict');
    expect(classifyLiveError(new CloudApiError(409, { code: 'VERSION_CONFLICT' }, 'x'))).toBe('conflict');
    expect(classifyLiveError(new CloudApiError(403, { code: 'ROLE_DENIED' }, 'x'))).toBe('denied');
  });

  it('a refusal leaves the screen "error", never "stale" or "denied"', () => {
    expect(resolveScreenState({ loading: false, offline: false, denied: false, error: true, stale: false })).toBe('error');
  });
});

describe('P2-118r call sites in the RCC client and hook', () => {
  it('the RCC client calls exactly handoff and confirm-physical-handoff; no commit-consumption route', () => {
    expect(clientSource).toContain('`/v1/dismissals/${dismissalId}/handoff`');
    expect(clientSource).toContain('`/v1/dismissals/${dismissalId}/confirm-physical-handoff`');
    expect(clientSource).not.toMatch(/commit-consumption|reserve-release/);
  });

  it('handoffOrBlock rethrows ALREADY_CONSUMED unchanged (not a disassociation)', async () => {
    const client = { handoff: vi.fn(async () => { throw consumed(); }) };
    const err = await handoffOrBlock(client, { dismissalId: DISMISSAL, version: 3 }, VISIT).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(CloudApiError);
    expect(classifyLiveError(err)).toBe('refusal');
    expect(client.handoff).toHaveBeenCalledTimes(1);
  });

  it('the hook records the block for both calls and still routes the error through applyError', () => {
    const start = hookSource.indexOf('const advanceDismissalToHandover');
    const body = hookSource.slice(start, hookSource.indexOf('const authorizeExit', start));
    expect(body).toContain('handoffOrBlock(client, d, visitId, verificationId)');
    expect(body).toContain('client.confirmPhysicalHandoff(');
    expect(body.indexOf('} catch (err) {', body.indexOf('client.confirmPhysicalHandoff('))).toBeGreaterThan(-1);
    expect(body).toContain('isAlreadyConsumed(err)');
    expect(body).toContain('explainAlreadyConsumed(err.serverMessage)');
  });
});

describe('P2-118r BatchCard rendering of the stored block text', () => {
  const batch = { batchId: BATCH, sessionId: SESSION, schoolId: SCHOOL, laneId: 'L1', state: 'locked', version: 2, visitIds: [VISIT] } as BatchDto;
  const visit = { visitId: VISIT, sessionId: SESSION, schoolId: SCHOOL, laneId: 'L1', vehicleId: null, familyId: null, state: 'queued', version: 1, studentIds: [STUDENT] } as VisitDto;
  it.each([
    ['handoff (ready_for_pickup)', 'ready_for_pickup', null],
    ['confirm-physical (release_authorized)', 'release_authorized', COMMIT],
  ])('%s: the message shows beside the student', async (_l, state, commit) => {
    const d = { dismissalId: DISMISSAL, sessionId: SESSION, schoolId: SCHOOL, studentId: STUDENT, visitId: VISIT, state, releaseCommitId: commit, version: 3 } as DismissalDto;
    const { renderToStaticMarkup } = await import('react-dom/server');
    const html = renderToStaticMarkup(
      <BatchCard batch={batch} visits={[visit]} dismissals={[d]} handoffBlocks={{ [DISMISSAL]: EXPECTED }} actionPhase="idle" highImpactDisabled={false}
        onStage={() => undefined} onAuthorizeExit={() => undefined} onHoldBatch={() => undefined}
        onHoldDismissal={() => undefined} onRetainDismissal={() => undefined} onAdvanceDismissal={() => undefined} onDemoStale={() => undefined} />,
    );
    expect(html).toContain(`data-testid="handoff-blocked-${DISMISSAL}"`);
    expect(html).toContain('ALREADY_CONSUMED: Already released today. This student already has a release on this school date. (This student already has a release on this school date)');
  });
});

// ---------- Full Live screen (App) with a mocked synthetic server ----------

type Call = { method: string; url: string };
let calls: Call[] = [];
let root: Root | null = null;
let host: HTMLDivElement | null = null;

function json(status: number, body: unknown, headers: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } });
}

function snapshot(dismissal: DismissalDto): SessionSnapshotDto {
  return {
    session: { sessionId: SESSION, schoolId: SCHOOL, schoolDate: '2027-05-03', mode: 'STANDARD', status: 'active', version: 2 },
    visits: [{ visitId: VISIT, sessionId: SESSION, schoolId: SCHOOL, laneId: 'L1', vehicleId: null, familyId: null, state: 'queued', version: 1, studentIds: [STUDENT] }],
    batches: [{ batchId: BATCH, sessionId: SESSION, schoolId: SCHOOL, laneId: 'L1', state: 'staging', version: 3, visitIds: [VISIT] } as BatchDto],
    dismissals: [dismissal],
    generatedAt: new Date().toISOString(),
    recommendedStaleAfterMs: 600_000,
    etag: '"syn-1"',
  };
}

function installServer(dismissal: DismissalDto, refuse: { route: 'handoff' | 'confirm-physical-handoff'; status: number; body: unknown }) {
  calls = [];
  vi.stubEnv('VITE_CLOUD_API_URL', 'http://synthetic.invalid');
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const method = (init?.method ?? 'GET').toUpperCase();
    calls.push({ method, url });
    if (!url.startsWith('http://synthetic.invalid/')) throw new Error(`unexpected host ${url}`);
    const p = new URL(url).pathname;
    if (p === '/health') return json(200, { ok: true, service: 'synthetic', persistence: 'memory' });
    if (p === '/v1/me') return json(200, { actorId: '33333333-3333-4333-8333-333333333301', memberships: [{ schoolId: SCHOOL, roles: ['rcc_operator', 'pickup_staff'], timezone: 'America/Chicago' }] });
    if (p === '/v1/sessions' && method === 'GET') return json(200, { sessions: [snapshot(dismissal).session] });
    if (p.endsWith('/snapshot')) return json(200, snapshot(dismissal), { etag: '"syn-1"' });
    if (p.endsWith('/events')) {
      const stream = new ReadableStream<Uint8Array>({
        start(c) { c.enqueue(new TextEncoder().encode('event: hello\ndata: {"recommendedStaleAfterMs":600000,"heartbeatIntervalMs":600000}\n\n')); },
      });
      return new Response(stream, { status: 200, headers: { 'content-type': 'text/event-stream' } });
    }
    if (method === 'POST' && p === `/v1/dismissals/${DISMISSAL}/${refuse.route}`) return json(refuse.status, refuse.body);
    return json(404, { code: 'NOT_FOUND', message: `synthetic: ${method} ${p}` });
  }));
}

async function mountApp() {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => { root!.render(<App />); });
  for (let i = 0; i < 20 && !host.querySelector(`[data-testid="batch-outcome-${DISMISSAL}"]`); i++) {
    await act(async () => { await new Promise((r) => setTimeout(r, 10)); });
  }
  expect(host.querySelector(`[data-testid="batch-outcome-${DISMISSAL}"]`)).not.toBeNull();
  return host;
}

async function clickAdvance(h: HTMLElement) {
  const btn = [...h.querySelectorAll('button')].find((b) => b.textContent?.includes('Advance handoff (sim)')) as HTMLButtonElement;
  expect(btn).toBeTruthy();
  expect(btn.disabled).toBe(false);
  await act(async () => { btn.click(); });
  for (let i = 0; i < 10; i++) await act(async () => { await new Promise((r) => setTimeout(r, 10)); });
}

const posts = () => calls.filter((c) => c.method === 'POST').map((c) => new URL(c.url).pathname);

beforeEach(() => { window.location.hash = ''; });
afterEach(async () => {
  await act(async () => { root?.unmount(); });
  host?.remove();
  root = null;
  host = null;
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

const dis = (state: string, releaseCommitId: string | null): DismissalDto =>
  ({ dismissalId: DISMISSAL, sessionId: SESSION, schoolId: SCHOOL, studentId: STUDENT, visitId: VISIT, state, releaseCommitId, version: 3 }) as DismissalDto;
const consumedBody = { code: 'ALREADY_CONSUMED', message: SERVER_MSG, requestId: 'req_synthetic_p2_118r' };

describe('P2-118r Live screen: every RCC call site renders the refusal', () => {
  it('call site 1, POST /v1/dismissals/{id}/handoff → 409 ALREADY_CONSUMED', async () => {
    installServer(dis('ready_for_pickup', null), { route: 'handoff', status: 409, body: consumedBody });
    const h = await mountApp();
    await clickAdvance(h);
    expect(posts()).toEqual([`/v1/dismissals/${DISMISSAL}/handoff`]); // one call, no retry, no confirm
    const banner = h.querySelector('[data-screen-state]')!;
    expect(banner.getAttribute('data-screen-state')).toBe('error');
    expect(banner.textContent).toContain(EXPECTED);
    expect(banner.textContent).not.toContain('View may be out of date');
    expect(banner.textContent).not.toContain('Refresh before retrying');
    expect(banner.textContent).not.toContain('Denied');
    expect(h.querySelector(`[data-testid="handoff-blocked-${DISMISSAL}"]`)?.textContent).toBe(EXPECTED);
    expect(h.textContent).toContain('Last action: ALREADY_CONSUMED → failed');
    // Same 409 on retry per contract: the handoff step is not offered again for this student.
    const btn = [...h.querySelectorAll('button')].find((b) => b.textContent?.includes('Advance handoff (sim)')) as HTMLButtonElement;
    expect(btn.disabled).toBe(true);
    // Other controls stay usable (not stale, not denied).
    const hold = [...h.querySelectorAll('button')].find((b) => b.textContent?.includes('Hold student')) as HTMLButtonElement;
    expect(hold.disabled).toBe(false);
  });

  it('call site 2, POST /v1/dismissals/{id}/confirm-physical-handoff → 409 ALREADY_CONSUMED', async () => {
    installServer(dis('release_authorized', COMMIT), { route: 'confirm-physical-handoff', status: 409, body: consumedBody });
    const h = await mountApp();
    await clickAdvance(h);
    expect(posts()).toEqual([`/v1/dismissals/${DISMISSAL}/confirm-physical-handoff`]);
    const banner = h.querySelector('[data-screen-state]')!;
    expect(banner.getAttribute('data-screen-state')).toBe('error');
    expect(banner.textContent).toContain(EXPECTED);
    expect(banner.textContent).not.toContain('View may be out of date');
    expect(banner.textContent).not.toContain('Refresh before retrying');
    expect(h.querySelector(`[data-testid="handoff-blocked-${DISMISSAL}"]`)?.textContent).toBe(EXPECTED);
  });

  it('control: 409 STALE_VERSION on handoff is still a version conflict (stale, refresh-and-retry)', async () => {
    installServer(dis('ready_for_pickup', null), { route: 'handoff', status: 409, body: { code: 'STALE_VERSION', message: 'stale' } });
    const h = await mountApp();
    await clickAdvance(h);
    const banner = h.querySelector('[data-screen-state]')!;
    expect(banner.getAttribute('data-screen-state')).toBe('stale');
    expect(banner.textContent).toContain('Refresh before retrying');
    expect(h.querySelector(`[data-testid="handoff-blocked-${DISMISSAL}"]`)).toBeNull();
  });

  it('no request ever leaves for ports 4000/5173 or a guardian-only route', () => {
    expect(calls.some((c) => /:(4000|5173)\//.test(c.url))).toBe(false);
    expect(calls.some((c) => /guardian-arrival|\/v1\/guardian\//.test(c.url))).toBe(false);
  });
});
