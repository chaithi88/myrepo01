/**
 * P2-131q / Architect a9 — explicit, separately labelled sql.js pass for the three NF-30 sql.js cells.
 *   CLOUD_DB_DRIVER=sqljs node --import tsx tests/acceptance/p2-131q/sqljs-nf30.ts
 *
 * Selection is explicit only: CLOUD_DB_DRIVER must be exactly `sqljs` (unset is refused, because the
 * shared helper treats unset as sql.js by default). pg / pglite / anything else is refused. There is no
 * fallback in either direction: this pass never opens pg, and the pg runner (run.ts) never calls this file.
 * Oracle: handoff §15.5 item 4 :527 (P2-131a9 correction) and §16.1 :548, :552; §16.4 QA delta :573.
 */
import { randomUUID } from 'node:crypto';
import { openHarness, closeHarness, inject, IDS, type Harness } from '../helpers.ts';
import { startOakStandardSession, getDismissalRow, OAK } from './fixtures.ts';

type R = { statusCode: number; body: string; json: () => any };
type Outcome = 'passed' | 'failed';
interface CellResult { id: string; outcome: Outcome; detail: string }

const TEACH = IDS.userOakTeacher;
const ADM = IDS.userOakAdmin;
const J = IDS.studentJordan;
const mix = (s: string) => s.split('').map((c, i) => (i % 2 ? c.toUpperCase() : c)).join('');

function cm(r: { statusCode: number; body: string }): string {
  try { const j = JSON.parse(r.body) as { code?: string }; return `${r.statusCode}/${j.code ?? 'ok'}`; } catch { return `${r.statusCode}/non-json`; }
}
async function post(h: Harness, url: string, actor: string, body?: unknown, idem?: string): Promise<R> {
  return inject(h.app, 'POST', url, { actorId: actor, schoolId: OAK.school, idem: idem ?? randomUUID(), body }) as unknown as R;
}
function must(r: R, ok: number[], what: string) {
  if (!ok.includes(r.statusCode)) throw new Error(`${what} failed: ${cm(r)} ${r.body.slice(0, 200)}`);
}
async function count(h: Harness, sql: string, params: unknown[] = []): Promise<number> {
  const row = await h.db.get<{ n: string | number }>(sql, params as never);
  return Number(row?.n ?? 0);
}
async function dRow(h: Harness, sessionId: string, student: string) {
  const row = await getDismissalRow(h, student, sessionId);
  if (!row) throw new Error('dismissal missing');
  return { id: String(row.id), state: String(row.state), version: Number(row.version) };
}

type Route = 'mark-absent' | 'dismiss-other-method' | 'revert';

async function runCell(h: Harness, route: Route): Promise<CellResult> {
  const id = `Q131q-15.5.4-nf30-${route}-sqljs`;
  const notes: string[] = ['driver=sqljs (explicit pass)'];
  try {
    const { sessionId, schoolDate } = await startOakStandardSession(h, `a9-sqljs-${randomUUID().slice(0, 8)}`);
    const student = route === 'dismiss-other-method' ? OAK.alice : J;
    if (route === 'dismiss-other-method') {
      const pc = await post(h, `/v1/pickup-plans/${student}/change-requests`, IDS.userOakGuardianAverySynth, { schoolDate, toMethod: 'bus' });
      must(pc, [200, 201], 'plan change request');
      const cr = pc.json().changeRequest ?? pc.json();
      if (cr.disposition === 'pending_school_review') must(await post(h, `/v1/pickup-plan-change-requests/${cr.changeRequestId}/decide`, ADM, { decision: 'approve', expectedVersion: cr.version ?? 1 }), [200], 'plan approve');
      notes.push('plan=bus (product change request)');
    }
    let d = await dRow(h, sessionId, student);
    if (route === 'revert') {
      const abs = await post(h, `/v1/dismissals/${d.id}/mark-absent`, TEACH, { expectedVersion: d.version });
      must(abs, [200], 'fixture mark-absent'); notes.push(`fixture mark-absent=${cm(abs)}`);
      const v = abs.json()?.version;
      if (typeof v !== 'number') throw new Error('fixture mark-absent response has no version');
      d = { ...d, version: v };
    }
    const actor = route === 'revert' ? ADM : TEACH;

    // Reference status: a lower-case write on a separate fresh row ("same status as the lower-case id").
    const ctl = await lowerControl(route);
    notes.push(`lower-case control=${ctl}`);

    const problems: string[] = [];
    for (const casing of ['upper', 'mixed'] as const) {
      // fresh row per casing
      const s2 = casing === 'upper' ? { sessionId, d } : await freshRow(route);
      const sid = s2.sessionId; const row = s2.d;
      const cased = casing === 'upper' ? row.id.toUpperCase() : mix(row.id);
      const key = `a9-sqljs-${randomUUID()}`;
      const b = route === 'revert' ? { expectedVersion: row.version, reasonCode: 'recorded_in_error' }
        : route === 'dismiss-other-method' ? { expectedVersion: row.version, method: 'bus' } : { expectedVersion: row.version };
      const first = await post(h, `/v1/dismissals/${cased}/${route}`, actor, b, key);
      const recs = async () => h.db.all<{ target: string }>(`SELECT target FROM idempotency_record WHERE key = ?`, [key]);
      const auditN = async () => count(h, `SELECT COUNT(*) AS n FROM audit_event WHERE entity_id = ?`, [row.id]);
      const r1 = await recs();
      const targets = r1.map((x) => String(x.target));
      const lower = await post(h, `/v1/dismissals/${row.id}/${route}`, actor, b, key);
      const r2 = await recs();
      const a = await auditN();
      notes.push(`${casing}-case=${cm(first)} idem_targets=[${targets.join('|')}] lower-case replay=${cm(lower)} idem_records=${r2.length} audit_rows=${a}`);
      if (cm(first) !== ctl) problems.push(`${casing}-case ${cm(first)} differs from lower-case control ${ctl}`);
      if (targets.length !== 1 || targets[0] !== row.id) problems.push(`${casing}-case idempotency_record.target not canonical lower-case`);
      if (lower.statusCode !== first.statusCode || (lower.statusCode === 200 && JSON.stringify(lower.json()?.state) !== JSON.stringify(first.json()?.state))) problems.push(`${casing}-case lower-case repeat did not replay`);
      if (r2.length !== 1) problems.push(`${casing}-case idempotency records=${r2.length}, expected 1`);
      const expectedAudit = route === 'revert' ? 2 : 1;
      if (a !== expectedAudit) problems.push(`${casing}-case audit rows=${a}, expected ${expectedAudit}`);
    }
    if (problems.length) return { id, outcome: 'failed', detail: `${problems.join('; ')}. ${notes.join('; ')}` };
    return { id, outcome: 'passed', detail: notes.join('; ') };
  } catch (e) {
    return { id, outcome: 'failed', detail: `${(e as Error).message} (${notes.join('; ')})` };
  }
}

async function freshRow(route: Route): Promise<{ sessionId: string; d: { id: string; state: string; version: number } }> {
  const h = H!;
  const { sessionId, schoolDate } = await startOakStandardSession(h, `a9-sqljs-${randomUUID().slice(0, 8)}`);
  const student = route === 'dismiss-other-method' ? OAK.alice : J;
  if (route === 'dismiss-other-method') {
    const pc = await post(h, `/v1/pickup-plans/${student}/change-requests`, IDS.userOakGuardianAverySynth, { schoolDate, toMethod: 'bus' });
    must(pc, [200, 201], 'plan change request');
    const cr = pc.json().changeRequest ?? pc.json();
    if (cr.disposition === 'pending_school_review') must(await post(h, `/v1/pickup-plan-change-requests/${cr.changeRequestId}/decide`, ADM, { decision: 'approve', expectedVersion: cr.version ?? 1 }), [200], 'plan approve');
  }
  let d = await dRow(h, sessionId, student);
  if (route === 'revert') {
    const abs = await post(h, `/v1/dismissals/${d.id}/mark-absent`, TEACH, { expectedVersion: d.version });
    must(abs, [200], 'fixture mark-absent');
    d = { ...d, version: Number(abs.json().version) };
  }
  return { sessionId, d };
}

/** Lower-case write on a separate fresh row: the reference status for "same status as the lower-case id". */
async function lowerControl(route: Route): Promise<string> {
  const { d } = await freshRow(route);
  const actor = route === 'revert' ? ADM : TEACH;
  const b = route === 'revert' ? { expectedVersion: d.version, reasonCode: 'recorded_in_error' }
    : route === 'dismiss-other-method' ? { expectedVersion: d.version, method: 'bus' } : { expectedVersion: d.version };
  return cm(await post(H!, `/v1/dismissals/${d.id}/${route}`, actor, b));
}

let H: Harness | undefined;

async function main() {
  const raw = (process.env.CLOUD_DB_DRIVER ?? '').trim().toLowerCase();
  if (raw !== 'sqljs') {
    console.error(`P2-131q sql.js pass: CLOUD_DB_DRIVER=sqljs must be set explicitly (got ${JSON.stringify(process.env.CLOUD_DB_DRIVER ?? '')}). Refused; no default, no fallback.`);
    process.exit(2);
  }
  const ct = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Chicago', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23', timeZoneName: 'short' }).format(new Date());
  console.log(`P2-131q sql.js NF-30 pass (explicit, separately labelled; not the pg pass) | start ${ct}`);
  H = await openHarness();
  if (H.driver !== 'sqljs' || H.db.driver !== 'sqljs') {
    console.error(`P2-131q sql.js pass: opened driver=${H.driver}/${H.db.driver}; sql.js required. Refused.`);
    await closeHarness(H);
    process.exit(2);
  }
  console.log(`[sql.js pass driver check] harness.driver=${H.driver} db.driver=${H.db.driver}`);
  const results: CellResult[] = [];
  try {
    for (const r of ['mark-absent', 'dismiss-other-method', 'revert'] as Route[]) results.push(await runCell(H, r));
  } finally {
    await closeHarness(H);
  }
  for (const r of results) console.log(`  [${r.outcome}] ${r.id} — ${r.detail}`);
  const passed = results.filter((r) => r.outcome === 'passed').length;
  const failed = results.filter((r) => r.outcome === 'failed').length;
  console.log(`SQLJS-PASS SUMMARY passed=${passed} failed=${failed} skipped=0 not-run=0 total=${results.length}`);
  process.exit(failed ? 1 : 0);
}
main();
