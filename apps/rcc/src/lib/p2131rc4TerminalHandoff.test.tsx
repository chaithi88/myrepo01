/**
 * TASK-P2-131r c4 follow-up (Backend c4 / Architect P2-131a8, main d9ec4c6e): Standard authorizeHandoff
 * (POST /v1/dismissals/{id}/handoff) and confirmPhysicalHandoff (POST /v1/dismissals/{id}/confirm-physical-handoff)
 * answer 409 INVALID_TRANSITION ("Visit is <state>") when the visit is terminal (cancelled, exited,
 * pickup_resolved), in every mode. The RCC calls both routes (useLiveWorkspace.advanceDismissalToHandover), so the
 * refusal must show as a refusal in "CODE: plain words (server detail)", not as a version conflict, and nothing is retried.
 * Bodies are the contract fixtures. jsdom + mocked fetch on a synthetic host. Synthetic data only.
 */
import { createRoot, type Root } from 'react-dom/client';
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { CloudApiError } from '../api/client.js';
import type { DismissalDto } from '../api/types.js';
import { handoffOrBlock } from './handoffBlock.js';
import App from '../App.js';
import type { BatchDto } from '../api/types.js';
import { classifyLiveError } from './liveErrorClass.js';
import { classifyReconError } from './reconciliation.js';
import { NON_CONFLICT_409, SERVER_CODE_COPY, explainServerCode, isRefusalNotConflict } from './serverCodes.js';
import type { SessionSnapshotDto } from '../api/types.js';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const SCHOOL = '22222222-2222-4222-8222-222222222201';
const SESSION = 'aaaaaaaa-0000-4000-8000-0000000118a1';
const VISIT = 'aaaaaaaa-0000-4000-8000-0000000118b1';
const BATCH = 'aaaaaaaa-0000-4000-8000-0000000118c1';
const DISMISSAL = 'aaaaaaaa-0000-4000-8000-0000000118d1';
const STUDENT = '44444444-4444-4444-8444-444444444401';
const COMMIT = 'aaaaaaaa-0000-4000-8000-0000000118e1';

const FIX = `${resolve(process.cwd(), '../../packages/contracts/fixtures/responses')}/`;
const fixture = <T,>(name: string): T => JSON.parse(readFileSync(`${FIX}${name}`, 'utf8')) as T;
const COPY = SERVER_CODE_COPY.INVALID_TRANSITION!;

const CASES = [
  ['authorize-handoff.terminal-visit.standard-cancelled.error.json', 'handoff'],
  ['authorize-handoff.terminal-visit.standard-exited.error.json', 'handoff'],
  ['authorize-handoff.terminal-visit.standard-pickup-resolved.error.json', 'handoff'],
  ['confirm-physical-handoff.terminal-visit.standard-cancelled.error.json', 'confirm-physical-handoff'],
  ['confirm-physical-handoff.terminal-visit.standard-exited.error.json', 'confirm-physical-handoff'],
  ['confirm-physical-handoff.terminal-visit.standard-pickup-resolved.error.json', 'confirm-physical-handoff'],
] as const;

const asError = (name: string) => {
  const body = fixture<{ code: string; message: string }>(name);
  return new CloudApiError(409, body as never, 'Conflict');
};

describe('c4 terminal-visit INVALID_TRANSITION: mapping and classification', () => {
  it.each(CASES)('%s (%s): "INVALID_TRANSITION: plain words (Visit is <state>)", a refusal', (name) => {
    const e = asError(name);
    expect(e.code).toBe('INVALID_TRANSITION');
    expect(e.serverMessage).toMatch(/^Visit is (cancelled|exited|pickup_resolved)$/);
    expect(explainServerCode(e.code, e.serverMessage)).toBe(`INVALID_TRANSITION: ${COPY} (${e.serverMessage})`);
    expect(NON_CONFLICT_409.has('INVALID_TRANSITION')).toBe(true);
    expect(isRefusalNotConflict(409, 'INVALID_TRANSITION')).toBe(true);
    expect(classifyLiveError(e)).toBe('refusal');
    expect(classifyReconError(e)).toBe('refusal');
    expect(e.retryable).toBe(false);
  });

  it('STALE_VERSION and VERSION_CONFLICT stay conflicts', () => {
    expect(classifyLiveError(new CloudApiError(409, { code: 'STALE_VERSION' }, 'x'))).toBe('conflict');
    expect(classifyLiveError(new CloudApiError(409, { code: 'VERSION_CONFLICT' }, 'x'))).toBe('conflict');
  });

  it('handoffOrBlock rethrows the terminal-visit refusal unchanged, after exactly one call', async () => {
    const client = { handoff: vi.fn(async () => { throw asError('authorize-handoff.terminal-visit.standard-exited.error.json'); }) };
    const err = await handoffOrBlock(client, { dismissalId: DISMISSAL, version: 3 }, VISIT).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(CloudApiError);
    expect(classifyLiveError(err)).toBe('refusal');
    expect(client.handoff).toHaveBeenCalledTimes(1);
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

describe('c4 Live screen: terminal-visit INVALID_TRANSITION renders as a refusal', () => {
  it('handoff → 409 INVALID_TRANSITION (Visit is exited): refusal banner, one call, no retry', async () => {
    const body = fixture<{ message: string }>('authorize-handoff.terminal-visit.standard-exited.error.json');
    installServer(dis('ready_for_pickup', null), { route: 'handoff', status: 409, body });
    const h = await mountApp();
    await clickAdvance(h);
    expect(posts()).toEqual([`/v1/dismissals/${DISMISSAL}/handoff`]);
    const banner = h.querySelector('[data-screen-state]')!;
    expect(banner.getAttribute('data-screen-state')).toBe('error');
    expect(banner.textContent).toContain(`INVALID_TRANSITION: ${COPY} (Visit is exited)`);
    expect(banner.textContent).not.toContain('View may be out of date');
    expect(banner.textContent).not.toContain('Refresh before retrying');
    expect(banner.textContent).not.toContain('Denied');
    expect(h.textContent).toContain('Last action: INVALID_TRANSITION → failed');
  });

  it('confirm-physical-handoff → 409 INVALID_TRANSITION (Visit is cancelled): refusal banner, one call', async () => {
    const body = fixture<{ message: string }>('confirm-physical-handoff.terminal-visit.standard-cancelled.error.json');
    installServer(dis('release_authorized', COMMIT), { route: 'confirm-physical-handoff', status: 409, body });
    const h = await mountApp();
    await clickAdvance(h);
    expect(posts()).toEqual([`/v1/dismissals/${DISMISSAL}/confirm-physical-handoff`]);
    const banner = h.querySelector('[data-screen-state]')!;
    expect(banner.getAttribute('data-screen-state')).toBe('error');
    expect(banner.textContent).toContain(`INVALID_TRANSITION: ${COPY} (Visit is cancelled)`);
    expect(banner.textContent).not.toContain('Refresh before retrying');
  });

  it('control: 409 STALE_VERSION on handoff is still a version conflict', async () => {
    installServer(dis('ready_for_pickup', null), { route: 'handoff', status: 409, body: { code: 'STALE_VERSION', message: 'stale' } });
    const h = await mountApp();
    await clickAdvance(h);
    expect(h.querySelector('[data-screen-state]')!.getAttribute('data-screen-state')).toBe('stale');
  });
});
