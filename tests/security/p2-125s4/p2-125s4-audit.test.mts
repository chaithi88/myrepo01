/** P2-125s4 (RG Security, Fri 2026-11-20 CT) AU-1/AU-2 audit recheck of P2-123j. Local synthetic only. No product code.
 * F  forced failure (DB trigger on the throwaway/in-memory DB): 'insert' = audit INSERT raises -> state change must roll back;
 *    'commit' (pg/PGlite) = DEFERRED constraint trigger raises at COMMIT, after state UPDATE + audit INSERT ran -> neither may persist (no orphan audit row).
 * X  exactly-one-row: concurrent first-touch expiry, concurrent invitation sweeps, concurrent revokes, revoke on an overdue grant, replays.
 * P  payload: exact key sets vs packages/contracts/audit/audit-events.p2-120f.json; forbidden keys (catalog + P2-120f ruling C10 widened); marker value scan.
 * R  refusals write no audit row. C canonical ids (C11). RR revoke reason handling (trim, bounds, read exposure C9). */
import { describe, it, before, after } from 'node:test';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs'; import path from 'node:path';
import { DRIVER, ROOT, IDS, J, OAK, RCC, ADM, VER, REC, note, openCtx, closeCtx, db, cm, post, get, check, finding, na, setMode, fixture, count, newGuardian, no5xx, H, SEED_SCHOOL_DATE, isSqlite, permsCol, permVal, snap, diff } from '../p2-125s2/r2-lib.mts';
const SESS = IDS.sessionOakEnhanced;
const CAT = JSON.parse(fs.readFileSync(path.resolve(path.dirname(new URL(import.meta.url).pathname), '../../../packages/contracts/audit/audit-events.p2-120f.json'), 'utf8'));
const WIDENED = ['email', 'phone', 'address', 'nonceHash', 'nonce_hash', 'qrPayload', 'claimId', 'claim_id', 'acceptTokenHash', 'delegateDisplayName', 'claimToken', 'opaqueToken', 'token'];
const FORBIDDEN = new Set<string>([...CAT.forbiddenPayloadKeys, ...WIDENED]);
const ACTIONS = CAT.events.map((e: any) => e.action) as string[];
const iso = (ms: number) => new Date(Date.now() + ms).toISOString();
const js = (r: any) => { try { return r.json(); } catch { return {}; } };
const MARK = `S4MARK${randomUUID().slice(0, 8)}`; const markers: string[] = [MARK];
const resD = (v: string, del: string, stu = J) => post(`/v1/delegations/${del}/reserve-release`, RCC, { studentId: stu, sessionId: SESS, visitId: v, authorizationRevision: 1, edgeEpoch: 1 });
const commitD = (del: string, rid: string) => post(`/v1/delegations/${del}/commit-consumption`, RCC, { reservationId: rid });
const gRow = (del: string) => db().get(`SELECT state, version FROM delegation WHERE id=?`, [del]);
const audN = (action: string, id?: string) => count(id ? `SELECT COUNT(*) AS c FROM audit_event WHERE action=? AND entity_id=?` : `SELECT COUNT(*) AS c FROM audit_event WHERE action=?`, id ? [action, id] : [action]);
const audAll = () => count(`SELECT COUNT(*) AS c FROM audit_event`);
async function createDel(g: string, key = randomUUID(), stu = J) {
  const name = `${MARK}-name-${randomUUID().slice(0, 6)}`, contact = `${MARK}.contact.${randomUUID().slice(0, 6)}@synthetic.invalid`; markers.push(name, contact);
  const r = await post('/v1/delegations', g, { studentId: stu, schoolDate: SEED_SCHOOL_DATE, windowStart: iso(-60_000), windowEnd: iso(3_600_000), delegateName: name, delegateContact: contact, consentAcknowledged: true }, key);
  const t = js(r).claimToken; if (t) markers.push(String(t), H(String(t)));
  return r;
}
async function overdueGrant(g?: string) {
  const gg = g ?? await newGuardian(); const del = randomUUID();
  await db().run(`INSERT INTO delegation (id,tenant_id,school_id,student_id,delegate_name,delegate_contact,school_date,window_start,window_end,creator_user_id,authorization_revision,state,version)
    VALUES (?,?,?,?,?,?,?,?,?,?,1,'active',1)`, [del, IDS.tenant, OAK, J, `${MARK}-od`, `${MARK}-odc`, SEED_SCHOOL_DATE, iso(-7_200_000), iso(-60_000), gg]);
  return { g: gg, del };
}
async function invite(expMs: number) {
  const id = randomUUID(); const g = await newGuardian(IDS.studentAlice); const tokh = H(`${MARK}-inv-${id}`); markers.push(tokh, `${MARK}-note`);
  await db().run(`INSERT INTO guardian_invitation (id, tenant_id, school_id, family_id, guardian_user_id, student_id, issued_by_user_id, state, ${permsCol()}, note, accept_token_hash, expires_at)
     VALUES (?, ?, ?, NULL, ?, ?, ?, 'pending_school_approval', ?, ?, ?, ?)`, [id, IDS.tenant, OAK, g, IDS.studentAlice, ADM, permVal(['view_today']), `${MARK}-note`, tokh, iso(expMs)]);
  return id;
}
const invState = async (id: string) => String((await db().get(`SELECT state FROM guardian_invitation WHERE id=?`, [id])).state);


const X = 'abcdefab-cdef-4abc-8def-abcdefabcd02';
async function mkStudentX() {
  const j = await db().get(`SELECT classroom_id FROM student WHERE id=?`, [J]);
  await db().run(`INSERT INTO student (id, tenant_id, school_id, external_id, display_name, classroom_id) VALUES (?,?,?,?,?,?)`, [X, IDS.tenant, OAK, 'SYN-S4-X', 'S4 Hex Synthetic', j.classroom_id]);
}
async function fixtureX() {
  await db().run(`DELETE FROM release_reservation WHERE student_id=?`, [X]); await db().run(`DELETE FROM student_dismissal WHERE student_id=?`, [X]);
  const visit = randomUUID(), dis = randomUUID(), g = await newGuardian(X), del = randomUUID(), tok = `tok-${randomUUID()}`;
  await db().run(`INSERT INTO vehicle_visit (id,tenant_id,school_id,session_id,lane_id,state,version) VALUES (?,?,?,?,'L1','queued',1)`, [visit, IDS.tenant, OAK, SESS]);
  await db().run(`INSERT INTO visit_student (visit_id,student_id) VALUES (?,?)`, [visit, X]);
  await db().run(`INSERT INTO student_dismissal (id,tenant_id,school_id,session_id,student_id,visit_id,state,version) VALUES (?,?,?,?,?,?,'ready_for_pickup',1)`, [dis, IDS.tenant, OAK, SESS, X, visit]);
  await db().run(`INSERT INTO delegation (id,tenant_id,school_id,student_id,delegate_name,delegate_contact,school_date,window_start,window_end,creator_user_id,authorization_revision,state,version) VALUES (?,?,?,?,'S4X','x',?,?,?,?,1,'active',1)`, [del, IDS.tenant, OAK, X, SEED_SCHOOL_DATE, iso(-3600_000), iso(86400_000), g]);
  await db().run(`INSERT INTO qr_presentation (id,delegation_id,nonce_hash,expires_at,key_version) VALUES (?,?,?,'2099-01-01T00:00:00.000Z',1)`, [randomUUID(), del, H(tok)]);
  const r = await post('/v1/qr-presentations/validate', VER, { opaqueToken: tok, visitId: visit }); if (r.statusCode !== 200 || js(r)?.valid !== true) throw new Error(`fixtureX validate ${cm(r)} ${String(r.body).slice(0, 200)}`);
  return { visit, dis, g, del };
}

async function installFail() {
  await db().exec(`CREATE TABLE p2125s4_fail (action TEXT, mode TEXT)`);
  if (isSqlite()) {
    await db().exec(`CREATE TRIGGER p2125s4_ins BEFORE INSERT ON audit_event WHEN EXISTS (SELECT 1 FROM p2125s4_fail WHERE action = NEW.action AND mode = 'insert') BEGIN SELECT RAISE(ABORT, 'p2125s4 forced insert failure'); END`);
  } else {
    await db().exec(`CREATE OR REPLACE FUNCTION p2125s4_fail_fn() RETURNS trigger LANGUAGE plpgsql AS $f$ BEGIN IF EXISTS (SELECT 1 FROM p2125s4_fail WHERE action = NEW.action AND mode = TG_ARGV[0]) THEN RAISE EXCEPTION 'p2125s4 forced % failure', TG_ARGV[0]; END IF; RETURN NEW; END $f$`);
    await db().exec(`CREATE TRIGGER p2125s4_ins BEFORE INSERT ON audit_event FOR EACH ROW EXECUTE FUNCTION p2125s4_fail_fn('insert')`);
    await db().exec(`CREATE CONSTRAINT TRIGGER p2125s4_cmt AFTER INSERT ON audit_event DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION p2125s4_fail_fn('commit')`);
  }
}
const setFail = async (action: string | null, mode = 'insert') => { await db().run(`DELETE FROM p2125s4_fail`); if (action) await db().run(`INSERT INTO p2125s4_fail (action, mode) VALUES (?, ?)`, [action, mode]); };

describe(`P2-125s4 AU audit recheck [${DRIVER}/${process.env.PROBE_EXPECT ?? 'fixed'}]`, () => {
  before(async () => { await openCtx(); await setMode('ENHANCED_SECURITY'); await installFail(); await mkStudentX(); });
  after(async () => { await closeCtx('s4-audit'); });

  it('F forced failure: no state change without its audit row, no orphan audit row (6 events)', async () => {
    const modes = isSqlite() ? ['insert'] : ['insert', 'commit']; if (isSqlite()) na('F', 'commit-time failure', 'sql.js has no deferred constraint triggers; insert-time failure covers atomicity on sql.js');
    type Sc = { action: string; setup: () => Promise<any>; act: (s: any) => Promise<any>; state: (s: any) => Promise<string>; entity: (s: any, r: any) => string | null };
    const scs: Sc[] = [
      { action: 'delegation.created', setup: async () => ({ g: await newGuardian() }), act: (s) => createDel(s.g), state: async (s) => `dels=${await count(`SELECT COUNT(*) AS c FROM delegation WHERE creator_user_id=?`, [s.g])}`, entity: (_s, r) => js(r).id ?? js(r).delegationId ?? null },
      { action: 'delegation.revoked', setup: async () => fixture('delegate'), act: async (f) => post(`/v1/delegations/${f.del}/revoke`, f.g, { expectedVersion: Number((await gRow(f.del)).version), reason: 'p2-125s4 forced' }), state: async (f) => JSON.stringify(await gRow(f.del)), entity: (f) => f.del },
      { action: 'delegation.expired', setup: () => overdueGrant(), act: (x) => get(`/v1/delegations/${x.del}`, x.g), state: async (x) => JSON.stringify(await gRow(x.del)), entity: (x) => x.del },
      { action: 'release.reserve', setup: async () => fixture('delegate'), act: (f) => resD(f.visit, f.del), state: async (f) => `res=${await count(`SELECT COUNT(*) AS c FROM release_reservation WHERE delegation_id=?`, [f.del])}`, entity: (_f, r) => js(r).reservationId ?? null },
      { action: 'release.commit', setup: async () => { const f = await fixture('delegate'); const r = await resD(f.visit, f.del!); return { ...f, rid: String(js(r).reservationId) }; }, act: (f) => commitD(f.del, f.rid), state: async (f) => JSON.stringify(await gRow(f.del)) + `rc=${await count(`SELECT COUNT(*) AS c FROM release_commit WHERE reservation_id=?`, [f.rid]).catch(() => -1)}`, entity: (f) => f.rid },
      { action: 'guardian_invitation.expired', setup: async () => ({ ids: [await invite(-3_600_000), await invite(-1_800_000)] }), act: () => get('/v1/relationships/pending', ADM), state: async (s) => (await Promise.all(s.ids.map(invState))).join(','), entity: (s) => s.ids[0] },
    ];
    const res: string[] = []; const bad: string[] = [];
    for (const sc of scs) for (const mode of modes) {
      const s = await sc.setup(); await setFail(sc.action, mode);
      const st0 = await sc.state(s); const a0 = await audN(sc.action); const b = await snap();
      const r = await sc.act(s); await setFail(null);
      const st1 = await sc.state(s); const a1 = await audN(sc.action); const a = await snap(); const ch = diff(b, a).filter((t) => !t.startsWith('p2125s4_fail'));
      const ok = st1 === st0 && a1 === a0 && ch.length === 0;
      res.push(`${sc.action}/${mode}: ${cm(r)} state ${st0 === st1 ? 'unchanged' : `CHANGED ${st0} -> ${st1}`} audit ${a0}->${a1} tablesChanged=${ch.join(',') || 'none'}`);
      if (!ok) bad.push(res[res.length - 1]);
      // positive control: same action without the injected failure writes exactly one row for the entity
      const s2 = await sc.setup(); const r2 = await sc.act(s2); const e2 = sc.entity(s2, r2); const n2 = e2 ? await audN(sc.action, e2) : -1;
      res.push(`  control ${sc.action}: ${cm(r2)} rows(entity)=${n2}`); if (n2 !== 1) bad.push(`control ${sc.action} ${cm(r2)} rows=${n2}`);
    }
    note(`F ${JSON.stringify(res)}`); (REC['F'] ??= { steps: [] }).results = res;
    check('F', `forced audit failure (${modes.join('+')}) leaves state, audit and every table unchanged; unforced writes exactly 1 row (${bad.length} violations)`, bad.length === 0, bad.slice(0, 6).join(' | '));
  });

  it('X exactly-one-row gates and concurrency', async () => {
    const R = DRIVER === 'pg' ? 8 : 3; const bad: string[] = []; const t: Record<string, any> = {};
    // X1 10 concurrent first-touch readers (GET by id + list + public claim-less) on an overdue grant
    const x1: number[] = [];
    for (let k = 0; k < R; k++) { const x = await overdueGrant(); const rs = await Promise.all([...Array.from({ length: 8 }, () => get(`/v1/delegations/${x.del}`, x.g)), get('/v1/delegations', x.g), get('/v1/delegations', x.g)]); no5xx(rs, `X1#${k}`); if (rs.some((r) => r.statusCode >= 500)) bad.push(`X1#${k} 5xx`); x1.push(await audN('delegation.expired', x.del)); }
    t.X1 = x1; if (!x1.every((n) => n === 1)) bad.push(`X1 expired rows per grant ${x1.join(',')}`);
    // X2 4 concurrent sweeps over 5 overdue invitations
    const x2: string[] = [];
    for (let k = 0; k < R; k++) { const ids = await Promise.all(Array.from({ length: 5 }, (_, i) => invite(-60_000 * (i + 1)))); const rs = await Promise.all(Array.from({ length: 4 }, () => get('/v1/relationships/pending', ADM))); no5xx(rs, `X2#${k}`);
      const per = await Promise.all(ids.map((id) => audN('guardian_invitation.expired', id))); x2.push(`${rs.map((r) => r.statusCode).join('/')}:${per.join('')}`); if (rs.some((r) => r.statusCode >= 500) || !per.every((n) => n === 1)) bad.push(`X2#${k} ${x2[x2.length - 1]} ${rs.filter((r) => r.statusCode >= 500).map((r) => String(r.body).slice(0, 120)).join(';')}`); }
    t.X2 = x2;
    // X3 4 concurrent revokes of one grant (same expectedVersion)
    const x3: string[] = [];
    for (let k = 0; k < R; k++) { const f = await fixture('delegate'); const v = Number((await gRow(f.del!)).version); const rs = await Promise.all(Array.from({ length: 4 }, () => post(`/v1/delegations/${f.del}/revoke`, f.g, { expectedVersion: v, reason: 'x3' }))); no5xx(rs, `X3#${k}`);
      const n = await audN('delegation.revoked', f.del!); const ok200 = rs.filter((r) => r.statusCode === 200 && js(r).revocationStatus === 'confirmed').length; x3.push(`${rs.map(cm).join(',')} rows=${n}`); if (n !== 1 || ok200 !== 1) bad.push(`X3#${k} ${x3[x3.length - 1]}`); }
    t.X3 = x3;
    // X4 revoke on an overdue (still 'active') grant: whatever the answer, rows must match the final state
    const f4 = await overdueGrant(); const r4 = await post(`/v1/delegations/${f4.del}/revoke`, f4.g, { expectedVersion: 1, reason: 'x4' }); const g4 = await gRow(f4.del);
    const e4 = await audN('delegation.expired', f4.del), v4 = await audN('delegation.revoked', f4.del); t.X4 = `${cm(r4)} end=${g4.state}/v${g4.version} expiredRows=${e4} revokedRows=${v4}`;
    if ((g4.state === 'expired') !== (e4 === 1) || (g4.state === 'revoked') !== (v4 === 1) || (g4.state === 'active' && e4 + v4 !== 0)) bad.push(`X4 ${t.X4}`);
    const gx = await get(`/v1/delegations/${f4.del}`, f4.g); const e4b = await audN('delegation.expired', f4.del); t.X4b = `after GET ${cm(gx)} state=${js(gx).state} expiredRows=${e4b}`; if (js(gx).state === 'expired' && e4b !== 1) bad.push(`X4b ${t.X4b}`);
    // X5 replays: create (same key), reserve/commit (same key) -> no second row
    const g5 = await newGuardian(); const k5 = randomUUID(); const c1 = await createDel(g5, k5); const c2 = await createDel(g5, k5); const did = js(c1).id ?? js(c1).delegationId;
    const n5 = await audN('delegation.created', String(did)); t.X5 = `create ${cm(c1)} replay ${cm(c2)} rows=${n5}`; if (n5 !== 1) bad.push(`X5 ${t.X5}`);
    const f6 = await fixture('delegate'); const kr = randomUUID();
    const q1 = await post(`/v1/delegations/${f6.del}/reserve-release`, RCC, { studentId: J, sessionId: SESS, visitId: f6.visit, authorizationRevision: 1, edgeEpoch: 1 }, kr);
    const q2 = await post(`/v1/delegations/${f6.del}/reserve-release`, RCC, { studentId: J, sessionId: SESS, visitId: f6.visit, authorizationRevision: 1, edgeEpoch: 1 }, kr);
    const rid = String(js(q1).reservationId); const kc = randomUUID(); const m1 = await post(`/v1/delegations/${f6.del}/commit-consumption`, RCC, { reservationId: rid }, kc); const m2 = await post(`/v1/delegations/${f6.del}/commit-consumption`, RCC, { reservationId: rid }, kc);
    const nr = await audN('release.reserve', rid), nc = await audN('release.commit', rid); t.X6 = `reserve ${cm(q1)}/${cm(q2)} rows=${nr}; commit ${cm(m1)}/${cm(m2)} rows=${nc}`; if (nr !== 1 || nc !== 1) bad.push(`X6 ${t.X6}`);
    note(`X ${JSON.stringify(t)}`); Object.assign((REC['X'] ??= { steps: [] }), t);
    check('X', `exactly-one-row gates under concurrency and replay (${bad.length} violations)`, bad.length === 0, bad.slice(0, 6).join(' | '));
  });

  it('R refusals write no audit row', async () => {
    const bad: string[] = []; const out: string[] = [];
    const run = async (label: string, fn: () => Promise<any>) => { const a = await audAll(); const r = await fn(); const b = await audAll(); out.push(`${label}: ${cm(r)} audit +${b - a}`); if (r.statusCode < 400 || b !== a) bad.push(out[out.length - 1]); };
    const f = await fixture('delegate'); const other = await newGuardian();
    await run('revoke wrong version', () => post(`/v1/delegations/${f.del}/revoke`, f.g, { expectedVersion: 99, reason: 'r' }));
    await run('revoke other guardian', () => post(`/v1/delegations/${f.del}/revoke`, other, { expectedVersion: 1, reason: 'r' }));
    await run('revoke empty reason', () => post(`/v1/delegations/${f.del}/revoke`, f.g, { expectedVersion: 1, reason: '   ' }));
    await run('revoke 501-char reason', () => post(`/v1/delegations/${f.del}/revoke`, f.g, { expectedVersion: 1, reason: 'x'.repeat(501) }));
    await run('create no consent', () => post('/v1/delegations', f.g, { studentId: J, schoolDate: SEED_SCHOOL_DATE, windowStart: iso(-60_000), windowEnd: iso(3_600_000), delegateName: 'n', delegateContact: 'c', consentAcknowledged: false }));
    await run('reserve stale revision', () => post(`/v1/delegations/${f.del}/reserve-release`, RCC, { studentId: J, sessionId: SESS, visitId: f.visit, authorizationRevision: 2, edgeEpoch: 1 }));
    await run('commit unknown reservation', () => commitD(f.del!, randomUUID()));
    const f2 = await fixture('delegate'); const r2 = await resD(f2.visit, f2.del!); await post(`/v1/delegations/${f2.del}/revoke`, f2.g, { expectedVersion: 1, reason: 'pre' });
    await run('commit on revoked grant', () => commitD(f2.del!, String(js(r2).reservationId)));
    await run('revoke already revoked', () => post(`/v1/delegations/${f2.del}/revoke`, f2.g, { expectedVersion: Number((async () => 0)) || 2, reason: 'again' }));
    const f3 = await fixture('delegate'); const r3 = await resD(f3.visit, f3.del!); await commitD(f3.del!, String(js(r3).reservationId)); const a = await audAll();
    const ac = await post(`/v1/delegations/${f3.del}/revoke`, f3.g, { expectedVersion: 1, reason: 'after commit' }); const b = await audAll(); out.push(`revoke after commit: ${cm(ac)} ${js(ac).revocationStatus} audit +${b - a}`); if (b !== a) bad.push(out[out.length - 1]);
    note(`R ${JSON.stringify(out)}`); (REC['R'] ??= { steps: [] }).results = out;
    check('R', `refusals and already_committed write no audit row (${bad.length})`, bad.length === 0, bad.join(' | '));
  });

  it('C/RR canonical ids and revoke reason handling', async () => {
    const out: Record<string, string> = {};
    const fx = await fixtureX(); const up = X.toUpperCase(); const r = await resD(fx.visit, fx.del, up);
    if (r.statusCode === 200) { const row = await db().get(`SELECT after_state FROM audit_event WHERE action='release.reserve' AND entity_id=?`, [String(js(r).reservationId)]); const s = JSON.parse(String(row?.after_state ?? '{}')); out.C1 = `reserve UPPER studentId -> ${cm(r)} audit studentId=${s.studentId} (canonical ${X})`;
      finding('C11', `delegation-route release.reserve audit carries the canonical studentId (${out.C1})`, s.studentId === X, out.C1);
    } else { out.C1 = `reserve UPPER studentId refused ${cm(r)} (no audit possible)`; check('C11', out.C1, r.statusCode < 500); }
    const fx2 = await fixtureX(); const rl = await resD(fx2.visit, fx2.del, X); out.C1b = `control: reserve lowercase studentId -> ${cm(rl)}`;
    const g = await newGuardian(X); const cu = await createDel(g, randomUUID(), up); out.C2 = `create UPPER studentId -> ${cm(cu)}`;
    if (cu.statusCode === 201) { const row = await db().get(`SELECT after_state FROM audit_event WHERE action='delegation.created' AND entity_id=?`, [String(js(cu).id ?? js(cu).delegationId)]); const s = JSON.parse(String(row?.after_state ?? '{}')); out.C2 += ` audit studentId=${s.studentId}`; finding('C11-create', `delegation.created audit studentId canonical (${out.C2})`, s.studentId === X, out.C2); }
    const f2 = await fixture('delegate'); const pii = `  Custody order: ${MARK} not allowed, call 555-0100  `; const rv = await post(`/v1/delegations/${f2.del}/revoke`, f2.g, { expectedVersion: 1, reason: pii });
    const row = await db().get(`SELECT reason, actor_id FROM audit_event WHERE action='delegation.revoked' AND entity_id=?`, [f2.del]);
    out.RR1 = `revoke ${cm(rv)} stored reason ${JSON.stringify(row?.reason)} (trimmed=${row?.reason === pii.trim()}) actor=${row?.actor_id === f2.g ? 'revoking guardian' : row?.actor_id}`;
    check('RR', `revoke reason stored trimmed verbatim, actor = revoking guardian (${out.RR1})`, rv.statusCode === 200 && row?.reason === pii.trim() && row?.actor_id === f2.g, out.RR1);
    const f3 = await fixture('delegate'); const r500 = await post(`/v1/delegations/${f3.del}/revoke`, f3.g, { expectedVersion: 1, reason: 'y'.repeat(500) }); out.RR2 = `500-char reason -> ${cm(r500)} stored len=${(await db().get(`SELECT reason FROM audit_event WHERE action='delegation.revoked' AND entity_id=?`, [f3.del]))?.reason?.length}`;
    const ae = await get('/v1/audit-events?action=delegation.revoked&limit=200', RCC); const exposed = String(ae.body).includes(MARK);
    out.RR3 = `GET /v1/audit-events as rcc_operator -> ${cm(ae)}; revoke reason text visible=${exposed}`;
    finding('C9', `revoke free-text reason not exposed to non-school_admin readers (Q-AUD-READ / P2-120f C9, policy OPEN) (${out.RR3})`, !exposed, out.RR3);
    note(`C/RR ${JSON.stringify(out)}`); Object.assign((REC['C'] ??= { steps: [] }), out);
  });

  it('P payload field-by-field (all rows of the 6 actions written by this probe)', async () => {
    const rows = await db().all(`SELECT action, actor_id, reason, state_version, before_state, after_state, entity_type FROM audit_event WHERE action IN (${ACTIONS.map(() => '?').join(',')})`, ACTIONS);
    const bad: string[] = []; const seen: Record<string, number> = {};
    const keysDeep = (o: any, acc: string[] = []): string[] => { if (o && typeof o === 'object') for (const [k, v] of Object.entries(o)) { acc.push(k); keysDeep(v, acc); } return acc; };
    const parse = (v: any) => (v == null ? null : typeof v === 'string' ? JSON.parse(v) : v);
    for (const r of rows) {
      const ev = CAT.events.find((e: any) => e.action === r.action); seen[r.action] = (seen[r.action] ?? 0) + 1;
      const b = parse(r.before_state), a = parse(r.after_state);
      const wantA = [...ev.afterStateKeys].sort().join(','), gotA = Object.keys(a ?? {}).sort().join(',');
      if (r.action === 'release.reserve' || r.action === 'release.commit') { if (a?.route !== 'delegation') continue; } // party-route rows keep their pre-existing shape
      if (gotA !== wantA) bad.push(`${r.action} after keys [${gotA}] != catalog [${wantA}]`);
      const wantB = ev.beforeStateKeys ? [...ev.beforeStateKeys].sort().join(',') : ''; const gotB = Object.keys(b ?? {}).sort().join(',');
      if (gotB !== wantB) bad.push(`${r.action} before keys [${gotB}] != catalog [${wantB}]`);
      const fk = keysDeep({ b, a }).filter((k) => FORBIDDEN.has(k)); if (fk.length) bad.push(`${r.action} forbidden keys ${fk.join(',')}`);
      const blob = JSON.stringify(r); const hit = markers.filter((m) => m !== MARK && blob.includes(m)); if (hit.length) bad.push(`${r.action} carries marker value(s) ${hit.map((h) => h.slice(0, 24)).join(',')}`);
      if (r.action !== 'delegation.revoked' && blob.includes(MARK)) bad.push(`${r.action} carries a synthetic secret/contact marker`);
      if (['delegation.expired', 'guardian_invitation.expired'].includes(r.action) && r.actor_id !== 'system-lazy-expire') bad.push(`${r.action} actor ${r.actor_id}`);
      const wantReason = r.action === 'delegation.expired' ? 'window_end_passed' : r.action === 'guardian_invitation.expired' ? 'expires_at_passed' : r.action === 'delegation.created' ? null : undefined;
      if (wantReason !== undefined && r.reason !== wantReason) bad.push(`${r.action} reason ${r.reason}`);
    }
    note(`P rows by action ${JSON.stringify(seen)}`); (REC['P'] ??= { steps: [] }).seen = seen;
    check('P', `${rows.length} audit rows: exact catalog key sets, no forbidden key (catalog ${CAT.forbiddenPayloadKeys.length} + widened ${WIDENED.length}), no name/contact/token/hash/note value, system actor + fixed reasons (${bad.length})`, bad.length === 0 && ACTIONS.every((a) => (seen[a] ?? 0) > 0), bad.slice(0, 8).join(' | ') + ` seen=${JSON.stringify(seen)}`);
  });
});
