/** P2-125s3 diagnostic (Security, 2026-11-20 CT): root-cause the residual NF-19 500s by wrapping the DB client and logging the failing SQL + pg error code. Local synthetic only. */
import { describe, it, before, after } from 'node:test';
import { randomUUID } from 'node:crypto';
import { DRIVER, IDS, OAK, J, RCC, ADM, VER, SESS, setTag, note, openCtx, closeCtx, db, cm, post, get, fixture, ctx } from '../r2-lib.mts';
setTag('NF19D');
describe(`NF-19 residual diagnostics (${DRIVER})`, { concurrency: 1 }, () => {
  let fx: any; const errs: string[] = [];
  before(async () => {
    await openCtx(); fx = await fixture('delegate');
    for (const m of ['get', 'all', 'run']) { const o = ctx.db[m].bind(ctx.db); ctx.db[m] = async (sql: string, args: any[]) => { try { return await o(sql, args); } catch (e: any) { errs.push(`${e.code ?? ''} ${String(e.message).slice(0, 90)} | SQL: ${String(sql).replace(/\s+/g, ' ').slice(0, 110)}`); throw e; } }; }
  });
  after(async () => { await closeCtx(); });
  const cases: Array<[string, string, string, any]> = [
    ['POST', '/v1/sessions/not-a-uuid/start', ADM, { expectedVersion: 1 }],
    ['POST', '/v1/batches/not-a-uuid/hold', RCC, {}],
    ['POST', '/v1/invitations/not-a-uuid/approve', ADM, { expectedVersion: 1 }],
    ['POST', '/v1/invitations/not-a-uuid/deny', ADM, { expectedVersion: 1 }],
    ['GET', '/v1/pickup-plans/not-a-uuid', ADM, null],
    ['GET', '/v1/pickup-plans/not-a-uuid/change-requests', ADM, null],
    ['POST', '/v1/pickup-plans/not-a-uuid/change-requests', ADM, {}],
    ['GET', '/v1/imports/not-a-uuid', ADM, null],
    ['GET', '/v1/imports/not-a-uuid/preview', ADM, null],
    ['POST', '/v1/imports/not-a-uuid/commit', ADM, {}],
    ['GET', '/v1/exceptions/not-a-uuid', ADM, null],
    ['GET', '/v1/exceptions/not-a-uuid/secondary-review', ADM, null],
  ];
  it('residual 500 root causes', async () => {
    for (const [m, u, a, b] of cases) { errs.length = 0; const r = m === 'GET' ? await get(u, a) : await post(u, a, b); note(`${m} ${u} -> ${cm(r)} body=${String(r.body).slice(0, 100)} dbErr=${errs.join(' || ') || '-'}`); }
    errs.length = 0;
    const up = await post(`/v1/delegations/${fx.del.toUpperCase()}/reserve-release`, RCC, {});
    note(`POST /v1/delegations/<UPPER existing>/reserve-release body={} -> ${cm(up)} dbErr=${errs.join(' || ') || '-'}`);
    errs.length = 0;
    const up2 = await post(`/v1/delegations/${fx.del.toUpperCase()}/reserve-release`, RCC, { studentId: J, sessionId: SESS, visitId: fx.visit, authorizationRevision: 1, edgeEpoch: 1 });
    note(`POST /v1/delegations/<UPPER existing>/reserve-release full body -> ${cm(up2)} dbErr=${errs.join(' || ') || '-'} rows=${JSON.stringify(await db().all('SELECT delegation_id, student_id FROM release_reservation WHERE visit_id=?', [fx.visit]))}`);
  });
});
