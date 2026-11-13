/** P2-125s NEW-STRAND-HOLD pinned probe (+ P2-120d ruling 2 / Q-RTC1 fail-closed). Question: does RETAIN fully recover a committed-then-held student?
 * Measured, not asserted from code-read: state of the dismissal, the consumed grant, the release-commit record, whether studentDateRelease blocks a fresh release,
 * and whether ANY other dismissal route leaves 'held'. The final line is a plain YES/NO. Local synthetic only. */
import { describe, it, before, after } from 'node:test';
import { randomUUID } from 'node:crypto';
import { DRIVER, FIXED, IDS, J, RCC, VER, ADM, REC, note, openCtx, closeCtx, db, cm, post, check, finding, fixture, dver, dstate, count, setMode, snap, diff, setTag, newGuardian, openSession, openVisit, freshDate, routeAbsent } from './r2-lib.mts';
setTag('STRAND');
const reserveD = (v: string, del: string) => post(`/v1/delegations/${del}/reserve-release`, RCC, { studentId: J, sessionId: IDS.sessionOakEnhanced, visitId: v, authorizationRevision: 1, edgeEpoch: 1 });
const reserveG = (v: string) => post(`/v1/visits/${v}/students/${J}/reserve-release`, RCC, { sessionId: IDS.sessionOakEnhanced, edgeEpoch: 1 });
const verify = (v: string, person: string) => post(`/v1/visits/${v}/driver-verifications`, VER, { driverPersonId: person, approvedMethod: 'staff_visual_id_check', authorizationRevision: 1, expectedVersion: 1 });
const handoff = (dis: string, v: string, ver: number, vid: string) => post(`/v1/dismissals/${dis}/handoff`, RCC, { expectedVersion: ver, visitId: v, verificationId: vid });
const hold = async (dis: string) => post(`/v1/dismissals/${dis}/hold`, RCC, { expectedVersion: await dver(dis), reason: 'strand probe hold', responsibleStaffId: IDS.userOakTeacher });
const retain = async (dis: string) => post(`/v1/dismissals/${dis}/retain`, RCC, { expectedVersion: await dver(dis), reason: 'strand probe retain', responsibleStaffId: IDS.userOakTeacher, safeDisposition: 'retained_at_office' });
const rtc = async (dis: string) => post(`/v1/dismissals/${dis}/return-to-class`, RCC, { expectedVersion: await dver(dis), reason: 'strand probe rtc', responsibleStaffId: IDS.userOakTeacher });
const resv = (dis: string) => db().all(`SELECT id, release_commit_id AS c, invalidated_release_commit_id AS inv FROM release_reservation WHERE student_id=? ORDER BY created_at`, [J]).catch(() => db().all(`SELECT id, release_commit_id AS c, NULL AS inv FROM release_reservation WHERE student_id=?`, [J]));

async function committed(kind: 'guardian' | 'delegate', authorize = false) {
  await setMode('ENHANCED_SECURITY');
  const f = await fixture(kind);
  let rid: string, commitId: string, vid: string | null = null;
  if (kind === 'delegate') {
    const rs = await reserveD(f.visit, f.del!); if (rs.statusCode !== 200) throw new Error(`reserve ${cm(rs)}`); rid = String(rs.json().reservationId);
    const c = await post(`/v1/delegations/${f.del}/commit-consumption`, RCC, { reservationId: rid }); if (c.statusCode !== 200) throw new Error(`commit ${cm(c)}`); commitId = String(c.json().releaseCommitId);
  } else {
    const rs = await reserveG(f.visit); if (rs.statusCode !== 200) throw new Error(`reserve ${cm(rs)}`); rid = String(rs.json().reservationId);
    const c = await post(`/v1/release-reservations/${rid}/commit-consumption`, RCC, {}); if (c.statusCode !== 200) throw new Error(`commit ${cm(c)}`); commitId = String(c.json().releaseCommitId);
  }
  if (authorize) {
    const vr = await verify(f.visit, kind === 'delegate' ? f.del! : f.g); if (vr.statusCode >= 300) throw new Error(`verify ${cm(vr)}`); vid = String(vr.json().verificationId);
    const h = await handoff(f.dis, f.visit, await dver(f.dis), vid); if (h.statusCode !== 200) throw new Error(`handoff ${cm(h)}`);
  }
  return { ...f, rid, commitId, vid };
}
const grantRow = (del: string | null) => del ? db().get(`SELECT state, consumption_release_commit_id AS c FROM delegation WHERE id=?`, [del]) : Promise.resolve(null);
const ANSWERS: Record<string, string> = {};

describe(`P2-125s NEW-STRAND-HOLD (${DRIVER}, ${FIXED ? 'fixed' : 'baseline'})`, { concurrency: 1 }, () => {
  before(openCtx); after(async () => { REC.answers = ANSWERS; note(`ANSWERS ${JSON.stringify(ANSWERS)}`); await closeCtx('strand'); });

  for (const kind of ['guardian', 'delegate'] as const) {
    for (const authorize of [false, true]) {
      it(`${kind}: committed${authorize ? '+release_authorized' : ''} -> hold -> Retain: student recovered for car release? (measured)`, async () => {
        const f = await committed(kind, authorize); const L = `H-${kind}-${authorize ? 'auth' : 'commit'}`;
        const g0 = await grantRow(f.del); const r0 = await resv(f.dis);
        const h = await hold(f.dis); check(L, 'hold accepted (200) with the commit in place', h.statusCode === 200 && await dstate(f.dis) === 'held', cm(h));
        // everything that could pull a held student back: each refused, nothing written
        const alt: [string, () => Promise<any>][] = [
          ['return-to-class from held', () => rtc(f.dis)],
          ['ready (teacher) from held', async () => post(`/v1/dismissals/${f.dis}/ready`, IDS.userOakTeacher, { expectedVersion: await dver(f.dis) })],
          ['acknowledge-staging from held', async () => post(`/v1/dismissals/${f.dis}/acknowledge-staging`, IDS.userOakTeacher, { expectedVersion: await dver(f.dis) })],
          ['handoff from held', async () => handoff(f.dis, f.visit, await dver(f.dis), randomUUID())],
          ['confirm-physical-handoff from held', async () => post(`/v1/dismissals/${f.dis}/confirm-physical-handoff`, RCC, { expectedVersion: await dver(f.dis), releaseCommitId: f.commitId })],
          ['second hold', () => hold(f.dis)],
        ];
        for (const [name, fn] of alt) { const b = await snap(); const r = await fn(); const a = await snap(); const st = await dstate(f.dis);
          check(L, `${name}: refused (4xx) and student stays held, no table written`, r.statusCode >= 400 && r.statusCode < 500 && st === 'held' && (diff(b, a).length === 0), `${cm(r)} state=${st} diff=${diff(b, a).join(',') || 'none'}`); }
        const rt = await retain(f.dis); check(L, 'Retain from held accepted -> dismissed_other_method', rt.statusCode === 200 && await dstate(f.dis) === 'dismissed_other_method', cm(rt));
        const g1 = await grantRow(f.del); const r1 = await resv(f.dis);
        check(L, `consumed-grant/commit record AFTER Retain: unchanged (grant ${JSON.stringify(g0)} -> ${JSON.stringify(g1)}; reservations ${JSON.stringify(r0)} -> ${JSON.stringify(r1)})`, JSON.stringify(g0) === JSON.stringify(g1) && r1.every((x: any) => x.c) && r1.length === r0.length, '');
        // can the student be released again by car today? fresh visit / fresh reserve / new guardian
        const g2 = await newGuardian(); const v2 = await post('/v1/visits', RCC, { sessionId: IDS.sessionOakEnhanced, laneId: 'L1', vehicleId: null, studentIds: [J] });
        note(`${L} fresh visit for retained student => ${cm(v2)}`); ANSWERS[`${L}:freshVisit`] = cm(v2).slice(0, 120);
        const b = await snap(); const rs = await reserveG(f.visit); const a = await snap();
        ANSWERS[`${L}:freshReserve`] = cm(rs).slice(0, 140);
        check(L, `fresh reserve-release for the retained student refused with no write (observed ${cm(rs)})`, rs.statusCode >= 400 && rs.statusCode < 500 && diff(b, a).length === 0, `diff=${diff(b, a).join(',')}`);
        if (v2.statusCode === 201 || v2.statusCode === 200) { const nv = String(v2.json().visitId ?? v2.json().id); await post(`/v1/visits/${nv}/guardian-arrival`, VER, { studentId: J, guardianUserId: g2 }).then((x: any) => { ANSWERS[`${L}:freshArrival`] = cm(x).slice(0, 140); note(`${L} guardian-arrival on fresh visit => ${cm(x)}`); }); }
        const recovered = (await dstate(f.dis)) !== 'dismissed_other_method' || rs.statusCode === 200;
        ANSWERS[`${L}`] = recovered ? 'RECOVERED' : 'NOT-RECOVERED (dismissed_other_method; car release refused)';
        check(L, 'student NOT recovered for car release', !recovered, ANSWERS[L]);
      });
    }
  }

  it('studentDateRelease: does a committed-then-held student block a fresh release in a SECOND session of the same date? (LEGACY staging: private DB drops the 0019 index and the second session is made active by DB write; with 0019 + assertOperationalSlot this state cannot be reached through the API)', async () => {
    const f = await committed('guardian'); await hold(f.dis);
    const s1 = await db().get(`SELECT CAST(school_date AS TEXT) AS d FROM dismissal_session WHERE id=?`, [IDS.sessionOakEnhanced]); const date = String(s1.d).slice(0, 10);
    // API truth first: a replacement session on the same date is refused by the app while the first is operational
    const apiTry = await post('/v1/sessions', ADM, { schoolId: IDS.schoolOak, schoolDate: date, mode: 'ENHANCED_SECURITY', policyRevision: 1 });
    note(`SDR second session via API while first active => ${cm(apiTry)}`); ANSWERS['sdr.apiSecondSession'] = cm(apiTry).slice(0, 100);
    let sid: string;
    if (apiTry.statusCode === 201) { sid = String(apiTry.json().id ?? apiTry.json().sessionId); const st = await post(`/v1/sessions/${sid}/start`, ADM, { expectedVersion: 1 }); ANSWERS['sdr.apiStart'] = cm(st).slice(0, 100); check('SDR', `second operational session on the same date refused at start (${cm(st)})`, st.statusCode === 409, cm(st)); }
    else { check('SDR', `second session on the same date refused at create (${cm(apiTry)})`, apiTry.statusCode >= 400, cm(apiTry)); sid = randomUUID(); await db().run(`INSERT INTO dismissal_session (id,tenant_id,school_id,school_date,mode,status,policy_revision,version) VALUES (?,?,?,?,'ENHANCED_SECURITY','draft',1,1)`, [sid, IDS.tenant, IDS.schoolOak, date]); }
    await db().run('DROP INDEX IF EXISTS dismissal_session_one_operational_date');
    await db().run(`UPDATE dismissal_session SET status='active' WHERE id=?`, [sid]);
    const o = await openVisit(sid); const g = await newGuardian();
    const arr = await post(`/v1/visits/${o.visit}/guardian-arrival`, VER, { studentId: J, guardianUserId: g });
    const rs = await post(`/v1/visits/${o.visit}/students/${J}/reserve-release`, RCC, { sessionId: sid, edgeEpoch: 1 });
    let blocked = rs.statusCode >= 400; let commitRes: any = null;
    if (rs.statusCode === 200) { commitRes = await post(`/v1/release-reservations/${rs.json().reservationId}/commit-consumption`, RCC, {}); blocked = commitRes.statusCode === 409; }
    ANSWERS['studentDateRelease'] = `arrival=${cm(arr).slice(0, 80)} reserve=${cm(rs).slice(0, 100)} commit=${commitRes ? cm(commitRes).slice(0, 100) : 'n/a'}`;
    check('SDR', `fresh release in the legacy second session is BLOCKED by studentDateRelease ALREADY_CONSUMED (commit kept after hold) (${ANSWERS['studentDateRelease']})`, blocked, ANSWERS['studentDateRelease']);
  });

  it('plain hold (no commit) -> return-to-class refused; Retain -> unavailable', async () => {
    await setMode('ENHANCED_SECURITY'); const f = await fixture('guardian');
    const h = await hold(f.dis); const r = await rtc(f.dis);
    check('H-plain', `plain hold: return-to-class from held refused (${cm(r)})`, h.statusCode === 200 && r.statusCode === 409 && await dstate(f.dis) === 'held', cm(r));
    const rt = await retain(f.dis); const rs = await reserveG(f.visit);
    check('H-plain', `plain hold -> Retain -> reserve refused (${cm(rs)})`, rt.statusCode === 200 && rs.statusCode >= 400 && rs.statusCode < 500, `${cm(rt)} | ${cm(rs)}`);
  });

  it('CONTROL: the supported recovery exists only BEFORE hold: committed+authorized -> return-to-class -> ready -> fresh release -> exactly ONE handed_over; old commit stays invalidated, old verification cannot be reused', async () => {
    const f = await committed('guardian', true);
    const r = await rtc(f.dis);
    if (routeAbsent(r)) { note('return-to-class absent at this target'); ANSWERS['recovery'] = 'N/A (route absent)'; return; }
    check('RTC-REC', `return-to-class 200 (${cm(r)})`, r.statusCode === 200, cm(r));
    const rows = await resv(f.dis); const old = rows.find((x: any) => String(x.id) === f.rid);
    check('RTC-REC', `old commit record: release_commit_id NULL, invalidated_release_commit_id=${f.commitId} (history kept) (${JSON.stringify(old)})`, !!old && !old.c && String(old.inv) === f.commitId, JSON.stringify(old));
    const st0 = await dstate(f.dis); ANSWERS['recovery.stateAfterRtc'] = st0; note(`RTC-REC state after return-to-class=${st0} (no DB staging; fresh reserve attempted directly)`);
    let staged = false;
    const ack = await post(`/v1/dismissals/${f.dis}/acknowledge-staging`, IDS.userOakTeacher, { expectedVersion: await dver(f.dis) });
    const rdy = await post(`/v1/dismissals/${f.dis}/ready`, IDS.userOakTeacher, { expectedVersion: await dver(f.dis) });
    ANSWERS['recovery.classroomRoutes'] = `acknowledge-staging ${cm(ack).slice(0, 60)} | ready ${cm(rdy).slice(0, 60)} | state=${await dstate(f.dis)}`; note(`RTC-REC ${ANSWERS['recovery.classroomRoutes']}`);
    if (await dstate(f.dis) !== 'ready_for_pickup') { staged = true; await db().run(`UPDATE student_dismissal SET state='ready_for_pickup' WHERE id=?`, [f.dis]); note('RTC-REC STAGED ready_for_pickup by DB write (classroom routes did not reach it)'); }
    const stale = await handoff(f.dis, f.visit, await dver(f.dis), String(f.vid));
    let rs2 = await reserveG(f.visit);
    ANSWERS['recovery.stagingNeeded'] = String(staged);
    check('RTC-REC', `fresh reserve after return-to-class (studentDateRelease does not block: old reservation no longer committed) ${cm(rs2)}`, rs2.statusCode === 200, cm(rs2));
    if (rs2.statusCode !== 200) return;
    const c2 = await post(`/v1/release-reservations/${rs2.json().reservationId}/commit-consumption`, RCC, {}); check('RTC-REC', `fresh commit ${cm(c2)}`, c2.statusCode === 200, cm(c2));
    const staleAfter = await handoff(f.dis, f.visit, await dver(f.dis), String(f.vid));
    check('RTC-REC', `old (pre-return) verification refused at handoff both before (${cm(stale)}) and after the new commit (${cm(staleAfter)})`, stale.statusCode >= 400 && staleAfter.statusCode >= 400, `${cm(stale)} ${cm(staleAfter)}`);
    const vr = await verify(f.visit, f.g); const h = await handoff(f.dis, f.visit, await dver(f.dis), String(vr.json().verificationId));
    const cf = await post(`/v1/dismissals/${f.dis}/confirm-physical-handoff`, RCC, { expectedVersion: await dver(f.dis), releaseCommitId: String(c2.json().releaseCommitId) });
    const ho = await count(`SELECT COUNT(*) AS c FROM student_dismissal WHERE student_id=? AND state='handed_over'`, [J]);
    check('RTC-REC', `fresh verify/handoff/confirm -> exactly one handed_over (${cm(vr)} ${cm(h)} ${cm(cf)}) handed_over=${ho}`, vr.statusCode < 300 && h.statusCode === 200 && cf.statusCode === 200 && ho === 1, `${cm(h)} ${cm(cf)}`);
    ANSWERS['recovery'] = `old commit invalidated; fresh release OK; handed_over=${ho}`;
  });

  it('ruling 2 / Q-RTC1 fail-closed only: after return-to-class a DIFFERENT delegate / the same consumed delegate cannot reserve or verify (no new authority)', async () => {
    const f = await committed('delegate', true); const r = await rtc(f.dis);
    if (routeAbsent(r)) { note('rtc absent'); return; }
    await db().run(`UPDATE student_dismissal SET state='ready_for_pickup' WHERE id=?`, [f.dis]);
    const b = await snap(); const rs = await reserveD(f.visit, f.del!); const a = await snap();
    check('Q-RTC1', `same (consumed) delegate re-reserve refused, no write (${cm(rs)})`, rs.statusCode >= 400 && rs.statusCode < 500 && diff(b, a).length === 0, `diff=${diff(b, a).join(',')}`);
    const b2 = await snap(); const vr = await verify(f.visit, f.del!); const a2 = await snap();
    check('Q-RTC1', `verification for the consumed delegate refused, no write (${cm(vr)})`, vr.statusCode >= 400 && vr.statusCode < 500 && diff(b2, a2).length === 0, `diff=${diff(b2, a2).join(',')}`);
    ANSWERS['Q-RTC1'] = `reserve ${cm(rs).slice(0, 90)} | verify ${cm(vr).slice(0, 90)}`;
  });
});
