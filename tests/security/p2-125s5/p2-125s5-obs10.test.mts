/** P2-125s5 (RG Security, Fri 2026-11-20 CT) OBS-10: the per-student release advisory key is lower-cased (studentReleaseLockKey).
 * K (pg only, deterministic): an external pg session holds pg_advisory_xact_lock(hashtext(LOWER key)); a request carrying the
 *   UPPER-case student id must BLOCK until that session commits (same lock). Routes: party reserve (path id), delegation reserve (body id),
 *   guardian-arrival (body id). Positive control: lower-case request blocks too. At control 23f16cb2 the UPPER request does not block (gap).
 * R (all drivers): UPPER vs lower reserve races on the same student (+ commits): no 5xx/40P01, at most one committed release per round. */
import { describe, it, before, after } from 'node:test';
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { DRIVER, ROOT, IDS, J, RCC, VER, OAK, note, openCtx, closeCtx, db, cm, post, check, na, setMode, count, sleep, no5xx, newGuardian, H, SEED_SCHOOL_DATE } from '../p2-125s2/r2-lib.mts';
const SESS = IDS.sessionOakEnhanced;
// seed student ids are all digits (upper == lower): use a synthetic HEX student so the UPPER variant really differs
const X = 'abcdefab-cdef-4abc-8def-abcdefabcd05'; const XU = X.toUpperCase();
const lowerKey = `rg:p2-115b:student-release:${OAK}:${X}`;
const iso = (ms: number) => new Date(Date.now() + ms).toISOString();
async function mkStudentX() { const j = await db().get(`SELECT classroom_id FROM student WHERE id=?`, [J]);
  await db().run(`INSERT INTO student (id, tenant_id, school_id, external_id, display_name, classroom_id) VALUES (?,?,?,?,?,?)`, [X, IDS.tenant, OAK, 'SYN-S5-X', 'S5 Hex Synthetic', j.classroom_id]); }
async function visitX() { await db().run(`DELETE FROM release_reservation WHERE student_id=?`, [X]); await db().run(`DELETE FROM student_dismissal WHERE student_id=?`, [X]);
  const visit = randomUUID(), dis = randomUUID(), g = await newGuardian(X);
  await db().run(`INSERT INTO vehicle_visit (id,tenant_id,school_id,session_id,lane_id,state,version) VALUES (?,?,?,?,'L1','queued',1)`, [visit, IDS.tenant, OAK, SESS]);
  await db().run(`INSERT INTO visit_student (visit_id,student_id) VALUES (?,?)`, [visit, X]);
  await db().run(`INSERT INTO student_dismissal (id,tenant_id,school_id,session_id,student_id,visit_id,state,version) VALUES (?,?,?,?,?,?,'ready_for_pickup',1)`, [dis, IDS.tenant, OAK, SESS, X, visit]);
  return { visit, dis, g }; }
async function fixture(kind: 'guardian' | 'delegate' | 'bare') { const v = await visitX(); let del: string | null = null;
  if (kind === 'guardian') { const r = await post(`/v1/visits/${v.visit}/guardian-arrival`, VER, { studentId: X, guardianUserId: v.g }); if (r.statusCode !== 200) throw new Error(`arrival ${cm(r)}`); }
  if (kind === 'delegate') { del = randomUUID(); const tok = `tok-${randomUUID()}`;
    await db().run(`INSERT INTO delegation (id,tenant_id,school_id,student_id,delegate_name,delegate_contact,school_date,window_start,window_end,creator_user_id,authorization_revision,state,version) VALUES (?,?,?,?,'S5X','x',?,?,?,?,1,'active',1)`, [del, IDS.tenant, OAK, X, SEED_SCHOOL_DATE, iso(-3600_000), iso(86400_000), v.g]);
    await db().run(`INSERT INTO qr_presentation (id,delegation_id,nonce_hash,expires_at,key_version) VALUES (?,?,?,'2099-01-01T00:00:00.000Z',1)`, [randomUUID(), del, H(tok)]);
    const r = await post('/v1/qr-presentations/validate', VER, { opaqueToken: tok, visitId: v.visit }); if (r.statusCode !== 200 || js(r)?.valid !== true) throw new Error(`validate ${cm(r)}`); }
  return { ...v, del }; }
const resP = (v: string, stu: string) => post(`/v1/visits/${v}/students/${stu}/reserve-release`, RCC, { sessionId: SESS, edgeEpoch: 1 });
const resD = (v: string, del: string, stu: string) => post(`/v1/delegations/${del}/reserve-release`, RCC, { studentId: stu, sessionId: SESS, visitId: v, authorizationRevision: 1, edgeEpoch: 1 });
const commitP = (rid: string) => post(`/v1/release-reservations/${rid}/commit-consumption`, RCC, {});
const js = (r: any) => { try { return r.json(); } catch { return {}; } };

describe(`P2-125s5 OBS-10 lock key [${DRIVER}/${process.env.PROBE_EXPECT ?? 'fixed'}]`, () => {
  before(async () => { await openCtx(); await setMode('ENHANCED_SECURITY'); await mkStudentX(); note(`hex student X=${X} UPPER=${XU}`); });
  after(async () => { await closeCtx('s5-obs10'); });

  it('K: request with UPPER student id waits on the LOWER-key advisory lock (pg)', async () => {
    if (DRIVER !== 'pg') { na('K', 'advisory lock identity', 'sql.js/PGlite: lockStudentRelease is a no-op (single connection)'); return; }
    const { Client } = createRequire(`${ROOT}/package.json`)('pg');
    const dbName = String((await db().get(`SELECT current_database() AS d`)).d);
    if (!/^rg_sec_/.test(dbName)) throw new Error(`refusing: unexpected db ${dbName}`);
    const u = new URL(process.env.RG_QA_PG_ADMIN_URL!); u.pathname = `/${dbName}`;
    if (u.port === '5432' || /rideguard_cloud/.test(u.pathname)) throw new Error('guard: demo port/db');
    const c = new Client({ connectionString: u.toString() }); await c.connect();
    try {
      const cases: [string, () => Promise<any>][] = [
        ['party reserve path UPPER', async () => { const f = await fixture('guardian'); return () => resP(f.visit, XU); }],
        ['party reserve path lower (positive control)', async () => { const f = await fixture('guardian'); return () => resP(f.visit, X); }],
        ['delegation reserve body UPPER', async () => { const f = await fixture('delegate'); return () => resD(f.visit, f.del!, XU); }],
        ['guardian-takeover body UPPER', async () => { const f = await fixture('delegate'); return () => post(`/v1/visits/${f.visit}/guardian-takeover`, VER, { studentId: XU, guardianUserId: f.g }); }],
        ['guardian-arrival body UPPER (no release lock by design: arrival is not a release)', async () => { const f = await fixture('bare'); return () => post(`/v1/visits/${f.visit}/guardian-arrival`, VER, { studentId: XU, guardianUserId: f.g }); }],
      ] as any;
      for (const [label, mk] of cases) {
        const fire = await (mk as any)();
        await c.query('BEGIN'); await c.query('SELECT pg_advisory_xact_lock(hashtext($1)::bigint)', [lowerKey]);
        let done = false; const t0 = Date.now(); const p = fire().then((r: any) => { done = true; return r; });
        await sleep(900); const blocked = !done;
        await c.query('COMMIT'); const r = await p; const ms = Date.now() - t0;
        no5xx([r], `K ${label}`);
        if (/no release lock by design/.test(label)) { note(`K info ${label}: blocked=${blocked} ${cm(r)}`); continue; }
        const preLockRefusal = !blocked && r.statusCode === 409 && js(r).code === 'STUDENT_MISMATCH';
        check('K', `${label}: ${preLockRefusal ? 'refused STUDENT_MISMATCH before any lock/write' : `blocked while LOWER key held (${blocked})`}, completed ${cm(r)} in ${ms}ms`, (blocked || preLockRefusal) && r.statusCode < 500, `blocked=${blocked} ${cm(r)} ${String(r.body).slice(0, 120)}`);
      }
    } finally { await c.query('ROLLBACK').catch(() => {}); await c.end(); }
  });

  it('R: UPPER vs lower reserve races (+commit) on the same student: no 5xx, at most one committed release', async () => {
    const N = Number(process.env.PROBE_N ?? (DRIVER === 'pg' ? 36 : 12)); const tally: Record<string, number> = {}; let bad = 0;
    for (let i = 0; i < N; i++) {
      const kind = i % 2 === 0 ? 'guardian' : 'delegate'; const f = await fixture(kind as any);
      const a = kind === 'guardian' ? resP(f.visit, i % 4 === 0 ? XU : X) : resD(f.visit, f.del!, X);
      const b = resP(f.visit, i % 4 === 0 ? X : XU);
      const rs = await Promise.all([a, b]); no5xx(rs, `R#${i}`);
      const rids = rs.filter((r) => r.statusCode < 300).map((r) => String(js(r).reservationId));
      const cs = await Promise.all(rids.map((rid) => commitP(rid))); no5xx(cs, `R#${i} commit`);
      const okCommits = cs.filter((r) => r.statusCode < 300).length;
      const commits = await count(`SELECT COUNT(*) AS c FROM release_reservation WHERE visit_id=? AND release_commit_id IS NOT NULL AND invalidated_at IS NULL`, [f.visit]);
      if (okCommits > 1 || commits > 1) { bad++; note(`R#${i} DOUBLE RELEASE okCommits=${okCommits} rows=${commits} ${rs.map(cm)} ${cs.map(cm)}`); }
      const k = `${kind}: res=${rs.map(cm).join('+')} commits=${cs.map(cm).join('+')}`; tally[k] = (tally[k] ?? 0) + 1;
    }
    note(`R tally ${JSON.stringify(tally)}`);
    check('R', `UPPER/lower reserve races x${N}: double release rounds=${bad}`, bad === 0);
  });
});
