/** P2-131bc (RG Security, Thu 2026-12-03 CT): dynamic review of the FIVE new P2-131 raw audit + outbox writer pairs on Backend 211b90bc.
 *   dismissal.marked_absent / dismissal.dismissed_other_method (dismissalService), visit.exited (visitService), batch.clearing_started / batch.closed (batchService).
 * Local synthetic only. No product code. PROBE_DRIVER=sqljs|pglite|pg PROBE_EXPECT=fixed PROBE_ROOT=<wt>/services/cloud-api
 * K  success writes exactly 1 audit row: exact p2-131a catalog before/after key sets, catalog reason, real actor, canonical session_id, stateVersion == post-change version, no forbidden key, no free-text marker
 * O  exactly 1 outbox row per success; payload.auditId == the audit row id; all five effect flags false; payload validates against packages/contracts/events/*.payload.schema.json (FINDING when not)
 * F  same transaction: a DB trigger forces the audit INSERT to fail ('insert', and DEFERRED at COMMIT on pg/PGlite): the API answers 5xx and EVERY table is unchanged (state, idempotency, outbox)
 * R  refusals (stale version, wrong role, unknown/free-text field, wrong state) write NO audit/outbox/other-table change; same-key replay writes no second audit/outbox row
 * C  canonical ids: UPPER-case path ids are refused with no row, or every stored id (audit.entity_id, outbox.aggregate_id, idempotency target) is lower-case canonical
 * X  races (pg 12 rounds else 4): same-key x2 and different-key x2 on each route -> exactly one audit + one outbox row, 0 5xx, no 40P01; absent vs bus on the same student -> exactly one winner */
import { describe, it, before, after } from 'node:test';
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import fs from 'node:fs'; import path from 'node:path';
import { DRIVER, ROOT, IDS, J, OAK, RCC, ADM, REC, setTag, note, openCtx, closeCtx, db, cm, post, check, finding, na, count, isSqlite, snap, diff, freshDate, no5xx, ctx } from '../p2-125s2/r2-lib.mts';
setTag('NW');
const require = createRequire(import.meta.url);
const Ajv2020 = require('ajv/dist/2020'); const addFormats = require('ajv-formats');
const CAT = JSON.parse(fs.readFileSync(path.resolve(ROOT, '../../packages/contracts/audit/audit-events.p2-131a.json'), 'utf8'));
const EVT: Record<string, any> = Object.fromEntries(CAT.events.map((e: any) => [e.action, e]));
const FORB = new Set([...CAT.forbiddenPayloadKeys, 'token', 'note', 'reasonText', 'displayName', 'display_name', 'phoneE164', 'contact'].map((k: string) => k.replace(/[^a-z0-9]/gi, '').toLowerCase()));
const SCHEMA_FILE: Record<string, string> = { 'dismissal.marked_absent': 'dismissal-marked-absent', 'dismissal.dismissed_other_method': 'dismissal-dismissed-other-method', 'visit.exited': 'visit-exited', 'batch.clearing_started': 'batch-clearing-started', 'batch.closed': 'batch-closed' };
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
async function carToExitAuthorized() {
  const { standardPartyFixture } = await import(`${ROOT}/test/helpers/standardPartyFixture.ts`);
  const sid = await newSession(); const must = async (r: any, what: string) => { if (r.statusCode >= 300) throw new Error(`${what} ${cm(r)} ${String(r.body).slice(0, 160)}`); return js(r); };
  const v = await must(await post('/v1/visits', RCC, { sessionId: sid, laneId: 'lane-1', vehicleId: IDS.vehicleOak, studentIds: [J], queueImmediately: true }), 'visit'); const visit = String(v.visitId);
  const b = await must(await post('/v1/batches', RCC, { sessionId: sid, laneId: 'lane-1', visitIds: [visit] }), 'batch'); const batch = String(b.batchId);
  await must(await post(`/v1/batches/${batch}/lock`, RCC, { expectedVersion: 1, physicalOrderConfirmed: true }), 'lock');
  const stg = await must(await post(`/v1/batches/${batch}/stage`, RCC, { expectedVersion: 2, studentIds: [J] }), 'stage'); const dis = String(stg.dismissals[0].dismissalId); const dv = Number(stg.dismissals[0].version);
  await must(await post(`/v1/dismissals/${dis}/acknowledge-staging`, TEACH, { expectedVersion: dv }), 'ack'); await must(await post(`/v1/dismissals/${dis}/ready`, TEACH, { expectedVersion: dv + 1 }), 'ready');
  await standardPartyFixture(ctx.db, visit, J);
  const h = await must(await post(`/v1/dismissals/${dis}/handoff`, RCC, { expectedVersion: dv + 2, visitId: visit }), 'handoff');
  await must(await post(`/v1/dismissals/${dis}/confirm-physical-handoff`, RCC, { expectedVersion: dv + 3, releaseCommitId: h.releaseCommitId }), 'physical');
  await must(await post(`/v1/batches/${batch}/authorize-exit`, RCC, { expectedVersion: 3, staffMovementConfirmation: true }), 'authorize-exit');
  return { sid, visit, batch, dis };
}
const vVer = async (id: string) => Number((await db().get(`SELECT version FROM vehicle_visit WHERE id=?`, [id])).version);
const bVer = async (id: string) => Number((await db().get(`SELECT version FROM batch WHERE id=?`, [id])).version);
async function exitSetup() { const s = await carToExitAuthorized(); return { ...s, ver: await vVer(s.visit) }; }
async function clearingSetup() { const s = await carToExitAuthorized(); return { ...s, ver: await bVer(s.batch) }; }
async function closeSetup() { const s = await carToExitAuthorized(); const e = await post(`/v1/visits/${s.visit}/exit`, RCC, { expectedVersion: await vVer(s.visit), physicalExitConfirmed: true }); if (e.statusCode !== 200) throw new Error(`exit ${cm(e)}`);
  const c = await post(`/v1/batches/${s.batch}/begin-clearing`, RCC, { expectedVersion: await bVer(s.batch) }); if (c.statusCode !== 200) throw new Error(`clearing ${cm(c)}`); return { ...s, ver: await bVer(s.batch) }; }

type Sc = { action: string; actor: string; setup: () => Promise<any>; act: (s: any, key?: string, upper?: boolean) => Promise<any>; entity: (s: any) => string; sid: (s: any) => string; stateRole: string; refuse: [string, (s: any) => Promise<any>][]; upperable: boolean };
const SC: Sc[] = [
  { action: 'dismissal.marked_absent', actor: TEACH, stateRole: 'classroom_staff', setup: absentSetup, act: (s, k, u) => post(`/v1/dismissals/${u ? s.dis.toUpperCase() : s.dis}/mark-absent`, TEACH, { expectedVersion: s.ver }, k), entity: (s) => s.dis, sid: (s) => s.sid, upperable: true,
    refuse: [['stale-version', (s) => post(`/v1/dismissals/${s.dis}/mark-absent`, TEACH, { expectedVersion: 99 })], ['rcc-role', (s) => post(`/v1/dismissals/${s.dis}/mark-absent`, RCC, { expectedVersion: s.ver })], ['free-text-field', (s) => post(`/v1/dismissals/${s.dis}/mark-absent`, TEACH, { expectedVersion: s.ver, note: `${MARK} custody 555-0100` })], ['vehicle-field', (s) => post(`/v1/dismissals/${s.dis}/mark-absent`, TEACH, { expectedVersion: s.ver, visitId: randomUUID() })]] },
  { action: 'dismissal.dismissed_other_method', actor: TEACH, stateRole: 'classroom_staff', setup: () => otherSetup('bus'), act: (s, k, u) => post(`/v1/dismissals/${u ? s.dis.toUpperCase() : s.dis}/dismiss-other-method`, TEACH, { expectedVersion: s.ver, method: 'bus' }, k), entity: (s) => s.dis, sid: (s) => s.sid, upperable: true,
    refuse: [['stale-version', (s) => post(`/v1/dismissals/${s.dis}/dismiss-other-method`, TEACH, { expectedVersion: 99, method: 'bus' })], ['method-mismatch', (s) => post(`/v1/dismissals/${s.dis}/dismiss-other-method`, TEACH, { expectedVersion: s.ver, method: 'walker' })], ['free-text-field', (s) => post(`/v1/dismissals/${s.dis}/dismiss-other-method`, TEACH, { expectedVersion: s.ver, method: 'bus', reason: `${MARK} custody` })], ['bad-enum', (s) => post(`/v1/dismissals/${s.dis}/dismiss-other-method`, TEACH, { expectedVersion: s.ver, method: 'van' })]] },
  { action: 'visit.exited', actor: RCC, stateRole: 'rcc_operator', setup: exitSetup, act: (s, k, u) => post(`/v1/visits/${u ? s.visit.toUpperCase() : s.visit}/exit`, RCC, { expectedVersion: s.ver, physicalExitConfirmed: true }, k), entity: (s) => s.visit, sid: (s) => s.sid, upperable: true,
    refuse: [['stale-version', (s) => post(`/v1/visits/${s.visit}/exit`, RCC, { expectedVersion: 99, physicalExitConfirmed: true })], ['teacher-role', (s) => post(`/v1/visits/${s.visit}/exit`, TEACH, { expectedVersion: s.ver, physicalExitConfirmed: true })], ['not-confirmed', (s) => post(`/v1/visits/${s.visit}/exit`, RCC, { expectedVersion: s.ver, physicalExitConfirmed: false })], ['free-text-field', (s) => post(`/v1/visits/${s.visit}/exit`, RCC, { expectedVersion: s.ver, physicalExitConfirmed: true, note: MARK })]] },
  { action: 'batch.clearing_started', actor: RCC, stateRole: 'rcc_operator', setup: clearingSetup, act: (s, k, u) => post(`/v1/batches/${u ? s.batch.toUpperCase() : s.batch}/begin-clearing`, RCC, { expectedVersion: s.ver }, k), entity: (s) => s.batch, sid: (s) => s.sid, upperable: true,
    refuse: [['stale-version', (s) => post(`/v1/batches/${s.batch}/begin-clearing`, RCC, { expectedVersion: 99 })], ['teacher-role', (s) => post(`/v1/batches/${s.batch}/begin-clearing`, TEACH, { expectedVersion: s.ver })], ['free-text-field', (s) => post(`/v1/batches/${s.batch}/begin-clearing`, RCC, { expectedVersion: s.ver, note: MARK })]] },
  { action: 'batch.closed', actor: RCC, stateRole: 'rcc_operator', setup: closeSetup, act: (s, k, u) => post(`/v1/batches/${u ? s.batch.toUpperCase() : s.batch}/close`, RCC, { expectedVersion: s.ver, physicalExitConfirmed: true }, k), entity: (s) => s.batch, sid: (s) => s.sid, upperable: true,
    refuse: [['stale-version', (s) => post(`/v1/batches/${s.batch}/close`, RCC, { expectedVersion: 99, physicalExitConfirmed: true })], ['teacher-role', (s) => post(`/v1/batches/${s.batch}/close`, TEACH, { expectedVersion: s.ver, physicalExitConfirmed: true })], ['not-confirmed', (s) => post(`/v1/batches/${s.batch}/close`, RCC, { expectedVersion: s.ver, physicalExitConfirmed: false })], ['free-text-field', (s) => post(`/v1/batches/${s.batch}/close`, RCC, { expectedVersion: s.ver, physicalExitConfirmed: true, note: MARK })]] },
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

describe(`P2-131bc new writers [${DRIVER}/${process.env.PROBE_EXPECT ?? 'fixed'}]`, { concurrency: 1 }, () => {
  before(async () => { await openCtx(); await installFail(); });
  after(async () => { await closeCtx('p2131bc-new-writers'); });

  it('K/O success writes: exactly one audit + one outbox row, catalog key sets, reason, actor, session, version, no forbidden keys, schema', async () => {
    const badK: string[] = [], badO: string[] = [], badP: string[] = [], reasonDrift: string[] = [], schemaDrift: string[] = [];
    for (const sc of SC) {
      const s = await sc.setup(); const r = await sc.act(s); const ent = sc.entity(s);
      if (r.statusCode !== 200) { badK.push(`${sc.action} act ${cm(r)} ${String(r.body).slice(0, 120)}`); continue; }
      const rows = await audRows(sc.action, ent); const outs = await outRows(sc.action, ent);
      if (rows.length !== 1) { badK.push(`${sc.action} audit rows=${rows.length}`); continue; } if (outs.length !== 1) badO.push(`${sc.action} outbox rows=${outs.length}`);
      const row = rows[0], ev = EVT[sc.action]; const bS = pj(row.before_state), aS = pj(row.after_state);
      const wantB = [...ev.beforeStateKeys].sort().join(','), gotB = Object.keys(bS ?? {}).sort().join(','); const wantA = [...ev.afterStateKeys].sort().join(','), gotA = Object.keys(aS ?? {}).sort().join(',');
      if (gotB !== wantB) badK.push(`${sc.action} before [${gotB}] != [${wantB}]`); if (gotA !== wantA) badK.push(`${sc.action} after [${gotA}] != [${wantA}]`);
      const reasons = String(ev.reason).split('|').map((x: string) => x.trim()); if (!reasons.includes(String(row.reason))) reasonDrift.push(`${sc.action} audit reason '${row.reason}' != catalog '${ev.reason}'`);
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
    check('K', `5 new events: exactly 1 audit row each with the exact p2-131a key sets, real actor, canonical session_id/entity_id, version == post-change, actorRole (${badK.length})`, badK.length === 0, badK.slice(0, 6).join(' | '));
    check('O', `5 new events: exactly 1 outbox row each, payload.auditId == audit id, all five effect flags false, outbox reasonCode == audit reason (${badO.length})`, badO.length === 0, badO.slice(0, 6).join(' | '));
    check('P', `no forbidden key, no free-text marker, no PII-shaped value in any new audit before/after or outbox payload (${badP.length})`, badP.length === 0, badP.slice(0, 6).join(' | '));
    finding('NW-REASON', `audit reason equals the Architect's p2-131a catalog reason for all 5 events (${reasonDrift.length} drift)`, reasonDrift.length === 0, reasonDrift.join(' | '));
    finding('NW-SCHEMA', `outbox payloads validate against packages/contracts/events/*.payload.schema.json (${schemaDrift.length}/5 drift)`, schemaDrift.length === 0, schemaDrift.join(' | '));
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
    check('F', `forced audit failure on 5 new events x ${modes.join('+')}: 5xx, zero change in any table, then a clean retry writes exactly 1 row (${bad.length})`, bad.length === 0, bad.slice(0, 6).join(' | '));
  });

  it('R refusals write nothing; same-key replay writes no second audit/outbox row', async () => {
    const bad: string[] = []; const seen: string[] = [];
    for (const sc of SC) {
      const s = await sc.setup();
      for (const [name, f] of sc.refuse) { const b = await snap(); const r = await f(s); const a = await snap(); const ch = diff(b, a); seen.push(`${sc.action}/${name}=${cm(r)}`);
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
    for (let i = 0; i < R; i++) { // contested student: mark-absent vs dismiss-bus (both need the same expected row)
      const s = await otherSetup('bus'); const rs = await Promise.all([post(`/v1/dismissals/${s.dis}/mark-absent`, TEACH, { expectedVersion: s.ver }), post(`/v1/dismissals/${s.dis}/dismiss-other-method`, TEACH, { expectedVersion: s.ver, method: 'bus' })]); no5xx(rs, 'X absent-vs-bus');
      const st = String((await db().get(`SELECT state FROM student_dismissal WHERE id=?`, [s.dis])).state); const a1 = (await audRows('dismissal.marked_absent', s.dis)).length, a2 = (await audRows('dismissal.dismissed_other_method', s.dis)).length, o1 = (await outRows('dismissal.marked_absent', s.dis)).length, o2 = (await outRows('dismissal.dismissed_other_method', s.dis)).length;
      h('absent-vs-bus', `${rs.map(cm).sort().join('+')} state=${st} a=${a1}/${a2} o=${o1}/${o2}`); if (a1 + a2 !== 1 || o1 + o2 !== 1 || rs.filter((r) => r.statusCode === 200).length !== 1 || (st === 'absent') !== (a1 === 1) || rs.some((r) => r.statusCode >= 500)) bad.push(`absent-vs-bus#${i} ${rs.map(cm)} state=${st} a=${a1}/${a2} o=${o1}/${o2}`);
    }
    note(`X ${JSON.stringify(hist)}`); REC.dataX = hist;
    check('X', `${R} rounds: 5 routes x {same-key, different-key} + absent-vs-bus: exactly one winner, 1 audit + 1 outbox row, 0 5xx, no 40P01 (${bad.length})`, bad.length === 0, bad.slice(0, 6).join(' | '));
  });
});
