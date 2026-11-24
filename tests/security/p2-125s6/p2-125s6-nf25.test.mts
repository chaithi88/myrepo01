/** P2-125s6 (RG Security, Mon 2026-11-23 CT) NF-25 recheck: recordDriverVerification refuses revoked / expired grants (403 AUTHORIZATION_INVALID,
 * no write: no driver_verification, no audit, no idempotency record) and still allows consumed (normal post-commit handoff, revision 1).
 * S1 revoked (API)  S2 state=expired  S3 window ended but state still active (lazy expiry)  S4 consumed -> 201 rev 1 -> handoff 200
 * S5 consumed then revoke (already committed) -> info  S6 consumed then terminal state by SQL -> 403
 * RACE-R verify vs revoke (pg 60 rounds): 0 5xx; every 201 stores + echoes revision 1; refusals write no row.
 * RACE-E verify vs expiry (state flip, pg 24 rounds): 0 5xx; every 201 stores 1; refusals write no row.
 * Local synthetic only. No product code. */
import { describe, it, before, after } from 'node:test';
import { randomUUID } from 'node:crypto';
import { DRIVER, IDS, J, RCC, VER, OAK, setTag, note, openCtx, closeCtx, db, cm, ctx, post, check, finding, snap, diff, setMode, fixture, count, sleep, no5xx, authHeaders } from '../r2-lib.mts';
setTag('NF25');
const SESS = IDS.sessionOakEnhanced;
const js = (r: any) => { try { return r.json(); } catch { return {}; } };
const raw = (url: string, actor: string, payload: string, key = randomUUID()) => ctx.app.inject({ method: 'POST', url, headers: { ...authHeaders(actor, OAK, key), 'content-type': 'application/json' }, payload });
const vbody = (p: string, rev?: string) => `{"driverPersonId":${JSON.stringify(p)},"approvedMethod":"staff_visual_id_check"${rev === undefined ? '' : `,"authorizationRevision":${rev}`}}`;
const verify = (visit: string, person: string, rev?: string, key = randomUUID()) => raw(`/v1/visits/${visit}/driver-verifications`, VER, vbody(person, rev), key);
const revoke = async (del: string, g: string) => post(`/v1/delegations/${del}/revoke`, g, { expectedVersion: Number((await db().get(`SELECT version FROM delegation WHERE id=?`, [del])).version), reason: 'p2-125s6 revoke' });
const resD = (v: string, del: string) => post(`/v1/delegations/${del}/reserve-release`, RCC, { studentId: J, sessionId: SESS, visitId: v, authorizationRevision: 1, edgeEpoch: 1 });
const commitD = (del: string, rid: string) => post(`/v1/delegations/${del}/commit-consumption`, RCC, { reservationId: rid });
const handoff = (dis: string, v: string, vid: string | null) => post(`/v1/dismissals/${dis}/handoff`, RCC, { expectedVersion: 1, visitId: v, ...(vid ? { verificationId: vid } : {}) });
async function staged(commit: boolean) { const f = await fixture('delegate'); const r = await resD(f.visit, f.del!); if (r.statusCode >= 300) throw new Error(`reserve ${cm(r)}`); const rid = String(js(r).reservationId);
  if (commit) { const c = await commitD(f.del!, rid); if (c.statusCode !== 200) throw new Error(`commit ${cm(c)}`); } return { ...f, rid }; }
const vrow = (id: string) => db().get(`SELECT authorization_revision AS rev FROM driver_verification WHERE id=?`, [id]);
const vcount = (visit: string) => count(`SELECT COUNT(*) AS c FROM driver_verification WHERE visit_id=?`, [visit]);
const gstate = async (del: string) => db().get(`SELECT state, authorization_revision AS rev FROM delegation WHERE id=?`, [del]);
async function refusedNoWrite(L: string, step: string, act: () => Promise<any>, codes = ['AUTHORIZATION_INVALID']) {
  const b = await snap(); const r = await act(); const d = diff(b, await snap());
  check(L, `${step}: ${cm(r)} want 403 ${codes.join('|')}, no write (diff=${d.join(',') || 'none'})`, r.statusCode === 403 && codes.includes(js(r).code) && d.length === 0, String(r.body).slice(0, 200));
  return r;
}
describe(`P2-125s6 NF-25 [${DRIVER}/${process.env.PROBE_EXPECT ?? 'fixed'}]`, { concurrency: 1 }, () => {
  before(async () => { await openCtx(); await setMode('ENHANCED_SECURITY'); });
  after(async () => { await closeCtx('s6-nf25'); });

  it('S1-S6 sequential refusals and the consumed positive path', async () => {
    { const f = await staged(false); const rv = await revoke(f.del!, f.g); check('S1', `revoke ${cm(rv)} -> grant ${JSON.stringify(await gstate(f.del!))}`, rv.statusCode === 200);
      for (const rev of [undefined, '1', '2']) await refusedNoWrite('S1', `revoked grant, verify revision ${rev ?? 'omitted'}`, () => verify(f.visit, f.del!, rev)); }
    { const f = await fixture('delegate'); await db().run(`UPDATE delegation SET state='expired' WHERE id=?`, [f.del]);
      for (const rev of [undefined, '1']) await refusedNoWrite('S2', `state=expired grant, verify revision ${rev ?? 'omitted'}`, () => verify(f.visit, f.del!, rev)); }
    { const f = await fixture('delegate'); await db().run(`UPDATE delegation SET window_end=? WHERE id=?`, [new Date(Date.now() - 60_000).toISOString(), f.del]);
      const b = await snap(); const r = await verify(f.visit, f.del!); const d = diff(b, await snap()); const g = await gstate(f.del!);
      note(`S3 window ended (state was active) -> ${cm(r)} diff=${d.join(',')} grant after=${JSON.stringify(g)}`);
      check('S3', `window-ended grant (lazy expiry) -> 4xx refusal, no driver_verification/audit row (${cm(r)}; diff=${d.join(',') || 'none'})`, r.statusCode >= 400 && r.statusCode < 500 && !d.some((t) => /^(driver_verification|audit_event|idempotency_record)\(/.test(t)), String(r.body).slice(0, 200)); }
    { const f = await staged(true); const g = await gstate(f.del!); const v = await verify(f.visit, f.del!); const row = v.statusCode === 201 ? await vrow(js(v).verificationId) : null;
      check('S4', `consumed grant (${JSON.stringify(g)}) verify omitted -> 201 stored/echo 1 (${cm(v)} stored=${row?.rev} echo=${js(v).authorizationRevision})`, String(g.state) === 'consumed' && v.statusCode === 201 && Number(row?.rev) === 1 && js(v).authorizationRevision === 1);
      const v1 = await verify(f.visit, f.del!, '1'); check('S4', `consumed grant verify sent 1 -> 201 (${cm(v1)})`, v1.statusCode === 201);
      const h = await handoff(f.dis, f.visit, js(v).verificationId); check('S4', `consumed -> verify -> handoff ${cm(h)} 200`, h.statusCode === 200); }
    { const f = await staged(true); const rv = await revoke(f.del!, f.g); const g = await gstate(f.del!); const b = await snap(); const v = await verify(f.visit, f.del!); const d = diff(b, await snap());
      note(`S5 info: commit -> revoke ${cm(rv)} revocationStatus=${js(rv).revocationStatus} grant=${JSON.stringify(g)} -> verify ${cm(v)} diff=${d.join(',')}`);
      check('S5', `committed-then-revoke: verify is either 403 no-write (grant terminal) or 201 rev 1 (grant still consumed), never 5xx, never a stored revision > 1`, v.statusCode < 500 && (v.statusCode === 403 ? d.length === 0 : v.statusCode === 201 && Number((await vrow(js(v).verificationId))?.rev) === 1)); }
    { const f = await staged(true); await db().run(`UPDATE delegation SET state='revoked', authorization_revision=2 WHERE id=?`, [f.del]);
      await refusedNoWrite('S6', 'consumed-then-terminal (revoked, rev 2) grant, verify omitted', () => verify(f.visit, f.del!)); }
  });

  for (const kind of ['revoke', 'expire'] as const) it(`RACE-${kind === 'revoke' ? 'R' : 'E'} verify vs ${kind}`, async () => {
    const N = Number(process.env.PROBE_N ?? (DRIVER === 'pg' ? (kind === 'revoke' ? 60 : 24) : 8)); const delays = [0, 1, 2, 4, 8, 12];
    const t: Record<string, number> = {}; let five = 0, term = 0, rowsBad = 0, v201 = 0, vRef = 0;
    for (let i = 0; i < N; i++) {
      const f = await staged(false); const d = delays[i % delays.length]; const late = i % 2 === 0; const sent = i % 4 < 2 ? undefined : '1';
      const vp = (async () => { if (!late) await sleep(d); return verify(f.visit, f.del!, sent); })();
      const xp = (async () => { if (late) await sleep(d); return kind === 'revoke' ? revoke(f.del!, f.g) : db().run(`UPDATE delegation SET state='expired' WHERE id=? AND state='active'`, [f.del]).then(() => ({ statusCode: 200, body: '' })); })();
      const [v, x] = await Promise.all([vp, xp]); no5xx([v, x], `RACE#${i}`); if (v.statusCode >= 500 || x.statusCode >= 500) five++;
      const rows = await vcount(f.visit); const row = v.statusCode === 201 ? await vrow(js(v).verificationId) : null;
      if (v.statusCode === 201) { v201++; if (Number(row?.rev) !== 1 || js(v).authorizationRevision !== 1) term++; if (rows !== 1) rowsBad++; } else { vRef++; if (rows !== 0) rowsBad++; }
      t[`${late ? kind : 'verify'}-first+${d}ms sent=${sent ?? 'omit'} v=${cm(v)} x=${cm(x)}`] = (t[`${late ? kind : 'verify'}-first+${d}ms sent=${sent ?? 'omit'} v=${cm(v)} x=${cm(x)}`] ?? 0) + 1;
    }
    note(`RACE-${kind} tally ${JSON.stringify(t)}`);
    check(`RACE-${kind}`, `verify vs ${kind} x${N}: 5xx=${five}; rows match response (bad=${rowsBad}); verify201=${v201} refused=${vRef}`, five === 0 && rowsBad === 0);
    finding(`RACE-${kind}`, `NF-25: no 201 stores/echoes a revision other than the live grant's 1 (${term}/${v201})`, term === 0);
  });
});
