/**
 * P2-108 (QA) item d: RCC smoke against the QA API on TCP pg.
 * Preconditions: RCC vite already on E2E_RCC_URL (default http://127.0.0.1:5185) with VITE_CLOUD_API_URL=http://127.0.0.1:4185
 * (run-p2035.sh apps-up); RG_QA_PG_ADMIN_URL points at a throwaway PG (never 5432 / rideguard_cloud; guarded).
 * Steps: fresh rg_qa_p2108_rcc_* DB via real migrate.mjs + synthetic seed -> cloud-api (built) on :4185, /health persistence=pg
 *  S1 apps/rcc/scripts/smoke-live.mjs (RCC package's own API smoke) with CLOUD_API_URL set explicitly to :4185
 *  S2 Chromium loads RCC: rcc-live + live-header + signal-panel visible; >=1 RCC->API call to :4185; every RCC->API call < 500;
 *     no calls to the demo :4000; no uncaught page errors.
 * Exit 0 only if S1 and S2 pass. Synthetic only; DB dropped at the end (P2108_KEEP_DB=1 keeps it).
 */
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';
import { openCloudDb } from '../../../services/cloud-api/src/db/client.js';
import { seedSyntheticFixture } from '../../../services/cloud-api/src/db/seed.js';
import { startApi, API_BASE } from '../../e2e-journeys/p2-091/lib/stack.ts';
import { createMigratedDb, dropDb } from './make-migrated-db.ts';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const OUT = process.env.P2108_OUT ?? path.join(repoRoot, 'evidence/test-runs/2026-10-30-p2-108/item6-rcc-smoke');
const RCC = process.env.E2E_RCC_URL ?? 'http://127.0.0.1:5185';
const DB = `rg_qa_p2108_rcc_${randomUUID().replace(/-/g, '').slice(0, 10)}`;
const ct = () => new Date().toLocaleString('sv-SE', { timeZone: 'America/Chicago' }) + ' CT';
const mask = (s: string) => s.replace(/(postgres(?:ql)?:\/\/[^:/@]+:)[^@]*@/gi, '$1***@').replace(/eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]*/g, 'eyJ…(redacted)');
fs.mkdirSync(OUT, { recursive: true });
const lines: string[] = [];
const log = (s: string) => { const l = `[${ct()}] ${s}`; lines.push(l); console.log(l); };
let ok = true;
const api0 = { stop: async () => {} };
let api: { stop: () => Promise<void>; health?: any } = api0;
try {
  const { url, migrateOutput } = await createMigratedDb(DB);
  fs.writeFileSync(path.join(OUT, 'migrate.txt'), mask(migrateOutput));
  const seed = await openCloudDb({ driver: 'pg', databaseUrl: url, seed: seedSyntheticFixture } as never);
  if (seed.driver !== 'pg') throw new Error('seed store is not pg');
  await seed.close();
  api = await startApi({ repoRoot, databaseUrl: url, logFile: path.join(OUT, 'api.txt') });
  log(`api ${API_BASE} health=${JSON.stringify((api as any).health)} db=${DB}`);
  if ((api as any).health?.persistence !== 'pg') throw new Error('api persistence is not pg');

  const s1 = spawnSync(process.execPath, ['scripts/smoke-live.mjs'], { cwd: path.join(repoRoot, 'apps/rcc'), env: { ...Object.fromEntries(Object.entries(process.env).filter(([k]) => k !== 'RG_QA_PG_ADMIN_URL')), CLOUD_API_URL: API_BASE, AUTH_MODE: 'signed-synthetic' }, encoding: 'utf8', timeout: 180_000 });
  fs.writeFileSync(path.join(OUT, 'S1-smoke-live.txt'), mask(`cmd: (cd apps/rcc && CLOUD_API_URL=${API_BASE} node scripts/smoke-live.mjs)\n${s1.stdout}\n${s1.stderr}\nexit=${s1.status}\n`));
  const pass = (s1.stdout.match(/^PASS /gm) ?? []).length, fail = (s1.stdout.match(/^FAIL /gm) ?? []).length;
  log(`S1 smoke-live exit=${s1.status} PASS=${pass} FAIL=${fail}`);
  if (s1.status !== 0 || fail > 0 || pass === 0) ok = false;

  const browser = await chromium.launch({ channel: 'chrome', headless: false });
  const page = await browser.newPage();
  const calls: { method: string; url: string; status: number }[] = []; const demoCalls: string[] = []; const pageErrors: string[] = [];
  page.on('response', (r) => { const u = r.url(); if (u.startsWith(API_BASE)) calls.push({ method: r.request().method(), url: u.replace(API_BASE, ''), status: r.status() }); });
  page.on('request', (r) => { if (/:(4000|3002|3003|5173)\b/.test(r.url())) demoCalls.push(r.url()); });
  page.on('pageerror', (e) => pageErrors.push(String(e)));
  await page.goto(RCC, { waitUntil: 'domcontentloaded' });
  const checks: [string, boolean][] = [];
  for (const id of ['rcc-live', 'live-header', 'signal-panel']) {
    const v = await page.getByTestId(id).first().waitFor({ state: 'visible', timeout: 30_000 }).then(() => true, () => false);
    checks.push([`testid ${id} visible`, v]);
  }
  await page.waitForTimeout(4000);
  await page.screenshot({ path: path.join(OUT, 'S2-rcc.png'), fullPage: true });
  await browser.close();
  checks.push([`>=1 RCC->API call to ${API_BASE} (got ${calls.length})`, calls.length >= 1]);
  checks.push([`every RCC->API call < 500 (5xx: ${calls.filter((c) => c.status >= 500).length})`, calls.every((c) => c.status > 0 && c.status < 500)]);
  checks.push([`>=1 RCC->API call 2xx (got ${calls.filter((c) => c.status < 300).length})`, calls.some((c) => c.status >= 200 && c.status < 300)]);
  checks.push([`no calls to demo ports (got ${demoCalls.length})`, demoCalls.length === 0]);
  checks.push([`no uncaught page errors (got ${pageErrors.length})`, pageErrors.length === 0]);
  fs.writeFileSync(path.join(OUT, 'S2-rcc-api-calls.txt'), calls.map((c) => `${c.status} ${c.method} ${c.url}`).join('\n') + '\n' + (pageErrors.length ? `\npage errors:\n${pageErrors.join('\n')}\n` : ''));
  for (const [n, v] of checks) { log(`S2 ${v ? 'PASS' : 'FAIL'} ${n}`); if (!v) ok = false; }
} catch (e) {
  ok = false; log(`ERROR ${mask(String((e as Error)?.stack ?? e))}`);
} finally {
  await api.stop().catch(() => {});
  if (process.env.P2108_KEEP_DB !== '1') await dropDb(DB).catch((e) => log(`drop failed ${e}`));
  log(`RESULT ${ok ? 'PASSED' : 'FAILED'}`);
  fs.writeFileSync(path.join(OUT, 'rcc-smoke-result.txt'), lines.join('\n') + '\n');
  process.exit(ok ? 0 : 1);
}
