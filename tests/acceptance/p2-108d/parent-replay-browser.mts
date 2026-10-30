/**
 * P2-108d item 3 (QA-owned browser check). Real Chrome (Playwright channel 'chrome', DISPLAY=:12) against the QA
 * parent-web dev server on http://localhost:3186 (NEXT_PUBLIC_API_BASE_URL=http://127.0.0.1:4185) and the QA cloud-api
 * on 4185 backed by a FRESH throwaway TCP Postgres DB (migrate.mjs; /health persistence=pg; fail loud).
 *
 * Oracle = stated behaviour (P2-095d brief), not the implementation:
 *  B1 the FIRST create from DelegationPanel shows a claim link.
 *  B2 a same-key create replay (simulated client retry: the 2nd POST is re-sent with the 1st request's
 *     Idempotency-Key and body via page.route) shows NO claim link (no /claims/ href or text, no /d/<token>, and not the
 *     seeded Jordan link) and shows the "link shown only once" message.
 *     Brief literal 'link shown only once' is checked separately (FINDING if absent); the semantic check accepts
 *     /not shown again|shown only once|issued only once/i.
 * Screenshots are taken AFTER assertions with every token rewritten to <redacted> in the DOM.
 */
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { chromium, type Page, type Request } from 'playwright';
import { openCloudDb } from '../../../services/cloud-api/src/db/client.js';
import { seedSyntheticFixture } from '../../../services/cloud-api/src/db/seed.js';
import { IDS } from '../../../services/cloud-api/src/db/ids.js';
import { startApi, API_BASE } from '../../e2e-journeys/p2-091/lib/stack.ts';
import { createMigratedDb, dropDb } from '../p2-108/make-migrated-db.ts';
import { redactText } from '../../e2e-journeys/p2-091/lib/redact.ts';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const OUT = process.env.P2108D_OUT ?? path.join(repoRoot, 'evidence/test-runs/2026-10-30-p2-108d/item3-browser');
const PARENT = process.env.P2108D_PARENT_URL ?? 'http://localhost:3186';
const DB_NAME = `rg_qa_p2108_d_ui_${randomUUID().replace(/-/g, '').slice(0, 10)}`;
const SEEDED = 'synth-claim-jordan';
fs.mkdirSync(OUT, { recursive: true });
const results: { id: string; title: string; status: 'passed' | 'failed' | 'finding'; detail: string }[] = [];
const rec = (id: string, title: string, ok: boolean, detail = '', finding = false) => {
  results.push({ id, title, status: ok ? 'passed' : finding ? 'finding' : 'failed', detail: redactText(detail) });
  console.log(`[${ok ? 'passed' : finding ? 'FINDING' : 'FAILED'}] ${id} ${title}${detail ? ' :: ' + redactText(detail) : ''}`);
};
const chicagoDate = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());

/** Rewrite every token in the live DOM for a screenshot, then RESTORE the original nodes so later assertions see the real UI. */
async function shot(page: Page, name: string) {
  await page.evaluate(() => {
    const re = [/\/v1\/claims\/[^\s"'<]+/g, /\/d\/[A-Za-z0-9_%-]{6,}/g, /\b(claim|inv|pres)_[A-Za-z0-9_-]{8,}/g, /synth-claim-[a-z0-9-]+/g];
    const undo: (() => void)[] = [];
    const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n = w.nextNode(); n; n = w.nextNode()) { const o = n.nodeValue ?? ''; let t = o; for (const r of re) t = t.replace(r, '<redacted>'); if (t !== o) { const node = n; node.nodeValue = t; undo.push(() => { node.nodeValue = o; }); } }
    for (const a of Array.from(document.querySelectorAll('a[href]'))) { const h = a.getAttribute('href') ?? ''; if (/\/claims\/|\/d\//.test(h)) { a.setAttribute('href', '#redacted'); undo.push(() => a.setAttribute('href', h)); } }
    (window as any).__p2108dUndo = undo;
  });
  await page.screenshot({ path: path.join(OUT, name), fullPage: true });
  const restored = await page.evaluate(() => { const u = (window as any).__p2108dUndo as (() => void)[]; u.forEach((f) => f()); (window as any).__p2108dUndo = []; return u.length; });
  console.log(`screenshot ${name}: ${restored} DOM nodes redacted then restored`);
}

const { url, migrateOutput } = await createMigratedDb(DB_NAME);
fs.writeFileSync(path.join(OUT, 'migrate.txt'), migrateOutput.replace(/(postgres(?:ql)?:\/\/[^:/@]+:)[^@]*@/gi, '$1***@'));
const seedDb = await openCloudDb({ driver: 'pg', databaseUrl: url, seed: seedSyntheticFixture } as never);
if (seedDb.driver !== 'pg') throw new Error('seed store must be pg (no fallback)');
await seedDb.close();
const api = await startApi({ repoRoot, databaseUrl: url, logFile: path.join(OUT, 'api.txt') });
if (api.health.persistence !== 'pg') throw new Error(`API persistence ${api.health.persistence} (expected pg)`);
const obs = new pg.Client({ connectionString: url }); await obs.connect();
const who = (await obs.query(`SELECT current_database() d, inet_server_port() p`)).rows[0];
fs.writeFileSync(path.join(OUT, 'stack.json'), JSON.stringify({ apiBase: API_BASE, parent: PARENT, health: api.health, db: who.d, port: who.p, at: new Date().toISOString() }, null, 2) + '\n');

const browser = await chromium.launch({ channel: 'chrome', headless: false });
let exitCode = 0;
try {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 1400 } });
  const page = await ctx.newPage();
  const net: string[] = [];
  page.on('response', async (r) => { if (r.url().includes('/v1/delegations') && r.request().method() === 'POST') net.push(`${r.status()} POST ${new URL(r.url()).pathname} idem=${r.request().headers()['idempotency-key']?.slice(0, 8)}…`); });
  // sign in Avery (cloud mode)
  await page.goto(PARENT, { waitUntil: 'domcontentloaded' });
  await page.getByTestId('parent-today').waitFor({ timeout: 60_000 });
  if (await page.getByTestId('sign-in-panel').isVisible().catch(() => false)) {
    await page.getByTestId('api-mode-select').selectOption('cloud');
    const sel = page.getByTestId('actor-select'); const opts = sel.locator('option'); const n = await opts.count();
    for (let i = 0; i < n; i++) if (/Avery/i.test((await opts.nth(i).textContent()) ?? '')) { await sel.selectOption({ index: i }); break; }
    await page.getByTestId('sign-in-button').click();
  }
  await page.getByTestId('today-children').or(page.getByTestId('parent-tabs')).first().waitFor({ timeout: 30_000 });
  const box = page.getByTestId('school-date'); await box.waitFor({ timeout: 15_000 });
  await box.evaluate((el, v) => { const i = el as HTMLInputElement; Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(i, v); i.dispatchEvent(new Event('input', { bubbles: true })); i.dispatchEvent(new Event('change', { bubbles: true })); }, chicagoDate());
  await page.getByRole('button', { name: /Apply date/i }).click();
  await page.getByTestId('tab-delegations').click();
  await page.getByTestId('delegation-panel').waitFor({ timeout: 15_000 });
  const panel = page.getByTestId('delegation-panel');
  const student = page.getByTestId('deleg-student');
  const jv = await student.locator('option').filter({ hasText: /Jordan/i }).first().getAttribute('value');
  await student.selectOption(jv!);
  await page.getByTestId('deleg-name').fill('P2-108d UI Delegate');
  await page.getByTestId('deleg-contact').fill('+15555550188');

  // B1 first create
  let firstReq: Request | undefined;
  const r1p = page.waitForResponse((r) => r.url().includes('/v1/delegations') && r.request().method() === 'POST');
  await page.getByTestId('deleg-create').click();
  const r1 = await r1p; firstReq = r1.request();
  const b1 = await r1.json();
  rec('B1.a', 'first create -> 201 with claimToken (network)', r1.status() === 201 && typeof b1.claimToken === 'string', `status=${r1.status()}`);
  const link = page.getByTestId('deleg-claim-link');
  await link.waitFor({ timeout: 15_000 }).catch(() => {});
  const linkTxt = (await link.textContent().catch(() => '')) ?? '';
  rec('B1.b', 'first create shows the claim link (deleg-claim-link visible with /d/<first token>)', await link.isVisible() && linkTxt.includes(`/d/${b1.claimToken}`), `text=${linkTxt}`);
  const info1 = (await panel.getByRole('status').allInnerTexts().catch(() => [] as string[])).join(' | ');
  rec('B1.c', 'first create info says the link is shown only once', /shown only once/i.test(info1), `info=${info1}`);
  await shot(page, 'B1-first-create-link-shown-REDACTED.png');

  // B2 replay: the next POST /v1/delegations is re-sent with the FIRST request's Idempotency-Key and body
  const k1 = firstReq.headers()['idempotency-key']; const body1 = firstReq.postData();
  await page.route('**/v1/delegations', async (route) => {
    if (route.request().method() !== 'POST') return route.fallback();
    await route.continue({ headers: { ...route.request().headers(), 'idempotency-key': k1 }, postData: body1 ?? undefined });
  }, { times: 1 });
  const r2p = page.waitForResponse((r) => r.url().includes('/v1/delegations') && r.request().method() === 'POST');
  await page.getByTestId('deleg-create').click();
  const r2 = await r2p; const b2 = await r2.json();
  rec('B2.a', 'replay request reused the first Idempotency-Key and body (route override applied)', r2.request().headers()['idempotency-key'] === k1 && r2.request().postData() === body1, `idem=${(r2.request().headers()['idempotency-key'] ?? '').slice(0, 8)}…`);
  rec('B2.b', 'replay -> 2xx, same delegationId, no claimToken (network)', r2.status() >= 200 && r2.status() < 300 && b2.delegationId === b1.delegationId && !b2.claimToken, `status=${r2.status()} sameId=${b2.delegationId === b1.delegationId} hasToken=${!!b2.claimToken}`);
  const unavailable = page.getByTestId('deleg-claim-unavailable');
  await unavailable.waitFor({ timeout: 15_000 }).catch(() => {});
  await page.waitForTimeout(1500); // allow list reload to settle
  const createCard = panel.locator('.card').filter({ has: page.getByTestId('deleg-create') });
  const cardText = (await createCard.innerText()) ?? '';
  const panelHtml = await panel.innerHTML();
  const statusTxt = (await panel.getByRole('status').allInnerTexts().catch(() => [] as string[])).join(' | ');
  rec('B2.c', 'replay: NO claim link element (deleg-claim-link absent)', (await link.count()) === 0, `count=${await link.count()}`);
  rec('B2.d', 'replay: no /claims/ href or text anywhere in the delegation panel', !/\/claims\//.test(panelHtml), '');
  rec('B2.e', 'replay: create result shows no /d/<token> and not the FIRST token', !/\/d\//.test(cardText) && !panelHtml.includes(b1.claimToken), '');
  rec('B2.f', 'replay: create result + banner do not show the seeded Jordan link', !cardText.includes(SEEDED) && !statusTxt.includes(SEEDED), '');
  const row = page.getByTestId('deleg-list').locator('.list__item').filter({ hasText: 'P2-108d UI Delegate' });
  const rowsTxt = (await row.allInnerTexts()).join(' || ');
  rec('B2.g', 'replay: the replayed delegation row (P2-108d UI Delegate) shows no pass path / seeded link / first token', (await row.count()) >= 1 && !/\/d\//.test(rowsTxt) && !rowsTxt.includes(SEEDED), `rows=${await row.count()}`);
  const allVisible = (await unavailable.isVisible().catch(() => false)) ? (await unavailable.innerText()) + ' | ' + statusTxt : statusTxt;
  rec('B2.h', "replay: 'shown only once' message visible (semantic: /not shown again|shown only once|issued only once/i)", /not shown again|shown only once|issued only once/i.test(allVisible), `text=${allVisible}`);
  const literal = /link shown only once/i.test(await panel.innerText());
  rec('B2.i', "replay: literal brief text 'link shown only once' visible", literal, literal ? '' : `literal absent; UI says: ${allVisible}`, true);
  await page.getByTestId('deleg-list').locator('.list__item').filter({ hasText: 'P2-108d UI Delegate' }).first().waitFor();
  const allRows = await page.getByTestId('deleg-list').locator('.list__item').allInnerTexts();
  const seededRows = allRows.filter((t) => t.includes(SEEDED)).map((t) => t.split('\n')[0]);
  const seededNote = `rows in list for ${chicagoDate()}: ${allRows.length}; rows showing the seeded Jordan pass path: ${seededRows.length} [${seededRows.join(', ')}] (cloudClient.listDelegations attaches the seeded demo token to the SEEDED delegation row only; outside the create result and not on the replayed row)`;
  rec('B2.j', 'info: seeded Jordan list row presence (not part of the create result)', true, seededNote);
  await shot(page, 'B2-replay-no-claim-link-REDACTED.png');
  const dbn = (await obs.query(`SELECT count(*)::int n FROM delegation WHERE delegate_name='P2-108d UI Delegate'`)).rows[0].n;
  rec('B2.k', 'DB: exactly one delegation row for the UI delegate after create + replay', dbn === 1, `rows=${dbn}`);
  fs.writeFileSync(path.join(OUT, 'network.txt'), net.join('\n') + '\n');
} catch (e) {
  exitCode = 2; rec('X', 'unexpected error', false, String((e as Error)?.stack ?? e));
} finally {
  await browser.close().catch(() => {});
  await obs.end().catch(() => {});
  await api.stop();
  if (process.env.P2108D_KEEP_DB !== '1') await dropDb(DB_NAME);
}
const failed = results.filter((r) => r.status === 'failed').length;
fs.writeFileSync(path.join(OUT, 'results.json'), JSON.stringify({ db: DB_NAME, parent: PARENT, api: API_BASE, results, totals: { passed: results.filter((r) => r.status === 'passed').length, failed, finding: results.filter((r) => r.status === 'finding').length } }, null, 2) + '\n');
console.log(JSON.stringify({ passed: results.filter((r) => r.status === 'passed').length, failed, finding: results.filter((r) => r.status === 'finding').length }));
process.exit(exitCode || (failed ? 1 : 0));
