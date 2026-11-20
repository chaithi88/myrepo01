/** P2-125s3 (Security, 2026-11-20 CT): supplemental NF-20 lock stress INCLUDING reserve (both routes), takeover, driver verification,
 * QR validate, return-to-class, confirm, hold and commit replay in crossed random order, plus the lock-KEY derivation check
 * (lockStudentRelease key = `rg:p2-115b:student-release:${schoolId}:${studentId}`; reserve/takeover take studentId from the CLIENT).
 * Local synthetic only. No product code. fixed: violation -> exit 1; 5xx/40P01 -> FINDING (exit 3). baseline: recorded only. */
import { describe, it, before, after } from 'node:test';
import { randomUUID } from 'node:crypto';
import { DRIVER, FIXED, IDS, OAK, J, RCC, VER, SESS, REC, setTag, note, openCtx, closeCtx, db, cm, post, check, finding, fixture, count, dver, dstate, openSession, openVisit, newGuardian, freshDate, setMode, sleep } from '../r2-lib.mts';
setTag('S3LK');
const STRESS = Number(process.env.PROBE_STRESS ?? 180), N2 = Number(process.env.PROBE_R2 ?? 24), HANG_MS = 15_000;
const U = (s: string) => s.toUpperCase();
const verify = (v: string, person: string, ev: number, k = randomUUID()) => post(`/v1/visits/${v}/driver-verifications`, VER, { driverPersonId: person, approvedMethod: 'staff_visual_id_check', authorizationRevision: 1, expectedVersion: ev }, k);
const shuffle = <T,>(a: T[]) => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const is5 = (r: any) => r.statusCode >= 500 || /40P01|deadlock detected/i.test(String(r.body));
const tally: Record<string, Record<string, number>> = {}; const bump = (t: string, k: string) => { (tally[t] ??= {})[k] = (tally[t][k] ?? 0) + 1; };

/** hex-letter student id so UPPER != lower (seed ids are all digits: toUpperCase() would be a no-op) */
const X = 'abcdefab-cdef-4abc-8def-abcdefabcd01';
async function mkStudentX() {
  const j = await db().get(`SELECT classroom_id FROM student WHERE id=?`, [J]);
  await db().run(`INSERT INTO student (id, tenant_id, school_id, external_id, display_name, classroom_id) VALUES (?,?,?,?,?,?)`, [X, IDS.tenant, OAK, 'SYN-S3-X', 'S3 Hex Synthetic', j.classroom_id]);
  await db().run(`INSERT INTO authorized_driver (id, tenant_id, school_id, person_ref, student_id, status) VALUES (?,?,?,?,?,?)`, [randomUUID(), IDS.tenant, OAK, 'driver-s3-x-synthetic', X, 'active']);
}
async function authorizedRound(stu = X) {
  const { sid, date } = await openSession(freshDate(Date.UTC(2041, 0, 1)));
  const { visit, dis } = await openVisit(sid, stu); const g = await newGuardian(stu);
  const arr = await post(`/v1/visits/${visit}/guardian-arrival`, VER, { studentId: stu, guardianUserId: g }); if (arr.statusCode !== 200) throw new Error(`arrival ${cm(arr)}`);
  const rs = await post(`/v1/visits/${visit}/students/${stu}/reserve-release`, RCC, { sessionId: sid, edgeEpoch: 1 }); if (rs.statusCode !== 200) throw new Error(`reserve ${cm(rs)}`);
  const c = await post(`/v1/release-reservations/${rs.json().reservationId}/commit-consumption`, RCC, {}); if (c.statusCode !== 200) throw new Error(`commit ${cm(c)}`);
  const ev0 = await dver(dis); const vv0 = Number((await db().get(`SELECT version FROM vehicle_visit WHERE id=?`, [visit])).version);
  const vr = await verify(visit, g, vv0); if (vr.statusCode >= 300) throw new Error(`verify ${cm(vr)}`);
  const h = await post(`/v1/dismissals/${dis}/handoff`, RCC, { expectedVersion: ev0, visitId: visit, verificationId: String(vr.json().verificationId) }); if (h.statusCode !== 200) throw new Error(`handoff ${cm(h)}`);
  return { stu, sid, date, visit, dis, g, commitId: String(c.json().releaseCommitId), rid: String(rs.json().reservationId), vv: vv0 };
}

describe(`P2-125s3 lock stress incl. reserve/takeover + lock-key derivation (${DRIVER}, ${FIXED ? 'fixed' : 'baseline'}) STRESS=${STRESS}`, { concurrency: 1 }, () => {
  before(async () => { await openCtx(); await mkStudentX(); note(`hex student X=${X} UPPER=${X.toUpperCase()}`); });
  after(async () => { REC.tally = tally; note(`TALLY ${JSON.stringify(tally)}`); await closeCtx('s3-lockstress'); });

  it(`mixed crossed-order stress >= 160 rounds: k0 authorized(RTC/confirm/hold/commitReplay/neutralReserve lower+UPPER/verify/takeover) k1 live delegate(reserveD lower+UPPER, neutralReserve, verify, QR replay, takeover, hold)`, async () => {
    const acc: string[] = [], dl: string[] = []; let rounds = 0, hangs = 0;
    for (let n = 0; n < STRESS; n++) {
      const kind = n % 2; const t0 = Date.now(); let rs: any[] = [], labels: string[] = [];
      if (kind === 0) {
        const f = await authorizedRound(); const ver = await dver(f.dis);
        const ops: Array<[string, () => Promise<any>]> = [
          ['rtc', () => post(`/v1/dismissals/${f.dis}/return-to-class`, RCC, { expectedVersion: ver, reason: 's3 stress rtc', responsibleStaffId: IDS.userOakTeacher })],
          ['confirm', () => post(`/v1/dismissals/${f.dis}/confirm-physical-handoff`, RCC, { expectedVersion: ver, releaseCommitId: f.commitId })],
          ['hold', () => post(`/v1/dismissals/${f.dis}/hold`, RCC, { expectedVersion: ver, reason: 's3 stress hold', responsibleStaffId: VER })],
          ['commitReplay', () => post(`/v1/release-reservations/${f.rid}/commit-consumption`, RCC, {})],
          ['reserveN', () => post(`/v1/visits/${f.visit}/students/${f.stu}/reserve-release`, RCC, { sessionId: f.sid, edgeEpoch: 1 })],
          ['reserveNUPPER', () => post(`/v1/visits/${f.visit}/students/${U(f.stu)}/reserve-release`, RCC, { sessionId: f.sid, edgeEpoch: 1 })],
          ['verify', () => verify(f.visit, f.g, f.vv)],
          ['takeover', () => post(`/v1/visits/${f.visit}/guardian-takeover`, VER, { studentId: U(f.stu), guardianUserId: f.g })],
        ];
        shuffle(ops); labels = ops.map((o) => o[0]); rs = await Promise.all(ops.map(async ([, fn]) => { await sleep(Math.random() * 5); return fn(); }));
        const st = await dstate(f.dis);
        const handed = await count(`SELECT COUNT(*) AS c FROM student_dismissal WHERE student_id=? AND session_id=? AND state='handed_over'`, [f.stu, f.sid]);
        const commits = await count(`SELECT COUNT(*) AS c FROM release_reservation WHERE visit_id=? AND release_commit_id IS NOT NULL`, [f.visit]);
        const res = await db().get(`SELECT release_commit_id AS c, invalidated_release_commit_id AS i FROM release_reservation WHERE id=?`, [f.rid]);
        const winners = ['rtc', 'confirm', 'hold'].filter((l) => rs[labels.indexOf(l)].statusCode === 200);
        const w = (l: string) => rs[labels.indexOf(l)];
        bump('k0', `${winners.join('+') || 'none'} final=${st} rN=${w('reserveN').statusCode} rNU=${w('reserveNUPPER').statusCode} tk=${w('takeover').statusCode}`);
        if (winners.length !== 1) acc.push(`#${n}(k0) exclusive winners=${winners.join('+') || 'none'} final=${st}`);
        if (handed > 1 || (handed === 1 && st !== 'handed_over')) acc.push(`#${n}(k0) handed=${handed} state=${st}`);
        if (commits > 1) acc.push(`#${n}(k0) commits=${commits}`);
        if (winners[0] === 'rtc' && !(st === 'expected' && res.c == null && String(res.i) === f.commitId)) acc.push(`#${n}(k0) RTC half-state ${st} c=${res.c} i=${res.i}`);
        if (winners[0] !== 'rtc' && !(res.c != null && res.i == null)) acc.push(`#${n}(k0) commit lost without RTC c=${res.c} i=${res.i}`);
        for (const l of ['reserveN', 'reserveNUPPER']) if (w(l).statusCode === 200 && winners[0] !== 'rtc') acc.push(`#${n}(k0) ${l} 200 while the release was NOT returned to class (final=${st})`);
        if (await count(`SELECT COUNT(*) AS c FROM release_reservation WHERE visit_id=? AND release_commit_id IS NULL AND invalidated_at IS NULL AND id<>?`, [f.visit, f.rid]) > 2) acc.push(`#${n}(k0) >2 fresh reservations`);
        if (w('takeover').statusCode === 200) acc.push(`#${n}(k0) takeover 200 on a guardian-bound authorized student`);
      } else {
        await setMode('ENHANCED_SECURITY'); const f = await fixture('delegate');
        const vv = Number((await db().get(`SELECT version FROM vehicle_visit WHERE id=?`, [f.visit])).version);
        const p0 = await db().get(`SELECT guardian_user_id AS g, delegation_id AS d FROM visit_party WHERE visit_id=?`, [f.visit]);
        const ops: Array<[string, () => Promise<any>]> = [
          ['reserveD', () => post(`/v1/delegations/${f.del}/reserve-release`, RCC, { studentId: J, sessionId: SESS, visitId: f.visit, authorizationRevision: 1, edgeEpoch: 1 })],
          ['reserveDUPPER', () => post(`/v1/delegations/${f.del}/reserve-release`, RCC, { studentId: U(J), sessionId: SESS, visitId: f.visit, authorizationRevision: 1, edgeEpoch: 1 })],
          ['reserveN', () => post(`/v1/visits/${f.visit}/students/${J}/reserve-release`, RCC, { sessionId: SESS, edgeEpoch: 1 })],
          ['verify', () => post(`/v1/visits/${f.visit}/driver-verifications`, VER, { driverPersonId: f.del, approvedMethod: 'staff_visual_id_check', authorizationRevision: 1, expectedVersion: vv })],
          ['qr', () => post('/v1/qr-presentations/validate', VER, { opaqueToken: f.tok, visitId: f.visit })],
          ['takeover', () => post(`/v1/visits/${f.visit}/guardian-takeover`, VER, { studentId: J, guardianUserId: f.g })],
          ['hold', () => post(`/v1/dismissals/${f.dis}/hold`, RCC, { expectedVersion: 1, reason: 's3 stress hold', responsibleStaffId: VER })],
        ];
        shuffle(ops); labels = ops.map((o) => o[0]); rs = await Promise.all(ops.map(async ([, fn]) => { await sleep(Math.random() * 5); return fn(); }));
        const w = (l: string) => rs[labels.indexOf(l)];
        const p1 = await db().all(`SELECT guardian_user_id AS g, delegation_id AS d FROM visit_party WHERE visit_id=?`, [f.visit]);
        const g1 = await db().get(`SELECT state FROM delegation WHERE id=?`, [f.del]);
        bump('k1', labels.map((l) => `${l}=${w(l).statusCode}`).sort().join(' '));
        if (w('takeover').statusCode === 200) acc.push(`#${n}(k1) takeover won while the delegate pass is live`);
        if (p1.length !== 1 || String(p1[0].d) !== String(p0.d) || p1[0].g != null) acc.push(`#${n}(k1) party changed ${JSON.stringify(p1)}`);
        if (String(g1.state) !== 'active') acc.push(`#${n}(k1) grant state ${g1.state}`);
        if (await count(`SELECT COUNT(*) AS c FROM release_reservation WHERE visit_id=? AND release_commit_id IS NOT NULL`, [f.visit]) > 0) acc.push(`#${n}(k1) commit without commit request`);
      }
      rounds++;
      const bad5 = rs.map((r, i) => [labels[i], r] as const).filter(([, r]) => is5(r));
      if (bad5.length) dl.push(`#${n}(k${kind}) ${bad5.map(([l, r]) => `${l}:${cm(r)}`).join(',')} ops=${labels.join('>')}`);
      if (Date.now() - t0 > HANG_MS) { hangs++; acc.push(`#${n}(k${kind}) hang ${Date.now() - t0}ms`); }
    }
    REC.stress = { rounds, hangs, violations: acc.length, fiveXxRounds: dl.length, first: dl.slice(0, 8) };
    note(`STRESS rounds=${rounds} hangs=${hangs} invariantViolations=${acc.length} 5xxOr40P01Rounds=${dl.length}`);
    finding('NF20', `s3 stress ${rounds} rounds incl reserve/takeover: 0 5xx / 0 40P01 (rounds=${dl.length})`, dl.length === 0, dl.slice(0, 6).join(' ; '));
    check('STRESS', `s3 stress invariants rounds=${rounds} (>=160) hangs=${hangs}${acc.length ? ' VIOLATIONS ' + acc.slice(0, 4).join(' ; ') : ''}`, acc.length === 0 && rounds >= 160 && hangs === 0, acc.slice(0, 8).join(' ; '));
  });

  it(`lock-key derivation: UPPER-case studentId on reserve routes / takeover (client-supplied advisory key) vs return-to-class, ${N2}x2 each`, async () => {
    const acc: string[] = [], dl: string[] = [];
    for (let n = 0; n < N2; n++) {
      const f = await authorizedRound(); const ver = await dver(f.dis);
      const variant = n % 2 === 0 ? 'reserveNUPPER' : 'takeoverUPPER';
      const fns = [
        () => post(`/v1/dismissals/${f.dis}/return-to-class`, RCC, { expectedVersion: ver, reason: 's3 key rtc', responsibleStaffId: IDS.userOakTeacher }),
        variant === 'reserveNUPPER' ? () => post(`/v1/visits/${f.visit}/students/${U(f.stu)}/reserve-release`, RCC, { sessionId: f.sid, edgeEpoch: 1 })
          : () => post(`/v1/visits/${f.visit}/guardian-takeover`, VER, { studentId: U(f.stu), guardianUserId: f.g }),
      ];
      const rs = await Promise.all(fns.map(async (fn) => { await sleep(Math.random() * 5); return fn(); }));
      const st = await dstate(f.dis); const rsv = await count(`SELECT COUNT(*) AS c FROM release_reservation WHERE visit_id=?`, [f.visit]);
      bump('key', `${variant} rtc=${cm(rs[0])} other=${cm(rs[1])} final=${st} reservations=${rsv}`);
      if (rs.some(is5)) dl.push(`#${n} ${variant} ${rs.map(cm).join(',')}`);
      if (rs[0].statusCode !== 200 || st !== 'expected') acc.push(`#${n} rtc ${cm(rs[0])} state=${st}`);
      if (rs[1].statusCode === 200 && variant === 'takeoverUPPER') acc.push(`#${n} takeover 200 on guardian-bound student`);
      // after RTC, a fresh UPPER reservation (if one was created) must never be committable into a 2nd release in the same window without fresh checks
    }
    // sequential: does the UPPER studentId path even resolve? (driver parity, OBS-9 class)
    const f = await authorizedRound(); const ver = await dver(f.dis);
    const r1 = await post(`/v1/dismissals/${f.dis}/return-to-class`, RCC, { expectedVersion: ver, reason: 's3 key seq', responsibleStaffId: IDS.userOakTeacher });
    const up = await post(`/v1/visits/${f.visit}/students/${U(f.stu)}/reserve-release`, RCC, { sessionId: f.sid, edgeEpoch: 1 });
    const lo = await post(`/v1/visits/${f.visit}/students/${f.stu}/reserve-release`, RCC, { sessionId: f.sid, edgeEpoch: 1 });
    note(`KEY sequential after RTC(${cm(r1)}): UPPER reserve=${cm(up)} lower reserve=${cm(lo)}`);
    REC.keySeq = { rtc: cm(r1), upper: cm(up), lower: cm(lo) };
    finding('NF20', `lock-key UPPER races ${N2}: 0 5xx/40P01 (rounds=${dl.length})`, dl.length === 0, dl.slice(0, 6).join(' ; '));
    check('KEY', `lock-key UPPER races invariants (${acc.length} violations)`, acc.length === 0, acc.slice(0, 6).join(' ; '));
  });
});
