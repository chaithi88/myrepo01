/**
 * P2-131q Phase-1 scaffold runner.
 *   CLOUD_DB_DRIVER=pg RG_QA_PG_ADMIN_URL=postgresql://…@127.0.0.1:<port>/postgres \
 *     node --import tsx tests/acceptance/p2-131q/run.ts
 *
 * Reports passed / failed / skipped / not-run separately.
 * Awaiting-merge cases are not-run (never a silent pass).
 * BLOCKED-ON-CONTRACT cases are skipped with the verbatim question (declared).
 * Official3 / canonical 121 / closed-port are baseline suites, not executed here.
 * Exit: 0 when failed=0, no unexpected skip/not-run, and every run case passed.
 * Declared awaiting not-run and declared blocked skips are allowed in Phase 1.
 */
import { CASES, type CaseDef } from './cases.ts';
import { openP2131qHarness, closeHarness, assertNonPgDriverRefused, assertPgDriverRequired, type Harness } from './harness.ts';
import { startOakStandardSession } from './fixtures.ts';
import { runNf33Case, NF33_RUN_IDS } from './nf33.ts';
import { runPhase2Case, PHASE2_IDS } from './phase2.ts';
import { runA8Case, A8_IDS } from './a8.ts';
import { snapshotTables } from './no-write.ts';

export type Outcome = 'passed' | 'failed' | 'skipped' | 'not-run';

export interface CaseResult {
  id: string;
  outcome: Outcome;
  reason?: string;
  detail?: string;
}

const EXTERNAL = new Set(['Q131q-H-03', 'Q131q-C-REG-OFFICIAL3', 'Q131q-C-REG-CANON121', 'Q131q-C-REG-RF5O2']);

function isDeclaredAwaiting(reason: string | undefined): boolean {
  if (!reason) return false;
  return (
    reason.startsWith('awaiting P2-131') ||
    reason.startsWith('awaiting 0020') ||
    reason.startsWith('awaiting RCC') ||
    reason.startsWith('awaiting Parent') ||
    reason.startsWith('not reachable via product routes') ||
    reason.startsWith('not executed in this sweep')
  );
}

async function runCase(h: Harness | undefined, c: CaseDef): Promise<CaseResult> {
  if (c.status === 'blocked') {
    return {
      id: c.id,
      outcome: 'skipped',
      reason: `BLOCKED-ON-CONTRACT ${c.blockedId}: ${c.blockedQuestion}`,
    };
  }
  if (c.status === 'awaiting') {
    return { id: c.id, outcome: 'not-run', reason: c.awaiting ?? 'awaiting P2-131b/c merge' };
  }
  if (EXTERNAL.has(c.id)) {
    return {
      id: c.id,
      outcome: 'not-run',
      reason: 'executed as a separate baseline suite (see evidence/test-runs/2026-12-03-P2-131q-baseline/); not nested in this process',
    };
  }

  try {
    if (c.id === 'Q131q-H-01') {
      assertNonPgDriverRefused('');
      assertNonPgDriverRefused('sqljs');
      assertNonPgDriverRefused('pglite');
      // restore still pg for later cases
      assertPgDriverRequired();
      return { id: c.id, outcome: 'passed' };
    }
    if (c.id === 'Q131q-H-02') {
      if (!h || h.driver !== 'pg') throw new Error('pg harness not open');
      const v = await h.db.get<{ version: string; port: number | null }>(
        `SELECT version() AS version, inet_server_port() AS port`,
      );
      if (!v || !/PostgreSQL/.test(String(v.version))) throw new Error(`not PostgreSQL: ${v?.version}`);
      if (Number(v.port) === 5432) throw new Error('connected to demo port 5432');
      return { id: c.id, outcome: 'passed', detail: String(v.version).split(',')[0] };
    }
    if (c.id === 'Q131q-REG-01') {
      if (!h) throw new Error('harness not open');
      const { schoolDate, sessionId } = await startOakStandardSession(h, 'q131q-reg-01');
      if (!sessionId || !schoolDate) throw new Error('missing sessionId/schoolDate');
      // snapshot works (no-write helper wired)
      const snap = await snapshotTables(h);
      if (snap.counts.student_dismissal === undefined) throw new Error('snapshot failed');
      return { id: c.id, outcome: 'passed', detail: `session=${sessionId} date=${schoolDate}` };
    }
    if (NF33_RUN_IDS.has(c.id)) {
      return runNf33Case(h!, c.id);
    }
    if (A8_IDS.has(c.id)) {
      return runA8Case(h!, c.id);
    }
    if (PHASE2_IDS.has(c.id)) {
      return runPhase2Case(h!, c.id);
    }
    throw new Error(`no runnable implementation for ${c.id}`);
  } catch (e) {
    return { id: c.id, outcome: 'failed', detail: (e as Error).message };
  }
}

function deriveExit(results: CaseResult[]): { exit: number; summary: string; totals: Record<Outcome, number> & { total: number } } {
  const totals = { passed: 0, failed: 0, skipped: 0, 'not-run': 0, total: results.length };
  const unexpected: string[] = [];
  for (const r of results) {
    totals[r.outcome] += 1;
    if (r.outcome === 'skipped' && !String(r.reason ?? '').startsWith('BLOCKED-ON-CONTRACT')) {
      unexpected.push(`${r.id} unexpected skip`);
    }
    if (r.outcome === 'not-run') {
      const ok = isDeclaredAwaiting(r.reason) || String(r.reason ?? '').includes('separate baseline suite');
      if (!ok) unexpected.push(`${r.id} unexpected not-run: ${r.reason}`);
    }
  }
  let exit = 0;
  if (totals.total === 0) exit = 2;
  else if (totals.failed > 0 || unexpected.length) exit = 1;
  const summary =
    `SUMMARY passed=${totals.passed} failed=${totals.failed} skipped=${totals.skipped} ` +
    `not-run=${totals['not-run']} total=${totals.total} unexpected=${unexpected.length ? unexpected.join('; ') : 'none'} derived_exit=${exit}`;
  return { exit, summary, totals };
}

async function main(): Promise<void> {
  const started = new Date();
  const ct = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Chicago', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23', timeZoneName: 'short',
  }).format(started);
  console.log(`P2-131q scaffold run | start ${ct} | cases=${CASES.length}`);

  let h: Harness | undefined;
  const results: CaseResult[] = [];
  try {
    // H-01 does not need a live DB; do it first so a driver typo fails fast.
    const h01 = CASES.find((c) => c.id === 'Q131q-H-01')!;
    results.push(await runCase(undefined, h01));

    try {
      h = await openP2131qHarness();
    } catch (e) {
      console.error(`P2-131q SETUP FAILED: ${(e as Error).message}`);
      for (const c of CASES.filter((x) => x.id !== 'Q131q-H-01')) {
        if (c.status === 'blocked') {
          results.push(await runCase(undefined, c));
        } else if (c.status === 'awaiting' || EXTERNAL.has(c.id)) {
          results.push(await runCase(undefined, c));
        } else {
          results.push({ id: c.id, outcome: 'not-run', reason: `setup failed: ${(e as Error).message}` });
        }
      }
      const decision = deriveExit(results);
      console.log(decision.summary);
      process.exit(decision.exit);
    }

    for (const c of CASES.filter((x) => x.id !== 'Q131q-H-01')) {
      results.push(await runCase(h, c));
    }
  } finally {
    if (h) await closeHarness(h);
  }

  for (const r of results) {
    const extra = r.reason ? ` — ${r.reason}` : r.detail ? ` — ${r.detail}` : '';
    console.log(`  [${r.outcome}] ${r.id}${extra}`);
  }
  const decision = deriveExit(results);
  console.log(decision.summary);
  const out = process.env.P2131Q_RESULTS;
  if (out) {
    const fs = await import('node:fs');
    fs.writeFileSync(out, JSON.stringify({ started: ct, totals: decision.totals, results, summary: decision.summary }, null, 2));
  }
  process.exit(decision.exit);
}

main();
