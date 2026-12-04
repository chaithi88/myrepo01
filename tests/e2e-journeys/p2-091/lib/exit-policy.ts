/**
 * TASK-P2-091 (QA-owned): derive the process exit code from result counts.
 * Declared Chandra-pending skips are allowed; any other skip, any failure, or any
 * not-run makes the run non-zero. Global setupError stays exit 2. Empty totals (total=0) also exit 2 — a typo such as --journeys official3 used to select nothing and exit 0.
 *
 * Allowlist (pinned; do not add IDs without a citation):
 *  - J1.15  Q-C refusal audit rows (open for Chandra) — journeys/j1-guardian-enhanced.ts
 *  - J4.19  OPEN-RETAIN-HELD (awaiting Chandra) — journeys/j4-session-exceptions-permissions.ts
 *  - J5.10  Q-C refusal audit rows (open for Chandra) — journeys/j5-restriction.ts
 *  - J5.11  OPEN-A (awaiting Chandra Q2/Q3) — journeys/j5-restriction.ts
 *  - J8.09  Q3 unbound QR-replace path (OPEN for Chandra) — journeys/j8-p2101-contract.ts
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const DECLARED_SKIPS = ['J1.15', 'J4.19', 'J5.10', 'J5.11', 'J8.09'] as const;
export type DeclaredSkip = (typeof DECLARED_SKIPS)[number];

export interface ResultTotals {
  passed: number;
  failed: number;
  skipped: number;
  'not-run': number;
  total: number;
}

export interface ExitInput {
  totals: ResultTotals;
  setupError?: string | null;
  skipped?: Array<{ step: string; reason?: string }>;
}

export interface ExitDecision {
  exit: number;
  unexpectedSkips: Array<{ step: string; reason?: string }>;
  summary: string;
}

export function deriveExit(input: ExitInput): ExitDecision {
  const totals: ResultTotals = input.totals ?? { passed: 0, failed: 0, skipped: 0, 'not-run': 0, total: 0 };
  const allow = new Set<string>(DECLARED_SKIPS);
  const unexpectedSkips = (input.skipped ?? []).filter((s) => !allow.has(s.step));
  let exit = 0;
  if (input.setupError) exit = 2;
  else if ((totals.total ?? 0) === 0) exit = 2; // empty selection / no steps: refuse silent exit 0
  else if ((totals.failed ?? 0) > 0 || (totals['not-run'] ?? 0) > 0 || unexpectedSkips.length > 0) exit = 1;
  const unexpected = unexpectedSkips.map((s) => s.step).join(',') || 'none';
  const summary =
    `SUMMARY passed=${totals.passed} failed=${totals.failed} skipped=${totals.skipped} ` +
    `not-run=${totals['not-run']} total=${totals.total} unexpected_skips=${unexpected} derived_exit=${exit}`;
  return { exit, unexpectedSkips, summary };
}

function isCli(): boolean {
  const self = fileURLToPath(import.meta.url);
  const invoked = process.argv[1] ? path.resolve(process.argv[1]) : '';
  return Boolean(invoked) && (invoked === self || invoked.endsWith('/lib/exit-policy.ts') || invoked.endsWith('/lib/exit-policy.js'));
}

if (isCli()) {
  const file = process.argv[2];
  if (!file || !fs.existsSync(file)) {
    console.error('SUMMARY missing results.json; refusing exit 0');
    process.exit(1);
  }
  const doc = JSON.parse(fs.readFileSync(file, 'utf8')) as ExitInput & { totals?: ResultTotals };
  const decision = deriveExit({ totals: doc.totals, setupError: doc.setupError, skipped: doc.skipped });
  console.log(decision.summary);
  if (decision.unexpectedSkips.length) {
    console.error(
      `P2-091 UNEXPECTED SKIP (not in declared Chandra allowlist ${DECLARED_SKIPS.join(', ')}): ` +
        decision.unexpectedSkips.map((s) => `${s.step}${s.reason ? ' — ' + s.reason : ''}`).join('; '),
    );
  }
  process.exit(decision.exit);
}
