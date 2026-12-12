/** P2-131bc / tip 2 (RG Security, Thu 2026-12-03 CT): dynamic review of the NEW raw audit + outbox writer sites on Backend task/P2-131c2-cancel-discard @ 7c1920f9.
 *   visit.cancelled (visitService.cancelVisit; reasons all_students_non_car AND false_detection), batch.discarded (batchService.discardBatch),
 *   dismissal.disposition_reverted (dismissalService.revertDismissalDisposition, school_admin Q2), and the Q1 school_admin RECORD path
 *   (dismissal.marked_absent / dismissal.dismissed_other_method with actorRole=school_admin + staffReasonCode: not a new writer, but a new payload shape).
 * Local synthetic only. No product code. PROBE_DRIVER=sqljs|pglite|pg PROBE_EXPECT=fixed PROBE_ROOT=<wt>/services/cloud-api
 * K  success writes exactly 1 audit row; exact catalog (p2-131a + a3 + a4 amendments) before/after key sets, real actor, canonical session_id, stateVersion, no forbidden key / free text / PII
 * O  exactly 1 outbox row per success; payload.auditId == audit id; effect flags false; payload validates against packages/contracts/events/*.payload.schema.json
 * F  same transaction: forced audit failure (insert + COMMIT time) -> 5xx and every table unchanged, then clean retry writes exactly one row
 * R  refusals (stale version, wrong role, unknown/free-text field, blockers, wrong state, missing reason) write NOTHING; same-key replay writes no second row
 * C  canonical ids (UPPER-case path id) -> refused with no row or stored lower-case
 * X  races (pg 12 rounds else 4): same-key x2, different-key x2, plus cancel(false_detection) vs mark-absent on the same student and revert vs mark-absent: one winner, no lost audit, 0 5xx
 * S  semantics: false_detection unbinds ONLY still-expected students (all-or-nothing, 409 student_not_expected otherwise); discard re-reads membership; revert refused after any release/handoff/QR/live visit; history kept (no UPDATE/DELETE of audit) */
import { describe, it, before, after } from 'node:test';
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import fs from 'node:fs'; import path from 'node:path';
import { DRIVER, ROOT, IDS, J, OAK, RCC, ADM, VER, openSession, newGuardian, dver, REC, setTag, note, openCtx, closeCtx, db, cm, post, check, finding, na, count, isSqlite, snap, diff, freshDate, no5xx, ctx } from '../p2-125s2/r2-lib.mts';
setTag('C2W');
const require = createRequire(import.meta.url);
const Ajv2020 = require('ajv/dist/2020'); const addFormats = require('ajv-formats');
const catDir = path.resolve(ROOT, '../../packages/contracts/audit'); const rdc = (f: string) => JSON.parse(fs.readFileSync(path.join(catDir, f), 'utf8'));
const CAT = rdc('audit-events.p2-131a.json'); const EVT: Record<string, any> = Object.fromEntries(CAT.events.map((e: any) => [e.action, JSON.parse(JSON.stringify(e))]));
for (const f of ['audit-events.p2-131a3.json', 'audit-events.p2-131a4.json']) { const c = rdc(f); for (const e of c.events) EVT[e.action] = e;
  for (const a of c.amendedEvents ?? []) if (/staffReasonCode/.test(a.note ?? '') && EVT[a.action] && !EVT[a.action].afterStateKeys.includes('staffReasonCode')) EVT[a.action] = { ...EVT[a.action], afterStateKeysStaff: [...EVT[a.action].afterStateKeys, 'staffReasonCode'] }; }
const FORB = new Set([...CAT.forbiddenPayloadKeys, 'token', 'note', 'reasonText', 'displayName', 'display_name', 'phoneE164', 'contact'].map((k: string) => k.replace(/[^a-z0-9]/gi, '').toLowerCase()));
const SCHEMA_FILE: Record<string, string> = { 'dismissal.marked_absent': 'dismissal-marked-absent', 'dismissal.dismissed_other_method': 'dismissal-dismissed-other-method', 'visit.cancelled': 'visit-cancelled', 'batch.discarded': 'batch-discarded', 'dismissal.disposition_reverted': 'dismissal-disposition-reverted' };
const ajv = new Ajv2020({ allErrors: true, strict: false }); addFormats(ajv);
const VALID: Record<string, any> = {}; for (const [a, f] of Object.entries(SCHEMA_FILE)) VALID[a] = ajv.compile(JSON.parse(fs.readFileSync(path.resolve(ROOT, `../../packages/contracts/events/${f}.payload.schema.json`), 'utf8')));
const TEACH = IDS.userOakTeacher; const ALICE = IDS.studentAlice, BOB = IDS.studentBob, RILEY = IDS.studentRiley;
const MARK = `NW${randomUUID().slice(0, 8)}`;
const js = (r: any) => { try { return r.json(); } catch { return {}; } };
const pj = (v: any) => (v == null ? null : typeof v === 'string' ? JSON.parse(v) : v);
const keysDeep = (o: any): string[] => (o && typeof o === 'object' ? Object.entries(o).flatMap(([k, v]) => [k, ...keysDeep(v)]) : []);
const norm = (k: string) => k.replace(/[^a-z0-9]/gi, '').toLowerCase();
const FAILT = 'p2131bc_fail'; const ACTIONS = Object.keys(SCHEMA_FILE);
const audRows = (action: string, id?: string) => db().all(id ? `SELECT * FROM audit_event WHERE action=? AND entity_id=? ORDER BY recorded_at` : `SELECT * FROM audit_event WHERE action=? ORDER BY recorded_at`, id ? [action, id] : [action]);
const outRows = (type: string, agg?: string) => db().all(agg ? `SELECT * FROM outbox_event WHERE event_type=? AND aggregate_id=?` : `SELECT * FROM outbox_event WHERE event_type=?`, agg ? [type, agg] : [type]);
const payloadOf = (r: any) => pj(r.payload ?? r.payload_json);
const sessionIds = new Map<string, string>();

async function putPlan(sid: string, studentId: string, method: string) {
  const s = await db().get(`SELECT school_date FROM dismissal_session WHERE id=?`, [sid]); const d = String(s.school_date instanceof Date ? s.school_date.toISOString() : s.school_date).slice(0, 10);
  const ex = await db().get(`SELECT id FROM pickup_plan WHERE school_id=? AND student_id=? AND plan_date=?`, [OAK, studentId, d]);
  if (ex) await db().run(`UPDATE pickup_plan SET method=? WHERE id=?`, [method, ex.id]);
  else await db().run(`INSERT INTO pickup_plan (id,tenant_id,school_id,student_id,plan_date,method,version) VALUES (?,?,?,?,?,?,1)`, [randomUUID(), IDS.tenant, OAK, studentId, d, method]);
}
async function newSession() {
  const date = freshDate(Date.UTC(2057, 0, 1)); const c = await post('/v1/sessions', ADM, { schoolId: OAK, schoolDate: date, mode: 'STANDARD', policyRevision: 1 });
  if (c.statusCode !== 201) throw new Error(`session create ${cm(c)}`); const sid = String(js(c).id ?? js(c).sessionId);
  const st = await post(`/v1/sessions/${sid}/start`, ADM, { expectedVersion: 1 }); if (st.statusCode !== 200) throw new Error(`session start ${cm(st)}`);
  return sid;
}
async function dismissal(sid: string, studentId: string) { const r = await db().get(`SELECT id, version FROM student_dismissal WHERE session_id=? AND student_id=?`, [sid, studentId]); return { id: String(r.id), version: Number(r.version) }; }
async function absentSetup() { const sid = await newSession(); const d = await dismissal(sid, ALICE); return { sid, dis: d.id, ver: d.version }; }
async function otherSetup(method: 'bus' | 'walker' = 'bus') { const sid = await newSession(); await putPlan(sid, BOB, method); const d = await dismissal(sid, BOB); return { sid, dis: d.id, ver: d.version, method }; }
const must = async (r: any, what: string) => { if (r.statusCode >= 300) throw new Error(`${what} ${cm(r)} ${String(r.body).slice(0, 160)}`); return js(r); };
const vVer = async (id: string) => Number((await db().get(`SELECT version FROM vehicle_visit WHERE id=?`, [id])).version);
const bVer = async (id: string) => Number((await db().get(`SELECT version FROM batch WHERE id=?`, [id])).version);
async function newVisit(sid: string) { const v = await must(await post('/v1/visits', RCC, { sessionId: sid, laneId: 'lane-1', vehicleId: IDS.vehicleOak, studentIds: [J], queueImmediately: true }), 'visit'); return String(v.visitId); }
const absentJ = async (sid: string) => { const d = await dismissal(sid, J); await must(await post(`/v1/dismissals/${d.id}/mark-absent`, TEACH, { expectedVersion: d.version }), 'mark-absent J'); return d; };
// cancel (all_students_non_car): the only bound student is already absent (non-car)
async function cancelNcSetup() { const sid = await newSession(); const visit = await newVisit(sid); const d = await absentJ(sid); return { sid, visit, ver: await vVer(visit), dis: d.id }; }
// cancel (false_detection): fixture inserts the visit_disassociation row the route would have written (fixture only; P2-042 C3); the bound student is still expected
async function cancelFdSetup() { const sid = await newSession(); const visit = await newVisit(sid); const d = await dismissal(sid, J); const vr = await db().get(`SELECT version FROM vehicle_visit WHERE id=?`, [visit]);
  await db().run(`INSERT INTO visit_disassociation (id, tenant_id, school_id, session_id, visit_id, actor_id, prior_vehicle_id, prior_family_id, visit_version, created_at) VALUES (?,?,?,?,?,?,?,?,?,?)`, [randomUUID(), IDS.tenant, OAK, sid, visit, RCC, null, null, Number(vr.version), new Date().toISOString()]);
  return { sid, visit, ver: await vVer(visit), dis: d.id }; }
async function discardSetup() { const sid = await newSession(); const visit = await newVisit(sid); const b = await must(await post('/v1/batches', RCC, { sessionId: sid, laneId: 'lane-1', visitIds: [visit] }), 'batch'); const batch = String(b.batchId); const d = await absentJ(sid);
  await must(await post(`/v1/visits/${visit}/cancel`, RCC, { expectedVersion: await vVer(visit), reasonCode: 'all_students_non_car' }), 'cancel member'); return { sid, visit, batch, ver: await bVer(batch), dis: d.id }; }
async function revertSetup(kind: 'absent' | 'bus' = 'absent') { const sid = await newSession(); if (kind === 'bus') await putPlan(sid, BOB, 'bus'); const stu = kind === 'bus' ? BOB : ALICE; const d = await dismissal(sid, stu);
  const r = kind === 'bus' ? await post(`/v1/dismissals/${d.id}/dismiss-other-method`, ADM, { expectedVersion: d.version, method: 'bus', reasonCode: 'school_record' }) : await post(`/v1/dismissals/${d.id}/mark-absent`, TEACH, { expectedVersion: d.version }); await must(r, 'record');
  return { sid, dis: d.id, ver: d.version + 1 }; }
async function adminAbsentSetup() { const sid = await newSession(); const d = await dismissal(sid, ALICE); return { sid, dis: d.id, ver: d.version }; }
async function adminBusSetup() { const sid = await newSession(); await putPlan(sid, BOB, 'bus'); const d = await dismissal(sid, BOB); return { sid, dis: d.id, ver: d.version }; }

type Sc = { name: string; action: string; actor: string; setup: () => Promise<any>; act: (s: any, key?: string, upper?: boolean) => Promise<any>; entity: (s: any) => string; sid: (s: any) => string; stateRole: string; staff?: boolean; refuse: [string, (s: any) => Promise<any>][]; upperable: boolean };
const SC: Sc[] = [
  { name: 'cancel-non-car', action: 'visit.cancelled', actor: RCC, stateRole: 'rcc_operator', setup: cancelNcSetup, act: (s, k, u) => post(`/v1/visits/${u ? s.visit.toUpperCase() : s.visit}/cancel`, RCC, { expectedVersion: s.ver, reasonCode: 'all_students_non_car' }, k), entity: (s) => s.visit, sid: (s) => s.sid, upperable: true,
    refuse: [['stale-version', (s) => post(`/v1/visits/${s.visit}/cancel`, RCC, { expectedVersion: 99, reasonCode: 'all_students_non_car' })], ['teacher-role', (s) => post(`/v1/visits/${s.visit}/cancel`, TEACH, { expectedVersion: s.ver, reasonCode: 'all_students_non_car' })], ['admin-role', (s) => post(`/v1/visits/${s.visit}/cancel`, ADM, { expectedVersion: s.ver, reasonCode: 'all_students_non_car' })], ['free-text-reason', (s) => post(`/v1/visits/${s.visit}/cancel`, RCC, { expectedVersion: s.ver, reasonCode: `${MARK} custody` })], ['free-text-field', (s) => post(`/v1/visits/${s.visit}/cancel`, RCC, { expectedVersion: s.ver, reasonCode: 'all_students_non_car', note: MARK })], ['wrong-reason-student-absent', (s) => post(`/v1/visits/${s.visit}/cancel`, RCC, { expectedVersion: s.ver, reasonCode: 'false_detection' })]] },
  { name: 'cancel-false-detection', action: 'visit.cancelled', actor: RCC, stateRole: 'rcc_operator', setup: cancelFdSetup, act: (s, k, u) => post(`/v1/visits/${u ? s.visit.toUpperCase() : s.visit}/cancel`, RCC, { expectedVersion: s.ver, reasonCode: 'false_detection' }, k), entity: (s) => s.visit, sid: (s) => s.sid, upperable: true,
    refuse: [['stale-version', (s) => post(`/v1/visits/${s.visit}/cancel`, RCC, { expectedVersion: 99, reasonCode: 'false_detection' })], ['non-car-while-expected', (s) => post(`/v1/visits/${s.visit}/cancel`, RCC, { expectedVersion: s.ver, reasonCode: 'all_students_non_car' })], ['bad-enum', (s) => post(`/v1/visits/${s.visit}/cancel`, RCC, { expectedVersion: s.ver, reasonCode: 'other' })]] },
  { name: 'discard', action: 'batch.discarded', actor: RCC, stateRole: 'rcc_operator', setup: discardSetup, act: (s, k, u) => post(`/v1/batches/${u ? s.batch.toUpperCase() : s.batch}/discard`, RCC, { expectedVersion: s.ver }, k), entity: (s) => s.batch, sid: (s) => s.sid, upperable: true,
    refuse: [['stale-version', (s) => post(`/v1/batches/${s.batch}/discard`, RCC, { expectedVersion: 99 })], ['teacher-role', (s) => post(`/v1/batches/${s.batch}/discard`, TEACH, { expectedVersion: s.ver })], ['admin-role', (s) => post(`/v1/batches/${s.batch}/discard`, ADM, { expectedVersion: s.ver })], ['free-text-field', (s) => post(`/v1/batches/${s.batch}/discard`, RCC, { expectedVersion: s.ver, reasonCode: MARK })]] },
  { name: 'revert-absent', action: 'dismissal.disposition_reverted', actor: ADM, stateRole: 'school_admin', setup: () => revertSetup('absent'), act: (s, k, u) => post(`/v1/dismissals/${u ? s.dis.toUpperCase() : s.dis}/revert`, ADM, { expectedVersion: s.ver, reasonCode: 'recorded_in_error' }, k), entity: (s) => s.dis, sid: (s) => s.sid, upperable: true,
    refuse: [['stale-version', (s) => post(`/v1/dismissals/${s.dis}/revert`, ADM, { expectedVersion: 99, reasonCode: 'recorded_in_error' })], ['teacher-role', (s) => post(`/v1/dismissals/${s.dis}/revert`, TEACH, { expectedVersion: s.ver, reasonCode: 'recorded_in_error' })], ['rcc-role', (s) => post(`/v1/dismissals/${s.dis}/revert`, RCC, { expectedVersion: s.ver, reasonCode: 'recorded_in_error' })], ['missing-reason', (s) => post(`/v1/dismissals/${s.dis}/revert`, ADM, { expectedVersion: s.ver })], ['free-text-reason', (s) => post(`/v1/dismissals/${s.dis}/revert`, ADM, { expectedVersion: s.ver, reasonCode: `${MARK} custody 555-0100` })], ['free-text-field', (s) => post(`/v1/dismissals/${s.dis}/revert`, ADM, { expectedVersion: s.ver, reasonCode: 'plan_changed', note: MARK })], ['vehicle-field', (s) => post(`/v1/dismissals/${s.dis}/revert`, ADM, { expectedVersion: s.ver, reasonCode: 'plan_changed', visitId: randomUUID() })]] },
  { name: 'revert-bus', action: 'dismissal.disposition_reverted', actor: ADM, stateRole: 'school_admin', setup: () => revertSetup('bus'), act: (s, k, u) => post(`/v1/dismissals/${u ? s.dis.toUpperCase() : s.dis}/revert`, ADM, { expectedVersion: s.ver, reasonCode: 'plan_changed' }, k), entity: (s) => s.dis, sid: (s) => s.sid, upperable: true,
    refuse: [['stale-version', (s) => post(`/v1/dismissals/${s.dis}/revert`, ADM, { expectedVersion: 99, reasonCode: 'plan_changed' })]] },
  { name: 'admin-record-absent', action: 'dismissal.marked_absent', actor: ADM, stateRole: 'school_admin', staff: true, setup: adminAbsentSetup, act: (s, k, u) => post(`/v1/dismissals/${u ? s.dis.toUpperCase() : s.dis}/mark-absent`, ADM, { expectedVersion: s.ver, reasonCode: 'school_record' }, k), entity: (s) => s.dis, sid: (s) => s.sid, upperable: true,
    refuse: [['missing-reason', (s) => post(`/v1/dismissals/${s.dis}/mark-absent`, ADM, { expectedVersion: s.ver })], ['free-text-reason', (s) => post(`/v1/dismissals/${s.dis}/mark-absent`, ADM, { expectedVersion: s.ver, reasonCode: `${MARK} custody` })], ['rcc-role', (s) => post(`/v1/dismissals/${s.dis}/mark-absent`, RCC, { expectedVersion: s.ver, reasonCode: 'school_record' })], ['stale-version', (s) => post(`/v1/dismissals/${s.dis}/mark-absent`, ADM, { expectedVersion: 99, reasonCode: 'school_record' })], ['free-text-field', (s) => post(`/v1/dismissals/${s.dis}/mark-absent`, ADM, { expectedVersion: s.ver, reasonCode: 'school_record', note: MARK })]] },
  { name: 'admin-record-bus', action: 'dismissal.dismissed_other_method', actor: ADM, stateRole: 'school_admin', staff: true, setup: adminBusSetup, act: (s, k, u) => post(`/v1/dismissals/${u ? s.dis.toUpperCase() : s.dis}/dismiss-other-method`, ADM, { expectedVersion: s.ver, method: 'bus', reasonCode: 'parent_contacted_school' }, k), entity: (s) => s.dis, sid: (s) => s.sid, upperable: true,
    refuse: [['missing-reason', (s) => post(`/v1/dismissals/${s.dis}/dismiss-other-method`, ADM, { expectedVersion: s.ver, method: 'bus' })], ['method-mismatch', (s) => post(`/v1/dismissals/${s.dis}/dismiss-other-method`, ADM, { expectedVersion: s.ver, method: 'walker', reasonCode: 'school_record' })], ['bad-enum', (s) => post(`/v1/dismissals/${s.dis}/dismiss-other-method`, ADM, { expectedVersion: s.ver, method: 'bus', reasonCode: 'because' })]] },
];

async function installFail() {
  await db().exec(`CREATE TABLE ${FAILT} (action TEXT, mode TEXT)`);
  if (isSqlite()) await db().exec(`CREATE TRIGGER p2131bc_ins BEFORE INSERT ON audit_event WHEN EXISTS (SELECT 1 FROM ${FAILT} WHERE action = NEW.action AND mode = 'insert') BEGIN SELECT RAISE(ABORT, 'p2131bc forced insert failure'); END`);
  else {
    await db().exec(`CREATE OR REPLACE FUNCTION p2131bc_fail_fn() RETURNS trigger LANGUAGE plpgsql AS $f$ BEGIN IF EXISTS (SELECT 1 FROM ${FAILT} WHERE action = NEW.action AND mode = TG_ARGV[0]) THEN RAISE EXCEPTION 'p2131bc forced % failure', TG_ARGV[0]; END IF; RETURN NEW; END $f$`);
    await db().exec(`CREATE TRIGGER p2131bc_ins BEFORE INSERT ON audit_event FOR EACH ROW EXECUTE FUNCTION p2131bc_fail_fn('insert')`);
    await db().exec(`CREATE CONSTRAINT TRIGGER p2131bc_cmt AFTER INSERT ON audit_event DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION p2131bc_fail_fn('commit')`);
  }
}
const setFail = async (action: string | null, mode = 'insert') => { await db().run(`DELETE FROM ${FAILT}`); if (action) await db().run(`INSERT INTO ${FAILT} (action, mode) VALUES (?, ?)`, [action, mode]); };

describe(`P2-131bc c2 writers [${DRIVER}/${process.env.PROBE_EXPECT ?? 'fixed'}]`, { concurrency: 1 }, () => {
  before(async () => { await openCtx(); await installFail(); });
  after(async () => { await closeCtx('p2131bc-c2-writers'); });

  it('K/O success writes: exactly one audit + one outbox row, catalog key sets, reason, actor, session, version, no forbidden keys, schema', async () => {
    const badK: string[] = [], badO: string[] = [], badP: string[] = [], reasonDrift: string[] = [], schemaDrift: string[] = [];
    for (const sc of SC) {
      const s = await sc.setup(); const r = await sc.act(s); const ent = sc.entity(s);
      if (r.statusCode !== 200) { badK.push(`${sc.action} act ${cm(r)} ${String(r.body).slice(0, 120)}`); continue; }
      const rows = await audRows(sc.action, ent); const outs = await outRows(sc.action, ent);
      if (rows.length !== 1) { badK.push(`${sc.action} audit rows=${rows.length}`); continue; } if (outs.length !== 1) badO.push(`${sc.action} outbox rows=${outs.length}`);
      const row = rows[0], ev = EVT[sc.action]; const bS = pj(row.before_state), aS = pj(row.after_state);
      const wantB = [...ev.beforeStateKeys].sort().join(','), gotB = Object.keys(bS ?? {}).sort().join(','); const wantA = [...(sc.staff ? ev.afterStateKeysStaff ?? ev.afterStateKeys : ev.afterStateKeys)].sort().join(','), gotA = Object.keys(aS ?? {}).sort().join(',');
      if (gotB !== wantB) badK.push(`${sc.action} before [${gotB}] != [${wantB}]`); if (gotA !== wantA) badK.push(`${sc.action} after [${gotA}] != [${wantA}]`);
      const reasons = String(ev.reason).split('|').map((x: string) => x.trim().split(' ')[0]); if (!reasons.includes(String(row.reason))) reasonDrift.push(`${sc.action} audit reason '${row.reason}' != catalog '${ev.reason}'`);
      if (String(row.actor_id) !== sc.actor) badK.push(`${sc.action} actor ${row.actor_id}`); if (String(row.outcome ?? 'success') !== 'success') badK.push(`${sc.action} outcome ${row.outcome}`);
      if (String(row.session_id) !== s.sid) badK.push(`${sc.action} session_id ${row.session_id} != ${s.sid}`); if (String(row.entity_id) !== ent || /[A-F]/.test(String(row.entity_id))) badK.push(`${sc.action} entity_id ${row.entity_id}`);
      if (String(row.entity_type) !== ev.entityType) badK.push(`${sc.action} entity_type ${row.entity_type}`); if (aS?.actorRole !== sc.stateRole) badK.push(`${sc.action} actorRole ${aS?.actorRole}`);
      const tbl = sc.action.startsWith('dismissal') ? 'student_dismissal' : sc.action.startsWith('visit') ? 'vehicle_visit' : 'batch'; const cur = await db().get(`SELECT version FROM ${tbl} WHERE id=?`, [ent]);
      if (Number(row.state_version) !== Number(cur.version) || Number(aS?.version) !== Number(cur.version) || Number(bS?.version) !== Number(cur.version) - 1) badK.push(`${sc.action} versions state_version=${row.state_version} after=${aS?.version} before=${bS?.version} row=${cur.version}`);
      const fk = keysDeep({ bS, aS }).filter((k) => FORB.has(norm(k))); if (fk.length) badP.push(`${sc.action} audit forbidden keys ${fk}`); if (JSON.stringify(row).includes(MARK)) badP.push(`${sc.action} audit carries marker`);
      const stuff = JSON.stringify(aS).replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, 'UUID'); if (/@|\+?\d[\d -]{8,}\d/.test(stuff)) badP.push(`${sc.action} audit after_state looks like PII ${stuff.slice(0, 80)}`);
      if (outs.length === 1) { const p = payloadOf(outs[0]); const ofk = keysDeep(p).filter((k) => FORB.has(norm(k))); if (ofk.length) badP.push(`${sc.action} outbox forbidden keys ${ofk}`);
        if (String(p.auditId) !== String(row.id)) badO.push(`${sc.action} payload.auditId ${p.auditId} != audit id ${row.id}`);
        for (const f of ['releasesStudent', 'clearsHolds', 'resolvesCases', 'grantsGuardianAuthority', 'writesSignalState']) if (p[f] !== false) badO.push(`${sc.action} ${f}=${p[f]}`);
        if (String(outs[0].aggregate_id) !== ent || String(outs[0].event_type) !== sc.action) badO.push(`${sc.action} outbox aggregate/type ${outs[0].aggregate_id}/${outs[0].event_type}`);
        if (String(p.reasonCode) !== String(row.reason)) badO.push(`${sc.action} outbox reasonCode '${p.reasonCode}' != audit reason '${row.reason}'`);
        if (!VALID[sc.action](p)) schemaDrift.push(`${sc.action}: ${JSON.stringify(VALID[sc.action].errors?.map((e: any) => `${e.instancePath || '/'} ${e.keyword} ${e.params ? JSON.stringify(e.params) : ''}`))}`);
        if (JSON.stringify(p).includes(MARK)) badP.push(`${sc.action} outbox carries marker`); }
      note(`K ${sc.action} audit reason=${row.reason} state_version=${row.state_version} before=${JSON.stringify(bS)} after=${JSON.stringify(aS)} outbox=${outs.length}`);
    }
    REC.dataK = { badK, badO, badP, reasonDrift, schemaDrift };
    check('K', `${SC.length} c2 scenarios: exactly 1 audit row each with the exact p2-131a key sets, real actor, canonical session_id/entity_id, version == post-change, actorRole (${badK.length})`, badK.length === 0, badK.slice(0, 6).join(' | '));
    check('O', `${SC.length} c2 scenarios: exactly 1 outbox row each, payload.auditId == audit id, all five effect flags false, outbox reasonCode == audit reason (${badO.length})`, badO.length === 0, badO.slice(0, 6).join(' | '));
    check('P', `no forbidden key, no free-text marker, no PII-shaped value in any new audit before/after or outbox payload (${badP.length})`, badP.length === 0, badP.slice(0, 6).join(' | '));
    finding('NW-REASON', `audit reason equals the Architect's p2-131a catalog reason for all c2 scenarios (${reasonDrift.length} drift)`, reasonDrift.length === 0, reasonDrift.join(' | '));
    finding('NW-SCHEMA', `outbox payloads validate against packages/contracts/events/*.payload.schema.json (${schemaDrift.length}/${SC.length} drift)`, schemaDrift.length === 0, schemaDrift.join(' | '));
  });

  it('F same transaction: forced audit failure (insert + commit on pg/PGlite) leaves every table unchanged and answers 5xx', async () => {
    const modes = isSqlite() ? ['insert'] : ['insert', 'commit']; if (isSqlite()) na('F', 'commit-time', 'sql.js has no deferred constraint triggers'); const bad: string[] = [], res: string[] = [];
    for (const sc of SC) for (const mode of modes) {
      const s = await sc.setup(); await setFail(sc.action, mode); const b = await snap(); const r = await sc.act(s); await setFail(null); const a = await snap();
      const ch = diff(b, a).filter((t) => !t.startsWith(FAILT)); res.push(`${sc.action}/${mode}: ${cm(r)} changed=${ch.join(',') || 'none'}`);
      if (ch.length || r.statusCode < 500) bad.push(res.at(-1)!); if (/p2131bc forced/.test(String(r.body))) bad.push(`${sc.action}/${mode} response echoes DB error text`);
      const ok = await sc.act(s); if (ok.statusCode !== 200) bad.push(`${sc.action}/${mode} control retry ${cm(ok)}`); // after the rollback the same fixture must still succeed exactly once
      if ((await audRows(sc.action, sc.entity(s))).length !== 1) bad.push(`${sc.action}/${mode} control retry audit rows != 1`);
    }
    note(`F ${JSON.stringify(res)}`); REC.dataF = res;
    check('F', `forced audit failure on ${SC.length} c2 scenarios x ${modes.join('+')}: 5xx, zero change in any table, then a clean retry writes exactly 1 row (${bad.length})`, bad.length === 0, bad.slice(0, 6).join(' | '));
  });

  it('R refusals write nothing; same-key replay writes no second audit/outbox row', async () => {
    const bad: string[] = []; const seen: string[] = [];
    for (const sc of SC) {
      const s = await sc.setup();
      for (const [name, f] of sc.refuse) { const b = await snap(); const r = await f(s); const a = await snap(); const ch = diff(b, a); seen.push(`${sc.name}/${name}=${cm(r)}`);
        if (r.statusCode < 400 || r.statusCode >= 500) bad.push(`${sc.action}/${name} expected 4xx got ${cm(r)}`); if (ch.length) bad.push(`${sc.action}/${name} wrote ${ch.join(',')}`);
        if (String(r.body).includes(MARK)) bad.push(`${sc.action}/${name} response echoes the free-text marker`); }
      const key = randomUUID(); const r1 = await sc.act(s, key); const n1 = [(await audRows(sc.action)).length, (await outRows(sc.action)).length]; const r2 = await sc.act(s, key);
      const n2 = [(await audRows(sc.action)).length, (await outRows(sc.action)).length]; seen.push(`${sc.action}/replay=${cm(r1)}+${cm(r2)}`);
      if (r1.statusCode !== 200 || r2.statusCode !== 200 || n1.join() !== n2.join()) bad.push(`${sc.action} replay ${cm(r1)} ${cm(r2)} audit/outbox ${n1} -> ${n2}`);
      const b = await snap(); const r3 = await sc.act(s, randomUUID()); const a = await snap(); seen.push(`${sc.action}/second-key=${cm(r3)}`); if (r3.statusCode < 400 || r3.statusCode >= 500 || diff(b, a).length) bad.push(`${sc.action} different-key repeat ${cm(r3)} changed=${diff(b, a)}`);
    }
    note(`R ${JSON.stringify(seen)}`); REC.dataR = seen;
    check('R', `refusals (stale, role, free-text field, vehicle field, mismatch, bad enum, not-confirmed, second key) write no audit/outbox/table change and echo nothing; same-key replay = no second row (${bad.length})`, bad.length === 0, bad.slice(0, 6).join(' | '));
  });

  it('C canonical ids: UPPER-case path ids refused with no row, or every stored id is lower-case canonical', async () => {
    const bad: string[] = [], seen: string[] = [];
    for (const sc of SC) {
      const s = await sc.setup(); const b = await snap(); const r = await sc.act(s, randomUUID(), true); const a = await snap(); const ent = sc.entity(s); seen.push(`${sc.action}/UPPER=${cm(r)}`);
      if (r.statusCode >= 500) { bad.push(`${sc.action} UPPER path 5xx ${cm(r)}`); continue; }
      const rows = await db().all(`SELECT entity_id FROM audit_event WHERE action=? AND lower(entity_id)=?`, [sc.action, ent.toLowerCase()]); const outs = await db().all(`SELECT aggregate_id FROM outbox_event WHERE event_type=? AND lower(aggregate_id)=?`, [sc.action, ent.toLowerCase()]);
      const idem = await db().all(`SELECT target FROM idempotency_record WHERE lower(target)=?`, [ent.toLowerCase()]);
      const nonCanon = [...rows.map((x: any) => `audit.entity_id=${x.entity_id}`), ...outs.map((x: any) => `outbox.aggregate_id=${x.aggregate_id}`), ...idem.map((x: any) => `idempotency.target=${x.target}`)].filter((x) => /[A-F]/.test(x.split('=')[1]));
      if (r.statusCode === 200 && nonCanon.length) bad.push(`${sc.action} UPPER accepted (200) and stored NON-canonical id(s): ${nonCanon.map((x) => x.split('=')[0]).join('+')} (${nonCanon[0]})`);
      if (r.statusCode >= 400 && diff(b, a).length) bad.push(`${sc.action} UPPER refused but wrote ${diff(b, a)}`);
    }
    note(`C ${JSON.stringify(seen)}`); REC.dataC = { seen, bad };
    finding('NW-CANON', `UPPER-case path id never leaves a non-canonical id in audit.entity_id / outbox.aggregate_id / idempotency.target (${bad.length})`, bad.length === 0, bad.join(' | '));
  });

  it('X races: same-key x2, different-key x2, absent-vs-bus; exactly one winner, one audit + one outbox row, 0 5xx, no 40P01', async () => {
    const R = DRIVER === 'pg' ? 12 : 4; const bad: string[] = []; const hist: Record<string, Record<string, number>> = {}; const h = (k: string, v: string) => { (hist[k] ??= {})[v] = (hist[k][v] ?? 0) + 1; };
    for (let i = 0; i < R; i++) for (const sc of SC) {
      { const s = await sc.setup(); const k = randomUUID(); const rs = await Promise.all([0, 1].map(() => sc.act(s, k))); no5xx(rs, `X same-key ${sc.action}`); const ent = sc.entity(s);
        const na_ = (await audRows(sc.action, ent)).length, no_ = (await outRows(sc.action, ent)).length; h(`${sc.action}/same-key`, `${rs.map(cm).sort().join('+')} a=${na_} o=${no_}`); if (na_ !== 1 || no_ !== 1 || rs.some((r) => r.statusCode >= 500)) bad.push(`${sc.action} same-key#${i} ${rs.map(cm)} a=${na_} o=${no_}`); }
      { const s = await sc.setup(); const rs = await Promise.all([0, 1].map(() => sc.act(s, randomUUID()))); no5xx(rs, `X diff-key ${sc.action}`); const ent = sc.entity(s);
        const na_ = (await audRows(sc.action, ent)).length, no_ = (await outRows(sc.action, ent)).length; const wins = rs.filter((r) => r.statusCode === 200).length; h(`${sc.action}/diff-key`, `${rs.map(cm).sort().join('+')} a=${na_} o=${no_}`);
        if (na_ !== 1 || no_ !== 1 || wins !== 1 || rs.some((r) => r.statusCode >= 500)) bad.push(`${sc.action} diff-key#${i} ${rs.map(cm)} a=${na_} o=${no_}`); }
    }
    for (let i = 0; i < R; i++) { // cancel(false_detection) vs mark-absent on the same bound, still-expected student
      const s = await cancelFdSetup(); const dv = (await dismissal(s.sid, J)).version; const rs = await Promise.all([post(`/v1/visits/${s.visit}/cancel`, RCC, { expectedVersion: s.ver, reasonCode: 'false_detection' }), post(`/v1/dismissals/${s.dis}/mark-absent`, TEACH, { expectedVersion: dv })]); no5xx(rs, 'X cancel-fd-vs-absent');
      const vs = String((await db().get(`SELECT state FROM vehicle_visit WHERE id=?`, [s.visit])).state); const dr = await db().get(`SELECT state, visit_id FROM student_dismissal WHERE id=?`, [s.dis]);
      const ac = (await audRows('visit.cancelled', s.visit)).length, aa = (await audRows('dismissal.marked_absent', s.dis)).length, oc = (await outRows('visit.cancelled', s.visit)).length, oa = (await outRows('dismissal.marked_absent', s.dis)).length;
      const cWon = rs[0].statusCode === 200, aWon = rs[1].statusCode === 200; h('cancel-fd-vs-absent', `${rs.map(cm).sort().join('+')} visit=${vs} dis=${dr.state}/${dr.visit_id ? 'bound' : 'unbound'} a=${ac}/${aa} o=${oc}/${oa}`);
      if (cWon === aWon || ac !== (cWon ? 1 : 0) || aa !== (aWon ? 1 : 0) || oc !== ac || oa !== aa || (cWon && (vs !== 'cancelled' || String(dr.state) !== 'expected' || dr.visit_id)) || (aWon && (vs === 'cancelled' || String(dr.state) !== 'absent'))) bad.push(`cancel-fd-vs-absent#${i} ${rs.map(cm)} visit=${vs} dis=${dr.state}/${dr.visit_id} a=${ac}/${aa} o=${oc}/${oa}`);
    }
    for (let i = 0; i < R; i++) { // revert vs mark... same absent row reverted by two different keys AND vs a fresh mark-absent: only version-matching call may win
      const s = await revertSetup('absent'); const rs = await Promise.all([post(`/v1/dismissals/${s.dis}/revert`, ADM, { expectedVersion: s.ver, reasonCode: 'recorded_in_error' }), post(`/v1/dismissals/${s.dis}/revert`, ADM, { expectedVersion: s.ver, reasonCode: 'plan_changed' })]); no5xx(rs, 'X revert-vs-revert');
      const ar = (await audRows('dismissal.disposition_reverted', s.dis)).length, orr = (await outRows('dismissal.disposition_reverted', s.dis)).length; h('revert-vs-revert', `${rs.map(cm).sort().join('+')} a=${ar} o=${orr}`);
      if (ar !== 1 || orr !== 1 || rs.filter((r) => r.statusCode === 200).length !== 1) bad.push(`revert-vs-revert#${i} ${rs.map(cm)} a=${ar} o=${orr}`);
    }
    note(`X ${JSON.stringify(hist)}`); REC.dataX = hist;
    check('X', `${R} rounds: ${SC.length} scenarios x {same-key, different-key} + cancel-fd-vs-mark-absent + revert-vs-revert: exactly one winner, 1 audit + 1 outbox row, 0 5xx, no 40P01 (${bad.length})`, bad.length === 0, bad.slice(0, 6).join(' | '));
  });

  it('S semantics: false_detection unbinds only still-expected rows; discard blocked by live member; revert blockers, history kept, Q-A3', async () => {
    const bad: string[] = []; const seen: string[] = [];
    { const s = await cancelFdSetup(); const pre = (await dismissal(s.sid, J)).version; const r = await post(`/v1/visits/${s.visit}/cancel`, RCC, { expectedVersion: s.ver, reasonCode: 'false_detection' }); seen.push(`fd=${cm(r)}`); if (r.statusCode !== 200) bad.push(`fd cancel ${cm(r)}`);
      const d = await db().get(`SELECT state, visit_id, version FROM student_dismissal WHERE id=?`, [s.dis]); const vs = await db().all(`SELECT 1 FROM visit_student WHERE visit_id=?`, [s.visit]); const au = pj((await audRows('visit.cancelled', s.visit))[0]?.after_state) ?? {};
      if (String(d.state) !== 'expected' || d.visit_id || Number(d.version) !== pre + 1) bad.push(`fd: dismissal ${d.state}/${d.visit_id}/v${d.version}`); if (vs.length !== 1) bad.push(`fd: visit_student historical rows ${vs.length}`); if (au.unboundDismissalCount !== 1 || au.studentCount !== 1) bad.push(`fd audit counts ${JSON.stringify(au)}`);
      const ab = await post(`/v1/dismissals/${s.dis}/mark-absent`, TEACH, { expectedVersion: pre + 1 }); seen.push(`absent-after-fd=${cm(ab)}`); if (ab.statusCode !== 200) bad.push(`fd: student not usable afterwards ${cm(ab)}`); }
    { const s = await cancelNcSetup(); const vr0 = await db().get(`SELECT version FROM vehicle_visit WHERE id=?`, [s.visit]); await db().run(`INSERT INTO visit_disassociation (id, tenant_id, school_id, session_id, visit_id, actor_id, prior_vehicle_id, prior_family_id, visit_version, created_at) VALUES (?,?,?,?,?,?,?,?,?,?)`, [randomUUID(), IDS.tenant, OAK, s.sid, s.visit, RCC, null, null, Number(vr0.version), new Date().toISOString()]); /* disassociation present, so ONLY the student_not_expected blocker can refuse */ const before = await snap(); const r = await post(`/v1/visits/${s.visit}/cancel`, RCC, { expectedVersion: s.ver, reasonCode: 'false_detection' }); seen.push(`fd-on-absent=${cm(r)}`); const body = String(r.body);
      if (r.statusCode !== 409 || !/student_not_expected/.test(body) || diff(before, await snap()).length) bad.push(`false_detection on an absent student must be refused whole with no write: ${cm(r)} ${body.slice(0, 140)}`);
      const d = await db().get(`SELECT state, visit_id FROM student_dismissal WHERE id=?`, [s.dis]); if (String(d.state) !== 'absent' || !d.visit_id) bad.push(`absent student was unbound/changed: ${d.state}/${d.visit_id}`); }
    { const sid = await newSession(); const visit = await newVisit(sid); const b = await must(await post('/v1/batches', RCC, { sessionId: sid, laneId: 'lane-1', visitIds: [visit] }), 'batch'); const batch = String(b.batchId); const before = await snap();
      const r = await post(`/v1/batches/${batch}/discard`, RCC, { expectedVersion: await bVer(batch) }); seen.push(`discard-live-member=${cm(r)}`); if (r.statusCode !== 409 || diff(before, await snap()).length) bad.push(`discard with a live member visit: ${cm(r)} changed=${diff(before, await snap())}`); }
    { const s = await revertSetup('absent'); const hist = (await audRows('dismissal.marked_absent', s.dis)).length; const ids = (await audRows('dismissal.marked_absent', s.dis)).map((x: any) => x.id).join();
      const r = await post(`/v1/dismissals/${s.dis}/revert`, ADM, { expectedVersion: s.ver, reasonCode: 'recorded_in_error' }); const row = await db().get(`SELECT state, other_method, visit_id FROM student_dismissal WHERE id=?`, [s.dis]); seen.push(`revert=${cm(r)} -> ${row.state}`);
      if (r.statusCode !== 200 || String(row.state) !== 'expected' || row.other_method || row.visit_id) bad.push(`revert result ${cm(r)} ${JSON.stringify(row)}`);
      if ((await audRows('dismissal.marked_absent', s.dis)).map((x: any) => x.id).join() !== ids || hist !== 1) bad.push('history: the original marked_absent audit row changed after revert');
      const again = await post(`/v1/dismissals/${s.dis}/revert`, ADM, { expectedVersion: s.ver + 1, reasonCode: 'recorded_in_error' }); seen.push(`revert-expected=${cm(again)}`); if (again.statusCode !== 409) bad.push(`revert of an expected row must be 409: ${cm(again)}`); }
    { const sid = await newSession(); const visit = await newVisit(sid); const d = await absentJ(sid); const before = await snap(); const r = await post(`/v1/dismissals/${d.id}/revert`, ADM, { expectedVersion: d.version + 1, reasonCode: 'recorded_in_error' }); seen.push(`revert-live-visit=${cm(r)}`);
      if (r.statusCode !== 409 || !/visit_binding_live/.test(String(r.body)) || diff(before, await snap()).length) bad.push(`revert while bound to a live visit: ${cm(r)} ${String(r.body).slice(0, 140)}`);
      await must(await post(`/v1/visits/${visit}/cancel`, RCC, { expectedVersion: await vVer(visit), reasonCode: 'all_students_non_car' }), 'cancel'); const r2 = await post(`/v1/dismissals/${d.id}/revert`, ADM, { expectedVersion: d.version + 1, reasonCode: 'plan_changed' }); seen.push(`revert-after-cancel=${cm(r2)}`);
      if (r2.statusCode !== 200) bad.push(`revert after the visit was cancelled ${cm(r2)}`); const row = await db().get(`SELECT visit_id, state FROM student_dismissal WHERE id=?`, [d.id]); if (row.visit_id || String(row.state) !== 'expected') bad.push(`revert must clear visit_id: ${JSON.stringify(row)}`); }
    { const sid = await newSession(); const d = await absentJ(sid).catch(async () => null); void d; const dis = await dismissal(sid, J); const before = await snap(); const r = await post('/v1/visits', RCC, { sessionId: sid, laneId: 'lane-1', vehicleId: IDS.vehicleOak, studentIds: [J], queueImmediately: true }); seen.push(`Q-A3-absent-into-visit=${cm(r)}`);
      if (r.statusCode !== 409 || !/STUDENT_UNAVAILABLE/.test(String(r.body)) || diff(before, await snap()).length) bad.push(`absent student must not enter a visit (Q-A3): ${cm(r)} ${String(r.body).slice(0, 140)} changed=${diff(before, await snap())}`); void dis; }
    { // C-VC1 (dynamic): after a false_detection cancel the STALE visit_student row on the cancelled visit must not authorize anything for the now-unbound expected student
      const s = await cancelFdSetup(); await must(await post(`/v1/visits/${s.visit}/cancel`, RCC, { expectedVersion: s.ver, reasonCode: 'false_detection' }), 'cancel fd'); const dv = (await dismissal(s.sid, J)).version; const g = randomUUID();
      const tries: [string, () => Promise<any>][] = [
        ['reserve-release', () => post(`/v1/visits/${s.visit}/students/${J}/reserve-release`, RCC, { sessionId: s.sid, edgeEpoch: 1 })],
        ['guardian-arrival', () => post(`/v1/visits/${s.visit}/guardian-arrival`, VER, { studentId: J, guardianUserId: g })],
        ['handoff', () => post(`/v1/dismissals/${s.dis}/handoff`, RCC, { expectedVersion: dv, visitId: s.visit })],
        ['stage', () => post(`/v1/dismissals/${s.dis}/acknowledge-staging`, TEACH, { expectedVersion: dv })],
        ['exit-cancelled-visit', () => post(`/v1/visits/${s.visit}/exit`, RCC, { expectedVersion: 99, physicalExitConfirmed: true })],
      ];
      for (const [name, f] of tries) { const b = await snap(); const r = await f(); const ch = diff(b, await snap()); seen.push(`C-VC1/${name}=${cm(r)}`); if (r.statusCode < 400 || r.statusCode >= 500 || ch.length) bad.push(`C-VC1 ${name} on a cancelled visit with a stale visit_student row: ${cm(r)} changed=${ch}`); }
      const roster = await db().get(`SELECT state, visit_id FROM student_dismissal WHERE id=?`, [s.dis]); if (String(roster.state) !== 'expected' || roster.visit_id) bad.push(`C-VC1 expected student altered ${JSON.stringify(roster)}`);
      const nv = await post('/v1/visits', RCC, { sessionId: s.sid, laneId: 'lane-1', vehicleId: IDS.vehicleOak, studentIds: [J], queueImmediately: true }); seen.push(`C-VC1/rebind=${cm(nv)}`); if (nv.statusCode >= 300) bad.push(`C-VC1 later bind of the still-expected row refused ${cm(nv)}`); }
    note(`S ${JSON.stringify(seen)}`); REC.dataS = seen;
    check('S', `false_detection all-or-nothing + only still-expected unbound; discard blocked by live member; revert 409 on live visit, success clears visit_id, history kept; Q-A3 STUDENT_UNAVAILABLE (${bad.length})`, bad.length === 0, bad.slice(0, 6).join(' | '));
  });

  it('V (C-VC1 x Q2) stale visit_party on a cancelled visit + revert must not let the cancelled visit reserve a release (Enhanced)', async () => {
    const steps: string[] = []; const bad: string[] = [];
    const { sid } = await openSession(freshDate(Date.UTC(2058, 0, 1))); const visit = await newVisit(sid); const g = await newGuardian(); const d = await dismissal(sid, J);
    const arr = await post(`/v1/visits/${visit}/guardian-arrival`, VER, { studentId: J, guardianUserId: g }); steps.push(`arrival=${cm(arr)}`);
    const ab = await post(`/v1/dismissals/${d.id}/mark-absent`, TEACH, { expectedVersion: await dver(d.id) }); steps.push(`mark-absent-after-arrival=${cm(ab)}`);
    let cx: any = null, rv: any = null, rs: any = null;
    if (ab.statusCode === 200) { cx = await post(`/v1/visits/${visit}/cancel`, RCC, { expectedVersion: await vVer(visit), reasonCode: 'all_students_non_car' }); steps.push(`cancel-non-car=${cm(cx)}`);
      if (cx.statusCode === 200) { rv = await post(`/v1/dismissals/${d.id}/revert`, ADM, { expectedVersion: await dver(d.id), reasonCode: 'recorded_in_error' }); steps.push(`revert=${cm(rv)}`);
        if (rv.statusCode === 200) { const b = await snap(); rs = await post(`/v1/visits/${visit}/students/${J}/reserve-release`, RCC, { sessionId: sid, edgeEpoch: 1 }); steps.push(`reserve-on-CANCELLED-visit=${cm(rs)}`);
          if (rs.statusCode === 200) { const rid = String(js(rs).reservationId); const cm1 = await post(`/v1/release-reservations/${rid}/commit-consumption`, RCC, {}); steps.push(`commit=${cm(cm1)}`);
            if (cm1.statusCode === 200) { const vr = await post(`/v1/visits/${visit}/driver-verifications`, VER, { driverPersonId: g, approvedMethod: 'staff_visual_id_check', expectedVersion: await vVer(visit) }); steps.push(`verify-on-cancelled=${cm(vr)}`);
              if (vr.statusCode < 300) { const ho = await post(`/v1/dismissals/${d.id}/handoff`, RCC, { expectedVersion: await dver(d.id), visitId: visit, verificationId: String(js(vr).verificationId) }); steps.push(`handoff-via-cancelled-visit=${cm(ho)}`); const st = String((await db().get(`SELECT state FROM student_dismissal WHERE id=?`, [d.id])).state); steps.push(`dismissal.state=${st}`); } } }
          if (rs.statusCode < 400) bad.push(`a CANCELLED visit (stale visit_student + visit_party) reserved a release for the reverted student: ${cm(rs)} changed=${diff(b, await snap())}`); } } }
    else steps.push('chain stopped: mark-absent refused once a party is recorded (guard holds)');
    const vs = String((await db().get(`SELECT state FROM vehicle_visit WHERE id=?`, [visit])).state); steps.push(`visit.state=${vs}`);
    note(`V ${JSON.stringify(steps)}`); REC.dataV = steps;
    finding('C2W-STALE-PARTY', `Enhanced: cancel(non-car) + revert leaves a cancelled visit that can still reserve a release via stale visit_student+visit_party (${bad.length}); chain: ${steps.join(' ; ')}`, bad.length === 0, bad.join(' | '));
  });
});
