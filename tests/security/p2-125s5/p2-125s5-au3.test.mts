/** P2-125s5 (RG Security, Fri 2026-11-20 CT) independent recheck of Backend P2-123k-b AU-3 (8 success events). Local synthetic only. No product code.
 * F  same transaction: DB trigger forces the audit INSERT to fail ('insert'), and on pg/PGlite a DEFERRED constraint trigger fails at COMMIT ('commit');
 *    the state change, idempotency record and every other table must be unchanged (full-DB snapshot); unforced control writes exactly 1 row.
 * K  keys/values: exact p2-120g key sets, catalog reason, real actor, session_id, no forbidden key (26 runtime + widened), marker scan (token, token hash,
 *    note, email, phone, display name, client deny reason) over every AU-3 row.
 * R  refusals write nothing at all (full-DB snapshot); replays write no second row.
 * C  canonical ids: UPPER path / body ids are refused with no row, or stored lower-case canonical.
 * X  races (pg 12 rounds, else 4): double start, double confirm, confirm vs hold, accept vs deny, approve vs deny, double approve: exactly one row for the winner, 0 5xx. */
import { describe, it, before, after } from 'node:test';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs'; import path from 'node:path';
import { DRIVER, ROOT, IDS, J, OAK, RCC, ADM, VER, REC, note, openCtx, closeCtx, db, cm, post, get, check, finding, na, isSqlite, rolesCol, rolesVal, permsCol, permVal, snap, diff, count, H, freshDate, no5xx } from '../p2-125s2/r2-lib.mts';
const CAT = JSON.parse(fs.readFileSync(path.resolve(ROOT, '../../packages/contracts/audit/audit-events.p2-120g.json'), 'utf8'));
const EV: Record<string, any> = Object.fromEntries(CAT.events.map((e: any) => [e.action, e]));
// P2-131bc ruling (RG Security, 2026-12-03 CT): apply the Architect's P2-131a catalog AMENDMENT (audit-events.p2-131a.json amendedEvents) so the exact-key-set check
// stays EXACT (set equality, not a subset): session.started after_state = p2-120g keys + rosterRowsProvisioned (ADR-014 R2 integer count). Nothing else is relaxed;
// P2-131a's forbiddenPayloadKeys (a superset of p2-120g's) are unioned in, which only STRENGTHENS the forbidden-key scan.
const CAT131 = JSON.parse(fs.readFileSync(path.resolve(ROOT, '../../packages/contracts/audit/audit-events.p2-131a.json'), 'utf8'));
for (const am of CAT131.amendedEvents) { const e = EV[am.action]; if (!e) throw new Error(`amended event ${am.action} not in p2-120g catalog`); e.afterStateKeys = [...e.afterStateKeys, ...am.addAfterStateKeys]; }
const WIDENED = ['token', 'opaqueToken', 'acceptToken', 'claimToken', 'contact', 'displayName', 'display_name', 'phoneE164', 'phone_e164', 'reasonText', 'note'];
const FORB = new Set([...CAT.forbiddenPayloadKeys, ...CAT131.forbiddenPayloadKeys, ...WIDENED].map((k: string) => k.replace(/[^a-z0-9]/gi, '').toLowerCase()));
const A = IDS.studentAlice;
const js = (r: any) => { try { return r.json(); } catch { return {}; } };
const MARK = `S5AU3${randomUUID().slice(0, 8)}`; const markers: string[] = [];
const audN = (action: string, id?: string) => count(id ? `SELECT COUNT(*) AS c FROM audit_event WHERE action=? AND entity_id=?` : `SELECT COUNT(*) AS c FROM audit_event WHERE action=?`, id ? [action, id] : [action]);
const audRows = (action: string, id: string) => db().all(`SELECT * FROM audit_event WHERE action=? AND entity_id=? ORDER BY recorded_at`, [action, id]);
const pj = (v: any) => (v == null ? null : typeof v === 'string' ? JSON.parse(v) : v);
const keysDeep = (o: any): string[] => (o && typeof o === 'object' ? Object.entries(o).flatMap(([k, v]) => [k, ...keysDeep(v)]) : []);
const AU3 = Object.keys(EV);
const FAILT = 'p2125s5_fail';

async function bareGuardian() {
  const id = randomUUID(); const email = `${MARK}.${id.slice(0, 6)}@synthetic.invalid`; markers.push(email);
  await db().run(`INSERT INTO app_user (id,display_name,email) VALUES (?,?,?)`, [id, `${MARK}-gname`, email]);
  await db().run(`INSERT INTO membership (id,tenant_id,school_id,user_id,${rolesCol()},version) VALUES (?,?,?,?,?,1)`, [randomUUID(), IDS.tenant, OAK, id, rolesVal(['guardian'])]);
  return id;
}
async function relGuardian(stu: string) {
  const g = await bareGuardian();
  await db().run(`INSERT INTO guardian_student_relationship (id,tenant_id,school_id,guardian_user_id,student_id,source,${permsCol()},effective_from) VALUES (?,?,?,?,?,'school_roster',?,'2026-01-01T00:00:00.000Z')`, [randomUUID(), IDS.tenant, OAK, g, stu, permVal(['view_today', 'create_delegation'])]);
  return g;
}
async function draft(mode: 'STANDARD' | 'ENHANCED_SECURITY' = 'STANDARD') {
  const r = await post('/v1/sessions', ADM, { schoolId: OAK, schoolDate: freshDate(), mode, policyRevision: 1 });
  if (r.statusCode !== 201) throw new Error(`draft ${cm(r)} ${String(r.body).slice(0, 200)}`);
  const j = js(r); return { sid: String(j.id ?? j.sessionId), version: Number(j.version ?? 1) };
}
async function ready() {
  const s = await draft(); const st = await post(`/v1/sessions/${s.sid}/start`, ADM, { expectedVersion: s.version }); if (st.statusCode !== 200) throw new Error(`start ${cm(st)}`);
  const g = await relGuardian(J); const visit = randomUUID(); let dis = randomUUID();
  await db().run(`INSERT INTO vehicle_visit (id,tenant_id,school_id,session_id,lane_id,state,version) VALUES (?,?,?,?,'L1','queued',1)`, [visit, IDS.tenant, OAK, s.sid]);
  await db().run(`INSERT INTO visit_student (visit_id,student_id) VALUES (?,?)`, [visit, J]);
  // P2-131bc ruling (RG Security, 2026-12-03 CT): ADR-014 session start now provisions an 'expected' student_dismissal row per active student, so the old
  // fixture INSERT hits UNIQUE(session_id,student_id). Fixture-only change: reuse the provisioned row via UPDATE (id looked up, not invented); if no row exists
  // (pre-ADR-014 control) fall back to the original INSERT. Every assertion below still runs against real API writes.
  const prov = await db().get(`SELECT id FROM student_dismissal WHERE session_id=? AND student_id=?`, [s.sid, J]);
  if (prov) { dis = String(prov.id); await db().run(`UPDATE student_dismissal SET visit_id=?, state='ready_for_pickup', version=1 WHERE id=?`, [visit, dis]); }
  else await db().run(`INSERT INTO student_dismissal (id,tenant_id,school_id,session_id,student_id,visit_id,state,version) VALUES (?,?,?,?,?,?,'ready_for_pickup',1)`, [dis, IDS.tenant, OAK, s.sid, J, visit]);
  const a = await post(`/v1/visits/${visit}/guardian-arrival`, VER, { studentId: J, guardianUserId: g }); if (a.statusCode !== 200) throw new Error(`arrival ${cm(a)} ${String(a.body).slice(0, 200)}`);
  return { sid: s.sid, visit, dis, g };
}
async function handed() { const v = await ready(); const h = await post(`/v1/dismissals/${v.dis}/handoff`, RCC, { expectedVersion: 1, visitId: v.visit }); if (h.statusCode !== 200) throw new Error(`handoff ${cm(h)} ${String(h.body).slice(0, 200)}`); return { ...v, rc: String(js(h).releaseCommitId) }; }
async function invite() {
  const g = await bareGuardian(); const noteV = `${MARK}-note-${randomUUID().slice(0, 6)}`; markers.push(noteV);
  const r = await post('/v1/invitations', ADM, { guardianUserId: g, studentId: A, permissions: ['view_today'], note: noteV });
  if (r.statusCode !== 201) throw new Error(`invite ${cm(r)} ${String(r.body).slice(0, 200)}`);
  const j = js(r); const tok = String(j.acceptToken); markers.push(tok, H(tok));
  return { g, inv: String(j.invitationId), tok, version: Number(j.version) };
}
async function accepted() { const i = await invite(); const a = await post('/v1/invitations/accept', i.g, { token: i.tok }); if (a.statusCode !== 200) throw new Error(`accept ${cm(a)}`); return { ...i, version: Number(js(a).version) }; }
const CSVH = 'student_external_id,student_display_name,classroom_id,guardian_external_id,guardian_display_name,guardian_email,guardian_phone_e164,permissions';
async function importOnce(ext: string, gext: string, email: string, perms: string) {
  const c = await post('/v1/imports', ADM, { csv: [CSVH, `${ext},${MARK} Kid,room-101,${gext},${MARK} Gdn,${email},+15555550142,${perms}`].join('\n'), filename: `${MARK}.csv` });
  if (c.statusCode !== 201) throw new Error(`import create ${cm(c)} ${String(c.body).slice(0, 200)}`);
  return String(js(c).importId);
}
async function importedOpen() {
  const ext = `syn-s5-${randomUUID().slice(0, 8)}`, gext = `g-s5-${randomUUID().slice(0, 8)}`, email = `${gext}.${MARK}@synthetic.invalid`.toLowerCase(); markers.push(email, '+15555550142', `${MARK} Gdn`);
  const id1 = await importOnce(ext, gext, email, 'view_today'); const c1 = await post(`/v1/imports/${id1}/commit`, ADM, {}); if (c1.statusCode !== 200) throw new Error(`import commit1 ${cm(c1)} ${String(c1.body).slice(0, 200)}`);
  const g = await db().get(`SELECT id FROM app_user WHERE lower(email)=?`, [email]); if (!g) throw new Error(`import guardian not found ${email}`); const inv = await db().get(`SELECT id FROM guardian_invitation WHERE guardian_user_id=? AND school_id=?`, [g.id, OAK]); if (!inv) throw new Error('import invitation not found');
  const id2 = await importOnce(ext, gext, email, 'view_today|request_plan_change');
  return { inv: String(inv.id), id2 };
}
async function installFail() {
  await db().exec(`CREATE TABLE ${FAILT} (action TEXT, mode TEXT)`);
  if (isSqlite()) await db().exec(`CREATE TRIGGER p2125s5_ins BEFORE INSERT ON audit_event WHEN EXISTS (SELECT 1 FROM ${FAILT} WHERE action = NEW.action AND mode = 'insert') BEGIN SELECT RAISE(ABORT, 'p2125s5 forced insert failure'); END`);
  else {
    await db().exec(`CREATE OR REPLACE FUNCTION p2125s5_fail_fn() RETURNS trigger LANGUAGE plpgsql AS $f$ BEGIN IF EXISTS (SELECT 1 FROM ${FAILT} WHERE action = NEW.action AND mode = TG_ARGV[0]) THEN RAISE EXCEPTION 'p2125s5 forced % failure', TG_ARGV[0]; END IF; RETURN NEW; END $f$`);
    await db().exec(`CREATE TRIGGER p2125s5_ins BEFORE INSERT ON audit_event FOR EACH ROW EXECUTE FUNCTION p2125s5_fail_fn('insert')`);
    await db().exec(`CREATE CONSTRAINT TRIGGER p2125s5_cmt AFTER INSERT ON audit_event DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION p2125s5_fail_fn('commit')`);
  }
}
const setFail = async (action: string | null, mode = 'insert') => { await db().run(`DELETE FROM ${FAILT}`); if (action) await db().run(`INSERT INTO ${FAILT} (action, mode) VALUES (?, ?)`, [action, mode]); };

type Sc = { action: string; actor: string; setup: () => Promise<any>; act: (s: any, key?: string) => Promise<any>; entity: (s: any) => string; sid: (s: any) => string | null; refuse: (s: any) => Promise<any>; upper?: (s: any) => Promise<any> };
const SC: Sc[] = [
  { action: 'session.started', actor: ADM, setup: () => draft(), act: (s, k) => post(`/v1/sessions/${s.sid}/start`, ADM, { expectedVersion: s.version }, k), entity: (s) => s.sid, sid: (s) => s.sid,
    refuse: (s) => post(`/v1/sessions/${s.sid}/start`, ADM, { expectedVersion: 99 }), upper: (s) => post(`/v1/sessions/${s.sid.toUpperCase()}/start`, ADM, { expectedVersion: s.version }) },
  { action: 'dismissal.release_authorized', actor: RCC, setup: () => ready(), act: (v, k) => post(`/v1/dismissals/${v.dis}/handoff`, RCC, { expectedVersion: 1, visitId: v.visit }, k), entity: (v) => v.dis, sid: (v) => v.sid,
    refuse: (v) => post(`/v1/dismissals/${v.dis}/handoff`, RCC, { expectedVersion: 1, visitId: randomUUID() }), upper: (v) => post(`/v1/dismissals/${v.dis.toUpperCase()}/handoff`, RCC, { expectedVersion: 1, visitId: v.visit.toUpperCase() }) },
  { action: 'dismissal.physical_handoff_confirmed', actor: RCC, setup: () => handed(), act: (v, k) => post(`/v1/dismissals/${v.dis}/confirm-physical-handoff`, RCC, { expectedVersion: 2, releaseCommitId: v.rc }, k), entity: (v) => v.dis, sid: (v) => v.sid,
    refuse: (v) => post(`/v1/dismissals/${v.dis}/confirm-physical-handoff`, RCC, { expectedVersion: 2, releaseCommitId: randomUUID() }), upper: (v) => post(`/v1/dismissals/${v.dis.toUpperCase()}/confirm-physical-handoff`, RCC, { expectedVersion: 2, releaseCommitId: v.rc.toUpperCase() }) },
  { action: 'guardian_invitation.created', actor: ADM, setup: async () => ({ g: await bareGuardian() }), act: (s, k) => post('/v1/invitations', ADM, { guardianUserId: s.g, studentId: A, permissions: ['view_today'], note: (() => { const n = `${MARK}-cnote`; markers.push(n); return n; })() }, k), entity: (s) => s.inv ?? '', sid: () => null,
    refuse: (s) => post('/v1/invitations', ADM, { guardianUserId: s.g, studentId: randomUUID(), permissions: ['view_today'] }), upper: (s) => post('/v1/invitations', ADM, { guardianUserId: s.g.toUpperCase(), studentId: A, permissions: ['view_today'] }) },
  { action: 'guardian_invitation.accepted', actor: 'g', setup: () => invite(), act: (i, k) => post('/v1/invitations/accept', i.g, { token: i.tok }, k), entity: (i) => i.inv, sid: () => null,
    refuse: (i) => post('/v1/invitations/accept', i.g, { token: 'x'.repeat(40) }) },
  { action: 'guardian_invitation.approved', actor: ADM, setup: () => accepted(), act: (i, k) => post(`/v1/invitations/${i.inv}/approve`, ADM, { expectedVersion: i.version }, k), entity: (i) => i.inv, sid: () => null,
    refuse: (i) => post(`/v1/invitations/${i.inv}/approve`, ADM, { expectedVersion: 99 }), upper: (i) => post(`/v1/invitations/${i.inv.toUpperCase()}/approve`, ADM, { expectedVersion: i.version }) },
  { action: 'guardian_invitation.denied', actor: ADM, setup: () => invite(), act: (i, k) => post(`/v1/invitations/${i.inv}/deny`, ADM, { expectedVersion: i.version, reason: (() => { const n = `${MARK}-denyreason custody 555-0100`; markers.push(n); return n; })() }, k), entity: (i) => i.inv, sid: () => null,
    refuse: (i) => post(`/v1/invitations/${i.inv}/deny`, ADM, { expectedVersion: 99, reason: 'x' }), upper: (i) => post(`/v1/invitations/${i.inv.toUpperCase()}/deny`, ADM, { expectedVersion: i.version }) },
  { action: 'guardian_invitation.updated', actor: ADM, setup: () => importedOpen(), act: (s, k) => post(`/v1/imports/${s.id2}/commit`, ADM, {}, k), entity: (s) => s.inv, sid: () => null,
    refuse: (s) => post(`/v1/imports/${randomUUID()}/commit`, ADM, {}) },
];
const actorOf = (sc: Sc, s: any) => (sc.actor === 'g' ? s.g : sc.actor);
async function entityAfter(sc: Sc, s: any, r: any) { if (sc.action === 'guardian_invitation.created') s.inv = String(js(r).invitationId ?? ''); return sc.entity(s); }

describe(`P2-125s5 AU-3 recheck [${DRIVER}/${process.env.PROBE_EXPECT ?? 'fixed'}]`, () => {
  before(async () => { await openCtx(); await installFail(); });
  after(async () => { await closeCtx('s5-au3'); });

  it('F same transaction: forced audit failure (insert, and commit on pg/PGlite) leaves every table unchanged; control writes exactly 1 row', async () => {
    const modes = isSqlite() ? ['insert'] : ['insert', 'commit']; if (isSqlite()) na('F', 'commit-time', 'sql.js has no deferred constraint triggers');
    const bad: string[] = []; const res: string[] = [];
    for (const sc of SC) for (const mode of modes) {
      const s = await sc.setup(); await setFail(sc.action, mode);
      const b = await snap(); const r = await sc.act(s); await setFail(null); const a = await snap();
      const ch = diff(b, a).filter((t) => !t.startsWith(FAILT));
      res.push(`${sc.action}/${mode}: ${cm(r)} changed=${ch.join(',') || 'none'}`);
      if (ch.length || r.statusCode < 500) bad.push(res.at(-1)!);
      if (/p2125s5 forced/.test(String(r.body))) bad.push(`${sc.action}/${mode} response echoes DB error text`);
    }
    note(`F ${JSON.stringify(res)}`); (REC.F ??= { steps: [] }).results = res;
    check('F', `forced audit failure on 8 AU-3 events x ${modes.join('+')}: 5xx, no state/idempotency/other-table change (${bad.length} violations)`, bad.length === 0, bad.slice(0, 6).join(' | '));
  });

  it('K/R/P: one row per success with catalog keys, reason, actor, session_id; refusals write nothing; replay writes no second row', async () => {
    const badK: string[] = [], badR: string[] = [], badP: string[] = []; const seen: Record<string, number> = {};
    for (const sc of SC) {
      const s = await sc.setup();
      // refusal: nothing written at all
      const b0 = await snap(); const rr = await sc.refuse(s); const a0 = await snap(); const ch0 = diff(b0, a0);
      if (rr.statusCode < 400 || rr.statusCode >= 500 || ch0.length) badR.push(`${sc.action} refusal ${cm(rr)} wrote=${ch0.join(',') || 'none'}`);
      note(`R ${sc.action} refusal ${cm(rr)} wrote=${ch0.join(',') || 'none'}`);
      const key = randomUUID(); const r = await sc.act(s, key);
      if (r.statusCode !== 200 && r.statusCode !== 201) { badK.push(`${sc.action} success ${cm(r)} ${String(r.body).slice(0, 160)}`); continue; }
      const ent = await entityAfter(sc, s, r); const rows = await audRows(sc.action, ent); seen[sc.action] = rows.length;
      if (rows.length !== 1) badK.push(`${sc.action} rows=${rows.length}`);
      const row = rows.at(-1); if (!row) continue;
      const ev = EV[sc.action]; const bS = pj(row.before_state), aS = pj(row.after_state);
      const wantB = [...(ev.beforeStateKeys ?? [])].sort().join(','), gotB = Object.keys(bS ?? {}).sort().join(',');
      const wantA = [...ev.afterStateKeys].sort().join(','), gotA = Object.keys(aS ?? {}).sort().join(',');
      if (gotB !== wantB) badK.push(`${sc.action} before [${gotB}] != [${wantB}]`);
      if (gotA !== wantA) badK.push(`${sc.action} after [${gotA}] != [${wantA}]`);
      if (String(row.reason) !== String(ev.reason)) badK.push(`${sc.action} reason ${row.reason}`);
      if (String(row.actor_id) !== actorOf(sc, s)) badK.push(`${sc.action} actor ${row.actor_id}`);
      if (String(row.outcome) !== 'success') badK.push(`${sc.action} outcome ${row.outcome}`);
      if ((row.session_id == null ? null : String(row.session_id)) !== sc.sid(s)) badK.push(`${sc.action} session_id ${row.session_id} want ${sc.sid(s)}`);
      const fk = keysDeep({ bS, aS }).filter((k) => FORB.has(k.replace(/[^a-z0-9]/gi, '').toLowerCase())); if (fk.length) badP.push(`${sc.action} forbidden keys ${fk}`);
      const blob = JSON.stringify(row); const hit = markers.filter((m) => blob.includes(m)); if (hit.length || blob.includes(MARK)) badP.push(`${sc.action} carries marker(s) ${hit.map((h) => h.slice(0, 20))}`);
      const ids = keysDeep(aS).length ? Object.entries(aS ?? {}).filter(([k]) => /Id$/.test(k)).map(([, v]) => String(v)) : []; if ([ent, ...ids].some((x) => /[A-F]/.test(x))) badK.push(`${sc.action} non-canonical id in row`);
      // replay with the same key: no second row
      const rp = await sc.act(s, key); const n2 = (await audRows(sc.action, ent)).length;
      note(`K ${sc.action} ok=${cm(r)} rows=${rows.length} replay=${cm(rp)} rowsAfterReplay=${n2} after=${JSON.stringify(aS)}`);
      if (n2 !== 1) badR.push(`${sc.action} replay ${cm(rp)} rows=${n2}`); if (rp.statusCode >= 500) badR.push(`${sc.action} replay 5xx`);
    }
    (REC.K ??= { steps: [] }).seen = seen;
    check('K', `8 AU-3 events: exactly 1 row, exact p2-120g key sets, catalog reason, real actor, session_id (${badK.length})`, badK.length === 0 && AU3.every((a) => seen[a] === 1), badK.slice(0, 8).join(' | ') + ` seen=${JSON.stringify(seen)}`);
    check('R', `refusals write nothing (full-DB snapshot) and same-key replays add no row (${badR.length})`, badR.length === 0, badR.slice(0, 8).join(' | '));
    check('P', `no forbidden key (runtime 26 + widened), no token/hash/note/email/phone/name/deny-reason value (${badP.length})`, badP.length === 0, badP.slice(0, 8).join(' | '));
  });

  it('C canonical ids: UPPER path/body ids are refused without a row, or the row is canonical; audit row iff state changed', async () => {
    const bad: string[] = []; const res: string[] = []; const fx: string[] = [];
    for (const sc of SC.filter((x) => x.upper)) {
      const s = await sc.setup(); const n0 = await audN(sc.action); const b = await snap(); const r = await sc.upper!(s); const a = await snap(); const n1 = await audN(sc.action);
      const newRows = n1 - n0; const ch = diff(b, a).filter((t) => !t.startsWith('audit_event') && !t.startsWith('idempotency_record'));
      const rows = newRows ? await db().all(`SELECT entity_id, before_state, after_state, session_id FROM audit_event WHERE action=? ORDER BY recorded_at DESC LIMIT 1`, [sc.action]) : [];
      const blob = JSON.stringify(rows[0] ?? {}); const up = blob.match(/[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}/g)?.filter((u) => /[A-F]/.test(u)) ?? [];
      const line = `${sc.action}: ${cm(r)} auditRows+${newRows} stateTablesChanged=${ch.join(',') || 'none'} idem=${diff(b, a).some((t) => t.startsWith('idempotency_record'))} upperIdsInRow=${up.length}`; res.push(line);
      if (up.length) bad.push(line);
      if ((newRows === 1) !== (ch.length > 0) || newRows > 1) bad.push(`audit/state mismatch ${line}`);
      if (r.statusCode >= 500) fx.push(line);
      if (r.statusCode >= 400 && r.statusCode < 500 && (newRows || ch.length)) bad.push(`refused but wrote ${line}`);
    }
    note(`C ${JSON.stringify(res)}`); (REC.C ??= { steps: [] }).results = res;
    check('C', `UPPER ids on 6 AU-3 routes: audit ids canonical; exactly one audit row iff the state changed; 4xx writes nothing (${bad.length})`, bad.length === 0, bad.join(' | '));
    finding('NF-26', `UPPER id never yields a 5xx after a committed write (${fx.length})`, fx.length === 0, fx.join(' | '));
  });

  it('X races: exactly one row for the winner, 0 5xx', async () => {
    const R = DRIVER === 'pg' ? 12 : 4; const bad: string[] = []; const hist: Record<string, Record<string, number>> = {};
    const h = (k: string, v: string) => { (hist[k] ??= {})[v] = (hist[k][v] ?? 0) + 1; };
    for (let i = 0; i < R; i++) {
      { const s = await draft(); const rs = await Promise.all([0, 1].map(() => post(`/v1/sessions/${s.sid}/start`, ADM, { expectedVersion: 1 }))); no5xx(rs, 'X start'); const n = await audN('session.started', s.sid); const w = rs.filter((r) => r.statusCode === 200).length; h('start', `${rs.map(cm).sort()} rows=${n}`); if (n !== 1 || w !== 1) bad.push(`start#${i} rows=${n} wins=${w}`); }
      { const v = await handed(); const rs = await Promise.all([0, 1].map(() => post(`/v1/dismissals/${v.dis}/confirm-physical-handoff`, RCC, { expectedVersion: 2, releaseCommitId: v.rc }))); no5xx(rs, 'X confirm'); const n = await audN('dismissal.physical_handoff_confirmed', v.dis); const w = rs.filter((r) => r.statusCode === 200).length; h('confirm2', `${rs.map(cm).sort()} rows=${n}`); if (n !== 1 || w !== 1) bad.push(`confirm#${i} rows=${n} wins=${w}`); }
      { const v = await handed(); const rs = await Promise.all([post(`/v1/dismissals/${v.dis}/confirm-physical-handoff`, RCC, { expectedVersion: 2, releaseCommitId: v.rc }), post(`/v1/dismissals/${v.dis}/hold`, RCC, { expectedVersion: 2, reason: 'wait' })]); no5xx(rs, 'X confirm-hold'); const n = await audN('dismissal.physical_handoff_confirmed', v.dis); const st = String((await db().get(`SELECT state FROM student_dismissal WHERE id=?`, [v.dis])).state); h('confirm-hold', `${rs.map(cm)} state=${st} rows=${n}`); if ((st === 'handed_over') !== (n === 1) || n > 1 || (rs[0].statusCode === 200) !== (n === 1)) bad.push(`confirm-hold#${i} state=${st} rows=${n} ${rs.map(cm)}`); }
      { const iv = await invite(); const rs = await Promise.all([post('/v1/invitations/accept', iv.g, { token: iv.tok }), post(`/v1/invitations/${iv.inv}/deny`, ADM, { expectedVersion: iv.version })]); no5xx(rs, 'X acc-deny'); const na_ = await audN('guardian_invitation.accepted', iv.inv), nd = await audN('guardian_invitation.denied', iv.inv); const st = String((await db().get(`SELECT state FROM guardian_invitation WHERE id=?`, [iv.inv])).state); h('acc-deny', `${rs.map(cm)} ${st} a=${na_} d=${nd}`); if (st === 'denied' ? !(nd === 1 && na_ === 0 && rs[1].statusCode === 200 && rs[0].statusCode >= 400) : !(na_ === 1 && nd === 0 && rs[0].statusCode === 200 && rs[1].statusCode >= 400)) bad.push(`acc-deny#${i} ${st} a=${na_} d=${nd} ${rs.map(cm)}`); }
      { const iv = await accepted(); const rs = await Promise.all([post(`/v1/invitations/${iv.inv}/approve`, ADM, { expectedVersion: iv.version }), post(`/v1/invitations/${iv.inv}/deny`, ADM, { expectedVersion: iv.version })]); no5xx(rs, 'X appr-deny'); const np = await audN('guardian_invitation.approved', iv.inv), nd = await audN('guardian_invitation.denied', iv.inv); const st = String((await db().get(`SELECT state FROM guardian_invitation WHERE id=?`, [iv.inv])).state); const rels = await count(`SELECT COUNT(*) AS c FROM guardian_student_relationship WHERE guardian_user_id=? AND student_id=?`, [iv.g, A]); h('appr-deny', `${rs.map(cm)} ${st} p=${np} d=${nd} rels=${rels}`); if (np + nd !== 1 || (st === 'active') !== (np === 1) || rels !== np) bad.push(`appr-deny#${i} ${st} p=${np} d=${nd} rels=${rels} ${rs.map(cm)}`); }
      { const iv = await accepted(); const rs = await Promise.all([0, 1].map(() => post(`/v1/invitations/${iv.inv}/approve`, ADM, { expectedVersion: iv.version }))); no5xx(rs, 'X appr2'); const np = await audN('guardian_invitation.approved', iv.inv); const rels = await count(`SELECT COUNT(*) AS c FROM guardian_student_relationship WHERE guardian_user_id=? AND student_id=?`, [iv.g, A]); h('appr2', `${rs.map(cm).sort()} p=${np} rels=${rels}`); if (np !== 1 || rels !== 1) bad.push(`appr2#${i} p=${np} rels=${rels}`); }
    }
    note(`X ${JSON.stringify(hist)}`); (REC.X ??= { steps: [] }).hist = hist;
    check('X', `${R} rounds x 6 race families: exactly one AU-3 row for the winner, losers write none, 0 5xx (${bad.length})`, bad.length === 0, bad.slice(0, 8).join(' | '));
  });
});
