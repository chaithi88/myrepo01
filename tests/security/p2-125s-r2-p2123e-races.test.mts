/** P2-125s add-on (Backend P2-123e fix, d0d25eb5): return-to-class-FIRST races + old-key replay for driver verification on a CONSUMED delegate grant.
 * Backend's own races only exercised verify WINNING. Here return-to-class COMMITS BEFORE verify:
 *   barrier: RTC is fired; the verifiers are released the moment `release_reservation.invalidated_at` is visible (RTC committed) - polled at 1ms
 *   (they race RTC's own response/cleanup and each other); counted: how many verifiers were released while the RTC HTTP response was still outstanding.
 * Rounds: 24 x 2-way [rtc, verify] and 12 x 3-way [rtc, verifyA, verifyB] forced; the same sizes UNFORCED (random 0..8ms jitter, either order is legal:
 * verify-before-RTC is a legitimate linearization that leaves an identical end state to the pre-return verification, so only no-5xx/no-40P01/no-hang, atomic
 * writes and consistency are asserted there).
 * Fixed (d0d25eb5): after RTC committed every verify must be 403, with NO driver_verification / visit_party / idempotency / audit(driver_verification.recorded) write.
 * Baseline (a2227ecb): outcomes recorded (the 201 reproduces), never exit 1. */
import { describe, it, before, after } from 'node:test';
import { randomUUID } from 'node:crypto';
import { createHash } from 'node:crypto';
import { DRIVER, FIXED, IDS, J, RCC, VER, REC, BAD, note, fail, openCtx, closeCtx, db, cm, post, check, finding, na, snap, diff, setMode, fixture, count, dver, dstate, sleep } from './r2-lib.mts';
const N2 = Number(process.env.PROBE_R2 ?? 24), N3 = Number(process.env.PROBE_R3 ?? 12), JIT = Number(process.env.PROBE_JITTER ?? 8), HANG_MS = 15_000;
const reserveD = (v: string, del: string, k = randomUUID()) => post(`/v1/delegations/${del}/reserve-release`, RCC, { studentId: J, sessionId: IDS.sessionOakEnhanced, visitId: v, authorizationRevision: 1, edgeEpoch: 1 }, k);
const verify = (v: string, person: string, k = randomUUID()) => post(`/v1/visits/${v}/driver-verifications`, VER, { driverPersonId: person, approvedMethod: 'staff_visual_id_check', authorizationRevision: 1, expectedVersion: 1 }, k);
const handoff = (dis: string, v: string, ver: number, vid: string, k = randomUUID()) => post(`/v1/dismissals/${dis}/handoff`, RCC, { expectedVersion: ver, visitId: v, verificationId: vid }, k);
const H = (x: any) => createHash('sha256').update(JSON.stringify(x)).digest('hex').slice(0, 12);
const tally: Record<string, Record<string, number>> = {};
const bump = (t: string, k: string) => { (tally[t] ??= {})[k] = (tally[t][k] ?? 0) + 1; };
const jit = () => (JIT > 0 ? sleep(Math.random() * JIT) : Promise.resolve());

/** delegate Enhanced flow up to release_authorized (handoff done) on the shared fixture session */
async function authorizedDelegate() {
  await setMode('ENHANCED_SECURITY');
  const v = await fixture('delegate');
  const rs = await reserveD(v.visit, v.del!); if (rs.statusCode !== 200) throw new Error(`reserve ${cm(rs)}`);
  const rid = String(rs.json().reservationId);
  const c = await post(`/v1/delegations/${v.del}/commit-consumption`, RCC, { reservationId: rid }); if (c.statusCode !== 200) throw new Error(`commit ${cm(c)}`);
  const k1 = randomUUID(), kh = randomUUID();
  const vr = await verify(v.visit, v.del!, k1); if (vr.statusCode >= 300) throw new Error(`verify1 ${cm(vr)}`);
  const h = await handoff(v.dis, v.visit, 1, String(vr.json().verificationId), kh); if (h.statusCode !== 200) throw new Error(`handoff ${cm(h)}`);
  return { ...v, rid, commitId: String(c.json().releaseCommitId), vid1: String(vr.json().verificationId), k1, kh, hBody: h.json() };
}
const rtcBody = async (dis: string) => ({ expectedVersion: await dver(dis), reason: 'P2-123e race return', responsibleStaffId: IDS.userOakTeacher });
const probeState = async (f: any, keys: string[]) => ({
  ver: await count(`SELECT COUNT(*) AS c FROM driver_verification WHERE visit_id=?`, [f.visit]),
  // recorded_at EXCLUDED: return-to-class itself bumps visit_party.recorded_at (that is how it invalidates earlier verifications); identity columns must never change
  party: H(await db().all(`SELECT id, student_id, guardian_user_id, delegation_id, source FROM visit_party WHERE visit_id=? ORDER BY id`, [f.visit])),
  idem: keys.length ? await count(`SELECT COUNT(*) AS c FROM idempotency_record WHERE key IN (${keys.map(() => '?').join(',')})`, keys) : 0,
  audit: await count(`SELECT COUNT(*) AS c FROM audit_event WHERE action='driver_verification.recorded'`),
});
const committed = async (rid: string) => (await db().get(`SELECT invalidated_at AS i FROM release_reservation WHERE id=?`, [rid]))?.i != null;

async function round(label: string, ways: 2 | 3, forced: boolean, n: number, acc: string[]) {
  const f = await authorizedDelegate();
  const base = await probeState(f, []);
  const kv = [randomUUID(), randomUUID()].slice(0, ways - 1);
  const body = await rtcBody(f.dis);
  const t0 = Date.now(); let rtcDone = false; let releasedWhileOutstanding = 0;
  const rtcP = (async () => { if (!forced) await jit(); const r = await post(`/v1/dismissals/${f.dis}/return-to-class`, RCC, body, randomUUID()); rtcDone = true; return r; })();
  const verP = kv.map((k) => (async () => {
    if (forced) { const b0 = Date.now(); while (!(await committed(f.rid)) && Date.now() - b0 < 8000) await sleep(1); if (!rtcDone) releasedWhileOutstanding++; if (!(await committed(f.rid))) return { statusCode: 599, body: 'barrier-timeout', json: () => ({}) } as any; }
    else await jit();
    return verify(f.visit, f.del!, k);
  })());
  const [rtc, ...vs] = await Promise.all([rtcP, ...verP]);
  if (Date.now() - t0 > HANG_MS) acc.push(`#${n} hang ${Date.now() - t0}ms`);
  const all = [rtc, ...vs];
  const x5 = all.filter((r: any) => r.statusCode >= 500 || /40P01|deadlock detected/i.test(String(r.body)));
  if (x5.length) acc.push(`#${n} 5xx/deadlock ${x5.map(cm).join(',')}`);
  const st = await probeState(f, kv); const dis = await dstate(f.dis);
  const res = await db().get(`SELECT release_commit_id AS c, invalidated_release_commit_id AS i FROM release_reservation WHERE id=?`, [f.rid]);
  const grant = await db().get(`SELECT state FROM delegation WHERE id=?`, [f.del]);
  const v201 = vs.filter((r: any) => r.statusCode === 201 || r.statusCode === 200).length;
  const vRef = vs.filter((r: any) => r.statusCode === 403).length;
  bump(label, `rtc=${rtc.statusCode} verify201=${v201} verify403=${vRef} other=${vs.length - v201 - vRef}`);
  if (forced) bump(label + ':barrier', `releasedWhileRtcResponseOutstanding=${releasedWhileOutstanding > 0 ? 'yes' : 'no'}`);
  if (rtc.statusCode !== 200) acc.push(`#${n} rtc ${cm(rtc)}`);
  // end state is the returned state either way
  if (dis !== 'expected' || res.c != null || String(res.i) !== f.commitId || grant.state !== 'consumed') acc.push(`#${n} end state dis=${dis} commit=${res.c} inv=${res.i} grant=${grant.state}`);
  if (forced) {
    // RTC committed BEFORE any verify was sent: no verify may succeed, nothing may be written
    if (v201 > 0) acc.push(`#${n} ${v201}x verify ACCEPTED (2xx) after return-to-class committed: ${vs.map(cm).join(',')}`);
    if (vs.some((r: any) => r.statusCode !== 403)) acc.push(`#${n} verify not 403: ${vs.map(cm).join(',')}`);
    if (st.ver !== base.ver || st.party !== base.party || st.idem !== 0 || st.audit !== base.audit) acc.push(`#${n} WROTE after refusal/acceptance: ver ${base.ver}->${st.ver} party ${base.party === st.party ? 'same' : 'CHANGED'} idem=${st.idem} audit ${base.audit}->${st.audit}`);
  } else {
    // unforced: each verify either linearized before RTC (2xx, exactly its own rows) or refused with zero rows
    if (vs.some((r: any) => r.statusCode !== 201 && r.statusCode !== 200 && r.statusCode !== 403)) acc.push(`#${n} unexpected verify status ${vs.map(cm).join(',')}`);
    if (st.ver !== base.ver + v201 || st.audit !== base.audit + v201 || st.idem !== v201) acc.push(`#${n} writes != accepted verifies: ver ${base.ver}->${st.ver} audit ${base.audit}->${st.audit} idem=${st.idem} accepted=${v201}`);
    if (st.party !== base.party) acc.push(`#${n} visit_party changed`);
  }
}
async function run(label: string, ways: 2 | 3, forced: boolean, rounds: number) {
  const acc: string[] = [];
  for (let n = 0; n < rounds; n++) await round(label, ways, forced, n, acc);
  REC[label] = { tally: tally[label] ?? {}, barrier: tally[label + ':barrier'] ?? {}, badRounds: acc.length };
  const detail = `${acc.length === 0 ? 'all rounds hold' : acc.length + ' round(s) violated: ' + acc.slice(0, 4).join(' ; ')} outcomes=${JSON.stringify(tally[label])} ${forced ? 'barrier=' + JSON.stringify(tally[label + ':barrier']) : ''}`;
  if (forced) check('P2123eRace', `${label} (RTC FIRST, ${rounds}x${ways}): no 2xx after RTC, all 403, no 5xx/40P01/hang, losers write nothing: ${detail}`, acc.length === 0, acc.slice(0, 6).join(' ; '), { expectGapAtControl: true });
  else check('P2123eRace', `${label} (unforced, ${rounds}x${ways}): no 5xx/40P01/hang, writes == accepted verifies, end state returned: ${detail}`, acc.length === 0, acc.slice(0, 6).join(' ; '));
}

describe(`P2-125s P2-123e return-to-class-first races (${DRIVER}, ${FIXED ? 'fixed' : 'baseline'}) N2=${N2} N3=${N3}`, { concurrency: 1 }, () => {
  before(openCtx);
  after(async () => { note(`TALLY ${JSON.stringify(tally)}`); await closeCtx('p2123e-races'); });

  it(`forced RTC-first ${N2}x2`, async () => { await run('rtcfirst2', 2, true, N2); });
  it(`forced RTC-first ${N3}x3`, async () => { await run('rtcfirst3', 3, true, N3); });
  it(`unforced mixed ${N2}x2`, async () => { await run('mixed2', 2, false, N2); });
  it(`unforced mixed ${N3}x3`, async () => { await run('mixed3', 3, false, N3); });

  it('replay of the ORIGINAL pre-return verification idempotency key (and handoff key) after return-to-class: no cached success that relabels/revives', async () => {
    const f = await authorizedDelegate();
    const rtc = await post(`/v1/dismissals/${f.dis}/return-to-class`, RCC, await rtcBody(f.dis), randomUUID()); if (rtc.statusCode !== 200) throw new Error(`rtc ${cm(rtc)}`);
    const s0 = await snap();
    const rp = await verify(f.visit, f.del!, f.k1); // SAME key + SAME body as the accepted pre-return verification
    const s1 = await snap();
    check('P2123eReplay', `replay of ORIGINAL verification key after return-to-class -> 4xx (not a cached 201 success), no write (observed ${cm(rp)}; tables changed: ${diff(s0, s1).join(',') || 'none'})`, rp.statusCode >= 400 && rp.statusCode < 500 && diff(s0, s1).length === 0, `${cm(rp)} changed=${diff(s0, s1)}`, { expectGapAtControl: true });
    // a replay with the ORIGINAL key but a different driverPersonId must not relabel (existing key-mismatch protection)
    const s2 = await snap(); const rl = await post(`/v1/visits/${f.visit}/driver-verifications`, VER, { driverPersonId: f.g, approvedMethod: 'staff_visual_id_check', authorizationRevision: 1, expectedVersion: 1 }, f.k1); const s3 = await snap();
    check('P2123eReplay', `original key with a DIFFERENT person -> 4xx, no write (observed ${cm(rl)}; changed: ${diff(s2, s3).join(',') || 'none'})`, rl.statusCode >= 400 && rl.statusCode < 500 && diff(s2, s3).length === 0, `${cm(rl)}`, { expectGapAtControl: false });
    // replay of the old HANDOFF key (observation: cached 200 on a returned student?)
    const s4 = await snap(); const hr = await handoff(f.dis, f.visit, 1, f.vid1, f.kh); const s5 = await snap();
    finding('P2123eReplay', `replay of the ORIGINAL handoff key after return-to-class is not a cached success (observed ${cm(hr)}; changed: ${diff(s4, s5).join(',') || 'none'})`, hr.statusCode >= 400 && diff(s4, s5).length === 0, `${cm(hr)}`);
    // nothing revived
    const grant = await db().get(`SELECT state FROM delegation WHERE id=?`, [f.del]);
    const res = await db().get(`SELECT release_commit_id AS c, invalidated_release_commit_id AS i FROM release_reservation WHERE id=?`, [f.rid]);
    const party = await db().all(`SELECT guardian_user_id, delegation_id FROM visit_party WHERE visit_id=?`, [f.visit]);
    check('P2123eReplay', 'nothing revived or relabeled by the replays: grant consumed, no live commit, dismissal expected, party still the delegate', grant.state === 'consumed' && res.c == null && String(res.i) === f.commitId && (await dstate(f.dis)) === 'expected' && party.length === 1 && String(party[0].delegation_id) === f.del && party[0].guardian_user_id == null, JSON.stringify({ grant, res, st: await dstate(f.dis), party }));
  });
});
