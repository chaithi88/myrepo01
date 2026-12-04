/** P2-125s6 (RG Security, Mon 2026-11-23 CT) NF-24 residual recheck for Backend P2-123l (c5874ffa) vs control c8e0662e.
 * A  same-key x2 CONCURRENT POST /v1/invitations  (N rounds): 0 5xx, 1 row, 1 idempotency record, both 2xx with the same invitationId, 1 created-audit
 * B  same-key x2 CONCURRENT POST /v1/visits       (N rounds): 0 5xx, 1 visit, 1 dismissal, both 2xx with the same visitId
 * C  same key + DIFFERENT body: sequential -> 409 IDEMPOTENCY_KEY_REUSE with no write; concurrent -> one 201 + one 409, 1 row, 0 5xx
 * D  genuine DIFFERENT-key conflicts: sequential -> 409 INVITATION_OPEN / DISMISSAL_EXISTS no write; concurrent -> never a 2xx "replay" of the
 *    other key's row (masking = BAD), exactly 1 row; any 5xx is recorded as a FINDING (exit 3) with the loser latency.
 * Local synthetic only. No product code. PROBE_DRIVER=sqljs|pglite|pg PROBE_EXPECT=fixed|baseline PROBE_ROOT=<wt>/services/cloud-api */
import { describe, it, before, after } from 'node:test';
import { randomUUID } from 'node:crypto';
import { DRIVER, IDS, OAK, J, RCC, ADM, REC, setTag, note, openCtx, closeCtx, db, cm, post, check, finding, na, count, sleep, openSession, freshDate, rolesCol, rolesVal, refused, snap, diff } from '../r2-lib.mts';
setTag('NF24');
const N = Number(process.env.PROBE_R2 ?? (DRIVER === 'pg' ? 24 : 8)); const JIT = Number(process.env.PROBE_JITTER ?? 6);
const js = (r: any) => { try { return r.json(); } catch { return {}; } };
async function mkUser(roles: string[]) { const id = randomUUID(); await db().run(`INSERT INTO app_user (id,display_name,email) VALUES (?,'S6',?)`, [id, `${id}@synthetic.invalid`]); await db().run(`INSERT INTO membership (id,tenant_id,school_id,user_id,${rolesCol()},version) VALUES (?,?,?,?,?,1)`, [randomUUID(), IDS.tenant, OAK, id, rolesVal(roles)]); return id; }
const inv = (g: string, k: string, extra: object = {}) => post('/v1/invitations', ADM, { guardianUserId: g, studentId: IDS.studentAlice, ...extra }, k);
const vis = (sid: string, k: string, extra: object = {}) => post('/v1/visits', RCC, { sessionId: sid, laneId: 'L1', vehicleId: null, studentIds: [J], ...extra }, k);
const jit = async <T,>(f: () => Promise<T>) => { await sleep(Math.random() * JIT); const t0 = Date.now(); const r: any = await f(); r.__ms = Date.now() - t0; return r; };
const tally = (o: Record<string, number>, k: string) => { o[k] = (o[k] ?? 0) + 1; };
const sess = () => openSession(freshDate(Date.UTC(2051, 0, 1))).then((s) => s.sid);
// P2-131bc ruling (RG Security, 2026-12-03 CT): ADR-014 session start provisions an 'expected' student_dismissal row for EVERY active student, so the
// original oracles (total dismissal rows for the session === 1) are invalidated. The oracle is now (a) rows for the CONTESTED student === 1 and (b) the TOTAL is
// unchanged from the provisioned baseline (no extra row, no duplicate), falling back to the original total===1 when nothing was provisioned (pre-ADR-014 control).
const dRows = (sid: string) => count(`SELECT COUNT(*) AS c FROM student_dismissal WHERE session_id=?`, [sid]);
const jRows = (sid: string) => count(`SELECT COUNT(*) AS c FROM student_dismissal WHERE session_id=? AND student_id=?`, [sid, J]);
const wantTotal = (base: number) => (base > 0 ? base : 1);

describe(`P2-125s6 NF-24 residual [${DRIVER}/${process.env.PROBE_EXPECT ?? 'fixed'}] N=${N}`, { concurrency: 1 }, () => {
  before(openCtx);
  after(async () => { await closeCtx('s6-nf24'); });

  it('P (P2-131bc) the extra rows are exactly the ADR-014 provisioned roster', async () => {
    const sid = await sess(); const rows = await db().all(`SELECT student_id, state, visit_id, version, other_method, school_id, tenant_id FROM student_dismissal WHERE session_id=?`, [sid]);
    const got = rows.map((r: any) => String(r.student_id)).sort(); const dupStudents = got.filter((x: string, i: number) => got.indexOf(x) !== i);
    const stu = await db().all(`SELECT id, school_id, tenant_id, active FROM student`); const isAct = (v: any) => v === true || Number(v) === 1; const byId = new Map(stu.map((r: any) => [String(r.id), r]));
    const other = got.filter((id: string) => { const r: any = byId.get(id); return !r || String(r.school_id) !== OAK || String(r.tenant_id) !== IDS.tenant || !isAct(r.active); }).length;
    const actIds = stu.filter((r: any) => String(r.school_id) === OAK && String(r.tenant_id) === IDS.tenant && isAct(r.active)).map((r: any) => String(r.id)).sort();
    const notExpected = rows.filter((r: any) => String(r.state) !== 'expected' || r.visit_id != null || Number(r.version) !== 1 || r.other_method != null || String(r.school_id) !== OAK || String(r.tenant_id) !== IDS.tenant).length;
    note(`P roster rows=${rows.length} activeStudents=${actIds.length} dupStudents=${dupStudents.length} outOfScope=${other} notExpectedFresh=${notExpected} ids=${JSON.stringify(got)}`); REC.roster = { rows: rows.length, active: actIds.length, dupStudents, other, notExpected };
    if (rows.length === 0) { na('P', 'no roster provisioned (pre-ADR-014 control)', 'baseline'); return; }
    check('P', `provisioned roster == active Oak students exactly (rows=${rows.length} active=${actIds.length}), set-equal, 0 duplicates per student (${dupStudents.length}), 0 out-of-scope students (${other})`, JSON.stringify(got) === JSON.stringify(actIds) && dupStudents.length === 0 && other === 0);
    check('P', `every provisioned row is a fresh expected row: state=expected, visit null, version 1, other_method null, Oak/tenant scoped (violations=${notExpected})`, notExpected === 0);
  });

  it('A invitations create same-key x2 concurrent', async () => {
    const t: Record<string, number> = {}; let five = 0, dup = 0, idemBad = 0, mismatch = 0, audBad = 0;
    for (let n = 0; n < N; n++) {
      const g = await mkUser(['guardian']); const k = randomUUID();
      const rs = await Promise.all([0, 1].map(() => jit(() => inv(g, k))));
      const rows = await count(`SELECT COUNT(*) AS c FROM guardian_invitation WHERE guardian_user_id=?`, [g]);
      const idem = await count(`SELECT COUNT(*) AS c FROM idempotency_record WHERE key=?`, [k]);
      const ids = rs.map((r) => js(r).invitationId); const id = (await db().get(`SELECT id FROM guardian_invitation WHERE guardian_user_id=?`, [g]))?.id;
      const aud = id ? await count(`SELECT COUNT(*) AS c FROM audit_event WHERE entity_id=? AND action='guardian_invitation.created'`, [String(id)]) : 0;
      if (rs.some((r) => r.statusCode >= 500)) five++; if (rows !== 1) dup++; if (idem !== 1) idemBad++; if (aud !== 1) audBad++;
      if (!rs.every((r) => r.statusCode === 201) || ids[0] !== ids[1] || ids[0] !== String(id)) mismatch++;
      tally(t, `${rs.map(cm).sort().join('+')} rows=${rows} idem=${idem} aud=${aud} sameId=${ids[0] === ids[1]}`);
    }
    note(`A tally ${JSON.stringify(t)}`); REC.sumA = { t, five, dup, idemBad, mismatch, audBad, N };
    check('A', `invitations same-key x2 (${N}): 5xxRounds=${five} rows!=1=${dup} idem!=1=${idemBad} notBoth201SameId=${mismatch} createdAudit!=1=${audBad}`, five === 0 && dup === 0 && idemBad === 0 && mismatch === 0 && audBad === 0);
  });

  it('B visits create same-key x2 concurrent', async () => {
    const t: Record<string, number> = {}; let five = 0, dup = 0, idemBad = 0, mismatch = 0;
    for (let n = 0; n < N; n++) {
      const sid = await sess(); const k = randomUUID(); const base = await dRows(sid);
      const rs = await Promise.all([0, 1].map(() => jit(() => vis(sid, k))));
      const v = await count(`SELECT COUNT(*) AS c FROM vehicle_visit WHERE session_id=?`, [sid]); const d = (await jRows(sid)) === 1 && (await dRows(sid)) === wantTotal(base) ? 1 : -1;
      const idem = await count(`SELECT COUNT(*) AS c FROM idempotency_record WHERE key=?`, [k]);
      const ids = rs.map((r) => js(r).visitId ?? js(r).id); const vid = (await db().get(`SELECT id FROM vehicle_visit WHERE session_id=?`, [sid]))?.id;
      if (rs.some((r) => r.statusCode >= 500)) five++; if (v !== 1 || d !== 1) dup++; if (idem !== 1) idemBad++;
      if (!rs.every((r) => r.statusCode === 201) || ids[0] !== ids[1] || String(ids[0]) !== String(vid)) mismatch++;
      tally(t, `${rs.map(cm).sort().join('+')} visits=${v} dis=${d} idem=${idem} sameId=${ids[0] === ids[1]}`);
    }
    note(`B tally ${JSON.stringify(t)}`); REC.sumB = { t, five, dup, idemBad, mismatch, N };
    check('B', `visits same-key x2 (${N}): 5xxRounds=${five} dupRounds=${dup} idem!=1=${idemBad} notBoth201SameId=${mismatch}`, five === 0 && dup === 0 && idemBad === 0 && mismatch === 0);
  });

  it('C same key, different body: 409 IDEMPOTENCY_KEY_REUSE, no extra write (sequential + concurrent)', async () => {
    { const g = await mkUser(['guardian']), g2 = await mkUser(['guardian']); const k = randomUUID(); const r1 = await inv(g, k); check('C', `seed invitation ${cm(r1)}`, r1.statusCode === 201);
      await refused('C', 'invitations same key + different note -> 409 IDEMPOTENCY_KEY_REUSE, no write', () => inv(g, k, { note: 'different body' }), { status: 409, code: 'IDEMPOTENCY_KEY_REUSE' });
      await refused('C', 'invitations same key + different guardian -> 409 IDEMPOTENCY_KEY_REUSE, no write', () => inv(g2, k), { status: 409, code: 'IDEMPOTENCY_KEY_REUSE' }); }
    { const sid = await sess(); const k = randomUUID(); const r1 = await vis(sid, k); check('C', `seed visit ${cm(r1)}`, r1.statusCode === 201);
      await refused('C', 'visits same key + different laneId -> 409 IDEMPOTENCY_KEY_REUSE, no write', () => vis(sid, k, { laneId: 'L2' }), { status: 409, code: 'IDEMPOTENCY_KEY_REUSE' }); }
    const M = Math.max(4, Math.floor(N / 2)); const t: Record<string, number> = {}; let bad = 0;
    for (let n = 0; n < M; n++) {
      const g1 = await mkUser(['guardian']), g2 = await mkUser(['guardian']); const k = randomUUID();
      const rs = await Promise.all([jit(() => inv(g1, k)), jit(() => inv(g2, k, { note: 'b' }))]);
      const rows = await count(`SELECT COUNT(*) AS c FROM guardian_invitation WHERE guardian_user_id IN (?,?)`, [g1, g2]);
      const ok = rs.filter((r) => r.statusCode === 201).length === 1 && rs.filter((r) => r.statusCode === 409 && /IDEMPOTENCY_KEY_REUSE|IDEMPOTENCY_CONFLICT/.test(js(r).code)).length === 1 && rows === 1;
      if (!ok) bad++; tally(t, `inv ${rs.map(cm).sort().join('+')} rows=${rows}`);
      const sid = await sess(); const k2 = randomUUID();
      const vs = await Promise.all([jit(() => vis(sid, k2)), jit(() => vis(sid, k2, { laneId: 'L2' }))]);
      const vrows = await count(`SELECT COUNT(*) AS c FROM vehicle_visit WHERE session_id=?`, [sid]);
      const vok = vs.filter((r) => r.statusCode === 201).length === 1 && vs.filter((r) => r.statusCode === 409 && /IDEMPOTENCY_KEY_REUSE|IDEMPOTENCY_CONFLICT/.test(js(r).code)).length === 1 && vrows === 1;
      if (!vok) bad++; tally(t, `vis ${vs.map(cm).sort().join('+')} rows=${vrows}`);
    }
    note(`C concurrent tally ${JSON.stringify(t)}`); REC.sumC = { t, bad, M };
    check('C', `concurrent same-key different-body x${M} per route: exactly one 201 + one 409 key-reuse, 1 row, 0 5xx (bad=${bad})`, bad === 0);
  });

  it('D genuine different-key conflicts still fail (never masked as a replay)', async () => {
    { const g = await mkUser(['guardian']); const r1 = await inv(g, randomUUID()); check('D', `seed invitation ${cm(r1)}`, r1.statusCode === 201);
      await refused('D', 'second open invitation, different key -> 409 INVITATION_OPEN, no write', () => inv(g, randomUUID()), { status: 409, code: 'INVITATION_OPEN' }); }
    { const sid = await sess(); const r1 = await vis(sid, randomUUID()); check('D', `seed visit ${cm(r1)}`, r1.statusCode === 201);
      await refused('D', 'second visit for the same student+session, different key -> 409 DISMISSAL_EXISTS, no write', () => vis(sid, randomUUID()), { status: 409, code: 'DISMISSAL_EXISTS' }); }
    const t: Record<string, number> = {}; let masked = 0, five = 0, rowsBad = 0; const lat: number[] = [];
    for (let n = 0; n < N; n++) {
      const g = await mkUser(['guardian']);
      const rs = await Promise.all([jit(() => inv(g, randomUUID())), jit(() => inv(g, randomUUID()))]);
      const rows = await count(`SELECT COUNT(*) AS c FROM guardian_invitation WHERE guardian_user_id=?`, [g]);
      if (rs.every((r) => r.statusCode < 300)) masked++; if (rs.some((r) => r.statusCode >= 500)) { five++; lat.push(...rs.filter((r) => r.statusCode >= 500).map((r: any) => r.__ms)); } if (rows !== 1) rowsBad++;
      tally(t, `inv ${rs.map(cm).sort().join('+')} rows=${rows}`);
      const sid = await sess(); const base = await dRows(sid);
      const vs = await Promise.all([jit(() => vis(sid, randomUUID())), jit(() => vis(sid, randomUUID()))]);
      const vrows = await dRows(sid); const jr = await jRows(sid); const nvis = await count(`SELECT COUNT(*) AS c FROM vehicle_visit WHERE session_id=?`, [sid]);
      const bound = await count(`SELECT COUNT(*) AS c FROM student_dismissal WHERE session_id=? AND student_id=? AND visit_id IN (SELECT id FROM vehicle_visit WHERE session_id=?)`, [sid, J, sid]);
      const winners = vs.filter((r) => r.statusCode === 201).length;
      if (vs.every((r) => r.statusCode < 300)) masked++; if (vs.some((r) => r.statusCode >= 500)) { five++; lat.push(...vs.filter((r) => r.statusCode >= 500).map((r: any) => r.__ms)); }
      // exactly one winner for the contested student: 1 dismissal row for J bound to the single surviving visit, total rows == baseline, <=1 visit row (loser rolled back)
      if (jr !== 1 || vrows !== wantTotal(base) || nvis !== 1 || bound !== 1 || winners > 1) rowsBad++;
      tally(t, `vis ${vs.map(cm).sort().join('+')} base=${base} total=${vrows} jRows=${jr} visits=${nvis} jBound=${bound}`);
    }
    note(`D concurrent different-key tally ${JSON.stringify(t)} 5xx loser latency ms=${JSON.stringify(lat)}`); REC.sumD = { t, masked, five, rowsBad, lat, N };
    check('D', `concurrent different-key x${N} per route: never both 2xx (masked=${masked}), exactly 1 domain row (bad=${rowsBad})`, masked === 0 && rowsBad === 0);
    finding('NF-24b', `concurrent DIFFERENT-key conflict on POST /v1/invitations|/v1/visits returns 4xx, not 5xx (5xxRounds=${five}/${2 * N})`, five === 0, `loser latency ms ${JSON.stringify(lat.slice(0, 12))}`);
  });
});
