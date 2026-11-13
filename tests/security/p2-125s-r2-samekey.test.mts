/** P2-125s: SAME idempotency key, concurrent (2 identical requests), across the state-changing routes. Scope probe for the driver-verification same-key finding (NF-21):
 * per route: no 5xx / 40P01, at most ONE domain effect, every response a 2xx replay of the same body or 409. Findings (not exit 1) so the whole matrix is always reported.
 * Local synthetic only. Rounds: PROBE_R2 (default 12) per route. */
import { describe, it, before, after } from 'node:test';
import { randomUUID } from 'node:crypto';
import { DRIVER, FIXED, IDS, J, RCC, VER, ADM, REC, note, openCtx, closeCtx, db, cm, post, check, finding, setMode, fixture, count, dver, sleep, openSession, openVisit, freshDate, newGuardian } from './r2-lib.mts';
const N = Number(process.env.PROBE_R2 ?? 12), JIT = Number(process.env.PROBE_JITTER ?? 6);
const jit = () => sleep(Math.random() * JIT);
const tally: Record<string, Record<string, number>> = {}; const bump = (t: string, k: string) => { (tally[t] ??= {})[k] = (tally[t][k] ?? 0) + 1; };
const verifyBody = (person: string) => ({ driverPersonId: person, approvedMethod: 'staff_visual_id_check', authorizationRevision: 1, expectedVersion: 1 });

async function sameKey(route: string, build: () => Promise<{ call: (k: string) => Promise<any>; effects: () => Promise<number>; want: number }>) {
  const bad: string[] = []; let five = 0, dupEffects = 0;
  for (let n = 0; n < N; n++) {
    const ctx = await build(); const k = randomUUID(); const e0 = await ctx.effects();
    const rs = await Promise.all([0, 1].map(async () => { await jit(); return ctx.call(k); }));
    const e1 = await ctx.effects(); bump(route, `${rs.map((r) => r.statusCode).sort().join('/')} effects=${e1 - e0}`);
    if (rs.some((r) => r.statusCode >= 500)) { five++; bad.push(`#${n} 5xx ${rs.map(cm).join(',')}`); }
    if (e1 - e0 > ctx.want) { dupEffects++; bad.push(`#${n} effects=${e1 - e0} > ${ctx.want}`); }
    if (rs.some((r) => r.statusCode >= 400 && r.statusCode !== 409 && r.statusCode < 500)) bad.push(`#${n} unexpected 4xx ${rs.map(cm).join(',')}`);
  }
  REC[route] = { tally: tally[route], five, dupEffects };
  finding('NF21', `same-key concurrent x2 on ${route} (${N} rounds): no 5xx, <=1 domain effect; 5xxRounds=${five} duplicateEffectRounds=${dupEffects} outcomes=${JSON.stringify(tally[route])}`, bad.length === 0, bad.slice(0, 4).join(' ; '));
}

describe(`P2-125s same-key concurrency matrix (${DRIVER}, ${FIXED ? 'fixed' : 'baseline'})`, { concurrency: 1 }, () => {
  before(openCtx); after(async () => { note(`TALLY ${JSON.stringify(tally)}`); await closeCtx('samekey'); });
  const verEff = (v: string) => () => count(`SELECT COUNT(*) AS c FROM driver_verification WHERE visit_id=?`, [v]);

  it('driver-verifications', async () => sameKey('driver-verifications', async () => { await setMode('ENHANCED_SECURITY'); const f = await fixture('guardian'); return { call: (k) => post(`/v1/visits/${f.visit}/driver-verifications`, VER, verifyBody(f.g), k), effects: verEff(f.visit), want: 1 }; }));
  it('guardian-arrival', async () => sameKey('guardian-arrival', async () => { await setMode('ENHANCED_SECURITY'); const f = await fixture('delegate'); await db().run(`DELETE FROM visit_party WHERE visit_id=?`, [f.visit]); const g = await newGuardian(); return { call: (k) => post(`/v1/visits/${f.visit}/guardian-arrival`, VER, { studentId: J, guardianUserId: g }, k), effects: () => count(`SELECT COUNT(*) AS c FROM visit_party WHERE visit_id=?`, [f.visit]), want: 1 }; }));
  it('neutral reserve-release', async () => sameKey('guardian reserve-release', async () => { await setMode('ENHANCED_SECURITY'); const f = await fixture('guardian'); return { call: (k) => post(`/v1/visits/${f.visit}/students/${J}/reserve-release`, RCC, { sessionId: IDS.sessionOakEnhanced, edgeEpoch: 1 }, k), effects: () => count(`SELECT COUNT(*) AS c FROM release_reservation WHERE visit_id=?`, [f.visit]), want: 1 }; }));
  it('neutral commit-consumption', async () => sameKey('guardian commit-consumption', async () => { await setMode('ENHANCED_SECURITY'); const f = await fixture('guardian'); const r = await post(`/v1/visits/${f.visit}/students/${J}/reserve-release`, RCC, { sessionId: IDS.sessionOakEnhanced, edgeEpoch: 1 }); if (r.statusCode !== 200) throw new Error(`reserve ${cm(r)}`); const rid = String(r.json().reservationId); return { call: (k) => post(`/v1/release-reservations/${rid}/commit-consumption`, RCC, {}, k), effects: () => count(`SELECT COUNT(*) AS c FROM release_reservation WHERE id=? AND release_commit_id IS NOT NULL`, [rid]), want: 1 }; }));
  it('delegate reserve-release', async () => sameKey('delegate reserve-release', async () => { await setMode('ENHANCED_SECURITY'); const f = await fixture('delegate'); return { call: (k) => post(`/v1/delegations/${f.del}/reserve-release`, RCC, { studentId: J, sessionId: IDS.sessionOakEnhanced, visitId: f.visit, authorizationRevision: 1, edgeEpoch: 1 }, k), effects: () => count(`SELECT COUNT(*) AS c FROM release_reservation WHERE visit_id=?`, [f.visit]), want: 1 }; }));
  it('hold', async () => sameKey('hold', async () => { await setMode('ENHANCED_SECURITY'); const f = await fixture('guardian'); const ev = await dver(f.dis); return { call: (k) => post(`/v1/dismissals/${f.dis}/hold`, RCC, { expectedVersion: ev, reason: 'samekey hold', responsibleStaffId: VER }, k), effects: () => count(`SELECT COUNT(*) AS c FROM audit_event WHERE entity_id=? AND action LIKE '%hold%'`, [f.dis]), want: 1 }; }));
  it('QR validate', async () => sameKey('qr validate', async () => { await setMode('ENHANCED_SECURITY'); const f = await fixture('delegate'); await db().run(`DELETE FROM visit_party WHERE visit_id=?`, [f.visit]); return { call: (k) => post('/v1/qr-presentations/validate', VER, { opaqueToken: f.tok, visitId: f.visit }, k), effects: () => count(`SELECT COUNT(*) AS c FROM visit_party WHERE visit_id=?`, [f.visit]), want: 1 }; }));
  it('session start', async () => sameKey('session start', async () => { const date = freshDate(Date.UTC(2042, 0, 1)); const c = await post('/v1/sessions', ADM, { schoolId: IDS.schoolOak, schoolDate: date, mode: 'ENHANCED_SECURITY', policyRevision: 1 }); const id = String(c.json().id ?? c.json().sessionId); return { call: (k) => post(`/v1/sessions/${id}/start`, ADM, { expectedVersion: 1 }, k), effects: () => count(`SELECT COUNT(*) AS c FROM dismissal_session WHERE id=? AND status='active'`, [id]), want: 1 }; }));
});
