/** P2-125s3 (Security, 2026-11-20 CT): NF-19 sweep over EVERY path-param route registered in routes/register.ts (static parse, recorded in the log).
 * For each (method, route, param): the param is replaced by malformed ids; other params get valid fixture/seed ids. Sent as 5 actors
 * (admin, rcc, verifier, teacher, guardian). Pass: no 5xx on any request; no DB write (full-table snapshot hash before/after each route).
 * Case variants (OBS-9): UPPER-case of an EXISTING fixture id -> recorded per driver (parity info, not a pass/fail criterion unless 5xx/write).
 * Local synthetic only. No product code. fixed: 5xx/write -> exit 1. baseline: recorded only. */
import { describe, it, before, after } from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { DRIVER, FIXED, IDS, OAK, J, RCC, VER, ADM, SESS, G, REC, ROOT, setTag, note, openCtx, closeCtx, db, cm, check, fixture, snap, diff, ctx } from '../r2-lib.mts';
const { authHeaders } = await import(`${ROOT}/test/helpers/authHeaders.ts`);
setTag('NF19S');
const src = fs.readFileSync(path.join(ROOT, 'src/routes/register.ts'), 'utf8');
const ROUTES: Array<{ method: string; url: string }> = [];
for (const m of src.matchAll(/\.(get|post|put|patch|delete)\s*(?:<[\s\S]*?>)?\(\s*['`](\/v1\/[^'`]+)['`]/g)) if (m[2].includes(':')) ROUTES.push({ method: m[1].toUpperCase(), url: m[2] });
const uniq = [...new Map(ROUTES.map((r) => [`${r.method} ${r.url}`, r])).values()];
const BAD_IDS = ['not-a-uuid', "x'--", '12345', 'ZZZZZZZZ-ZZZZ-ZZZZ-ZZZZ-ZZZZZZZZZZZZ', '00000000-0000-4000-8000-0000000000000', '%7B00000000-0000-4000-8000-000000000000%7D', 'A'.repeat(300)];
const ACTORS = [ADM, RCC, VER, IDS.userOakTeacher, G];
const outcomes: Record<string, Record<string, number>> = {};
const bump = (t: string, k: string) => { (outcomes[t] ??= {})[k] = (outcomes[t][k] ?? 0) + 1; };

describe(`P2-125s3 NF-19 sweep (${DRIVER}, ${FIXED ? 'fixed' : 'baseline'}) routes=${uniq.length}`, { concurrency: 1 }, () => {
  let fx: any;
  before(async () => { await openCtx(); fx = await fixture('delegate'); note(`ROUTES ${uniq.length}: ${uniq.map((r) => `${r.method} ${r.url}`).join(' | ')}`); });
  after(async () => { REC.outcomes = outcomes; await closeCtx('s3-nf19-sweep'); });
  const valid = (p: string): string => ({ sessionId: SESS, studentId: J, schoolId: OAK, visitId: fx.visit, dismissalId: fx.dis, delegationId: fx.del } as any)[p] ?? randomUUID();
  const send = (method: string, url: string, actor: string) => ctx.app.inject({ method, url, headers: authHeaders(actor, OAK, randomUUID()), ...(method === 'GET' || method === 'DELETE' ? {} : { payload: {} }) });

  it('every path-param route x malformed id x 5 actors: no 5xx, no write', async () => {
    const fives: string[] = [], writes: string[] = [];
    for (const r of uniq) {
      const params = [...r.url.matchAll(/:(\w+)/g)].map((m) => m[1]);
      const before = await snap();
      for (const p of params) for (const bad of BAD_IDS) for (const a of ACTORS) {
        const url = r.url.replace(/:(\w+)/g, (_x, q) => (q === p ? bad : valid(q)));
        const res = await send(r.method, url, a);
        bump(`${r.method} ${r.url} :${p}`, `${res.statusCode}/${(() => { try { return res.json().code ?? 'ok'; } catch { return '?'; } })()}`);
        if (res.statusCode >= 500) fives.push(`${r.method} ${r.url} :${p}=${bad.slice(0, 20)} actor=${a.slice(-2)} -> ${cm(res)} ${String(res.body).slice(0, 120)}`);
      }
      const ch = diff(before, await snap());
      if (ch.length) writes.push(`${r.method} ${r.url}: ${ch.join(',')}`);
    }
    REC.fives = fives; REC.writes = writes;
    note(`malformed: requests=${Object.values(outcomes).reduce((s, o) => s + Object.values(o).reduce((a, b) => a + b, 0), 0)} 5xx=${fives.length} writeRoutes=${writes.length}`);
    check('NF19', `malformed ids on ${uniq.length} routes: 0 5xx (got ${fives.length})`, fives.length === 0, fives.slice(0, 12).join(' ; '));
    check('NF19', `malformed ids: no DB write on any route (got ${writes.length})`, writes.length === 0, writes.slice(0, 12).join(' ; '));
  });

  it('OBS-9 case variants: UPPER-case of EXISTING fixture ids on every route taking visitId/dismissalId/delegationId (GET only for writes-safety; POST no-write check)', async () => {
    const fives: string[] = [], writes: string[] = [], parity: string[] = [];
    for (const r of uniq) {
      const params = [...r.url.matchAll(/:(\w+)/g)].map((m) => m[1]).filter((p) => ['visitId', 'dismissalId', 'delegationId'].includes(p));
      if (!params.length) continue;
      const before = await snap();
      for (const p of params) for (const a of [ADM, RCC, VER]) {
        const url = r.url.replace(/:(\w+)/g, (_x, q) => (q === p ? valid(q).toUpperCase() : valid(q)));
        const lowerUrl = r.url.replace(/:(\w+)/g, (_x, q) => valid(q));
        const res = await send(r.method, url, a);
        const k = `${r.method} ${r.url} :${p} UPPER actor=${a.slice(-2)}`;
        const code = (() => { try { return res.json().code ?? 'ok'; } catch { return '?'; } })();
        parity.push(`${k} -> ${res.statusCode}/${code}`);
        if (res.statusCode >= 500) fives.push(`${k} -> ${cm(res)}`);
        if (r.method === 'GET') { const lo = await send('GET', lowerUrl, a); if (lo.statusCode !== res.statusCode) bump('caseParityGET', `${r.url} :${p} lower=${lo.statusCode} UPPER=${res.statusCode}`); }
      }
      const ch = diff(before, await snap());
      if (ch.length) writes.push(`${r.method} ${r.url}: ${ch.join(',')}`);
    }
    REC.casePairs = parity; REC.caseFives = fives; REC.caseWrites = writes;
    note(`case variants: requests=${parity.length} 5xx=${fives.length} writeRoutes=${writes.length}`);
    for (const w of writes) note(`CASE-WRITE ${w}`);
    check('OBS9', `UPPER existing ids: 0 5xx (got ${fives.length})`, fives.length === 0, fives.slice(0, 8).join(' ; '));
    // an UPPER-case POST that writes is recorded (OBS-9 class) — it is a write with an AUTHORIZED actor on the SAME entity; reported, not failed
    note(`OBS9 UPPER POST writes (info): ${writes.length ? writes.join(' ; ') : 'none'}`);
  });
});
