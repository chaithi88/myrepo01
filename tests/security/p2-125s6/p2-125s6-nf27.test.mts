/** P2-125s6 (RG Security, Mon 2026-11-23 CT) NF-27 recheck: return-to-class audit before_state is the explicit 7-column allowlist.
 * Live: a released dismissal with every free-text / staff column set to a marker AND a brand-new column added in this throwaway db
 * (future schema drift) -> RTC -> before_state keys == exactly {id,session_id,student_id,visit_id,state,version,release_commit_id}, no marker
 * value anywhere in before/after; after_state keys == the 4 pinned keys. Local synthetic only. No product code. */
import { describe, it, before, after } from 'node:test';
import { randomUUID } from 'node:crypto';
import { DRIVER, IDS, J, RCC, VER, setTag, note, openCtx, closeCtx, db, cm, post, check, dver, openSession, openVisit, freshDate, newGuardian } from '../r2-lib.mts';
setTag('NF27');
const WANT = ['id', 'session_id', 'student_id', 'visit_id', 'state', 'version', 'release_commit_id'].sort();
const WANT_AFTER = ['state', 'releaseCommitId', 'responsibleStaffId', 'invalidatedVerificationIds'].sort();
const pj = (v: any) => (v == null ? null : typeof v === 'string' ? (() => { try { return JSON.parse(v); } catch { return v; } })() : v);
const MARK = `S6NF27${randomUUID().slice(0, 6)}`;
async function authorizedRound() {
  const { sid } = await openSession(freshDate(Date.UTC(2052, 0, 1))); const { visit, dis } = await openVisit(sid); const g = await newGuardian();
  await post(`/v1/visits/${visit}/guardian-arrival`, VER, { studentId: J, guardianUserId: g });
  const rs = await post(`/v1/visits/${visit}/students/${J}/reserve-release`, RCC, { sessionId: sid, edgeEpoch: 1 }); if (rs.statusCode !== 200) throw new Error(`reserve ${cm(rs)}`);
  const c = await post(`/v1/release-reservations/${rs.json().reservationId}/commit-consumption`, RCC, {}); if (c.statusCode !== 200) throw new Error(`commit ${cm(c)}`);
  const vv = Number((await db().get(`SELECT version FROM vehicle_visit WHERE id=?`, [visit])).version);
  const vr = await post(`/v1/visits/${visit}/driver-verifications`, VER, { driverPersonId: g, approvedMethod: 'staff_visual_id_check', expectedVersion: vv }); if (vr.statusCode >= 300) throw new Error(`verify ${cm(vr)}`);
  const h = await post(`/v1/dismissals/${dis}/handoff`, RCC, { expectedVersion: await dver(dis), visitId: visit, verificationId: String(vr.json().verificationId) }); if (h.statusCode !== 200) throw new Error(`handoff ${cm(h)}`);
  return { sid, visit, dis, g };
}
const rtc = async (dis: string) => post(`/v1/dismissals/${dis}/return-to-class`, RCC, { expectedVersion: await dver(dis), reason: 'synthetic return to class', responsibleStaffId: IDS.userOakTeacher });
const row = (dis: string) => db().get(`SELECT before_state, after_state FROM audit_event WHERE action='dismissal_return_to_class' AND entity_id=?`, [dis]);
describe(`P2-125s6 NF-27 [${DRIVER}/${process.env.PROBE_EXPECT ?? 'fixed'}]`, { concurrency: 1 }, () => {
  before(openCtx);
  after(async () => { await closeCtx('s6-nf27'); });
  it('plain RTC: exactly the 7 allowlisted keys', async () => {
    const f = await authorizedRound(); const r = await rtc(f.dis); const a = await row(f.dis); const b = pj(a?.before_state) ?? {}; const af = pj(a?.after_state) ?? {};
    const keys = Object.keys(b).sort(); note(`plain keys=${keys.join(',')} after=${Object.keys(af).sort().join(',')}`);
    check('P', `rtc ${cm(r)} 200; before_state keys == 7-col allowlist (${keys.length}: ${keys.join(',')})`, r.statusCode === 200 && JSON.stringify(keys) === JSON.stringify(WANT));
    check('P', `before_state values are the live row (id/session/student/visit match)`, b.id === f.dis && String(b.session_id) === f.sid && String(b.student_id) === J && String(b.visit_id) === f.visit);
    check('P', `after_state keys == 4 pinned keys (${Object.keys(af).sort().join(',')})`, JSON.stringify(Object.keys(af).sort()) === JSON.stringify(WANT_AFTER));
  });
  it('drift: free-text + staff columns set and a NEW column added -> none copied', async () => {
    await db().exec(`ALTER TABLE student_dismissal ADD COLUMN s6_future_contact TEXT`);
    const f = await authorizedRound();
    const cols = (await db().all(DRIVER === 'sqljs' ? `SELECT name AS c FROM pragma_table_info('student_dismissal')` : `SELECT column_name AS c FROM information_schema.columns WHERE table_name='student_dismissal'`)).map((x: any) => String(x.c));
    const textCols = ['hold_reason', 'retain_safe_disposition', 'hold_disposition', 's6_future_contact'].filter((c) => cols.includes(c));
    for (const c of textCols) await db().run(`UPDATE student_dismissal SET ${c}=? WHERE id=?`, [`${MARK} ${c} 555-0100 x@synthetic.invalid`, f.dis]);
    for (const c of ['held_responsible_staff_id', 'retain_responsible_staff_id'].filter((x) => cols.includes(x))) await db().run(`UPDATE student_dismissal SET ${c}=? WHERE id=?`, [IDS.userOakTeacher, f.dis]);
    const r = await rtc(f.dis); const a = await row(f.dis); const b = pj(a?.before_state) ?? {}; const keys = Object.keys(b).sort();
    const leak = JSON.stringify(a ?? {}).includes(MARK);
    note(`drift textCols set=${textCols.join(',')} rtc=${cm(r)} keys=${keys.join(',')} markerLeak=${leak}`);
    check('D', `rtc ${cm(r)} 200; before_state keys still exactly the 7 (${keys.join(',')}); no marker from ${textCols.join('/')} anywhere in the audit row; no *_staff_id copied`, r.statusCode === 200 && JSON.stringify(keys) === JSON.stringify(WANT) && !leak && !keys.some((k) => /staff/.test(k)), JSON.stringify(b).slice(0, 300));
  });
});
