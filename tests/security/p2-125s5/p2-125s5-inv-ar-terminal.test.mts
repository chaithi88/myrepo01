/** P2-125s5 (RG Security, Fri 2026-11-20 CT): independent INV-AR-TERMINAL (ADR-013 / P2-120f C2-C3) guard.
 * 1) STATIC (broad): every SQL "UPDATE <anything> SET ..." whose SET-clause writes authorization_revision, in ANY src file
 *    (.ts/.js/.mjs/.cjs/.sql) under services/cloud-api/src and in database/ (migrations, triggers), must set state='revoked' in the
 *    same SET clause; exactly one such writer (revoke). Tolerates quoting, schema prefix, alias, lower case, multi-line.
 *    Also: no CREATE TRIGGER / ON CONFLICT DO UPDATE touching authorization_revision.
 * 2) BEHAVIOUR: on a LIVE grant, drive every delegation-touching route (detail, list, claim resolve, approve-access, mint, renew,
 *    QR validate, reserve, verification omitted/sent, commit) and assert authorization_revision never changes while the grant is usable;
 *    revoke bumps exactly +1 together with state=revoked; lazy expiry/consume never bump.
 * PROBE_ROOT selects the tree under test (fixed / control / mutant). Local synthetic only. */
import { describe, it, before, after } from 'node:test';
import { randomUUID } from 'node:crypto';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { DRIVER, ROOT, IDS, J, RCC, VER, note, openCtx, closeCtx, db, cm, ctx, post, get, check, setMode, fixture } from '../p2-125s2/r2-lib.mts';
const SESS = IDS.sessionOakEnhanced;
const REPO = path.resolve(ROOT, '../..');
function walk(d: string, out: string[] = []) { for (const n of readdirSync(d)) { const p = path.join(d, n); const s = statSync(p);
  if (s.isDirectory()) { if (!/node_modules|dist|\.git/.test(n)) walk(p, out); } else if (/\.(ts|js|mjs|cjs|sql)$/.test(n) && !/\.test\./.test(n)) out.push(p); } return out; }
const rev = async (id: string) => db().get(`SELECT state, authorization_revision AS rev FROM delegation WHERE id=?`, [id]);
const claimCall = (tok: string, method: 'GET' | 'POST', suffix: string) =>
  ctx.app.inject({ method, url: `/v1/claims/${tok}${suffix}`, ...(method === 'POST' ? { payload: {} } : {}), headers: { 'idempotency-key': randomUUID() } });

describe(`P2-125s5 INV-AR-TERMINAL [${DRIVER}] root=${ROOT}`, () => {
  before(async () => { await openCtx(); await setMode('ENHANCED_SECURITY'); });
  after(async () => { await closeCtx('s5-inv-ar'); });

  it('STATIC broad scan: every SET-clause write of authorization_revision also sets state=revoked; exactly one writer; no trigger/upsert writer', () => {
    const files = [...walk(path.join(ROOT, 'src')), ...walk(path.join(REPO, 'database'))];
    const writers: string[] = []; const bad: string[] = []; const other: string[] = [];
    const upd = /\bUPDATE\b([\s\S]{0,120}?)\bSET\b([\s\S]*?)(?=\bWHERE\b|\bRETURNING\b|`|;|\)\s*;|$)/gi;
    for (const f of files) {
      const t = readFileSync(f, 'utf8'); let m: RegExpExecArray | null; const re = new RegExp(upd);
      while ((m = re.exec(t))) {
        const setClause = m[2];
        if (/authorization_revision/i.test(setClause)) {
          const where = `${path.relative(REPO, f)}: UPDATE${m[1]}SET${setClause.replace(/\s+/g, ' ').slice(0, 200)}`;
          writers.push(where);
          if (!/\bstate\s*=\s*'revoked'/i.test(setClause)) bad.push(where);
        }
      }
      if (/CREATE\s+(OR\s+REPLACE\s+)?TRIGGER[\s\S]{0,600}authorization_revision|ON\s+CONFLICT[\s\S]{0,200}DO\s+UPDATE[\s\S]{0,300}authorization_revision/i.test(t)) other.push(path.relative(REPO, f));
    }
    note(`STATIC writers(${writers.length}): ${writers.join(' | ')}`);
    check('S', `every revision write sets state='revoked' in the same SET (bad=${bad.length})`, bad.length === 0, bad.join(' | '));
    check('S', `exactly one revision writer (revoke) (found ${writers.length})`, writers.length === 1, writers.join(' | '));
    check('S', `no trigger / upsert writes authorization_revision (${other.length})`, other.length === 0, other.join(','));
  });

  it('BEHAVIOUR: every delegation-touching route on a LIVE grant leaves authorization_revision unchanged; revoke +1 with revoked; consume/expiry never bump', async () => {
    const f = await fixture('delegate'); const steps: string[] = []; let drift = 0;
    const probe = async (label: string, fn: () => Promise<any>) => { const r = await fn(); const g = await rev(f.del!); steps.push(`${label}=${cm(r)}:${g.state}/${g.rev}`); if (Number(g.rev) !== 1) drift++; return r; };
    await probe('detail', () => get(`/v1/delegations/${f.del}`, f.g));
    await probe('list', () => get(`/v1/delegations`, f.g));
    await probe('claimResolve', () => claimCall(f.claimTok!, 'GET', ''));
    await probe('approveAccess', () => claimCall(f.claimTok!, 'POST', '/approve-access'));
    for (let i = 0; i < 3; i++) await probe(`mint${i}`, () => claimCall(f.claimTok!, 'POST', '/presentations'));
    for (let i = 0; i < 3; i++) await probe(`renew${i}`, () => claimCall(f.claimTok!, 'POST', '/presentations/renew'));
    await probe('validate', () => post('/v1/qr-presentations/validate', VER, { opaqueToken: f.tok, visitId: f.visit }));
    const rs = await probe('reserveD', () => post(`/v1/delegations/${f.del}/reserve-release`, RCC, { studentId: J, sessionId: SESS, visitId: f.visit, authorizationRevision: 1, edgeEpoch: 1 }));
    await probe('verifyOmitted', () => post(`/v1/visits/${f.visit}/driver-verifications`, VER, { driverPersonId: f.del, approvedMethod: 'staff_visual_id_check' }));
    await probe('verifySent1', () => post(`/v1/visits/${f.visit}/driver-verifications`, VER, { driverPersonId: f.del, approvedMethod: 'staff_visual_id_check', authorizationRevision: 1 }));
    const g0 = await rev(f.del!);
    check('B', `live grant: ${steps.length} route calls, revision unchanged (drift=${drift}) state=${g0.state}`, drift === 0 && String(g0.state) === 'active', steps.join(' '));
    let rid = ''; try { rid = String(rs.json().reservationId); } catch { /* */ }
    const c = await post(`/v1/delegations/${f.del}/commit-consumption`, RCC, { reservationId: rid }); const gc = await rev(f.del!);
    check('B', `commit (${cm(c)}) consumes without bump: ${gc.state}/${gc.rev}`, String(gc.state) === 'consumed' && Number(gc.rev) === 1);
    const v = await fixture('delegate'); const rv = await post(`/v1/delegations/${v.del}/revoke`, v.g, { expectedVersion: 1, reason: 's5 inv' }); const gr = await rev(v.del!);
    check('B', `revoke (${cm(rv)}) -> revoked/2 (got ${gr.state}/${gr.rev})`, String(gr.state) === 'revoked' && Number(gr.rev) === 2);
    const x = await fixture('delegate'); await db().run(`UPDATE delegation SET window_end=? WHERE id=?`, [new Date(Date.now() - 1000).toISOString(), x.del]);
    const gx0 = await get(`/v1/delegations/${x.del}`, x.g); const gx = await rev(x.del!);
    check('B', `lazy expiry (${cm(gx0)}) -> expired, revision 1 (got ${gx.state}/${gx.rev})`, String(gx.state) === 'expired' && Number(gx.rev) === 1);
  });
});
