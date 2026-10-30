/**
 * TASK-P2-108h (QA-owned): RCC P2-118r ALREADY_CONSUMED in a real browser against the real QA API on TCP pg.
 * Synthetic data only. Real Chrome (Playwright, headed on DISPLAY), RCC (vite dev) on 5185 with an explicit
 * VITE_CLOUD_API_URL=http://127.0.0.1:4185; QA cloud-api from P2108H_API_ROOT (10fd8210) on a fresh migrated DB.
 *
 * Oracles (NOT derived from RCC implementation):
 *  - contract 51ceca76 / P2-097s: handoff + confirm-physical return 409 ALREADY_CONSUMED
 *    { message: "This student already has a release on this school date" }, nothing written, retry gets the same 409.
 *  - spec 13 INV-01 (amended): at most one handoff commit per student per school date across sessions.
 *  - spec 07: each action shows pending/committed/failed; disabled controls explain the missing prerequisite;
 *    stale/conflict/retryable-error/forbidden states; refresh reconstructs committed state without repeating a mutation.
 *  - TASK-P2-118r handoff stated behaviour: copy SERVER_CODE_COPY.ALREADY_CONSUMED =
 *    'Already released today. This student already has a release on this school date.'; shown on the affected row
 *    and in the Live error banner as "ALREADY_CONSUMED: <copy> (<server message>)"; classified as refusal (error
 *    banner, "Last action … → failed"), never stale/conflict ("Refresh before retrying") nor denied; Advance disabled on
 *    the affected ready_for_pickup row; Hold unchanged; row state in-memory only (cleared on reload); one POST, no retry.
 *  Assertions are recorded (not thrown) so the negative control (RCC from d30e6713) runs to the end.
 *  P2-108i update (Coordinator rulings on QA P2-108h F1-F4): F1 is a DEFECT -> after a confirm-physical ALREADY_CONSUMED,
 *  Advance is disabled on the affected release_authorized row and a click sends no further POST (P4-no-further-post replaces
 *  P4-retry-same-409, which accepted the old enabled state). Added assertions are prefixed "I-" (F2 Last action ends
 *  'failed' after a network abort on handoff + confirm-physical; F3 tooltip; F4 Riley label; P4 Hold works; disabled
 *  Advance click sends nothing on the handoff row). The 36 original ids are unchanged otherwise.
 */
import fs from 'node:fs';
import path from 'node:path';
import { spawn, type ChildProcess } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { chromium, type Page, type Browser } from 'playwright';
import { openCloudDb } from '../../../services/cloud-api/src/db/client.js';
import { seedSyntheticFixture } from '../../../services/cloud-api/src/db/seed.js';
import { startApi, API_BASE, portOpen, type ApiHandle } from '../../e2e-journeys/p2-091/lib/stack.ts';
import { setBodiesFile, setCtx, type Res } from '../../e2e-journeys/p2-091/lib/http.ts';
import { ACT, IDS, OAK, ctDate, post, get, findAll, rccDismissalRow } from '../../e2e-journeys/p2-091/lib/common.ts';
import { redactText } from '../../e2e-journeys/p2-091/lib/redact.ts';
import { createMigratedDb, dropDb } from '../p2-108/make-migrated-db.ts';

const BUILD = process.env.P2108H_BUILD ?? 'main-10fd8210';
const OUT = process.env.P2108H_OUT!;
const API_ROOT = process.env.P2108H_API_ROOT!;
const RCC_ROOT = process.env.P2108H_RCC_ROOT!; // repo root whose apps/rcc is served
const RCC_PORT = 5185;
const RCC_URL = `http://127.0.0.1:${RCC_PORT}`;
const DAY0 = Number(process.env.P2108H_DAY0 ?? 30); // far-future CT dates so RCC's newest-session pick is ours
if (!OUT || !API_ROOT || !RCC_ROOT) throw new Error('P2108H_OUT, P2108H_API_ROOT, P2108H_RCC_ROOT required (fail loud)');
if (API_BASE !== 'http://127.0.0.1:4185') throw new Error(`API_BASE must be QA 4185, got ${API_BASE}`);
const DB_NAME = `rg_qa_p2108_h_b_${randomUUID().replace(/-/g, '').slice(0, 10)}`;

const SERVER_MSG = 'This student already has a release on this school date'; // contract 51ceca76 example body
const COPY = 'Already released today. This student already has a release on this school date.'; // handoff P2-118r §copy
const EXPECT_AC = `ALREADY_CONSUMED: ${COPY} (${SERVER_MSG})`; // handoff P2-118r: "<CODE>: <copy> (<server message>)"
const ADV = 'Advance handoff (sim)';
const HOLD = 'Hold student';
const R = IDS.studentRiley, J = IDS.studentJordan, A = IDS.studentAlice;

type Status = 'passed' | 'failed' | 'not-run';
const results: { id: string; phase: string; desc: string; oracle: string; status: Status; expected?: unknown; actual?: unknown; at: string }[] = [];
const notes: string[] = [];
const ct = () => new Intl.DateTimeFormat('en-US', { timeZone: 'America/Chicago', dateStyle: 'short', timeStyle: 'medium' }).format(new Date()) + ' CT';
const note = (s: string) => { const l = `[${ct()}] ${s}`; notes.push(l); console.log(l); };
let phase = '';
function rec(id: string, desc: string, oracle: string, pass: boolean | null, expected?: unknown, actual?: unknown) {
  const status: Status = pass === null ? 'not-run' : pass ? 'passed' : 'failed';
  results.push({ id, phase, desc, oracle, status, expected, actual, at: ct() });
  console.log(`${status.toUpperCase().padEnd(7)} ${id} ${desc}${status === 'failed' ? ` | expected=${JSON.stringify(expected)} actual=${JSON.stringify(actual)}` : ''}`);
}
const show = (r: Res) => `${r.status} ${redactText(String(r.text).slice(0, 300))}`;
function must(cond: unknown, msg: string): asserts cond { if (!cond) throw new Error(`FIXTURE FAIL (loud): ${msg}`); }

let api: ApiHandle | undefined; let obs: pg.Client; let vite: ChildProcess | undefined; let browser: Browser | undefined;
const q = async (sql: string, args: unknown[] = []) => (await obs.query(sql, args)).rows;
const TABLES = ['student_dismissal', 'audit_event', 'outbox_event', 'vehicle_visit', 'release_reservation', 'batch', 'batch_visit', 'visit_student', 'driver_verification'];
async function snap() { const o: Record<string, string> = {}; for (const t of TABLES) o[t] = JSON.stringify(await q(`SELECT * FROM ${t} ORDER BY 1, 2`)); o.idem = JSON.stringify(await q(`SELECT count(*)::int n FROM idempotency_record`)); return o; }
const changed = (a: Record<string, string>, b: Record<string, string>) => Object.keys(a).filter((k) => a[k] !== b[k]);

let policyRevision = 1;
async function newSession(date: string, mode: 'STANDARD' | 'ENHANCED_SECURITY', label: string) {
  const c = await post('/v1/sessions', ACT.admin, { schoolId: OAK, schoolDate: date, mode, policyRevision }, { label: `create session ${label}` });
  must(c.status === 201, `create session ${label} ${show(c)}`);
  const id = c.body.sessionId ?? c.body.id;
  const s = await post(`/v1/sessions/${id}/start`, ACT.admin, { expectedVersion: Number(c.body.version ?? 1) }, { label: `start ${label}` });
  must(s.status === 200, `start ${label} ${show(s)}`);
  const lanes = (await q(`SELECT id FROM lane WHERE session_id=$1`, [id])).map((r) => r.id);
  must(lanes.length === 1, 'one lane');
  return { id: id as string, lane: lanes[0] as string, date };
}
/** Public RCC/teacher APIs: one visit per student, ONE batch with all visits, staged, ack + ready -> ready_for_pickup. */
async function stageMany(s: { id: string; lane: string }, students: string[], label: string) {
  const visits: Record<string, string> = {};
  for (const st of students) {
    const v = await post('/v1/visits', ACT.rcc, { sessionId: s.id, laneId: s.lane, studentIds: [st], queueImmediately: true }, { label: `visit ${label}` });
    must(v.status === 201, `visit ${label} ${show(v)}`); visits[st] = v.body.visitId ?? v.body.visit?.visitId;
  }
  const b = await post('/v1/batches', ACT.rcc, { sessionId: s.id, laneId: s.lane, visitIds: Object.values(visits) }, { label: `batch ${label}` });
  must(b.status === 201 || b.status === 200, `batch ${show(b)}`);
  const batchId = b.body.batchId ?? b.body.batch?.batchId;
  const l = await post(`/v1/batches/${batchId}/lock`, ACT.rcc, { expectedVersion: Number(b.body.version ?? b.body.batch?.version ?? 1), physicalOrderConfirmed: true }, { label: `lock ${label}` });
  must(l.status === 200, `lock ${show(l)}`);
  const sg = await post(`/v1/batches/${batchId}/stage`, ACT.rcc, { expectedVersion: Number(l.body.version ?? l.body.batch?.version), studentIds: students }, { label: `stage ${label}` });
  must(sg.status === 200, `stage ${show(sg)}`);
  const list = await get(`/v1/dismissals?sessionId=${s.id}`, ACT.rcc);
  const out: Record<string, { visitId: string; dismissalId: string }> = {};
  for (const st of students) {
    const d = findAll(list.body, (o) => o.studentId === st && typeof o.state === 'string')[0];
    must(d, `dismissal ${st}`);
    const dismissalId = d.dismissalId ?? d.id;
    const a = await post(`/v1/dismissals/${dismissalId}/acknowledge-staging`, ACT.teacher, { expectedVersion: Number(d.version) }, { label: `ack ${label}` });
    must(a.status === 200, `ack ${show(a)}`);
    const d2 = await rccDismissalRow(s.id, dismissalId);
    const rd = await post(`/v1/dismissals/${dismissalId}/ready`, ACT.teacher, { expectedVersion: Number(d2.version) }, { label: `ready ${label}` });
    must(rd.status === 200, `ready ${show(rd)}`);
    must((await rccDismissalRow(s.id, dismissalId)).state === 'ready_for_pickup', 'ready_for_pickup');
    out[st] = { visitId: visits[st], dismissalId };
  }
  return { batchId, rows: out };
}
async function handoff(sessionId: string, dismissalId: string) {
  const d = await rccDismissalRow(sessionId, dismissalId);
  return post(`/v1/dismissals/${dismissalId}/handoff`, ACT.pickup, { expectedVersion: Number(d.version), visitId: d.visitId }, { label: 'handoff (fixture)' });
}
async function confirm(sessionId: string, dismissalId: string, releaseCommitId?: string) {
  const d = await rccDismissalRow(sessionId, dismissalId);
  return post(`/v1/dismissals/${dismissalId}/confirm-physical-handoff`, ACT.pickup, { expectedVersion: Number(d.version), ...(releaseCommitId ? { releaseCommitId } : {}) }, { label: 'confirm (fixture)' });
}
const state = async (sid: string, did: string) => (await rccDismissalRow(sid, did)).state as string;

// ---------- vite / browser ----------
async function startVite(actor: string, tag: string) {
  await stopVite();
  must(!(await portOpen(RCC_PORT)), '5185 must be free');
  const log = fs.openSync(path.join(OUT, `vite-${tag}.txt`), 'w');
  vite = spawn(process.execPath, [path.join(RCC_ROOT, 'node_modules/vite/bin/vite.js'), '--port', String(RCC_PORT), '--strictPort', '--host', '127.0.0.1'], {
    cwd: path.join(RCC_ROOT, 'apps/rcc'),
    env: { ...process.env, VITE_CLOUD_API_URL: API_BASE, VITE_ACTOR_ID: actor, VITE_SCHOOL_ID: OAK, BROWSER: 'none' },
    stdio: ['ignore', log, log],
  });
  for (let i = 0; i < 120 && !(await portOpen(RCC_PORT)); i++) await new Promise((r) => setTimeout(r, 250));
  must(await portOpen(RCC_PORT), 'vite did not open 5185');
  note(`vite ${tag} up on ${RCC_PORT} actor=${actor} root=${RCC_ROOT}`);
}
async function stopVite() {
  if (!vite) return;
  const v = vite; vite = undefined;
  v.kill('SIGTERM');
  await new Promise((r) => { v.once('exit', r); setTimeout(r, 4000); });
  for (let i = 0; i < 40 && (await portOpen(RCC_PORT)); i++) await new Promise((r) => setTimeout(r, 200));
}
interface Net { method: string; url: string; status?: number; body?: string; phase: string }
const net: Net[] = [];
let page: Page;
async function openPage(hash = '#/live') {
  const ctx = await browser!.newContext({ viewport: { width: 1500, height: 1100 } });
  page = await ctx.newPage();
  page.on('request', (r) => { if (r.url().startsWith(API_BASE) && r.method() !== 'GET' && r.method() !== 'OPTIONS') net.push({ method: r.method(), url: redactText(r.url().replace(API_BASE, '')), phase }); });
  page.on('response', async (r) => {
    if (!r.url().startsWith(API_BASE) || ['GET', 'OPTIONS'].includes(r.request().method())) return;
    const n = [...net].reverse().find((x) => x.url === redactText(r.url().replace(API_BASE, '')) && x.status === undefined);
    if (n) { n.status = r.status(); try { n.body = redactText((await r.text()).slice(0, 400)); } catch { n.body = '<unreadable>'; } }
  });
  await page.goto(`${RCC_URL}/${hash}`);
}
const row = (did: string) => page.locator(`[data-testid="batch-outcome-${did}"]`).first();
async function rowInfo(did: string) {
  const outcome = page.locator(`[data-testid="batch-outcome-${did}"]`).first();
  const present = (await outcome.count()) > 0;
  if (!present) return { present };
  const r = row(did);
  const btn = async (name: string) => {
    const b = r.getByRole('button', { name: new RegExp(`^${name.replace(/[()]/g, '\\$&')}`) }).first();
    if ((await b.count()) === 0) return { exists: false };
    return { exists: true, disabled: await b.isDisabled(), title: await b.getAttribute('title'), text: (await b.innerText()).trim() };
  };
  const blk = page.locator(`[data-testid="handoff-blocked-${did}"]`);
  return {
    present, outcomeText: (await outcome.innerText()).trim(),
    advance: await btn(ADV), hold: await btn(HOLD),
    blocked: (await blk.count()) ? (await blk.innerText()).trim() : null,
  };
}
async function bannerInfo() {
  const b = page.locator('[data-screen-state]');
  const lastAction = page.locator('span.hint', { hasText: 'Last action:' });
  return {
    state: (await b.count()) ? await b.first().getAttribute('data-screen-state') : null,
    text: (await b.count()) ? (await b.first().innerText()).replace(/\s+/g, ' ').trim() : null,
    lastAction: (await lastAction.count()) ? (await lastAction.first().innerText()).trim() : null,
    refreshBeforeRetrying: (await page.getByText('Refresh before retrying').count()) > 0,
    deniedTitle: (await page.locator('[data-screen-state="denied"]').count()) > 0,
  };
}
async function waitRow(did: string, ms = 15000) { await page.locator(`[data-testid="batch-outcome-${did}"]`).waitFor({ timeout: ms }); }
async function shot(name: string) {
  const mask = [page.locator('text=/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}/i'), page.locator('text=/eyJ[A-Za-z0-9_-]{8,}/')];
  const f = path.join(OUT, 'screenshots', `${BUILD}-${name}.png`);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  await page.screenshot({ path: f, fullPage: true, mask, maskColor: '#444' });
  note(`screenshot ${path.basename(f)} (UUID/JWT-like text masked)`);
}
/** Click a row's button; return the POSTs it caused (waits for the first response + settle). */
async function clickRow(did: string, name: string, expectPath: RegExp, ms = 8000) {
  const before = net.length;
  const r = row(did);
  const b = r.getByRole('button', { name: new RegExp(`^${name.replace(/[()]/g, '\\$&')}`) }).first();
  if ((await b.count()) === 0 || (await b.isDisabled())) return { clicked: false, posts: [] as Net[] };
  const resp = page.waitForResponse((x) => expectPath.test(x.url()) && x.request().method() === 'POST', { timeout: ms }).catch(() => null);
  await b.click();
  await resp;
  await page.waitForTimeout(1500);
  return { clicked: true, posts: net.slice(before) };
}
async function refreshInApp() {
  const before = net.length;
  await page.getByRole('button', { name: 'Refresh', exact: true }).first().click();
  await page.waitForTimeout(2500);
  return net.slice(before);
}
async function dumpActions(tag: string) {
  const out: Record<string, unknown> = {};
  for (const hash of ['#/live', '#/exceptions', '#/admin']) {
    await page.goto(`${RCC_URL}/${hash}`);
    await page.waitForTimeout(3500);
    out[hash] = await page.evaluate(`(() => {
      const norm = (s) => (s ?? '').replace(/[0-9a-f]{8}-[0-9a-f-]{27}/gi, '<uuid>').replace(/\\s+/g, ' ').trim();
      return {
        buttons: [...document.querySelectorAll('button')].map((b) => ({ label: norm(b.textContent), disabled: b.disabled, title: norm(b.getAttribute('title')) })),
        headings: [...document.querySelectorAll('h1,h2,h3')].map((h) => norm(h.textContent)),
        banners: [...document.querySelectorAll('[data-screen-state], .banner')].map((b) => norm(b.textContent)),
        testids: [...new Set([...document.querySelectorAll('[data-testid]')].map((e) => (e.getAttribute('data-testid') ?? '').replace(/[0-9a-f]{8}-[0-9a-f-]{27}/gi, '<uuid>')))].sort(),
      };
    })()`);
    await shot(`roles-${tag}-${hash.replace(/[#/]/g, '')}`);
  }
  fs.writeFileSync(path.join(OUT, `roles-${BUILD}-${tag}.json`), JSON.stringify(out, null, 2) + '\n');
  return out;
}

async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  setBodiesFile(path.join(OUT, `http-bodies-${BUILD}.jsonl`));
  for (const p of [4185, 5185]) must(!(await portOpen(p)), `port ${p} must be free`);
  const { url, migrateOutput } = await createMigratedDb(DB_NAME);
  fs.writeFileSync(path.join(OUT, `migrate-${BUILD}.txt`), migrateOutput.replace(/(postgres(?:ql)?:\/\/[^:/@]+:)[^@]*@/gi, '$1***@'));
  const seedDb = await openCloudDb({ driver: 'pg', databaseUrl: url, seed: seedSyntheticFixture } as never);
  must(seedDb.driver === 'pg', 'seed store must be pg'); await seedDb.close();
  api = await startApi({ repoRoot: API_ROOT, databaseUrl: url, logFile: path.join(OUT, `api-${BUILD}.txt`) });
  must(api.health.persistence === 'pg', `API persistence must be pg: ${JSON.stringify(api.health)}`);
  obs = new pg.Client({ connectionString: url }); await obs.connect();
  const who = (await obs.query(`SELECT current_database() d, inet_server_port() p`)).rows[0];
  must(who.d === DB_NAME && Number(who.p) !== 5432, 'throwaway TCP pg db');
  fs.writeFileSync(path.join(OUT, `stack-${BUILD}.json`), JSON.stringify({ build: BUILD, apiBase: API_BASE, apiRoot: API_ROOT, rccRoot: RCC_ROOT, rccUrl: RCC_URL, health: api.health, db: who.d, pgPort: who.p, at: ct() }, null, 2) + '\n');
  const ss = await get('/v1/sessions', ACT.admin, OAK, 'list sessions');
  const seeded = findAll(ss.body, (o) => (o.sessionId ?? o.id) === IDS.sessionOakEnhanced && 'schoolDate' in o)[0];
  policyRevision = Number(seeded?.policyRevision ?? 1);
  browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', headless: false, env: { ...process.env, DISPLAY: process.env.DISPLAY ?? ':12' } as never });
  note(`browser ${browser.version()} DISPLAY=${process.env.DISPLAY}`);

  // ===== P0 fixture: real NF-18 state (D1): S1 releases Riley + Alice; S2 has Riley, Alice, Jordan ready =====
  phase = 'P0'; setCtx('P2108H', 'P0');
  const D1 = ctDate(DAY0), D2 = ctDate(DAY0 + 1), D3 = ctDate(DAY0 + 2), D4 = ctDate(DAY0 + 3);
  const S1 = await newSession(D1, 'STANDARD', 'S1');
  const s1 = await stageMany(S1, [R, A], 'S1');
  for (const st of [R, A]) {
    const h = await handoff(S1.id, s1.rows[st].dismissalId); must(h.status === 200, `S1 handoff ${show(h)}`);
    const c = await confirm(S1.id, s1.rows[st].dismissalId, h.body.releaseCommitId); must(c.status === 200, `S1 confirm ${show(c)}`);
    must((await state(S1.id, s1.rows[st].dismissalId)) === 'handed_over', 'S1 handed_over');
  }
  const S2 = await newSession(D1, 'STANDARD', 'S2');
  const s2 = await stageMany(S2, [R, A, J], 'S2');
  const dR = s2.rows[R].dismissalId, dA = s2.rows[A].dismissalId, dJ = s2.rows[J].dismissalId;
  // HTTP proof (contract): second-session handoff refused 409 ALREADY_CONSUMED, nothing written.
  const p0 = await snap();
  const hp = await handoff(S2.id, dR);
  const p1 = await snap();
  rec('P0-http-409', 'HTTP: S2 Riley handoff -> 409 ALREADY_CONSUMED, nothing written (NF-18 state real)', 'contract 51ceca76; spec13 INV-01',
    hp.status === 409 && hp.body?.code === 'ALREADY_CONSUMED' && changed(p0, p1).length === 0,
    { status: 409, code: 'ALREADY_CONSUMED', message: SERVER_MSG, changed: [] }, { status: hp.status, code: hp.body?.code, message: hp.body?.message, changed: changed(p0, p1) });
  note(`P0 D1=${D1} S1=${S1.id} S2=${S2.id} rows R=${dR} A=${dA} J=${dJ}`);

  // ===== item 3: role/action set dumps on the identical P0 state (before any RCC click) =====
  phase = 'ROLES';
  for (const [tag, actor] of [['admin-school_admin', ACT.admin], ['teacher-classroom_staff', ACT.teacher], ['pickup-pickup_staff_only', ACT.pickup]] as const) {
    await startVite(actor, tag); await openPage(); await page.waitForTimeout(3000);
    const d = await dumpActions(tag);
    const live = (d['#/live'] as any).buttons as any[];
    note(`roles ${tag}: live buttons=${live.length} disabled=${live.filter((b) => b.disabled).length}`);
    await page.context().close();
  }
  const rolePosts = net.filter((n) => n.phase === 'ROLES');
  rec('ROLES-no-mutation', 'role dumps caused no POST', 'spec07 refresh reconstructs, never mutates', rolePosts.length === 0, 0, rolePosts.length);

  // ===== P1: affected row (handoff) on the RCC operator =====
  await startVite(ACT.rcc, 'rcc-rcc_operator');
  await openPage(); phase = 'P1'; setCtx('P2108H', 'P1');
  await waitRow(dR);
  await dumpActions('rcc-rcc_operator');
  await page.goto(`${RCC_URL}/#/live`); await waitRow(dR);
  const pre = { R: await rowInfo(dR), A: await rowInfo(dA), J: await rowInfo(dJ) };
  rec('P1-pre', 'before click: three ready rows; Advance + Hold enabled; no block text', 'handoff P2-118r (no pre-block)',
    [pre.R, pre.A, pre.J].every((x: any) => x.present && x.advance.exists && !x.advance.disabled && x.hold.exists && !x.hold.disabled && !x.blocked), 'all enabled', pre);
  await shot('P1-0-before');
  const s0 = await snap();
  const c1 = await clickRow(dR, ADV, /\/handoff$|confirm-physical-handoff$/);
  const s1x = await snap();
  const hPosts = c1.posts.filter((p) => /\/handoff$/.test(p.url));
  rec('P1-one-post', 'Advance on Riley sends exactly one POST /handoff -> 409 ALREADY_CONSUMED; no confirm; no auto-retry', 'contract (retry=same 409); spec07; handoff "one POST"',
    c1.clicked && c1.posts.length === 1 && hPosts.length === 1 && hPosts[0].status === 409 && /ALREADY_CONSUMED/.test(hPosts[0].body ?? ''), 1, c1.posts);
  rec('P1-no-write', 'RCC click wrote nothing (tables + idempotency unchanged)', 'contract 51ceca76 nothing written', changed(s0, s1x).length === 0, [], changed(s0, s1x));
  const afR = await rowInfo(dR), b1 = await bannerInfo();
  rec('P1-row-copy', 'affected row shows exact refusal copy', 'handoff P2-118r copy', afR.blocked === EXPECT_AC, EXPECT_AC, afR.blocked);
  rec('P1-banner-error', 'Live banner = error (refusal) with same copy; not stale/conflict/denied', 'handoff P2-118r; spec07 retryable-error vs conflict',
    b1.state === 'error' && (b1.text ?? '').includes(EXPECT_AC) && !b1.refreshBeforeRetrying && !b1.deniedTitle, { state: 'error', includes: EXPECT_AC, refreshBeforeRetrying: false }, b1);
  rec('P1-last-action', 'Last action shows ALREADY_CONSUMED -> failed', 'spec07 pending/committed/failed', /ALREADY_CONSUMED → failed/.test(b1.lastAction ?? ''), 'Last action: ALREADY_CONSUMED → failed (…)', b1.lastAction);
  rec('P1-adv-disabled', 'affected row Advance disabled', 'brief + handoff P2-118r', (afR as any).advance?.exists && (afR as any).advance.disabled === true, true, (afR as any).advance);
  rec('P1-hold-enabled', 'affected row Hold enabled', 'brief + handoff (Hold unchanged)', (afR as any).hold?.exists && (afR as any).hold.disabled === false, false, (afR as any).hold);
  rec('P1-disabled-explains', 'disabled Advance has an adjacent explanation (role=status text) [spec07 disabled controls explain]', 'spec07',
    (afR as any).advance?.disabled === true && !!afR.blocked, 'block text present while disabled', { blocked: afR.blocked, title: (afR as any).advance?.title });
  const unA = await rowInfo(dA), unJ = await rowInfo(dJ);
  rec('P1-unaffected', 'unaffected rows on same date: Advance + Hold enabled, no block text', 'brief item 2',
    [unA, unJ].every((x: any) => !x.advance.disabled && !x.hold.disabled && !x.blocked), 'enabled', { A: unA, J: unJ });
  await shot('P1-1-riley-refused');
  rec('I-P1-adv-tooltip', 'F3: disabled Advance tooltip on the handoff-refused row gives the refusal reason', 'RCC P2-118r2 claims F3 fixed; spec07',
    (afR as any).advance?.title === EXPECT_AC, EXPECT_AC, (afR as any).advance?.title);
  rec('I-P1-riley-label', 'F4: Riley row shows a display name (not the id prefix)', 'RCC P2-118r2 claims F4 fixed',
    /^Riley Synthetic\b/.test(afR.outcomeText ?? ''), 'Riley Synthetic · v…', (afR.outcomeText ?? '').split('\n')[0]);
  {
    const n0 = net.length; const b = row(dR).getByRole('button', { name: /^Advance handoff \(sim\)/ }).first();
    let mode = 'absent';
    if (await b.count()) { if (await b.isDisabled()) { mode = 'disabled (forced click)'; await b.click({ force: true, timeout: 3000 }).catch(() => {}); } else { mode = 'enabled (clicked)'; await b.click(); } await page.waitForTimeout(2000); }
    rec('I-P1-disabled-no-post', 'click on the handoff-refused row Advance sends no further POST', 'handoff P2-118r; ruling F1', mode !== 'absent' && net.length === n0, 0, { mode, posts: net.slice(n0) });
  }
  fs.writeFileSync(path.join(OUT, `live-after-refusal-${BUILD}.json`), JSON.stringify(await page.evaluate(`(() => {
    const norm = (s) => (s ?? '').replace(/[0-9a-f]{8}-[0-9a-f-]{27}/gi, '<uuid>').replace(/\\s+/g, ' ').trim();
    return [...document.querySelectorAll('button')].map((b) => ({ row: norm(b.closest('[data-testid^="batch-outcome-"]')?.textContent?.split('·')[0] ?? ''), label: norm(b.textContent), disabled: b.disabled, title: norm(b.getAttribute('title')) }));
  })()`), null, 2) + '\n');
  // Hold works on the affected row
  const hc = await clickRow(dR, HOLD, /\/hold$|\/holds?/);
  const rAfterHold = await rccDismissalRow(S2.id, dR);
  rec('P1-hold-works', 'Hold on the affected row: POST 2xx, row held via API', 'brief item 2; Hold unchanged',
    hc.clicked && hc.posts.length >= 1 && hc.posts.every((p) => (p.status ?? 0) >= 200 && (p.status ?? 0) < 300) && /held|hold/i.test(JSON.stringify(rAfterHold)), 'held', { posts: hc.posts, state: rAfterHold.state, hold: rAfterHold.hold ?? rAfterHold.holdState ?? null });
  // Jordan (unaffected) advance works
  const cj = await clickRow(dJ, ADV, /\/handoff$/);
  await page.waitForTimeout(2000);
  const jState = await state(S2.id, dJ);
  rec('P1-unaffected-works', 'unaffected Jordan Advance -> committed (release_authorized/handed_over)', 'spec13 INV-01 (first release of the day)',
    cj.clicked && ['release_authorized', 'handed_over'].includes(jState), 'release_authorized|handed_over', { clicked: cj.clicked, posts: cj.posts, state: jState });
  // Alice: second affected row
  const ca = await clickRow(dA, ADV, /\/handoff$/);
  const afA = await rowInfo(dA);
  rec('P1-alice-refused', 'second affected row (Alice) refused with same copy; Advance disabled; Hold enabled', 'handoff P2-118r',
    ca.clicked && afA.blocked === EXPECT_AC && (afA as any).advance?.disabled === true && (afA as any).hold?.disabled === false, EXPECT_AC, { clicked: ca.clicked, posts: ca.posts, row: afA });
  await shot('P1-2-alice-refused-jordan-done-riley-held');

  // ===== P2: reload =====
  phase = 'P2-reload';
  const nr = net.length;
  await page.reload(); await waitRow(dA); await page.waitForTimeout(2500);
  const rlA = await rowInfo(dA);
  rec('P2-reload-no-post', 'reload sends no POST (no mutation repeated)', 'spec07 refresh reconstructs', net.length === nr, 0, net.slice(nr));
  rec('P2-reload-cleared', 'after reload, Alice row: no block text, Advance + Hold enabled', 'brief item 2; handoff (in-memory)',
    !rlA.blocked && (rlA as any).advance?.disabled === false && (rlA as any).hold?.disabled === false, 'enabled, no block', rlA);
  const b2 = await bannerInfo();
  rec('P2-reload-banner', 'after reload no error/stale banner', 'spec07', b2.state === null || b2.state === 'normal', null, b2);
  await shot('P2-after-reload');
  const ca2 = await clickRow(dA, ADV, /\/handoff$/);
  const afA2 = await rowInfo(dA);
  rec('P2-retry-same-409', 'retry after reload: one POST, same 409 + same copy', 'contract: retry gets same 409',
    ca2.clicked && ca2.posts.length === 1 && ca2.posts[0].status === 409 && afA2.blocked === EXPECT_AC, EXPECT_AC, { posts: ca2.posts, blocked: afA2.blocked });

  // ===== P3: date switch (D2) with Alice still blocked in memory =====
  phase = 'P3-date-switch'; setCtx('P2108H', 'P3');
  const S3 = await newSession(D2, 'STANDARD', 'S3');
  const s3 = await stageMany(S3, [R, A], 'S3');
  const eA = s3.rows[A].dismissalId, eR = s3.rows[R].dismissalId;
  const rp = await refreshInApp();
  await waitRow(eA).catch(() => {});
  const swA = await rowInfo(eA), swR = await rowInfo(eR), oldA = await rowInfo(dA);
  rec('P3-switch-no-post', 'in-app Refresh/date switch sends no POST', 'spec07', rp.length === 0, 0, rp);
  rec('P3-switch-shows-D2', 'RCC now shows the D2 session rows (old D1 row gone)', 'fixture sanity', swA.present && !oldA.present, true, { swA: swA.present, oldA: oldA.present });
  rec('P3-other-date-enabled', 'same students on another date: no block text, Advance + Hold enabled', 'brief item 2; spec13 per school date',
    [swA, swR].every((x: any) => x.present && !x.blocked && !x.advance.disabled && !x.hold.disabled), 'enabled', { A: swA, R: swR });
  await shot('P3-date-switch');
  const cA3 = await clickRow(eA, ADV, /\/handoff$/);
  await page.waitForTimeout(1500);
  const a3 = await state(S3.id, eA);
  rec('P3-other-date-works', 'Alice Advance on D2 -> committed (different date not blocked)', 'spec13 INV-01 per date',
    cA3.clicked && cA3.posts[0]?.status === 200 && ['release_authorized', 'handed_over'].includes(a3), 'committed', { posts: cA3.posts, state: a3 });

  // ===== P4: confirm-physical ALREADY_CONSUMED (D3) =====
  phase = 'P4-confirm'; setCtx('P2108H', 'P4');
  const S4 = await newSession(D3, 'STANDARD', 'S4');
  const s4 = await stageMany(S4, [R], 'S4');
  const h4 = await handoff(S4.id, s4.rows[R].dismissalId); must(h4.status === 200, `S4 handoff ${show(h4)}`);
  const S5 = await newSession(D3, 'STANDARD', 'S5');
  const s5 = await stageMany(S5, [R, J], 'S5');
  const fR = s5.rows[R].dismissalId, fJ = s5.rows[J].dismissalId;
  // documented fixture (as P2-108g case E): S5 Riley -> release_authorized before S4 confirms (handoff now refused by NF-18)
  const fixtureCommit = randomUUID();
  await q(`UPDATE student_dismissal SET state='release_authorized', version=version+1, release_commit_id=$1 WHERE id=$2`, [fixtureCommit, fR]);
  const c4 = await confirm(S4.id, s4.rows[R].dismissalId, h4.body.releaseCommitId); must(c4.status === 200, `S4 confirm ${show(c4)}`);
  const pc0 = await snap(); const hpc = await confirm(S5.id, fR, fixtureCommit); const pc1 = await snap();
  rec('P4-http-409', 'HTTP: S5 Riley confirm-physical -> 409 ALREADY_CONSUMED, nothing written', 'contract 51ceca76',
    hpc.status === 409 && hpc.body?.code === 'ALREADY_CONSUMED' && changed(pc0, pc1).length === 0, 409, { status: hpc.status, code: hpc.body?.code, message: hpc.body?.message, changed: changed(pc0, pc1) });
  await refreshInApp(); await waitRow(fR).catch(() => {});
  const preF = await rowInfo(fR);
  note(`P4 pre row ${JSON.stringify(preF)}`);
  const q0 = await snap();
  const cf = await clickRow(fR, ADV, /confirm-physical-handoff$|\/handoff$/);
  const q1 = await snap();
  const afF = await rowInfo(fR), b4 = await bannerInfo();
  rec('P4-one-post', 'Advance on release_authorized row -> exactly one POST confirm-physical -> 409 ALREADY_CONSUMED', 'contract; handoff',
    cf.clicked && cf.posts.length === 1 && /confirm-physical-handoff$/.test(cf.posts[0].url) && cf.posts[0].status === 409 && /ALREADY_CONSUMED/.test(cf.posts[0].body ?? ''), 1, cf.posts);
  rec('P4-no-write', 'confirm refusal wrote nothing', 'contract', changed(q0, q1).length === 0, [], changed(q0, q1));
  rec('P4-row-copy-consistent', 'confirm-physical row copy == handoff copy (exact)', 'handoff P2-118r (both actions)', afF.blocked === EXPECT_AC, EXPECT_AC, afF.blocked);
  rec('P4-banner-error', 'banner error with same copy; not stale/conflict/denied', 'handoff P2-118r',
    b4.state === 'error' && (b4.text ?? '').includes(EXPECT_AC) && !b4.refreshBeforeRetrying && !b4.deniedTitle, 'error', b4);
  rec('P4-adv-disabled', 'affected (confirm) row Advance disabled', 'Coordinator ruling (P2-108h F1 = DEFECT): disabled on the release_authorized row',
    (afF as any).advance?.disabled === true, true, (afF as any).advance);
  rec('P4-hold-state', 'affected (confirm) row Hold state recorded (Hold not changed by P2-118r)', 'brief item 2', JSON.stringify((afF as any).hold?.disabled) === JSON.stringify((preF as any).hold?.disabled),
    'same as before click', { before: (preF as any).hold, after: (afF as any).hold });
  const unF = await rowInfo(fJ);
  rec('P4-unaffected', 'unaffected Jordan row on D3: enabled, no block', 'brief item 2', !unF.blocked && !(unF as any).advance?.disabled && !(unF as any).hold?.disabled, 'enabled', unF);
  await shot('P4-confirm-refused');
  // P2-108i (ruling F1): a click on the affected row's Advance must send NO further POST (old build: enabled -> POST -> fail).
  {
    const r0 = await snap(); const n0 = net.length;
    const b = row(fR).getByRole('button', { name: /^Advance handoff \(sim\)/ }).first();
    let mode = 'absent';
    if (await b.count()) {
      if (await b.isDisabled()) { mode = 'disabled (forced click)'; await b.click({ force: true, timeout: 3000 }).catch(() => {}); }
      else { mode = 'enabled (clicked)'; await b.click(); }
      await page.waitForTimeout(2000);
    }
    const r1 = await snap(); const extra = net.slice(n0);
    rec('P4-no-further-post', 'click on the confirm-refused row Advance sends no further POST; nothing written', 'Coordinator ruling F1; contract retry = same 409',
      mode !== 'absent' && extra.length === 0 && changed(r0, r1).length === 0, { posts: 0, changed: [] }, { mode, posts: extra, changed: changed(r0, r1) });
  }
  rec('I-P4-adv-tooltip', 'F3: disabled Advance tooltip on the confirm-refused row gives the refusal reason', 'RCC P2-118r2 claims F3 fixed; spec07 disabled controls explain',
    (afF as any).advance?.title === EXPECT_AC, EXPECT_AC, (afF as any).advance?.title);
  {
    const hcF = await clickRow(fR, HOLD, /\/hold$/);
    const st5 = await state(S5.id, fR);
    rec('I-P4-hold-works', 'Hold on the confirm-refused release_authorized row: one POST 2xx, row held', 'brief item 1 (Hold enabled and working)',
      hcF.clicked && hcF.posts.length === 1 && (hcF.posts[0].status ?? 0) >= 200 && (hcF.posts[0].status ?? 0) < 300 && st5 === 'held', 'held', { clicked: hcF.clicked, posts: hcF.posts, state: st5 });
    await shot('P4-after-hold');
  }

  // ===== P5: other codes keep their existing copy =====
  phase = 'P5-other-codes'; setCtx('P2108H', 'P5');
  const S6 = await newSession(D4, 'ENHANCED_SECURITY', 'S6');
  const s6 = await stageMany(S6, [J, R, A], 'S6');
  const gJ = s6.rows[J].dismissalId, gR = s6.rows[R].dismissalId, gA = s6.rows[A].dismissalId;
  await refreshInApp(); await waitRow(gJ).catch(() => {});
  const cDvr = await clickRow(gJ, ADV, /\/handoff$/);
  const dvrRow = await rowInfo(gJ), dvrB = await bannerInfo();
  rec('P5-DVR-real', 'REAL 403 DRIVER_VERIFICATION_REQUIRED: refusal copy recorded; no ALREADY_CONSUMED copy; not denied', 'brief item 1 (unchanged codes)',
    cDvr.posts[0]?.status === 403 && /DRIVER_VERIFICATION_REQUIRED/.test(cDvr.posts[0]?.body ?? '') && !(dvrB.text ?? '').includes('Already released today') && !dvrB.deniedTitle,
    'existing DVR copy', { posts: cDvr.posts, banner: dvrB, row: dvrRow });
  await shot('P5-dvr-real');
  // Response-intercepted (MOCKED) codes: VISIT_DISASSOCIATED, 500, network abort
  await page.route('**/v1/dismissals/*/handoff', async (route) => {
    const u = route.request().url();
    if (u.includes(gR)) return route.fulfill({ status: 409, contentType: 'application/json', body: JSON.stringify({ code: 'VISIT_DISASSOCIATED', message: 'Visit students were disassociated; handoff refused', requestId: 'qa-mock' }) });
    if (u.includes(gA)) return route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ code: 'INTERNAL_ERROR', message: 'QA mocked server error', requestId: 'qa-mock' }) });
    return route.abort('connectionrefused');
  });
  const cVd = await clickRow(gR, ADV, /\/handoff$/);
  const vdRow = await rowInfo(gR), vdB = await bannerInfo();
  rec('P5-VD-mock', '[MOCKED 409 VISIT_DISASSOCIATED] existing disassociated copy; no ALREADY_CONSUMED copy', 'brief item 1',
    cVd.clicked && !(vdB.text ?? '').includes('Already released today') && !(vdRow.blocked ?? '').includes('Already released today'), 'existing VD copy', { banner: vdB, row: vdRow });
  await shot('P5-vd-mock');
  const c500 = await clickRow(gA, ADV, /\/handoff$/);
  const e5Row = await rowInfo(gA), e5B = await bannerInfo();
  rec('P5-500-mock', '[MOCKED 500] generic error copy; no ALREADY_CONSUMED copy; no row block', 'brief item 1',
    c500.clicked && !(e5B.text ?? '').includes('Already released today') && !e5Row.blocked, 'generic copy', { banner: e5B, row: e5Row });
  await shot('P5-500-mock');
  const before = net.length;
  const jb = row(gJ).getByRole('button', { name: /^Advance handoff \(sim\)/ }).first();
  let abortInfo: unknown = 'not clicked';
  if ((await jb.count()) && !(await jb.isDisabled())) { await jb.click(); await page.waitForTimeout(2500); abortInfo = { banner: await bannerInfo(), row: await rowInfo(gJ), posts: net.slice(before) }; }
  rec('P5-abort-mock', '[MOCKED network abort] offline/network copy; no ALREADY_CONSUMED copy', 'brief item 1',
    typeof abortInfo === 'object' && !JSON.stringify(abortInfo).includes('Already released today'), 'existing offline copy', abortInfo);
  await shot('P5-abort-mock');
  {
    const la = (abortInfo as any)?.banner?.lastAction ?? null;
    rec('I-F2-handoff-abort', 'F2: after a network abort on handoff, Last action ends failed (not pending)', 'RCC P2-118r2 claims F2 fixed; spec07 pending/committed/failed',
      typeof la === 'string' && /→ failed/.test(la) && !/→ pending/.test(la), 'Last action: … → failed (Network error…)', la);
  }
  await page.unroute('**/v1/dismissals/*/handoff');

  // ===== P6 (P2-108i): network abort on confirm-physical (real release_authorized row via API handoff) =====
  phase = 'P6-confirm-abort'; setCtx('P2108H', 'P6');
  const D5 = ctDate(DAY0 + 4);
  const S7 = await newSession(D5, 'STANDARD', 'S7');
  const s7 = await stageMany(S7, [J], 'S7');
  const hJ = s7.rows[J].dismissalId;
  const h7 = await handoff(S7.id, hJ); must(h7.status === 200, `S7 handoff ${show(h7)}`);
  must((await state(S7.id, hJ)) === 'release_authorized', 'S7 Jordan release_authorized');
  await page.reload(); await waitRow(hJ).catch(() => {}); await page.waitForTimeout(2000);
  const pre7 = await rowInfo(hJ);
  await page.route('**/v1/dismissals/*/confirm-physical-handoff', (route) => route.abort('connectionrefused'));
  const n7 = net.length;
  const b7 = row(hJ).getByRole('button', { name: /^Advance handoff \(sim\)/ }).first();
  let info7: any = { pre: pre7, clicked: false };
  if ((await b7.count()) && !(await b7.isDisabled())) { await b7.click(); await page.waitForTimeout(2500); info7 = { pre: pre7, clicked: true, banner: await bannerInfo(), posts: net.slice(n7) }; }
  rec('I-F2-confirm-abort', 'F2: after a network abort on confirm-physical, Last action ends failed (not pending)', 'RCC P2-118r2 claims F2 fixed; spec07',
    info7.clicked && info7.posts.some((p: any) => /confirm-physical-handoff$/.test(p.url)) && /→ failed/.test(info7.banner?.lastAction ?? '') && !/→ pending/.test(info7.banner?.lastAction ?? ''),
    'Last action: … → failed', info7);
  await shot('P6-confirm-abort');
  await page.unroute('**/v1/dismissals/*/confirm-physical-handoff');
}

main().catch((e) => { rec('FATAL', String(e?.stack ?? e).slice(0, 1500), 'fail loud', false); process.exitCode = 2; })
  .finally(async () => {
    const tally = { passed: 0, failed: 0, skipped: 0, 'not-run': 0 } as Record<string, number>;
    for (const r of results) tally[r.status]++;
    fs.writeFileSync(path.join(OUT, `results-${BUILD}.json`), redactText(JSON.stringify({ build: BUILD, db: DB_NAME, tally, expectCopy: EXPECT_AC, results, net }, null, 2)) + '\n');
    fs.writeFileSync(path.join(OUT, `observations-${BUILD}.txt`), redactText(notes.join('\n')) + '\n');
    console.log(`TALLY ${BUILD} ${JSON.stringify(tally)}`);
    await browser?.close().catch(() => {});
    await stopVite();
    await obs?.end().catch(() => {});
    await api?.stop();
    if (process.env.P2108H_KEEP_DB !== '1') await dropDb(DB_NAME).catch((e) => console.error('dropDb', e));
    if (tally.failed && process.exitCode === undefined) process.exitCode = 1;
  });
