/** P2-073: session close/close, reopen/reopen and close/close-after-reopen races on throwaway pg, 12 rounds each. */
import { randomUUID } from 'node:crypto';
import { openProbeDb, probeDrop } from './probe-db.mts';
const R = process.env.PROBE_ROOT!;
const ROUNDS = Number(process.env.PROBE_ROUNDS ?? 12);
const { seedSyntheticFixture } = await import(`${R}/src/db/seed.ts`);
const { IDS } = await import(`${R}/src/db/ids.ts`);
const { buildApp } = await import(`${R}/src/app.ts`);
const { authHeaders } = await import(`${R}/test/helpers/authHeaders.ts`);
const db: any = await openProbeDb(R, 'pg', seedSyntheticFixture);
const app = await buildApp(db); await app.ready();
const post = (url: string, body: object) => app.inject({ method: 'POST', url, headers: authHeaders(IDS.userOakAdmin, IDS.schoolOak, randomUUID()), payload: body });
const RECON = '0f0f0f0f-0000-4000-8000-000000007302';
const closeBody = (v: number) => ({ expectedVersion: v, reconciliationReportId: RECON, unresolvedCaseAcknowledgements: [] });
const reopenBody = (v: number) => ({ expectedVersion: v, reason: 'Synthetic P2-073 race.' });
let day = 0;
async function active() {
  day += 1; const d = new Date(Date.UTC(2029, 0, day)).toISOString().slice(0, 10);
  const c = await post('/v1/sessions', { schoolId: IDS.schoolOak, schoolDate: d, mode: 'STANDARD', policyRevision: 1 });
  const sid = c.json().sessionId; await post(`/v1/sessions/${sid}/start`, { expectedVersion: 1 }); return sid as string;
}
const code = (r: any) => `${r.statusCode}/${r.json().code ?? 'ok'}`;
const tally = (a: string[]) => [...new Set(a)].map((o) => `${o} x${a.filter((z) => z === o).length}`).join('; ');
async function verdict(sid: string, rs: any[]) {
  const wins = rs.filter((r) => r.statusCode === 200).length;
  const reports = Number((await db.get('SELECT COUNT(*) AS c FROM session_closure_report WHERE session_id = ?', [sid])).c);
  const dup = Number((await db.get(`SELECT COUNT(*) AS c FROM (SELECT state_version FROM audit_event WHERE session_id = ? AND entity_type = 'dismissal_session' GROUP BY state_version HAVING COUNT(*) > 1) d`, [sid])).c);
  const fivexx = rs.filter((r) => r.statusCode >= 500).length;
  return { wins, reports, dup, fivexx };
}
const pairs: Record<string, () => Promise<{ outs: string; bad: boolean; detail: string }>> = {
  'close|close (active v2)': async () => {
    const sid = await active();
    const rs = await Promise.all([post(`/v1/sessions/${sid}/close`, closeBody(2)), post(`/v1/sessions/${sid}/close`, closeBody(2))]);
    const v = await verdict(sid, rs);
    return { outs: rs.map(code).join('|'), bad: v.wins !== 1 || v.reports !== 1 || v.dup > 0 || v.fivexx > 0, detail: JSON.stringify(v) };
  },
  'reopen|reopen (closed v3)': async () => {
    const sid = await active(); await post(`/v1/sessions/${sid}/close`, closeBody(2));
    const rs = await Promise.all([post(`/v1/sessions/${sid}/reopen`, reopenBody(3)), post(`/v1/sessions/${sid}/reopen`, reopenBody(3))]);
    const v = await verdict(sid, rs);
    return { outs: rs.map(code).join('|'), bad: v.wins !== 1 || v.reports !== 1 || v.dup > 0 || v.fivexx > 0, detail: JSON.stringify(v) };
  },
  'close|close after reopen (reopened v4)': async () => {
    const sid = await active(); await post(`/v1/sessions/${sid}/close`, closeBody(2)); await post(`/v1/sessions/${sid}/reopen`, reopenBody(3));
    const rs = await Promise.all([post(`/v1/sessions/${sid}/close`, closeBody(4)), post(`/v1/sessions/${sid}/close`, closeBody(4))]);
    const v = await verdict(sid, rs);
    return { outs: rs.map(code).join('|'), bad: v.wins !== 1 || v.reports !== 2 || v.dup > 0 || v.fivexx > 0, detail: JSON.stringify(v) };
  },
};
for (const [name, fn] of Object.entries(pairs)) {
  const outs: string[] = []; let bad = 0; const details: string[] = [];
  for (let i = 0; i < ROUNDS; i++) { const r = await fn(); outs.push(r.outs); if (r.bad) { bad++; details.push(r.detail); } }
  console.log(`# P2-073[pg] ${name} x${ROUNDS}: ${tally(outs)}; violating rounds (≠1 winner, extra closure report, duplicate audit state_version, or 5xx)=${bad}${details.length ? ' e.g. ' + details[0] : ''}`);
}
await app.close(); await db.close?.(); await probeDrop(); // db.close added after the run: the recorded runs ended with a harmless "database is being accessed" error at drop (cluster deleted anyway)
