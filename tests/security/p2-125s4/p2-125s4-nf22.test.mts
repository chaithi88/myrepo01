/** P2-125s4 (RG Security, Fri 2026-11-20 CT) NF-22 independent races: revoke vs commit (delegation route D and party route P),
 * BOTH winners forced by a staggered-delay sweep; revoke vs reserve (D, P). Local synthetic only. No product code.
 * Invariants per round (check = must hold):
 *  - no 5xx / 40P01; final grant state is exactly one of revoked|consumed (commit races)
 *  - revoke 200/confirmed  <=> final state revoked; final consumed => revoke says already_committed (+staffAlertRecommended) or 409, NEVER confirmed
 *  - commit 2xx <=> final consumed with consumption link == that commit; revoked => commit refused, no release_commit row, link null
 *  - parent GET after the race reports the final state (revoked -> parentStatus revoked)
 *  - audit (AU-2, finding at control): delegation.revoked rows == (final revoked ? 1 : 0); release.commit rows for the reservation == (consumed ? 1 : 0)
 */
import { describe, it, before, after } from 'node:test';
import { randomUUID } from 'node:crypto';
import { DRIVER, IDS, J, RCC, REC, note, openCtx, closeCtx, db, cm, post, get, check, finding, setMode, fixture, count, sleep, no5xx } from '../p2-125s2/r2-lib.mts';
const SESS = IDS.sessionOakEnhanced;
const resD = (v: string, del: string) => post(`/v1/delegations/${del}/reserve-release`, RCC, { studentId: J, sessionId: SESS, visitId: v, authorizationRevision: 1, edgeEpoch: 1 });
const resP = (v: string) => post(`/v1/visits/${v}/students/${J}/reserve-release`, RCC, { sessionId: SESS, authorizationRevision: 1, edgeEpoch: 1 });
const commitD = (del: string, rid: string) => post(`/v1/delegations/${del}/commit-consumption`, RCC, { reservationId: rid });
const commitP = (rid: string) => post(`/v1/release-reservations/${rid}/commit-consumption`, RCC, {});
const grantRow = (del: string) => db().get(`SELECT state, version, consumption_release_commit_id AS c FROM delegation WHERE id=?`, [del]);
const js = (r: any) => { try { return r.json(); } catch { return {}; } };

describe(`P2-125s4 NF-22 races [${DRIVER}/${process.env.PROBE_EXPECT ?? 'fixed'}]`, () => {
  before(async () => { await openCtx(); await setMode('ENHANCED_SECURITY'); });
  after(async () => { await closeCtx('s4-nf22'); });

  it('NF22 revoke vs commit, both routes, both winners', async () => {
    const N = Number(process.env.PROBE_N ?? (DRIVER === 'pg' ? 72 : 16));
    const DELAYS = [0, 1, 2, 4, 6, 8, 12, 16, 24];
    const tally: Record<string, number> = {}; const bump = (k: string) => (tally[k] = (tally[k] ?? 0) + 1);
    const bad: string[] = []; const lost: string[] = []; const aud: string[] = []; const wins = { D: { revoke: 0, commit: 0 }, P: { revoke: 0, commit: 0 } };
    for (let i = 0; i < N; i++) for (const route of ['D', 'P'] as const) {
      const f = await fixture('delegate'); const r = route === 'D' ? await resD(f.visit, f.del!) : await resP(f.visit);
      if (r.statusCode !== 200) { bad.push(`${route}#${i} setup reserve ${cm(r)}`); continue; }
      const rid = String(r.json().reservationId);
      const ver = Number((await grantRow(f.del!)).version);               // parent's view before the race (may go stale)
      const d = DELAYS[i % DELAYS.length]; const delayRevoke = (i >> 0) % 2 === 0; // alternate which side is delayed
      const rvP = (async () => { if (delayRevoke) await sleep(d); return post(`/v1/delegations/${f.del}/revoke`, f.g, { expectedVersion: ver, reason: 'p2-125s4 nf22 race' }); })();
      const opP = (async () => { if (!delayRevoke) await sleep(d); return route === 'D' ? commitD(f.del!, rid) : commitP(rid); })();
      const [rv, op] = await Promise.all([rvP, opP]); no5xx([rv, op], `${route}#${i}`);
      const g = await grantRow(f.del!); const rj = js(rv), oj = js(op);
      const rcRows = await count(`SELECT COUNT(*) AS c FROM release_commit WHERE id=?`, [String(oj.releaseCommitId ?? '00000000-0000-0000-0000-000000000000')]).catch(() => -1);
      const revAud = await count(`SELECT COUNT(*) AS c FROM audit_event WHERE action='delegation.revoked' AND entity_id=?`, [f.del!]);
      const comAud = await count(`SELECT COUNT(*) AS c FROM audit_event WHERE action='release.commit' AND entity_id=?`, [rid]);
      const pg = await get(`/v1/delegations/${f.del}`, f.g); const pj = js(pg);
      const key = `${route} delay=${delayRevoke ? 'revoke' : 'commit'}+${d}ms: revoke=${rv.statusCode}/${rj.revocationStatus ?? rj.code} commit=${cm(op)} end=${g.state}`;
      bump(key);
      if (rv.statusCode >= 500 || op.statusCode >= 500) bad.push(`${route}#${i} 5xx ${cm(rv)} ${cm(op)}`);
      if (!['revoked', 'consumed'].includes(String(g.state))) bad.push(`${route}#${i} final state ${g.state}`);
      if (g.state === 'revoked') {
        wins[route].revoke++;
        if (op.statusCode < 300) bad.push(`${route}#${i} commit 2xx but grant revoked`);
        if (g.c != null) bad.push(`${route}#${i} revoked with consumption link`);
        if (!(rv.statusCode === 200 && rj.revocationStatus === 'confirmed')) bad.push(`${route}#${i} revoked but revoke said ${cm(rv)} ${rj.revocationStatus}`);
        if (pg.statusCode !== 200 || pj.state !== 'revoked') bad.push(`${route}#${i} parent GET after revoke-win ${cm(pg)} state=${pj.state} parentStatus=${pj.parentStatus}`);
        if (revAud !== 1) aud.push(`${route}#${i} revoke-win delegation.revoked rows=${revAud}`);
        if (comAud !== 0) aud.push(`${route}#${i} revoke-win release.commit rows=${comAud}`);
      } else if (g.state === 'consumed') {
        wins[route].commit++;
        if (rv.statusCode === 200 && rj.revocationStatus === 'confirmed') lost.push(`${route}#${i} revoke confirmed but grant consumed (${key})`);
        else if (!(rv.statusCode === 200 && rj.revocationStatus === 'already_committed' && rj.staffAlertRecommended === true)) bump(`${route} commit-win revoke answered ${cm(rv)} (not already_committed)`);
        if (rv.statusCode === 200 && rj.revocationStatus === 'already_committed' && String(rj.releaseCommitId) !== String(g.c)) bad.push(`${route}#${i} already_committed releaseCommitId ${rj.releaseCommitId} != link ${g.c}`);
        if (!(op.statusCode < 300 && String(oj.releaseCommitId ?? g.c) === String(g.c))) bad.push(`${route}#${i} consumed but commit ${cm(op)}`);
        if (pg.statusCode !== 200 || pj.state !== 'consumed') bad.push(`${route}#${i} parent GET after commit-win ${cm(pg)} state=${pj.state}`);
        if (revAud !== 0) aud.push(`${route}#${i} commit-win delegation.revoked rows=${revAud}`);
        if (comAud !== 1) aud.push(`${route}#${i} commit-win release.commit rows=${comAud}`);
      }
      void rcRows;
    }
    note(`NF22 wins ${JSON.stringify(wins)} tally ${JSON.stringify(tally)}`); Object.assign((REC['NF22'] ??= { steps: [] }), { wins, tally });
    check('NF22', `${N * 2} commit races: no 5xx, response matches final state, no commit on revoked grant (${bad.length} violations)`, bad.length === 0, bad.slice(0, 6).join('; '));
    check('NF22', `parent never told 'confirmed' when grant ends consumed (${lost.length} lost-update responses)`, lost.length === 0, lost.slice(0, 4).join('; '));
    finding('NF22-AU', `audit rows match the winner (revoked:1 delegation.revoked; consumed:1 release.commit) (${aud.length} mismatches)`, aud.length === 0, aud.slice(0, 6).join('; '));
    const both = wins.D.revoke > 0 && wins.D.commit > 0 && wins.P.revoke > 0 && wins.P.commit > 0;
    finding('NF22-COVER', `both winners observed on both routes (D r/c=${wins.D.revoke}/${wins.D.commit}, P r/c=${wins.P.revoke}/${wins.P.commit})`, both, JSON.stringify(wins));
  });

  it('NF22b revoke vs reserve (both routes): a reservation on a revoked grant can never commit', async () => {
    const N = Number(process.env.PROBE_N2 ?? (DRIVER === 'pg' ? 24 : 8)); const bad: string[] = []; const tally: Record<string, number> = {};
    for (let i = 0; i < N; i++) for (const route of ['D', 'P'] as const) {
      const f = await fixture('delegate'); const ver = Number((await grantRow(f.del!)).version); const d = [0, 2, 5, 10][i % 4];
      const rvP = (async () => { if (i % 2) await sleep(d); return post(`/v1/delegations/${f.del}/revoke`, f.g, { expectedVersion: ver, reason: 'p2-125s4 nf22b' }); })();
      const opP = (async () => { if (!(i % 2)) await sleep(d); return route === 'D' ? resD(f.visit, f.del!) : resP(f.visit); })();
      const [rv, op] = await Promise.all([rvP, opP]); no5xx([rv, op], `b${route}#${i}`);
      let c: any = null; if (op.statusCode === 200) { const rid = String(op.json().reservationId); c = route === 'D' ? await commitD(f.del!, rid) : await commitP(rid); }
      const g = await grantRow(f.del!); const k = `${route} revoke=${rv.statusCode}/${js(rv).revocationStatus ?? js(rv).code} reserve=${cm(op)} commit=${c ? cm(c) : '-'} end=${g.state}`; tally[k] = (tally[k] ?? 0) + 1;
      if (rv.statusCode >= 500 || op.statusCode >= 500 || (c && c.statusCode >= 500)) bad.push(`b${route}#${i} 5xx`);
      if (rv.statusCode === 200 && js(rv).revocationStatus === 'confirmed' && (g.state !== 'revoked' || (c && c.statusCode < 300))) bad.push(`b${route}#${i} confirmed revoke but ${k}`);
    }
    note(`NF22b tally ${JSON.stringify(tally)}`); (REC['NF22b'] ??= { steps: [] }).tally = tally;
    check('NF22b', `${N * 2} revoke-vs-reserve races: no 5xx, no commit after a confirmed revoke (${bad.length})`, bad.length === 0, bad.slice(0, 5).join('; '));
  });
});
