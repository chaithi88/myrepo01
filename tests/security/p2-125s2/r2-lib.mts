/** P2-125s resumed run (Thu 2026-11-12 CT) shared helpers for the r2 probes. Local synthetic only. No product code.
 * PROBE_DRIVER=sqljs|pglite|pg  PROBE_EXPECT=fixed|baseline  PROBE_ROOT=<dir>/services/cloud-api
 * fixed   : any failed check is a BAD (process.exitCode=1)  -> fail-loud at a2227ecb
 * baseline: failed checks are recorded as REPRODUCED (gap present at the control); passing checks as HELD-AT-CONTROL; never exits 1 */
import { randomUUID, createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import path from 'node:path';

export const HERE = path.dirname(fileURLToPath(import.meta.url));
export const ROOT = process.env.PROBE_ROOT ?? path.resolve(HERE, '../../../services/cloud-api');
export const DRIVER = process.env.PROBE_DRIVER ?? 'sqljs';
export const EXPECT = process.env.PROBE_EXPECT ?? 'fixed';
export const FIXED = EXPECT === 'fixed';
export const H = (t: string) => createHash('sha256').update(t).digest('hex');
export const isSqlite = () => DRIVER === 'sqljs';
export const rolesCol = () => (isSqlite() ? 'roles_json' : 'roles');
export const rolesVal = (r: string[]) => (isSqlite() ? JSON.stringify(r) : r);
export const permsCol = () => (isSqlite() ? 'permissions_json' : 'permissions');
export const permVal = (p: string[]) => (isSqlite() ? JSON.stringify(p) : p);

export const { seedSyntheticFixture, SEED_SCHOOL_DATE } = await import(`${ROOT}/src/db/seed.ts`);
export const { IDS } = await import(`${ROOT}/src/db/ids.ts`);
const { buildApp } = await import(`${ROOT}/src/app.ts`);
export const { authHeaders } = await import(`${ROOT}/test/helpers/authHeaders.ts`);
const { openProbeDb, probeDrop } = await import(`${HERE}/probe-db.mts`);

export const OAK = IDS.schoolOak;
export const J = IDS.studentJordan, RILEY = IDS.studentRiley;
export const RCC = IDS.userOakRcc, VER = IDS.userOakVerifier, ADM = IDS.userOakAdmin;
export const SESS = IDS.sessionOakEnhanced;
export const G = IDS.userOakGuardianAvery;

export const ctx: { db: any; app: any } = { db: null, app: null };
export const BAD: string[] = [];
export const REC: Record<string, any> = {};
export const FINDINGS: string[] = [];
let TAG = 'R2';
export const setTag = (t: string) => { TAG = t; };
export const note = (s: string) => console.log(`${TAG}[${DRIVER}/${EXPECT}] ${s}`);
export const fail = (s: string) => { BAD.push(s); note(`!!! ${s}`); };

export async function openCtx() {
  ctx.db = await openProbeDb(ROOT, DRIVER, seedSyntheticFixture);
  ctx.app = await buildApp(ctx.db); await ctx.app.ready();
  note(`opened ${ctx.db.driver} root=${ROOT}`);
}
export async function closeCtx(jsonName?: string) {
  note(`BAD(${BAD.length})=${JSON.stringify(BAD).slice(0, 6000)}`);
  if (jsonName && process.env.PROBE_JSON_DIR) {
    fs.mkdirSync(process.env.PROBE_JSON_DIR, { recursive: true });
    fs.writeFileSync(path.join(process.env.PROBE_JSON_DIR, `${jsonName}-${DRIVER}-${EXPECT}.json`), JSON.stringify({ driver: DRIVER, expect: EXPECT, root: ROOT, bad: BAD, rec: REC }, null, 1));
  }
  if (FIXED && BAD.length) process.exitCode = 1;
  else if (FIXED && FINDINGS.length) { process.exitCode = 3; note(`FINDINGS(${FINDINGS.length}) exit 3 = known open finding(s), not a regression: ${JSON.stringify(FINDINGS).slice(0, 3000)}`); }
  if (process.env.PROBE_AUDIT_DUMP_DIR) { try { const { auditDump } = await import('../p2-125s5/audit-dump.mts'); await auditDump(ctx.db, DRIVER); } catch (e) { note(`audit dump failed: ${e}`); } } // P2-125s5 k-b, env-gated
  await ctx.app?.close(); await ctx.db?.close(); await probeDrop();
}

export const db = () => ctx.db;
export const cm = (r: any) => {
  if (r == null) return 'null';
  try { const j = r.json(); return `${r.statusCode}/${j.code ?? (j.valid === false ? `valid:false:${j.reasonCode ?? ''}` : j.outcome ?? 'ok')}`; } catch { return `${r?.statusCode ?? '?'}/?`; }
};
export const post = (url: string, actor: string, body: object, key = randomUUID(), school = OAK) =>
  ctx.app.inject({ method: 'POST', url, headers: authHeaders(actor, school, key), payload: body });
export const get = (url: string, actor: string, school = OAK) => ctx.app.inject({ method: 'GET', url, headers: authHeaders(actor, school) });
export const routeAbsent = (r: any) => r?.statusCode === 404 && /Route .* not found/i.test(String(r?.body ?? ''));

/** record a check: fixed -> BAD on failure; baseline -> REPRODUCED/HELD-AT-CONTROL */
export function check(line: string, step: string, ok: boolean, detail = '', opts: { expectGapAtControl?: boolean } = {}) {
  const rec = (REC[line] ??= { steps: [] as any[] });
  let verdict: string;
  if (FIXED) { verdict = ok ? 'PASS' : 'FAIL'; if (!ok) fail(`${line} ${step}: ${detail}`); }
  else verdict = ok ? 'HELD-AT-CONTROL' : 'REPRODUCED-GAP';
  rec.steps.push({ step, verdict, detail, expectGapAtControl: !!opts.expectGapAtControl });
  note(`${line} ${step} => ${verdict} ${detail}`);
}
/** a deliberately-loud known/new FINDING: records verdict FINDING, makes the run exit 3 (not 1) so it can never be mistaken for PASS */
export function finding(line: string, step: string, ok: boolean, detail = '') {
  const rec = (REC[line] ??= { steps: [] as any[] });
  const verdict = FIXED ? (ok ? 'PASS' : 'FINDING') : (ok ? 'HELD-AT-CONTROL' : 'REPRODUCED-GAP');
  if (FIXED && !ok) FINDINGS.push(`${line} ${step}: ${detail}`);
  rec.steps.push({ step, verdict, detail });
  note(`${line} ${step} => ${verdict} ${detail}`);
}
export function na(line: string, step: string, why: string) {
  (REC[line] ??= { steps: [] }).steps.push({ step, verdict: 'N/A', detail: why });
  note(`${line} ${step} => N/A ${why}`);
}

/** full-database snapshot: per-table row count + sha256 over sorted JSON rows */
export async function tables(): Promise<string[]> {
  const rows = isSqlite()
    ? await db().all(`SELECT name AS t FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name`)
    : await db().all(`SELECT table_name AS t FROM information_schema.tables WHERE table_schema='public' AND table_type='BASE TABLE' ORDER BY table_name`);
  return rows.map((r: any) => String(r.t));
}
export type Snap = Record<string, { n: number; h: string }>;
export async function snap(): Promise<Snap> {
  const out: Snap = {};
  for (const t of await tables()) {
    const rows = (await db().all(`SELECT * FROM ${t}`)).map((r: any) => JSON.stringify(r, (_k, v) => (typeof v === 'bigint' ? String(v) : v))).sort();
    out[t] = { n: rows.length, h: H(rows.join('\n')) };
  }
  return out;
}
export function diff(a: Snap, b: Snap): string[] {
  const ch: string[] = [];
  for (const t of Object.keys(b)) if (!a[t] || a[t].h !== b[t].h) ch.push(`${t}(${a[t]?.n ?? 0}->${b[t].n})`);
  return ch;
}
/** run an action, require status (+code) and (optionally) NO database change at all */
export async function refused(line: string, step: string, action: () => Promise<any>, want: { status: number | number[]; code?: string | string[] | null; noWrite?: boolean; allowDiff?: string[] }, opts: { expectGapAtControl?: boolean } = {}) {
  const b = await snap(); const r = await action(); const a = await snap();
  const statuses = Array.isArray(want.status) ? want.status : [want.status];
  let codeOk = true;
  if (want.code) {
    const codes = Array.isArray(want.code) ? want.code : [want.code];
    let j: any = {}; try { j = r.json(); } catch { /* */ }
    codeOk = codes.includes(String(j.code ?? j.outcome ?? (j.valid === false ? 'valid:false' : '')));
  }
  const changed = diff(b, a).filter((t) => !(want.allowDiff ?? []).some((p) => t.startsWith(p)));
  const wrote = want.noWrite !== false && changed.length > 0;
  check(line, step, statuses.includes(r.statusCode) && codeOk && !wrote, `${cm(r)} want ${statuses.join('|')}${want.code ? '/' + want.code : ''}${wrote ? ` WROTE:${changed.join(',')}` : ''}`, opts);
  return r;
}

export async function newGuardian(stu = J, extraPerms: string[] = []) {
  const id = randomUUID();
  await db().run(`INSERT INTO app_user (id,display_name,email) VALUES (?,'R2g',?)`, [id, `${id}@synthetic.invalid`]);
  await db().run(`INSERT INTO membership (id,tenant_id,school_id,user_id,${rolesCol()},version) VALUES (?,?,?,?,?,1)`, [randomUUID(), IDS.tenant, OAK, id, rolesVal(['guardian'])]);
  await db().run(`INSERT INTO guardian_student_relationship (id,tenant_id,school_id,guardian_user_id,student_id,source,${permsCol()},effective_from)
    VALUES (?,?,?,?,?,'school_roster',?,'2026-01-01T00:00:00.000Z')`, [randomUUID(), IDS.tenant, OAK, id, stu, permVal(['view_today', 'create_delegation', ...extraPerms])]);
  return id;
}
export const restrict = (g: string, stu = J) => db().run(`UPDATE guardian_student_relationship SET restriction_ref='active_hold' WHERE guardian_user_id=? AND student_id=?`, [g, stu]);
export const endRelationship = (g: string, stu = J) => db().run(`UPDATE guardian_student_relationship SET effective_to=? WHERE guardian_user_id=? AND student_id=?`, [new Date(Date.now() - 60_000).toISOString(), g, stu]);
export const setMode = (mode: 'STANDARD' | 'ENHANCED_SECURITY', sid = SESS) => db().run(`UPDATE dismissal_session SET mode=? WHERE id=?`, [mode, sid]);

export type Fx = { visit: string; dis: string; g: string; del: string | null; tok: string | null; claimTok: string | null };
/** fresh visit+dismissal (ready_for_pickup) for Jordan on the seed session; 'delegate' = validated QR pass, 'guardian' = guardian arrival */
export async function fixture(kind: 'guardian' | 'delegate' = 'delegate', opts: { windowEndMs?: number } = {}): Promise<Fx> {
  await db().run(`DELETE FROM release_reservation WHERE student_id=?`, [J]);
  await db().run(`DELETE FROM student_dismissal WHERE student_id=?`, [J]);
  const visit = randomUUID(), dis = randomUUID(), g = await newGuardian();
  await db().run(`INSERT INTO vehicle_visit (id,tenant_id,school_id,session_id,lane_id,state,version) VALUES (?,?,?,?,'L1','queued',1)`, [visit, IDS.tenant, OAK, SESS]);
  await db().run(`INSERT INTO visit_student (visit_id,student_id) VALUES (?,?)`, [visit, J]);
  await db().run(`INSERT INTO student_dismissal (id,tenant_id,school_id,session_id,student_id,visit_id,state,version) VALUES (?,?,?,?,?,?,'ready_for_pickup',1)`, [dis, IDS.tenant, OAK, SESS, J, visit]);
  let del: string | null = null, tok: string | null = null, claimTok: string | null = null;
  if (kind === 'guardian') {
    const r = await post(`/v1/visits/${visit}/guardian-arrival`, VER, { studentId: J, guardianUserId: g });
    if (r.statusCode !== 200) throw new Error(`fixture guardian arrival ${cm(r)}`);
  } else {
    del = randomUUID(); tok = `tok-${randomUUID()}`; const now = Date.now();
    await db().run(`INSERT INTO delegation (id,tenant_id,school_id,student_id,delegate_name,delegate_contact,school_date,window_start,window_end,creator_user_id,authorization_revision,state,version)
      VALUES (?,?,?,?,'R2','x',?,?,?,?,1,'active',1)`, [del, IDS.tenant, OAK, J, SEED_SCHOOL_DATE, new Date(now - 3600_000).toISOString(), new Date(now + (opts.windowEndMs ?? 86400_000)).toISOString(), g]);
    await db().run(`INSERT INTO qr_presentation (id,delegation_id,nonce_hash,expires_at,key_version) VALUES (?,?,?,'2099-01-01T00:00:00.000Z',1)`, [randomUUID(), del, H(tok)]);
    claimTok = `claim-${randomUUID()}`;
    await db().run(`INSERT INTO delegation_claim (id,tenant_id,school_id,delegation_id,token_hash,expires_at,access_approved_at) VALUES (?,?,?,?,?,'2099-01-01T00:00:00.000Z',?)`,
      [randomUUID(), IDS.tenant, OAK, del, H(claimTok), new Date().toISOString()]);
    const r = await post('/v1/qr-presentations/validate', VER, { opaqueToken: tok, visitId: visit });
    if (r.statusCode !== 200 || r.json()?.valid !== true) throw new Error(`fixture delegate validate ${cm(r)}`);
  }
  return { visit, dis, g, del, tok, claimTok };
}

/** fresh school date + session (ENHANCED) started + Jordan dismissal row; returns ids */
let dk = 0;
export const freshDate = (base = Date.UTC(2035, 0, 1)) => new Date(base + 86400_000 * dk++).toISOString().slice(0, 10);
export async function openSession(date = freshDate(), mode: 'ENHANCED_SECURITY' | 'STANDARD' = 'ENHANCED_SECURITY') {
  const c = await post('/v1/sessions', ADM, { schoolId: OAK, schoolDate: date, mode, policyRevision: 1 });
  if (c.statusCode !== 201) throw new Error(`session create ${cm(c)}`);
  const sid = String(c.json().id ?? c.json().sessionId);
  const st = await post(`/v1/sessions/${sid}/start`, ADM, { expectedVersion: 1 });
  if (st.statusCode !== 200) throw new Error(`session start ${cm(st)} date=${date}`);
  return { sid, date };
}
/** visit for student in session; sets dismissal to ready_for_pickup (setup, direct DB) */
export async function openVisit(sid: string, stu = J) {
  const w = await post('/v1/visits', RCC, { sessionId: sid, laneId: 'L1', vehicleId: null, studentIds: [stu] });
  if (w.statusCode !== 201 && w.statusCode !== 200) throw new Error(`visit ${cm(w)}`);
  const visit = String(w.json().visitId ?? w.json().id);
  const row = await db().get(`SELECT id, version FROM student_dismissal WHERE session_id=? AND student_id=?`, [sid, stu]);
  await db().run(`UPDATE student_dismissal SET state='ready_for_pickup' WHERE id=?`, [row.id]);
  return { visit, dis: String(row.id) };
}
export async function dver(dis: string) { return Number((await db().get(`SELECT version FROM student_dismissal WHERE id=?`, [dis])).version); }
export const dstate = async (dis: string) => String((await db().get(`SELECT state FROM student_dismissal WHERE id=?`, [dis])).state);
export async function count(sql: string, args: any[] = []) { const r = await db().get(sql, args); return Number(r?.c ?? r?.n ?? 0); }
export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
export function no5xx(rs: any[], label: string) {
  const bad = rs.filter((r) => r && r.statusCode >= 500);
  if (bad.length) fail(`${label}: ${bad.length}x 5xx ${bad.map(cm).join(',')} ${String(bad[0].body).slice(0, 160)}`);
  if (rs.some((r) => /40P01|deadlock detected/i.test(String(r?.body ?? '')))) fail(`${label}: deadlock 40P01`);
}
