/**
 * TASK-P2-091 (QA-owned): minimal journey/step runner.
 * Statuses are ONLY passed | failed | skipped | not-run.
 *  - A step whose fn throws is `failed`; every later step in the same journey that is marked
 *    `dependsOnPrior` (default) becomes `not-run` naming the failed step.
 *  - `independent: true` steps still run after an earlier failure (they set up their own state or
 *    only read).
 *  - `skip: '<reason>'` steps are `skipped` with that reason (open questions, awaited UI).
 *  - `P2091_QA_FORCE_NOT_RUN=<stepId>|*` is a QA control hook: marks that step (and later
 *    dependsOnPrior steps) not-run. Not an oracle change. The run must then exit non-zero.
 */
import { setCtx, type Res } from './http.ts';

export type Status = 'passed' | 'failed' | 'skipped' | 'not-run';
export interface StepResult {
  journey: string; step: string; title: string; oracle: string; status: Status;
  reason?: string; error?: string; startedAt?: string; endedAt?: string; ms?: number; http?: Array<{ label: string; status: number; code?: string }>;
}
export interface StepDef { id: string; title: string; oracle: string; skip?: string; independent?: boolean; fn?: (s: StepCtx) => Promise<void> }
export interface StepCtx { note: (label: string, r: Res) => Res }

export class AssertionFailure extends Error {}
export function check(cond: unknown, msg: string): asserts cond { if (!cond) throw new AssertionFailure(msg); }
export function brief(r: Res): string { return `${r.status} ${typeof r.body === 'object' ? JSON.stringify(r.body).slice(0, 400) : String(r.text).slice(0, 400)}`; }
export function expectStatus(r: Res, status: number, code?: string | string[], what = ''): void {
  const codes = code === undefined ? undefined : Array.isArray(code) ? code : [code];
  if (r.status !== status || (codes && !codes.includes(r.body?.code))) {
    throw new AssertionFailure(`${what ? what + ': ' : ''}expected ${status}${codes ? ' ' + codes.join('|') : ''}, got ${brief(r)}`);
  }
}
export const ISO_DT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$/;
export const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

export async function runJourney(journey: string, steps: StepDef[], log: (s: string) => void = console.log): Promise<StepResult[]> {
  const out: StepResult[] = [];
  let firstFailure: string | undefined;
  for (const d of steps) {
    const base = { journey, step: d.id, title: d.title, oracle: d.oracle };
    if (d.skip) { out.push({ ...base, status: 'skipped', reason: d.skip }); log(`  [skipped] ${d.id} ${d.title} — ${d.skip}`); continue; }
    const forceNotRun = (process.env.P2091_QA_FORCE_NOT_RUN ?? '').trim();
    if (forceNotRun && (forceNotRun === d.id || forceNotRun === '*')) {
      out.push({ ...base, status: 'not-run', reason: `injected by P2091_QA_FORCE_NOT_RUN=${forceNotRun}` });
      log(`  [not-run] ${d.id} ${d.title} — injected by P2091_QA_FORCE_NOT_RUN=${forceNotRun}`);
      if (!d.independent) firstFailure ??= d.id;
      continue;
    }
    if (firstFailure && !d.independent) { out.push({ ...base, status: 'not-run', reason: `depends on failed step ${firstFailure}` }); log(`  [not-run] ${d.id} ${d.title}`); continue; }
    const httpNotes: StepResult['http'] = [];
    const ctx: StepCtx = { note: (label, r) => { httpNotes.push({ label, status: r.status, code: r.body?.code }); return r; } };
    setCtx(journey, d.id);
    const t0 = Date.now(); const startedAt = new Date().toISOString();
    try {
      await d.fn!(ctx);
      out.push({ ...base, status: 'passed', startedAt, endedAt: new Date().toISOString(), ms: Date.now() - t0, http: httpNotes });
      log(`  [passed] ${d.id} ${d.title}`);
    } catch (e) {
      const msg = (e as Error).stack && !(e instanceof AssertionFailure) ? String((e as Error).stack).split('\n').slice(0, 4).join(' | ') : (e as Error).message;
      out.push({ ...base, status: 'failed', error: msg, startedAt, endedAt: new Date().toISOString(), ms: Date.now() - t0, http: httpNotes });
      log(`  [FAILED] ${d.id} ${d.title} — ${msg}`);
      if (!d.independent) firstFailure ??= d.id;
    }
  }
  return out;
}

/** Mark every step of a journey not-run (setup failure / aborted run). */
export function notRunAll(journey: string, steps: StepDef[], reason: string): StepResult[] {
  return steps.map((d) => ({ journey, step: d.id, title: d.title, oracle: d.oracle, status: d.skip ? 'skipped' : 'not-run', reason: d.skip ?? reason } as StepResult));
}
