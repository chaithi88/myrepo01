/** P2-125s3 (Security, 2026-11-20 CT): NF-19 adjacent — malformed / missing uuid BODY fields on the release-path POSTs (path ids valid).
 * Pass: no 5xx, no DB write. Logs the failing SQL + pg error code for every 5xx (DB client wrapped). Local synthetic only. No product code. */
import { describe, it, before, after } from 'node:test';
import { randomUUID } from 'node:crypto';
import { DRIVER, FIXED, J, RCC, VER, SESS, REC, setTag, note, openCtx, closeCtx, cm, post, check, fixture, snap, diff, ctx } from '../r2-lib.mts';
setTag('NF19B');
const BAD: Array<[string, any]> = [['missing', undefined], ['not-a-uuid', 'not-a-uuid'], ['number', 12345], ['null', null], ['sqlish', "x'--"], ['UPPERnonexist', randomUUID().toUpperCase()]];
describe(`NF-19 body-field uuid sweep (${DRIVER}, ${FIXED ? 'fixed' : 'baseline'})`, { concurrency: 1 }, () => {
  let fx: any; const errs: string[] = [];
  before(async () => {
    await openCtx(); fx = await fixture('delegate');
    for (const m of ['get', 'all', 'run']) { const o = ctx.db[m].bind(ctx.db); ctx.db[m] = async (sql: string, args: any[]) => { try { return await o(sql, args); } catch (e: any) { errs.push(`${e.code ?? ''} ${String(e.message).slice(0, 70)} | ${String(sql).replace(/\s+/g, ' ').slice(0, 80)}`); throw e; } }; }
  });
  after(async () => { await closeCtx('s3-nf19-body'); });
  it('release-path POST body uuid fields: missing/malformed -> 4xx, no write, no 5xx', async () => {
    const routes: Array<[string, string, string, any, string[]]> = [
      ['reserveD', `/v1/delegations/${fx.del}/reserve-release`, RCC, { studentId: J, sessionId: SESS, visitId: fx.visit, authorizationRevision: 1, edgeEpoch: 1 }, ['studentId', 'sessionId', 'visitId']],
      ['reserveN', `/v1/visits/${fx.visit}/students/${J}/reserve-release`, RCC, { sessionId: SESS, edgeEpoch: 1 }, ['sessionId']],
      ['commitD', `/v1/delegations/${fx.del}/commit-consumption`, RCC, { reservationId: randomUUID() }, ['reservationId']],
      ['verify', `/v1/visits/${fx.visit}/driver-verifications`, VER, { driverPersonId: fx.del, approvedMethod: 'staff_visual_id_check', authorizationRevision: 1 }, ['driverPersonId']],
      ['arrival', `/v1/visits/${fx.visit}/guardian-arrival`, VER, { studentId: J, guardianUserId: fx.g }, ['studentId', 'guardianUserId']],
      ['takeover', `/v1/visits/${fx.visit}/guardian-takeover`, VER, { studentId: J, guardianUserId: fx.g }, ['studentId', 'guardianUserId']],
      ['handoff', `/v1/dismissals/${fx.dis}/handoff`, RCC, { expectedVersion: 1, visitId: fx.visit, verificationId: randomUUID() }, ['visitId', 'verificationId', 'delegationId']],
      ['confirm', `/v1/dismissals/${fx.dis}/confirm-physical-handoff`, RCC, { expectedVersion: 1, releaseCommitId: randomUUID() }, ['releaseCommitId']],
      ['qr', '/v1/qr-presentations/validate', VER, { opaqueToken: 'tok-x', visitId: fx.visit }, ['visitId']],
      ['hold', `/v1/dismissals/${fx.dis}/hold`, RCC, { expectedVersion: 1, reason: 'x', responsibleStaffId: VER }, ['responsibleStaffId']],
      ['rtc', `/v1/dismissals/${fx.dis}/return-to-class`, RCC, { expectedVersion: 1, reason: 'x', responsibleStaffId: VER }, ['responsibleStaffId']],
    ];
    const fives: string[] = [], writes: string[] = [], seen: string[] = [];
    for (const [name, url, actor, good, fields] of routes) for (const f of fields) for (const [lab, v] of BAD) {
      const body: any = { ...good }; if (v === undefined) delete body[f]; else body[f] = v;
      const b = await snap(); errs.length = 0; const r = await post(url, actor, body); const ch = diff(b, await snap());
      seen.push(`${name}.${f}=${lab} -> ${cm(r)}`);
      if (r.statusCode >= 500) fives.push(`${name}.${f}=${lab} -> ${cm(r)} dbErr=${errs.join(' || ')}`);
      if (ch.length && r.statusCode >= 400) writes.push(`${name}.${f}=${lab} ${cm(r)} wrote ${ch.join(',')}`);
    }
    REC.seen = seen; REC.fives = fives; REC.writes = writes;
    note(`requests=${seen.length} 5xx=${fives.length} refusedWithWrite=${writes.length}`); for (const x of fives) note(`5XX ${x}`);
    check('NF19B', `body uuid fields: 0 5xx (got ${fives.length})`, fives.length === 0, fives.slice(0, 10).join(' ; '));
    check('NF19B', `body uuid fields: refused requests write nothing (got ${writes.length})`, writes.length === 0, writes.slice(0, 6).join(' ; '));
  });
});
