/** P2-125s5 k-b (RG Security, Mon 2026-11-23 CT): raw-SQL audit emitters outside the C10 runtime guard (Coordinator question). Local synthetic only. No product code.
 * W1 return-to-class (dismissalService.ts:984, before_state = JSON.stringify(SELECT * FROM student_dismissal)): today's keys/value classes;
 *    then schema drift (a new column added in this throwaway db) and a free-text column (hold_reason) set on the row -> are they copied into audit?
 * W2 guardian takeover (guardianArrivalService.ts:425, before/after = loadParty explicit column list): today's keys; drift column on visit_party -> copied?
 * W3 driver verification (verificationService.ts:107): client evidenceReference -> audit_event.reason verbatim?
 * W4 every audit_event row written in this db: which rows would the C10 runtime guard refuse (26 keys), and which a core guard
 *    (26 minus id-reference keys guardianUserId/guardian_user_id and permissions) would refuse. */
import { describe, it, before, after } from 'node:test';
import { randomUUID } from 'node:crypto';
import { DRIVER, ROOT, IDS, J, RCC, VER, SESS, REC, setTag, note, openCtx, closeCtx, db, cm, post, check, finding, setMode, fixture, dver, openSession, openVisit, freshDate, newGuardian } from '../r2-lib.mts';
setTag('RAW');
const M = await import(`${ROOT}/src/util/auditEvent.ts`);
const pj = (v: any) => (v == null ? null : typeof v === 'string' ? (() => { try { return JSON.parse(v); } catch { return v; } })() : v);
const norm = (k: string) => k.replace(/[^a-z0-9]/gi, '').toLowerCase();
const ALL = new Set<string>([...M.FORBIDDEN_AUDIT_PAYLOAD_KEYS].map(norm));
const IDREF = new Set(['guardianuserid', 'permissions']);
const CORE = new Set([...ALL].filter((k) => !IDREF.has(k)));
const keysDeep = (o: any): string[] => (o && typeof o === 'object' ? Object.entries(o).flatMap(([k, v]) => [k, ...keysDeep(v)]) : []);
const MARK = `S5RAW${randomUUID().slice(0, 6)}`;

async function authorizedRound() {
  const { sid } = await openSession(freshDate(Date.UTC(2044, 0, 1))); const { visit, dis } = await openVisit(sid); const g = await newGuardian();
  await post(`/v1/visits/${visit}/guardian-arrival`, VER, { studentId: J, guardianUserId: g });
  const rs = await post(`/v1/visits/${visit}/students/${J}/reserve-release`, RCC, { sessionId: sid, edgeEpoch: 1 }); if (rs.statusCode !== 200) throw new Error(`reserve ${cm(rs)}`);
  const c = await post(`/v1/release-reservations/${rs.json().reservationId}/commit-consumption`, RCC, {}); if (c.statusCode !== 200) throw new Error(`commit ${cm(c)}`);
  const vv = Number((await db().get(`SELECT version FROM vehicle_visit WHERE id=?`, [visit])).version);
  const vr = await post(`/v1/visits/${visit}/driver-verifications`, VER, { driverPersonId: g, approvedMethod: 'staff_visual_id_check', authorizationRevision: 1, expectedVersion: vv, evidenceReference: `${MARK} DL D1234567 call 555-0100 ${MARK}@synthetic.invalid` });
  if (vr.statusCode >= 300) throw new Error(`verify ${cm(vr)}`);
  const h = await post(`/v1/dismissals/${dis}/handoff`, RCC, { expectedVersion: await dver(dis), visitId: visit, verificationId: String(vr.json().verificationId) }); if (h.statusCode !== 200) throw new Error(`handoff ${cm(h)} ${String(h.body).slice(0, 160)}`);
  return { sid, visit, dis, g, verificationId: String(vr.json().verificationId) };
}
const rtc = async (dis: string) => post(`/v1/dismissals/${dis}/return-to-class`, RCC, { expectedVersion: await dver(dis), reason: `${MARK} rtc reason`, responsibleStaffId: IDS.userOakTeacher });
const rtcRow = async (dis: string) => db().get(`SELECT before_state, after_state, reason FROM audit_event WHERE action='dismissal_return_to_class' AND entity_id=?`, [dis]);

describe(`P2-125s5 raw-SQL whole-row audit emitters [${DRIVER}/${process.env.PROBE_EXPECT ?? 'fixed'}]`, () => {
  before(async () => { await openCtx(); });
  after(async () => { await closeCtx('s5-rawrow'); });

  it('W1/W3 return-to-class whole-row snapshot + verification evidenceReference', async () => {
    const f = await authorizedRound(); const r = await rtc(f.dis); if (r.statusCode !== 200) throw new Error(`rtc ${cm(r)} ${String(r.body).slice(0, 200)}`);
    const row = await rtcRow(f.dis); const b = pj(row.before_state); const keys = Object.keys(b ?? {}).sort();
    note(`W1 today before_state keys=${keys.join(',')} after_state keys=${Object.keys(pj(row.after_state) ?? {}).sort().join(',')}`);
    const bv = JSON.stringify(b); const bvNoUuid = bv.replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, '<uuid>'); const freeText = Object.entries(b ?? {}).filter(([k, v]) => /reason|disposition/.test(k) && v != null).map(([k]) => k); const today = /@|\d{3}[-\s]\d{4}|synthetic/.test(bvNoUuid) || freeText.length > 0 || keysDeep(b).some((k) => CORE.has(norm(k)));
    check('W1', `return-to-class before_state today: ids/states/versions/nulls only, no contact/token value or core-denylist key (keys=${keys.length}; free-text columns present in schema: hold_reason, retain_safe_disposition, hold_disposition; non-null today: ${freeText.join(',') || 'none'})`, !today, bvNoUuid.slice(0, 300));
    note(`W1 audit.reason carries client free text verbatim: ${String(row.reason).includes(MARK)} (C9 class, policy)`); (REC.W1 ??= { steps: [] }).todayKeys = keys;
    // drift: new column + free text on the row
    await db().exec(`ALTER TABLE student_dismissal ADD COLUMN s5_guardian_email TEXT`);
    const f2 = await authorizedRound();
    await db().run(`UPDATE student_dismissal SET s5_guardian_email=?, hold_reason=?, retain_safe_disposition=? WHERE id=?`, [`${MARK}.drift@synthetic.invalid`, `${MARK} custody note 555-0100`, `${MARK} sd`, f2.dis]);
    const r2 = await rtc(f2.dis); const row2 = await rtcRow(f2.dis); const b2 = pj(row2?.before_state) ?? {};
    const carriedNew = 's5_guardian_email' in b2 && String(b2.s5_guardian_email).includes(MARK); const carriedFree = String(b2.hold_reason ?? '').includes(MARK);
    note(`W1 drift: rtc ${cm(r2)}; new column copied=${carriedNew}; hold_reason free text copied=${carriedFree}; retain_safe_disposition copied=${String(b2.retain_safe_disposition ?? '').includes(MARK)}`);
    (REC.W1 ??= { steps: [] }).drift = { status: r2.statusCode, carriedNew, carriedFree };
    finding('NF-27', `return-to-class audit before_state is SELECT * (dismissalService.ts:984): a column added later, or a free-text column on the row, is copied into audit (newColumn=${carriedNew}, hold_reason=${carriedFree})`, !carriedNew && !carriedFree, `would C10 runtime guard catch s5_guardian_email? ${(() => { try { M.assertNoForbiddenAuditPayload(b2); return 'no'; } catch { return 'yes'; } })()}`);
    // W3
    const vrow = await db().get(`SELECT reason FROM audit_event WHERE action='driver_verification.recorded' AND entity_id=?`, [f.verificationId]);
    const ev = String(vrow?.reason ?? ''); const evHit = ev.includes(MARK);
    note(`W3 driver_verification.recorded audit.reason = client evidenceReference verbatim: ${evHit} (len ${ev.length}; contains email-like ${/@/.test(ev)}, phone-like ${/555-0100/.test(ev)})`);
    finding('NF-28', `driver verification evidenceReference (free text, no format/length/contact guard) is stored verbatim in audit_event.reason (verificationService.ts:107-121): ${evHit}`, !evHit);
  });

  it('W2 guardian takeover snapshot (explicit columns)', async () => {
    await setMode('ENHANCED_SECURITY'); await db().exec(`ALTER TABLE visit_party ADD COLUMN s5_contact TEXT`);
    const f = await fixture('delegate');
    const r = await post(`/v1/delegations/${f.del}/reserve-release`, RCC, { studentId: J, sessionId: SESS, visitId: f.visit, authorizationRevision: 1, edgeEpoch: 1 });
    await db().run(`UPDATE delegation SET state='revoked' WHERE id=?`, [f.del]);
    await db().run(`UPDATE release_reservation SET expires_at=? WHERE id=?`, [new Date(Date.now() - 1500).toISOString(), r.json().reservationId]);
    await db().run(`UPDATE visit_party SET s5_contact=? WHERE visit_id=? AND student_id=?`, [`${MARK}.vp@synthetic.invalid`, f.visit, J]);
    const t = await post(`/v1/visits/${f.visit}/guardian-takeover`, VER, { studentId: J, guardianUserId: f.g });
    const row = await db().get(`SELECT before_state, after_state FROM audit_event WHERE action='visit_party.guardian_takeover' AND entity_id IN (SELECT CAST(id AS TEXT) FROM visit_party WHERE visit_id=?)`, [f.visit]);
    const b = pj(row?.before_state) ?? {}, a = pj(row?.after_state) ?? {};
    const keys = [...new Set([...Object.keys(b), ...Object.keys(a)])].sort(); const drift = JSON.stringify(row ?? {}).includes(MARK);
    note(`W2 takeover ${cm(t)} keys=${keys.join(',')} driftColumnCopied=${drift} guard26WouldRefuse=${(() => { try { M.assertNoForbiddenAuditPayload(b); M.assertNoForbiddenAuditPayload(a); return false; } catch { return true; } })()}`);
    (REC.W2 ??= { steps: [] }).keys = keys;
    check('W2', `takeover: 200, explicit column list (no drift column, no contact/token value, no core-denylist key) keys=${keys.join(',')}`, t.statusCode === 200 && !!row && !drift && !keysDeep({ b, a }).some((k) => CORE.has(norm(k))), String(t.body).slice(0, 200));
  });

  it('W4 all audit_event rows in this db vs runtime-26 and core guard', async () => {
    const rows = await db().all(`SELECT action, before_state, after_state FROM audit_event`);
    const by26: Record<string, Set<string>> = {}, byCore: Record<string, Set<string>> = {};
    for (const r of rows) for (const k of keysDeep({ b: pj(r.before_state), a: pj(r.after_state) })) {
      if (ALL.has(norm(k))) (by26[r.action] ??= new Set()).add(k); if (CORE.has(norm(k))) (byCore[r.action] ??= new Set()).add(k);
    }
    const f = (o: any) => Object.entries(o).map(([a, s]: any) => `${a}:${[...s].join('/')}`).join(' ; ');
    note(`W4 rows=${rows.length} 26-guard would refuse: ${f(by26) || 'none'}`); note(`W4 core guard would refuse: ${f(byCore) || 'none'}`);
    (REC.W4 ??= { steps: [] }).by26 = Object.fromEntries(Object.entries(by26).map(([a, s]) => [a, [...s]])); REC.W4.byCore = Object.fromEntries(Object.entries(byCore).map(([a, s]) => [a, [...s]]));
    check('W4', `core guard (26 minus guardianUserId/guardian_user_id/permissions) refuses no audit row written today (${Object.keys(byCore).length})`, Object.keys(byCore).length === 0, f(byCore));
  });
});
