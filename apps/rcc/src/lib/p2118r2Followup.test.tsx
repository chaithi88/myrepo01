/**
 * TASK-P2-118r2 (follow-up to P2-118r; QA P2-108h F1-F4). jsdom + mocked fetch on a synthetic host
 * (no network, never ports 4000/5173, no guardian-only route). Synthetic data only.
 *
 * F1: after a 409 ALREADY_CONSUMED on ANY row (ready_for_pickup → handoff, release_authorized →
 *     confirm-physical-handoff) the row shows the message and Advance is disabled: exactly one POST,
 *     no further call after the disable. Hold is unchanged.
 * F2: a rejected / aborted fetch on a Live action never leaves "Last action" pending: it shows
 *     "failed" with a readable network-error reason.
 * F3: the disabled Advance carries the refusal as its tooltip (title).
 * F4: Riley has a display name.
 */
import { createRoot, type Root } from 'react-dom/client';
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import hookSource from '../hooks/useLiveWorkspace.ts?raw';
import type { BatchDto, DismissalDto, SessionSnapshotDto } from '../api/types.js';
import { STUDENT_LABELS } from '../api/oakridge.js';
import App from '../App.js';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const SERVER_MSG = 'This student already has a release on this school date';
const EXPECTED = `ALREADY_CONSUMED: Already released today. This student already has a release on this school date. (${SERVER_MSG})`;
const SCHOOL = '22222222-2222-4222-8222-222222222201';
const SESSION = 'aaaaaaaa-0000-4000-8000-0000000118a2';
const VISIT = 'aaaaaaaa-0000-4000-8000-0000000118b2';
const BATCH = 'aaaaaaaa-0000-4000-8000-0000000118c2';
const DISMISSAL = 'aaaaaaaa-0000-4000-8000-0000000118d2';
const STUDENT = '44444444-4444-4444-8444-444444444405'; // Riley (synthetic)
const COMMIT = 'aaaaaaaa-0000-4000-8000-0000000118e2';

type Call = { method: string; url: string };
let calls: Call[] = [];
let root: Root | null = null;
let host: HTMLDivElement | null = null;

const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } });

const dis = (state: string, releaseCommitId: string | null): DismissalDto =>
  ({ dismissalId: DISMISSAL, sessionId: SESSION, schoolId: SCHOOL, studentId: STUDENT, visitId: VISIT, state, releaseCommitId, version: 3 }) as DismissalDto;

function snapshot(dismissal: DismissalDto, batchState: string): SessionSnapshotDto {
  return {
    session: { sessionId: SESSION, schoolId: SCHOOL, schoolDate: '2027-05-03', mode: 'STANDARD', status: 'active', version: 2 },
    visits: [{ visitId: VISIT, sessionId: SESSION, schoolId: SCHOOL, laneId: 'L1', vehicleId: null, familyId: null, state: 'queued', version: 1, studentIds: [STUDENT] }],
    batches: [{ batchId: BATCH, sessionId: SESSION, schoolId: SCHOOL, laneId: 'L1', state: batchState, version: 3, visitIds: [VISIT] } as BatchDto],
    dismissals: [dismissal],
    generatedAt: new Date().toISOString(),
    recommendedStaleAfterMs: 600_000,
    etag: '"syn-1"',
  };
}

/** `post` answers every POST: a Response, or a thrown error (network failure / abort). */
function installServer(dismissal: DismissalDto, post: (path: string) => Response, batchState = 'staging') {
  calls = [];
  vi.stubEnv('VITE_CLOUD_API_URL', 'http://synthetic.invalid');
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const method = (init?.method ?? 'GET').toUpperCase();
    calls.push({ method, url });
    if (!url.startsWith('http://synthetic.invalid/')) throw new Error(`unexpected host ${url}`);
    const p = new URL(url).pathname;
    if (method === 'POST') return post(p);
    if (p === '/health') return json(200, { ok: true, service: 'synthetic', persistence: 'memory' });
    if (p === '/v1/me') return json(200, { actorId: '33333333-3333-4333-8333-333333333301', memberships: [{ schoolId: SCHOOL, roles: ['rcc_operator', 'pickup_staff'], timezone: 'America/Chicago' }] });
    if (p === '/v1/sessions') return json(200, { sessions: [snapshot(dismissal, batchState).session] });
    if (p.endsWith('/snapshot')) return json(200, snapshot(dismissal, batchState), { etag: '"syn-1"' });
    if (p.endsWith('/events')) {
      const stream = new ReadableStream<Uint8Array>({
        start(c) { c.enqueue(new TextEncoder().encode('event: hello\ndata: {"recommendedStaleAfterMs":600000,"heartbeatIntervalMs":600000}\n\n')); },
      });
      return new Response(stream, { status: 200, headers: { 'content-type': 'text/event-stream' } });
    }
    return json(404, { code: 'NOT_FOUND', message: `synthetic: ${method} ${p}` });
  }));
}

async function settle(n = 10) {
  for (let i = 0; i < n; i++) await act(async () => { await new Promise((r) => setTimeout(r, 10)); });
}

async function mountApp() {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => { root!.render(<App />); });
  for (let i = 0; i < 20 && !host.querySelector(`[data-testid="batch-outcome-${DISMISSAL}"]`); i++) await settle(1);
  expect(host.querySelector(`[data-testid="batch-outcome-${DISMISSAL}"]`)).not.toBeNull();
  return host;
}

const button = (h: HTMLElement, label: string) =>
  [...h.querySelectorAll('button')].find((b) => b.textContent?.includes(label)) as HTMLButtonElement | undefined;

async function click(h: HTMLElement, label: string) {
  const b = button(h, label);
  expect(b, label).toBeTruthy();
  expect(b!.disabled, `${label} enabled before click`).toBe(false);
  await act(async () => { b!.click(); });
  await settle();
}

const posts = () => calls.filter((c) => c.method === 'POST').map((c) => new URL(c.url).pathname);
const lastAction = (h: HTMLElement) => (h.textContent ?? '').match(/Last action: [^\n]*?→ (idle|pending|committed|failed)[^]*?(?=$)/)?.[0] ?? '';

beforeEach(() => { window.location.hash = ''; });
afterEach(async () => {
  await act(async () => { root?.unmount(); });
  host?.remove();
  root = null;
  host = null;
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

const consumed = () => json(409, { code: 'ALREADY_CONSUMED', message: SERVER_MSG, requestId: 'req_synthetic_p2_118r2' });

describe('P2-118r2 F1: ALREADY_CONSUMED disables Advance on the affected row, whatever its state', () => {
  it.each([
    ['ready_for_pickup → POST handoff', dis('ready_for_pickup', null), 'handoff'],
    ['release_authorized → POST confirm-physical-handoff (QA P2-108h P4)', dis('release_authorized', COMMIT), 'confirm-physical-handoff'],
  ])('%s: one POST, row message, Advance disabled with the reason, Hold unchanged, no further call', async (_l, d, route) => {
    installServer(d, () => consumed());
    const h = await mountApp();
    const holdBefore = button(h, 'Hold student')!.disabled;
    await click(h, 'Advance handoff (sim)');
    expect(posts()).toEqual([`/v1/dismissals/${DISMISSAL}/${route}`]);
    expect(h.querySelector(`[data-testid="handoff-blocked-${DISMISSAL}"]`)?.textContent).toBe(EXPECTED);
    expect(h.textContent).toContain('Last action: ALREADY_CONSUMED → failed');
    const adv = button(h, 'Advance handoff (sim)')!;
    expect(adv.disabled).toBe(true);
    // F3: the disabled control explains itself.
    expect(adv.getAttribute('title')).toBe(EXPECTED);
    expect(button(h, 'Hold student')!.disabled).toBe(holdBefore);
    // No further call after the disable: clicking the disabled control sends nothing.
    const n = calls.length;
    await act(async () => { adv.click(); });
    await settle(3);
    expect(posts()).toEqual([`/v1/dismissals/${DISMISSAL}/${route}`]);
    expect(calls.filter((c) => c.method === 'POST').length).toBe(1);
    expect(calls.slice(n).filter((c) => c.method !== 'GET')).toEqual([]);
  });

  it('control: before any refusal the release_authorized row offers Advance with the normal tooltip', async () => {
    installServer(dis('release_authorized', COMMIT), () => consumed());
    const h = await mountApp();
    const adv = button(h, 'Advance handoff (sim)')!;
    expect(adv.disabled).toBe(false);
    expect(adv.getAttribute('title')).toBe('Ack → ready → handoff → physical (same school actor for M1 demo)');
  });
});

const networkFailures: Array<[string, () => Error]> = [
  ['rejected fetch (TypeError: Failed to fetch)', () => new TypeError('Failed to fetch')],
  ['aborted fetch (AbortError)', () => new DOMException('The operation was aborted.', 'AbortError')],
];

describe('P2-118r2 F2: a network failure on a Live action ends "failed" with a readable reason, never "pending"', () => {
  const cases: Array<[string, DismissalDto, string, string, string, string]> = [
    // [name, dismissal, batch state, button, expected POST path, action label]
    ['handoff', dis('ready_for_pickup', null), 'staging', 'Advance handoff (sim)', `/v1/dismissals/${DISMISSAL}/handoff`, 'student handoff path'],
    ['confirm-physical', dis('release_authorized', COMMIT), 'staging', 'Advance handoff (sim)', `/v1/dismissals/${DISMISSAL}/confirm-physical-handoff`, 'student handoff path'],
    ['hold student', dis('ready_for_pickup', null), 'staging', 'Hold student', `/v1/dismissals/${DISMISSAL}/hold`, 'hold student'],
    ['hold batch', dis('ready_for_pickup', null), 'staging', 'Hold batch', `/v1/batches/${BATCH}/hold`, 'hold batch'],
    ['stage batch (own pending path)', dis('staging_requested', null), 'locked', 'Request staging', `/v1/batches/${BATCH}/stage`, 'stage batch'],
  ];
  for (const [failName, makeErr] of networkFailures) {
    it.each(cases)(`%s — ${failName}`, async (_n, d, batchState, label, path, actionLabel) => {
      installServer(d, () => { throw makeErr(); }, batchState);
      const h = await mountApp();
      await click(h, label);
      expect(posts()).toEqual([path]); // one attempt, no automatic retry
      const text = h.textContent ?? '';
      expect(text).not.toContain(`Last action: ${actionLabel} → pending`);
      expect(text).toContain(`Last action: ${actionLabel} → failed`);
      expect(lastAction(h)).toMatch(/Network error/);
      // jsdom: a TypeError keeps its own text; an AbortError DOMException reaches the client as "Network error".
      if (makeErr() instanceof TypeError) expect(lastAction(h)).toContain('Failed to fetch');
    });
  }

  it('every Live path that sets "pending" is runAction or stageBatch, and both end failed on any throw', () => {
    const pendingSites = [...hookSource.matchAll(/setAction\(\{ phase: 'pending'/g)].length;
    expect(pendingSites).toBe(2);
    expect(hookSource).toContain("setAction({ phase: 'pending', label });");
    expect(hookSource).toContain("setAction({ phase: 'pending', label: 'stage batch' });");
  });
});

describe('P2-118r2 F4: Riley has a display name', () => {
  it('STUDENT_LABELS has Riley', () => {
    expect(STUDENT_LABELS[STUDENT]).toBe('Riley Synthetic');
  });
});

describe('P2-118r2 guardrails', () => {
  it('no request to ports 4000/5173 or a guardian-only route; no exception resolve', () => {
    expect(calls.some((c) => /:(4000|5173)\//.test(c.url))).toBe(false);
    expect(calls.some((c) => /guardian-arrival|\/v1\/guardian\//.test(c.url))).toBe(false);
    expect(calls.some((c) => /\/v1\/exceptions\/[^/]+\/resolve/.test(c.url))).toBe(false);
  });
});
