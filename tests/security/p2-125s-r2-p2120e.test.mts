/** P2-125s add-on (P2-120e / Backend P2-123e): driver verification on a CONSUMED delegation grant after return-to-class.
 * PROBE_EXPECT=fixed    : must be refused 4xx with NO driver_verification / visit_party / idempotency (or any other) row written. Fails loud (exit 1).
 * PROBE_EXPECT=baseline : records the defect (201 + what it writes + leverage attempts); never exits 1. Use at a2227ecb to confirm the defect.
 * Local synthetic only. Do NOT treat a baseline run as a PASS; P2-123e is not closed until PROBE_EXPECT=fixed passes on 3 drivers. */
import { describe, it, before, after } from 'node:test';
import { randomUUID } from 'node:crypto';
import { DRIVER, FIXED, IDS, J, RCC, VER, REC, note, openCtx, closeCtx, db, cm, post, check, finding, na, snap, diff, refused, setMode, fixture, count, dver, dstate, newGuardian, setTag } from './r2-lib.mts';
setTag('P2120e');
const reserveD = (v: string, del: string, k = randomUUID()) => post(`/v1/delegations/${del}/reserve-release`, RCC, { studentId: J, sessionId: IDS.sessionOakEnhanced, visitId: v, authorizationRevision: 1, edgeEpoch: 1 }, k);
const verify = (v: string, person: string, k = randomUUID()) => post(`/v1/visits/${v}/driver-verifications`, VER, { driverPersonId: person, approvedMethod: 'staff_visual_id_check', authorizationRevision: 1, expectedVersion: 1 }, k);
const handoff = (dis: string, v: string, ver: number, vid: string, k = randomUUID()) => post(`/v1/dismissals/${dis}/handoff`, RCC, { expectedVersion: ver, visitId: v, verificationId: vid }, k);

async function consumedThenReturned() {
  await setMode('ENHANCED_SECURITY');
  const v = await fixture('delegate');
  const rs = await reserveD(v.visit, v.del!); if (rs.statusCode !== 200) throw new Error(`reserve ${cm(rs)}`);
  const rid = String(rs.json().reservationId);
  const c = await post(`/v1/delegations/${v.del}/commit-consumption`, RCC, { reservationId: rid }); if (c.statusCode !== 200) throw new Error(`commit ${cm(c)}`);
  const vr = await verify(v.visit, v.del!); if (vr.statusCode >= 300) throw new Error(`verify1 ${cm(vr)}`);
  const h = await handoff(v.dis, v.visit, 1, String(vr.json().verificationId)); if (h.statusCode !== 200) throw new Error(`handoff ${cm(h)}`);
  const rtc = await post(`/v1/dismissals/${v.dis}/return-to-class`, RCC, { expectedVersion: await dver(v.dis), reason: 'P2-120e probe return', responsibleStaffId: IDS.userOakTeacher });
  if (rtc.statusCode !== 200) throw new Error(`rtc ${cm(rtc)}`);
  return { ...v, rid, commitId: String(c.json().releaseCommitId), vid1: String(vr.json().verificationId) };
}

describe(`P2-125s P2-120e consumed-grant verification (${DRIVER}, ${FIXED ? 'fixed' : 'baseline'})`, { concurrency: 1 }, () => {
  before(openCtx);
  after(() => closeCtx('p2120e'));

  it('verification on CONSUMED grant after return-to-class: refuse with no write (fresh + replay) / baseline records the 201 and what it writes', async () => {
    const f = await consumedThenReturned();
    const grant = await db().get(`SELECT state, consumption_release_commit_id AS c, version FROM delegation WHERE id=?`, [f.del]);
    check('P2120e', 'setup: grant is consumed after return-to-class (history kept)', String(grant.state) === 'consumed' && !!grant.c, JSON.stringify(grant));
    const key = randomUUID();
    const before = await snap();
    const nVer0 = await count(`SELECT COUNT(*) AS c FROM driver_verification WHERE visit_id=?`, [f.visit]);
    const r = await verify(f.visit, f.del!, key);
    const after = await snap();
    const changed = diff(before, after);
    check('P2120e', `FRESH verification on consumed grant -> 4xx refusal, no driver_verification/visit_party/idempotency row written (observed ${cm(r)}; tables changed: ${changed.join(',') || 'none'})`, r.statusCode >= 400 && r.statusCode < 500 && changed.length === 0, `${cm(r)} changed=${changed}`, { expectGapAtControl: true });
    const written = await db().all(`SELECT * FROM driver_verification WHERE visit_id=? ORDER BY 1`, [f.visit]);
    const wrote = written.length - nVer0;
    note(`WRITE-INVENTORY status=${r.statusCode} new_driver_verification_rows=${wrote} tables_changed=${changed.join(',')}`);
    REC['P2120e'].inventory = { status: r.statusCode, changed, newVerificationRows: wrote, bodyKeys: Object.keys(r.json() ?? {}) };
    // REPLAY (same key)
    const b2 = await snap(); const rp = await verify(f.visit, f.del!, key); const a2 = await snap();
    check('P2120e', `REPLAY same key -> still 4xx (or in baseline the cached 201 replay) and no further write (observed ${cm(rp)}, diff ${diff(b2, a2).join(',') || 'none'})`, rp.statusCode >= 400 && rp.statusCode < 500 && diff(b2, a2).length === 0, `${cm(rp)} diff=${diff(b2, a2)}`, { expectGapAtControl: true });
    // FRESH again with a new key
    const b3 = await snap(); const rf = await verify(f.visit, f.del!); const a3 = await snap();
    check('P2120e', `FRESH second key -> 4xx, no write (observed ${cm(rf)}, diff ${diff(b3, a3).join(',') || 'none'})`, rf.statusCode >= 400 && rf.statusCode < 500 && diff(b3, a3).length === 0, `${cm(rf)} diff=${diff(b3, a3)}`, { expectGapAtControl: true });

    // ---- leverage analysis (only meaningful if the defect is present) ----
    if (r.statusCode === 200 || r.statusCode === 201) {
      const vrow = written.find((w: any) => String(w.id) === String(r.json().verificationId)) ?? written[written.length - 1];
      note(`LEVERAGE new verification row: person_ref=${vrow?.person_ref} visit_id=${vrow?.visit_id} bound_to_grant_consumed=true (columns=${Object.keys(vrow ?? {}).join(',')})`);
      const vidNew = String(r.json().verificationId);
      // L1: no change to grant / party / dismissal
      const g2 = await db().get(`SELECT state, consumption_release_commit_id AS c, version FROM delegation WHERE id=?`, [f.del]);
      const party = await db().all(`SELECT guardian_user_id, delegation_id, source FROM visit_party WHERE visit_id=?`, [f.visit]);
      finding('P2120e', 'LEVERAGE-1 grant unchanged by the accepted verification (still consumed, same commit)', String(g2.state) === 'consumed' && g2.c === grant.c && Number(g2.version) === Number(grant.version), JSON.stringify(g2));
      finding('P2120e', 'LEVERAGE-1b visit_party unchanged (still the delegate; no relabel)', party.length === 1 && party[0].delegation_id === f.del && party[0].guardian_user_id == null, JSON.stringify(party));
      // L2: use the accepted verification in a handoff (dismissal set ready as ordinary staging would): must be refused
      await db().run(`UPDATE student_dismissal SET state='ready_for_pickup' WHERE id=?`, [f.dis]);
      const bh = await snap();
      const h2 = await handoff(f.dis, f.visit, await dver(f.dis), vidNew);
      const ah = await snap();
      finding('P2120e', `LEVERAGE-2 handoff using the accepted verification is refused with no write (observed ${cm(h2)})`, h2.statusCode >= 400 && diff(bh, ah).length === 0, `${cm(h2)} diff=${diff(bh, ah)}`);
      const rs2 = await reserveD(f.visit, f.del!);
      finding('P2120e', `LEVERAGE-3 delegate reserve on consumed grant refused (observed ${cm(rs2)})`, rs2.statusCode >= 400, cm(rs2));
      // L4: guardian takeover (consumed grant = dead, reservations expired by RTC, commit invalidated) then guardian path; stale delegate verification must not authorize
      const tk = await post(`/v1/visits/${f.visit}/guardian-takeover`, VER, { studentId: J, guardianUserId: f.g });
      note(`LEVERAGE-4 takeover after return ${cm(tk)}`);
      if (tk.statusCode === 200) {
        const rg = await post(`/v1/visits/${f.visit}/students/${J}/reserve-release`, RCC, { sessionId: IDS.sessionOakEnhanced, edgeEpoch: 1 });
        const cg = rg.statusCode === 200 ? await post(`/v1/release-reservations/${rg.json().reservationId}/commit-consumption`, RCC, {}) : rg;
        note(`LEVERAGE-4 guardian reserve ${cm(rg)} commit ${cm(cg)}`);
        if (cg.statusCode === 200) {
          for (const [lbl, vid] of [['accepted-consumed-grant verification', vidNew], ['original pre-return verification', f.vid1]] as const) {
            const bs = await snap();
            const hs = await handoff(f.dis, f.visit, await dver(f.dis), vid);
            const as_ = await snap();
            finding('P2120e', `LEVERAGE-4 guardian handoff with stale delegate-bound ${lbl} is refused (no relabel/reuse), no write (observed ${cm(hs)})`, hs.statusCode >= 400 && diff(bs, as_).length === 0, `${cm(hs)} diff=${diff(bs, as_)}`);
          }
          check('P2120e', 'LEVERAGE-4 student not handed_over through a stale verification', (await dstate(f.dis)) !== 'handed_over', await dstate(f.dis));
        } else na('P2120e', 'LEVERAGE-4 guardian handoff', `guardian reserve/commit not 200 (${cm(rg)} ${cm(cg)})`);
      } else na('P2120e', 'LEVERAGE-4', `takeover not 200 (${cm(tk)})`);
    } else {
      na('P2120e', 'leverage analysis', 'defect not present (verification refused); nothing written');
    }
  });

  it('class variants: revoked grant / ended window verification (observation: same defect class?)', async () => {
    await setMode('ENHANCED_SECURITY');
    // revoked grant, no return-to-class
    const a = await fixture('delegate'); await db().run(`UPDATE delegation SET state='revoked' WHERE id=?`, [a.del]);
    const ba = await snap(); const ra = await verify(a.visit, a.del!); const aa = await snap();
    finding('P2120e', `variant revoked grant: verification refused, no write (observed ${cm(ra)}, diff ${diff(ba, aa).join(',') || 'none'})`, ra.statusCode >= 400 && ra.statusCode < 500 && diff(ba, aa).length === 0, `${cm(ra)} diff=${diff(ba, aa)}`);
    // window ended
    const b = await fixture('delegate'); await db().run(`UPDATE delegation SET window_end=? WHERE id=?`, [new Date(Date.now() - 1000).toISOString(), b.del]);
    const bb = await snap(); const rb = await verify(b.visit, b.del!); const ab = await snap();
    finding('P2120e', `variant ended window: verification refused, no write (observed ${cm(rb)}, diff ${diff(bb, ab).join(',') || 'none'})`, rb.statusCode >= 400 && rb.statusCode < 500 && diff(bb, ab).length === 0, `${cm(rb)} diff=${diff(bb, ab)}`);
    // consumed grant WITHOUT return-to-class (handed_over) verification
    const c = await fixture('delegate'); const rs = await reserveD(c.visit, c.del!);
    await post(`/v1/delegations/${c.del}/commit-consumption`, RCC, { reservationId: String(rs.json().reservationId) });
    const v1 = await verify(c.visit, c.del!);
    check('P2120e', 'variant consumed grant before handoff (normal Enhanced flow): verification accepted', v1.statusCode === 200 || v1.statusCode === 201, cm(v1));
  });
});
