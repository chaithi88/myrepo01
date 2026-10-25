/**
 * TASK-P2-091 (QA-owned) orchestrator. Usage (normally via run-p2091.sh):
 *   RG_QA_PG_ADMIN_URL=postgres://...@127.0.0.1:55480/postgres \
 *   node --import tsx tests/e2e-journeys/p2-091/main.ts --sha <sha> --out <evidenceDir> [--journeys J1,J2,...]
 * Per journey: fresh rg_qa_p2091_* DB (schema + product synthetic seed via openCloudDb pg) -> real cloud-api
 * HTTP on 127.0.0.1:4185 (CLOUD_DB_DRIVER=pg, /health must say pg) -> steps -> stop API -> drop DB.
 * Exit codes: 0 no failed steps; 1 failed steps; 2 setup failure (PG unreachable / API not pg) — loud.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execSync } from 'node:child_process';
import { probePg, createJourneyDb, dropJourneyDb, openFixtureDb, type PgInfo } from './lib/pgdb.ts';
import { startApi, API_PORT, API_BASE } from './lib/stack.ts';
import { setBodiesFile, setCtx } from './lib/http.ts';
import { runJourney, notRunAll, type StepResult } from './lib/runner.ts';
import type { JourneyModule } from './journeys/types.ts';
import { J1 } from './journeys/j1-guardian-enhanced.ts';
import { J1B } from './journeys/j1b-teacher-ui.ts';
import { J2B } from './journeys/j2b-delegate-teacher-ui.ts';
import { J7 } from './journeys/j7-stage-validation.ts';
import { J8 } from './journeys/j8-p2101-contract.ts';
import { startTeacherWeb, TEACHER_BASE, TEACHER_PORT, type WebHandle } from './lib/teacher-web.ts';
import { J2, J2S } from './journeys/j2-delegate-enhanced.ts';
import { J3 } from './journeys/j3-cancel-pending.ts';
import { J4 } from './journeys/j4-session-exceptions-permissions.ts';
import { J4D } from './journeys/j4d-disassociated-lock.ts';
import { J5, J5R } from './journeys/j5-restriction.ts';
import { J6 } from './journeys/j6-standard.ts';

const ALL: JourneyModule[] = [J1, J1B, J2, J2B, J2S, J3, J4, J4D, J5, J5R, J6, J7, J8];
const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, '../../..');
const arg = (k: string) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : undefined; };
const ct = (d = new Date()) => new Intl.DateTimeFormat('en-US', { timeZone: 'America/Chicago', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23', timeZoneName: 'short' }).format(d);

const sha = arg('--sha') ?? execSync('git rev-parse HEAD', { cwd: REPO }).toString().trim();
const out = path.resolve(arg('--out') ?? `/tmp/p2091-run-${Date.now()}`);
const only = arg('--journeys')?.split(',').map((s) => s.trim().toUpperCase());
const journeys = only ? ALL.filter((j) => only.includes(j.id)) : ALL;
fs.mkdirSync(path.join(out, 'logs'), { recursive: true });
const bodies = path.join(out, 'http-bodies.jsonl');
fs.writeFileSync(bodies, '');
setBodiesFile(bodies);
const startedAt = new Date();
const headSha = execSync('git rev-parse HEAD', { cwd: REPO }).toString().trim();
const command = process.env.P2091_COMMAND ?? `node --import tsx tests/e2e-journeys/p2-091/main.ts ${process.argv.slice(2).join(' ')}`;
console.log(`P2-091 e2e journeys | sha=${sha} | repo HEAD=${headSha} | api=${API_BASE} | out=${out} | start ${ct(startedAt)}`);
if (!headSha.startsWith(sha) && !sha.startsWith(headSha)) { console.error(`P2-091 SETUP FAILED: code under test HEAD ${headSha} != requested ${sha}`); process.exit(2); }

const results: StepResult[] = [];
const journeyMeta: Array<Record<string, unknown>> = [];
let teacher: WebHandle | undefined; let browser: any; let browserInfo: Record<string, unknown> | null = null;
let pgInfo: PgInfo | undefined; let setupError: string | undefined; let apiHealth: unknown;

try { pgInfo = await probePg(process.env.RG_QA_PG_ADMIN_URL); console.log(`PG ok: ${pgInfo.version.split(',')[0]} on ${pgInfo.host}:${pgInfo.port}`); }
catch (e) { setupError = (e as Error).message; console.error(`\n${setupError}\n`); }

for (const j of journeys) {
  const steps = j.steps({ db: undefined as never });
  if (setupError) { results.push(...notRunAll(j.id, steps, `setup failed: ${setupError.split('\n')[0]}`)); continue; }
  const dbName = `rg_qa_p2091_${j.id.toLowerCase()}_${Date.now().toString(36)}`;
  const meta: Record<string, unknown> = { journey: j.id, title: j.title, db: dbName, apiLog: `logs/api-${j.id}.txt`, startedAt: ct() };
  console.log(`\n== ${j.id}: ${j.title} (db ${dbName})`);
  let api: Awaited<ReturnType<typeof startApi>> | undefined; let fx: Awaited<ReturnType<typeof openFixtureDb>> | undefined;
  try {
    setCtx(j.id, 'setup');
    const db = await createJourneyDb(process.env.RG_QA_PG_ADMIN_URL!, dbName, { repoRoot: REPO, migrateLog: path.join(out, 'logs', 'migrate.txt') });
    meta.migrationsApplied = db.migrate.applied; meta.migrateExit = db.migrate.exitCode; meta.migrateLog = 'logs/migrate.txt'; meta.dbUrl = db.redacted;
    process.env.EDGE_DATA_DIR = fs.mkdtempSync(`/tmp/p2091-edge-${j.id.toLowerCase()}-`); meta.edgeDataDir = process.env.EDGE_DATA_DIR;
    api = await startApi({ repoRoot: REPO, databaseUrl: db.url, logFile: path.join(out, 'logs', `api-${j.id}.txt`) });
    apiHealth = api.health; meta.health = api.health;
    fx = await openFixtureDb(db.url);
    let page: any; let bctx: any;
    if (j.browser) {
      if (!teacher) { console.log(`starting teacher-web on ${TEACHER_BASE} (NEXT_PUBLIC_API_BASE_URL=${API_BASE})`); teacher = await startTeacherWeb({ repoRoot: REPO, apiBase: API_BASE, logFile: path.join(out, 'logs', 'teacher-web.txt') }); }
      if (!browser) {
        const { chromium } = await import('playwright');
        const display = process.env.P2091_DISPLAY ?? ':12';
        try { browser = await chromium.launch({ channel: 'chrome', headless: process.env.P2091_HEADLESS === '1', env: { ...process.env, DISPLAY: display } }); }
        catch (e) { throw new Error(`P2-091 BROWSER SETUP FAILED: Playwright Chrome launch failed (DISPLAY=${display}): ${(e as Error).message.split('\n')[0]}`); }
        browserInfo = { channel: 'chrome', version: browser.version(), display, headless: process.env.P2091_HEADLESS === '1', teacherBase: TEACHER_BASE };
      }
      bctx = await browser.newContext({ viewport: { width: 1280, height: 1000 } }); page = await bctx.newPage();
      page.on('console', (m: any) => fs.appendFileSync(path.join(out, 'logs', `browser-${j.id}.txt`), `[${m.type()}] ${m.text()}\n`));
      meta.browser = browserInfo; meta.teacherLog = 'logs/teacher-web.txt';
    }
    try { results.push(...(await runJourney(j.id, j.steps({ db: fx, outDir: out, page, teacherBase: TEACHER_BASE })))); }
    finally { try { await bctx?.close(); } catch { /* ignore */ } }
  } catch (e) {
    const msg = (e as Error).message; meta.setupError = msg; console.error(`\n${msg}\n`);
    if (/^P2-091 SETUP FAILED/.test(msg)) setupError = msg;
    const done = new Set(results.filter((r) => r.journey === j.id).map((r) => r.step));
    results.push(...notRunAll(j.id, steps.filter((s) => !done.has(s.id)), `journey setup failed: ${msg.split('\n')[0]}`));
  } finally {
    try { await fx?.close(); } catch { /* ignore */ }
    try { await api?.stop(); } catch { /* ignore */ }
    try { if (pgInfo) await dropJourneyDb(process.env.RG_QA_PG_ADMIN_URL!, dbName); } catch (e) { console.error(`drop ${dbName}: ${(e as Error).message}`); }
    if (typeof meta.edgeDataDir === 'string' && meta.edgeDataDir.startsWith('/tmp/p2091-edge-')) fs.rmSync(meta.edgeDataDir, { recursive: true, force: true });
    meta.endedAt = ct(); journeyMeta.push(meta);
  }
}

try { await browser?.close(); } catch { /* ignore */ }
try { await teacher?.stop(); } catch { /* ignore */ }
const dbNames = journeyMeta.map((m) => String(m.db));
const dbIsolation = { rule: 'each journey/suite gets its own freshly created + migrated + seeded DB and its own EDGE_DATA_DIR, both removed afterwards; no reuse (live suites share seeded Jordan)', perJourney: Object.fromEntries(journeyMeta.map((m) => [m.journey, m.db])), unique: new Set(dbNames).size === dbNames.length };
if (!dbIsolation.unique) console.error('P2-091 WARNING: a DB name was reused across journeys');
const endedAt = new Date();
const count = (s: string) => results.filter((r) => r.status === s).length;
const totals = { passed: count('passed'), failed: count('failed'), skipped: count('skipped'), 'not-run': count('not-run'), total: results.length };
const classification: Record<string, string> = JSON.parse(fs.existsSync(path.join(HERE, 'classification.json')) ? fs.readFileSync(path.join(HERE, 'classification.json'), 'utf8') : '{}');
const doc = {
  task: 'TASK-P2-091', kind: 'e2e-journeys', sha, repoHead: headSha, dbDriver: 'pg', pg: pgInfo ?? null, apiBase: API_BASE, apiPort: API_PORT, apiHealth: apiHealth ?? null,
  authMode: 'signed-synthetic', teacherWeb: teacher ? { base: TEACHER_BASE, port: TEACHER_PORT, browser: browserInfo } : null, startedAtCT: ct(startedAt), endedAtCT: ct(endedAt), startedAtUtc: startedAt.toISOString(), endedAtUtc: endedAt.toISOString(),
  command, setupError: setupError ?? null, totals, dbIsolation, journeys: journeyMeta,
  evidence: { results: 'results.json', summary: 'SUMMARY.md', httpBodies: 'http-bodies.jsonl', apiLogs: 'logs/' },
  passed: results.filter((r) => r.status === 'passed').map((r) => r.step),
  failed: results.filter((r) => r.status === 'failed').map((r) => ({ step: r.step, error: r.error, classification: classification[r.step] ?? 'unclassified' })),
  skipped: results.filter((r) => r.status === 'skipped').map((r) => ({ step: r.step, reason: r.reason })),
  notRun: results.filter((r) => r.status === 'not-run').map((r) => ({ step: r.step, reason: r.reason })),
  steps: results,
};
fs.writeFileSync(path.join(out, 'results.json'), JSON.stringify(doc, null, 2));

const esc = (s: unknown) => String(s ?? '').replace(/\|/g, '\\|').replace(/\n/g, ' ').slice(0, 260);
const lines: string[] = [];
lines.push(`# TASK-P2-091 e2e journey run`, '', `- Commit under test: \`${sha}\` (worktree HEAD \`${headSha}\`)`, `- DB driver: pg (cloud-api /health persistence=${(apiHealth as any)?.persistence ?? 'n/a'})`,
  `- PostgreSQL: ${pgInfo ? `${pgInfo.version.split(',')[0]} on ${pgInfo.host}:${pgInfo.port}` : 'UNREACHABLE'}`, `- cloud-api: ${API_BASE} (AUTH_MODE=signed-synthetic, real HTTP)`, `- Teacher web: ${teacher ? `${TEACHER_BASE} (next dev, NEXT_PUBLIC_API_BASE_URL=${API_BASE}); browser ${JSON.stringify(browserInfo)}` : 'not started'}`,
  `- Started: ${ct(startedAt)}; ended: ${ct(endedAt)}`, `- Command: \`${command}\``, setupError ? `- **SETUP FAILED:** ${esc(setupError)}` : `- Setup: ok`, `- DB isolation: one fresh DB per journey (${dbIsolation.unique ? 'all unique' : 'REUSE DETECTED'}): ${dbNames.join(', ')}`, '',
  `## Totals`, '', `| passed | failed | skipped | not-run | total |`, `|---|---|---|---|---|`, `| ${totals.passed} | ${totals.failed} | ${totals.skipped} | ${totals['not-run']} | ${totals.total} |`, '');
for (const s of ['passed', 'failed', 'skipped', 'not-run'] as const) {
  const rs = results.filter((r) => r.status === s);
  lines.push(`## ${s} (${rs.length})`, '');
  if (!rs.length) { lines.push('_none_', ''); continue; }
  lines.push(s === 'failed' ? '| step | title | error | classification |' : '| step | title | note |', s === 'failed' ? '|---|---|---|---|' : '|---|---|---|');
  for (const r of rs) lines.push(s === 'failed' ? `| ${r.step} | ${esc(r.title)} | ${esc(r.error)} | ${esc(classification[r.step] ?? 'unclassified')} |` : `| ${r.step} | ${esc(r.title)} | ${esc(r.reason ?? r.oracle)} |`);
  lines.push('');
}
lines.push('## Per journey', '');
for (const m of journeyMeta) lines.push(`- ${m.journey}: db \`${m.db}\`, API log \`${m.apiLog}\`, ${m.startedAt} → ${m.endedAt}${m.setupError ? `, setup error: ${esc(m.setupError)}` : ''}`);
lines.push('', '## Evidence', '', '- `results.json` (machine-readable, all steps)', '- `http-bodies.jsonl` (every request/response; tokens redacted)', '- `logs/api-*.txt` (cloud-api stdout/stderr per journey)', '- `logs/migrate.txt` (real infra/tcp-postgres/migrate.mjs output per journey DB; strict, nothing swallowed)', '- `logs/teacher-web.txt`, `logs/browser-J1B.txt`, `screens/J1B-*.png`, `logs/browser-J2B.txt`, `screens/J2B-*.png` (Teacher UI journeys)', '');
fs.writeFileSync(path.join(out, 'SUMMARY.md'), lines.join('\n'));
console.log(`\nTotals: ${JSON.stringify(totals)}\nResults: ${path.join(out, 'results.json')}`);
process.exit(setupError ? 2 : totals.failed ? 1 : 0);
