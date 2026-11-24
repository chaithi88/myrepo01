/** P2-125s6 (RG Security, Mon 2026-11-23 CT) party-route C11 recheck: reserveVisitRelease canonicalizes studentId AND visitId from the
 * visit_student row on the DB write and on the release.reserve audit row. Probe: UPPER / Mixed student path id and UPPER / Mixed visit
 * path id on a synthetic HEX student (seed ids are all digits). Checks: 200, release_reservation.student_id/visit_id canonical, audit
 * after_state studentId/visitId canonical, no UPPER uuid in any new audit row, same-key replay (same casing and lower-case path) returns the
 * same reservation with no write. Commit with UPPER reservation id is recorded separately (E7 OBS-9, known open). No product code. */
import { describe, it, before, after } from 'node:test';
import { randomUUID } from 'node:crypto';
import { DRIVER, IDS, J, RCC, VER, OAK, setTag, note, openCtx, closeCtx, db, cm, post, check, finding, setMode, count, snap, diff, newGuardian } from '../r2-lib.mts';
setTag('C11');
const SESS = IDS.sessionOakEnhanced;
const X = 'abcdefab-cdef-4abc-8def-abcdefabcd06';
const js = (r: any) => { try { return r.json(); } catch { return {}; } };
const mixed = (s: string) => s.split('').map((c, i) => (i % 2 ? c.toUpperCase() : c)).join('');
const UUID_ANY = /[0-9A-Fa-f]{8}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{12}/g;
const hasUpperUuid = (t: string) => (t.match(UUID_ANY) ?? []).some((u) => /[A-F]/.test(u));
const pj = (v: any) => (v == null ? null : typeof v === 'string' ? (() => { try { return JSON.parse(v); } catch { return v; } })() : v);
async function mkStudentX() { const j = await db().get(`SELECT classroom_id FROM student WHERE id=?`, [J]);
  await db().run(`INSERT INTO student (id, tenant_id, school_id, external_id, display_name, classroom_id) VALUES (?,?,?,?,?,?)`, [X, IDS.tenant, OAK, 'SYN-S6-X', 'S6 Hex Synthetic', j.classroom_id]); }
async function guardianVisitX() {
  await db().run(`DELETE FROM release_reservation WHERE student_id=?`, [X]); await db().run(`DELETE FROM student_dismissal WHERE student_id=?`, [X]);
  let visit = randomUUID(); while (!/[a-f]/.test(visit)) visit = randomUUID(); const dis = randomUUID(), g = await newGuardian(X);
  await db().run(`INSERT INTO vehicle_visit (id,tenant_id,school_id,session_id,lane_id,state,version) VALUES (?,?,?,?,'L1','queued',1)`, [visit, IDS.tenant, OAK, SESS]);
  await db().run(`INSERT INTO visit_student (visit_id,student_id) VALUES (?,?)`, [visit, X]);
  await db().run(`INSERT INTO student_dismissal (id,tenant_id,school_id,session_id,student_id,visit_id,state,version) VALUES (?,?,?,?,?,?,'ready_for_pickup',1)`, [dis, IDS.tenant, OAK, SESS, X, visit]);
  const r = await post(`/v1/visits/${visit}/guardian-arrival`, VER, { studentId: X, guardianUserId: g }); if (r.statusCode !== 200) throw new Error(`arrival ${cm(r)}`);
  return { visit, dis, g };
}
const resP = (v: string, stu: string, k = randomUUID()) => post(`/v1/visits/${v}/students/${stu}/reserve-release`, RCC, { sessionId: SESS, edgeEpoch: 1 }, k);
describe(`P2-125s6 C11 party route [${DRIVER}/${process.env.PROBE_EXPECT ?? 'fixed'}]`, { concurrency: 1 }, () => {
  before(async () => { await openCtx(); await setMode('ENHANCED_SECURITY'); await mkStudentX(); });
  after(async () => { await closeCtx('s6-c11'); });
  const cases: [string, (s: string) => string, (v: string) => string][] = [
    ['student UPPER / visit lower', (s) => s.toUpperCase(), (v) => v],
    ['student Mixed / visit lower', mixed, (v) => v],
    ['student lower / visit UPPER', (s) => s, (v) => v.toUpperCase()],
    ['student UPPER / visit UPPER', (s) => s.toUpperCase(), (v) => v.toUpperCase()],
    ['student Mixed / visit Mixed', mixed, mixed],
  ];
  for (const [label, sf, vf] of cases) it(label, async () => {
    const f = await guardianVisitX(); const a0 = await count(`SELECT COUNT(*) AS c FROM audit_event`); const k = randomUUID();
    const r = await resP(vf(f.visit), sf(X), k); const rid = String(js(r).reservationId ?? '');
    const row = r.statusCode === 200 ? await db().get(`SELECT student_id, visit_id FROM release_reservation WHERE id=?`, [rid]) : null;
    const aud = r.statusCode === 200 ? await db().get(`SELECT entity_id, after_state FROM audit_event WHERE action='release.reserve' AND entity_id=?`, [rid]) : null;
    const after = pj(aud?.after_state) ?? {}; const fresh = (await db().all(`SELECT entity_id, before_state, after_state FROM audit_event`)).slice(a0);
    const upper = fresh.filter((x: any) => hasUpperUuid(`${x.entity_id} ${x.before_state ?? ''} ${x.after_state ?? ''}`));
    check(label, `reserve ${cm(r)} want 200`, r.statusCode === 200, String(r.body).slice(0, 200));
    check(label, `release_reservation row canonical (student_id=${row?.student_id} visit_id=${row?.visit_id})`, String(row?.student_id) === X && String(row?.visit_id) === f.visit);
    check(label, `release.reserve audit after_state canonical (studentId=${after.studentId} visitId=${after.visitId}); new audit rows with an UPPER uuid: ${upper.length}`, after.studentId === X && after.visitId === f.visit && upper.length === 0, JSON.stringify(upper).slice(0, 300));
    const rs = js(r); note(`${label} response keys=${Object.keys(rs).join(',')} studentId=${rs.studentId} visitId=${rs.visitId}`);
    if ('studentId' in rs || 'visitId' in rs) check(label, `response ids canonical (studentId=${rs.studentId} visitId=${rs.visitId})`, (rs.studentId === undefined || rs.studentId === X) && (rs.visitId === undefined || rs.visitId === f.visit));
    for (const [lab, v, s] of [['same casing', vf(f.visit), sf(X)], ['lower-case path', f.visit, X]] as const) {
      const b = await snap(); const rp = await resP(v, s, k); const d = diff(b, await snap());
      const eff = d.filter((t) => !t.startsWith('idempotency_record('));
      check(label, `replay same key (${lab}) -> ${cm(rp)} same reservationId, no domain/audit write (diff=${d.join(',') || 'none'})`, rp.statusCode === 200 && String(js(rp).reservationId) === rid && eff.length === 0);
      if (lab === 'lower-case path') finding('C11-OBS-1', `re-cased same-key retry adds no idempotency_record (route target register.ts:1502 uses client-cased params) [${label}]`, d.length === 0, d.join(','));
    }
  });
  it('info: commit with UPPER reservation id (E7 OBS-9, known open)', async () => {
    const f = await guardianVisitX(); const r = await resP(f.visit, X); const rid = String(js(r).reservationId);
    const c = await post(`/v1/release-reservations/${rid.toUpperCase()}/commit-consumption`, RCC, {});
    const aud = await db().get(`SELECT entity_id, after_state FROM audit_event WHERE action='release.commit' AND entity_id=?`, [rid]);
    note(`E7 OBS-9 info: commit UPPER rid -> ${cm(c)}; release.commit audit row with canonical entity=${!!aud}`);
    finding('E7-OBS-9', `commit-consumption with an UPPER reservation id returns 2xx with canonical audit (${cm(c)})`, c.statusCode === 200 && !!aud);
  });
});
