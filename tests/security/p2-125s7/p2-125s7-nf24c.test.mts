/** P2-125s7 (RG Security, Mon 2026-11-23 CT) NF-24c / NF-29 recheck of Backend P2-123m (a826b8c1; board 17ba855d) vs control 276e8fbd (= c5874ffa).
 * A  same-key SAME-body x2 concurrent POST /v1/invitations (N rounds): 0 domain-409 leaks (INVITATION_OPEN), 0 5xx, 1 row, 1 idem record, both 201 same id
 * B  same-key SAME-body x2 concurrent POST /v1/visits (N rounds): 0 domain-409 leaks (DISMISSAL_EXISTS), 0 5xx, 1 visit + 1 dismissal, both 201 same id
 * C  same-key DIFFERENT-body x2 concurrent, invitations + visits (M rounds each): exactly one 201 + one 409 IDEMPOTENCY_KEY_REUSE, 0 domain-409, 0 5xx, 0 extra writes
 * D  DIFFERENT-key x2 concurrent conflicts, invitations + visits (N rounds each): 0 5xx, exactly 1 row, loser = exact domain 409 (INVITATION_OPEN / DISMISSAL_EXISTS),
 *    never both 2xx (masking); loser latency min/median/p95/max recorded (NF-29 ~800 ms poll stall must be gone).
 * E  non-masking (direct createIdempotentInTx): FK / CHECK / NOT NULL violation, plain Error, ApiError 422 -> rethrown as-is (never 409 / replay), 0 writes, 0 idem rows;
 *    domain 409 with no same-key record -> same domain 409 rethrown; domain 409 with same-key same-body record -> replay; with different body -> IDEMPOTENCY_KEY_REUSE;
 *    non-domain unique (PK collision) -> recorded (Info) as whatever it maps to.
 * F  sequential (non-race) refusal latency: second open invitation / second visit, different key -> 409 domain code; median ms recorded (Info: added peek cost).
 * Local synthetic only. No product code. PROBE_DRIVER=sqljs|pglite|pg PROBE_EXPECT=fixed|baseline PROBE_ROOT=<wt>/services/cloud-api */
import { describe, it, before, after } from 'node:test';
import { randomUUID } from 'node:crypto';
import { DRIVER, ROOT, IDS, OAK, J, RCC, ADM, REC, setTag, note, openCtx, closeCtx, db, cm, post, check, finding, count, sleep, openSession, freshDate, rolesCol, rolesVal } from '../r2-lib.mts';
setTag('S7NF24C');
const N = Number(process.env.PROBE_R2 ?? (DRIVER === 'pg' ? 48 : 8)); const M = Number(process.env.PROBE_M ?? (DRIVER === 'pg' ? 24 : 6)); const JIT = Number(process.env.PROBE_JITTER ?? 6);
const IDEM = await import(`${ROOT}/src/services/idempotency.ts`); const { ApiError } = await import(`${ROOT}/src/util/errors.ts`);
const js = (r: any) => { try { return r.json(); } catch { return {}; } };
const code = (r: any) => String(js(r).code ?? '');
const DOMAIN = /^(INVITATION_OPEN|DISMISSAL_EXISTS)$/;
async function mkUser(roles: string[]) { const id = randomUUID(); await db().run(`INSERT INTO app_user (id,display_name,email) VALUES (?,'S7',?)`, [id, `${id}@synthetic.invalid`]); await db().run(`INSERT INTO membership (id,tenant_id,school_id,user_id,${rolesCol()},version) VALUES (?,?,?,?,?,1)`, [randomUUID(), IDS.tenant, OAK, id, rolesVal(roles)]); return id; }
const inv = (g: string, k: string, extra: object = {}) => post('/v1/invitations', ADM, { guardianUserId: g, studentId: IDS.studentAlice, ...extra }, k);
const vis = (sid: string, k: string, extra: object = {}) => post('/v1/visits', RCC, { sessionId: sid, laneId: 'L1', vehicleId: null, studentIds: [J], ...extra }, k);
const jit = async <T,>(f: () => Promise<T>) => { await sleep(Math.random() * JIT); const t0 = Date.now(); const r: any = await f(); r.__ms = Date.now() - t0; return r; };
const tally = (o: Record<string, number>, k: string) => { o[k] = (o[k] ?? 0) + 1; };
const sess = () => openSession(freshDate(Date.UTC(2052, 0, 1))).then((s) => s.sid);
// P2-131bc ruling (RG Security, 2026-12-03 CT): same ADR-014 oracle change as p2-125s6-nf24 -- session start provisions an 'expected' dismissal row per active student, so
// 'total dismissal rows for the session === 1' is replaced by: rows for the CONTESTED student === 1 AND total unchanged from the provisioned baseline (original ===1 when nothing was provisioned).
const dRows = (sid: string) => count(`SELECT COUNT(*) AS c FROM student_dismissal WHERE session_id=?`, [sid]);
const jRows = (sid: string) => count(`SELECT COUNT(*) AS c FROM student_dismissal WHERE session_id=? AND student_id=?`, [sid, J]);
const norm1 = async (sid: string, base: number) => ((await jRows(sid)) === 1 && (await dRows(sid)) === (base > 0 ? base : 1) ? 1 : -1);
const stats = (a: number[]) => { if (!a.length) return { n: 0 }; const s = [...a].sort((x, y) => x - y); const q = (p: number) => s[Math.min(s.length - 1, Math.ceil(p * s.length) - 1)]; return { n: s.length, min: s[0], med: q(0.5), p95: q(0.95), max: s[s.length - 1] }; };

describe(`P2-125s7 NF-24c/NF-29 [${DRIVER}/${process.env.PROBE_EXPECT ?? 'fixed'}] N=${N} M=${M}`, { concurrency: 1 }, () => {
  before(async () => { await openCtx(); note(`driver in use: ${db().driver ?? db().constructor?.name ?? '?'} PROBE_DRIVER=${DRIVER}`); });
  after(async () => { await closeCtx('s7-nf24c'); });

  it('A invitations same-key same-body x2 concurrent', async () => {
    const t: Record<string, number> = {}; let five = 0, dom = 0, dup = 0, idemBad = 0, mismatch = 0, audBad = 0; const lat: number[] = [];
    for (let n = 0; n < N; n++) {
      const g = await mkUser(['guardian']); const k = randomUUID();
      const rs = await Promise.all([0, 1].map(() => jit(() => inv(g, k)))); lat.push(...rs.map((r: any) => r.__ms));
      const rows = await count(`SELECT COUNT(*) AS c FROM guardian_invitation WHERE guardian_user_id=?`, [g]);
      const idem = await count(`SELECT COUNT(*) AS c FROM idempotency_record WHERE key=?`, [k]);
      const ids = rs.map((r) => js(r).invitationId); const id = (await db().get(`SELECT id FROM guardian_invitation WHERE guardian_user_id=?`, [g]))?.id;
      const aud = id ? await count(`SELECT COUNT(*) AS c FROM audit_event WHERE entity_id=? AND action='guardian_invitation.created'`, [String(id)]) : 0;
      if (rs.some((r) => r.statusCode >= 500)) five++; if (rs.some((r) => r.statusCode === 409 && DOMAIN.test(code(r)))) dom++;
      if (rows !== 1) dup++; if (idem !== 1) idemBad++; if (aud !== 1) audBad++;
      if (!rs.every((r) => r.statusCode === 201) || ids[0] !== ids[1] || ids[0] !== String(id)) mismatch++;
      tally(t, `${rs.map(cm).sort().join('+')} rows=${rows} idem=${idem} aud=${aud} sameId=${ids[0] === ids[1]}`);
    }
    note(`A tally ${JSON.stringify(t)} latency ${JSON.stringify(stats(lat))}`); REC.sumA = { t, five, dom, dup, idemBad, mismatch, audBad, N, lat: stats(lat) };
    check('A', `invitations same-key same-body x2 (${N}): domain409LeakRounds=${dom} 5xxRounds=${five} rows!=1=${dup} idem!=1=${idemBad} notBoth201SameId=${mismatch} createdAudit!=1=${audBad}`, dom === 0 && five === 0 && dup === 0 && idemBad === 0 && mismatch === 0 && audBad === 0);
  });

  it('B visits same-key same-body x2 concurrent', async () => {
    const t: Record<string, number> = {}; let five = 0, dom = 0, dup = 0, idemBad = 0, mismatch = 0; const lat: number[] = [];
    for (let n = 0; n < N; n++) {
      const sid = await sess(); const k = randomUUID(); const base = await dRows(sid);
      const rs = await Promise.all([0, 1].map(() => jit(() => vis(sid, k)))); lat.push(...rs.map((r: any) => r.__ms));
      const v = await count(`SELECT COUNT(*) AS c FROM vehicle_visit WHERE session_id=?`, [sid]); const d = await norm1(sid, base);
      const idem = await count(`SELECT COUNT(*) AS c FROM idempotency_record WHERE key=?`, [k]);
      const ids = rs.map((r) => js(r).visitId ?? js(r).id); const vid = (await db().get(`SELECT id FROM vehicle_visit WHERE session_id=?`, [sid]))?.id;
      if (rs.some((r) => r.statusCode >= 500)) five++; if (rs.some((r) => r.statusCode === 409 && DOMAIN.test(code(r)))) dom++;
      if (v !== 1 || d !== 1) dup++; if (idem !== 1) idemBad++;
      if (!rs.every((r) => r.statusCode === 201) || ids[0] !== ids[1] || String(ids[0]) !== String(vid)) mismatch++;
      tally(t, `${rs.map(cm).sort().join('+')} visits=${v} dis=${d} idem=${idem} sameId=${ids[0] === ids[1]}`);
    }
    note(`B tally ${JSON.stringify(t)} latency ${JSON.stringify(stats(lat))}`); REC.sumB = { t, five, dom, dup, idemBad, mismatch, N, lat: stats(lat) };
    check('B', `visits same-key same-body x2 (${N}): domain409LeakRounds=${dom} 5xxRounds=${five} dupRounds=${dup} idem!=1=${idemBad} notBoth201SameId=${mismatch}`, dom === 0 && five === 0 && dup === 0 && idemBad === 0 && mismatch === 0);
  });

  it('C same-key different-body x2 concurrent (invitations + visits)', async () => {
    const t: Record<string, number> = {}; let badI = 0, badV = 0, domI = 0, domV = 0, fiveI = 0, fiveV = 0, extraI = 0, extraV = 0, conflictCode = 0;
    for (let n = 0; n < M; n++) {
      const g1 = await mkUser(['guardian']), g2 = await mkUser(['guardian']); const k = randomUUID();
      const rs = await Promise.all([jit(() => inv(g1, k)), jit(() => inv(g2, k, { note: 'different body' }))]);
      const rows = await count(`SELECT COUNT(*) AS c FROM guardian_invitation WHERE guardian_user_id IN (?,?)`, [g1, g2]); const idem = await count(`SELECT COUNT(*) AS c FROM idempotency_record WHERE key=?`, [k]);
      if (rs.some((r) => r.statusCode >= 500)) fiveI++; if (rs.some((r) => r.statusCode === 409 && DOMAIN.test(code(r)))) domI++; if (rows !== 1 || idem !== 1) extraI++;
      if (rs.some((r) => code(r) === 'IDEMPOTENCY_CONFLICT')) conflictCode++;
      if (!(rs.filter((r) => r.statusCode === 201).length === 1 && rs.filter((r) => r.statusCode === 409 && code(r) === 'IDEMPOTENCY_KEY_REUSE').length === 1 && rows === 1 && idem === 1)) badI++;
      tally(t, `inv ${rs.map(cm).sort().join('+')} rows=${rows} idem=${idem}`);
      const sid = await sess(); const k2 = randomUUID(); const base = await dRows(sid);
      const vs = await Promise.all([jit(() => vis(sid, k2)), jit(() => vis(sid, k2, { laneId: 'L2' }))]);
      const vrows = await count(`SELECT COUNT(*) AS c FROM vehicle_visit WHERE session_id=?`, [sid]); const drows = await norm1(sid, base); const videm = await count(`SELECT COUNT(*) AS c FROM idempotency_record WHERE key=?`, [k2]);
      if (vs.some((r) => r.statusCode >= 500)) fiveV++; if (vs.some((r) => r.statusCode === 409 && DOMAIN.test(code(r)))) domV++; if (vrows !== 1 || drows !== 1 || videm !== 1) extraV++;
      if (vs.some((r) => code(r) === 'IDEMPOTENCY_CONFLICT')) conflictCode++;
      if (!(vs.filter((r) => r.statusCode === 201).length === 1 && vs.filter((r) => r.statusCode === 409 && code(r) === 'IDEMPOTENCY_KEY_REUSE').length === 1 && vrows === 1 && drows === 1 && videm === 1)) badV++;
      tally(t, `vis ${vs.map(cm).sort().join('+')} visits=${vrows} dis=${drows} idem=${videm}`);
    }
    note(`C tally ${JSON.stringify(t)}`); REC.sumC = { t, M, badI, badV, domI, domV, fiveI, fiveV, extraI, extraV, conflictCode };
    check('C', `invitations same-key different-body x${M}: notExactly201+KEY_REUSE=${badI} domain409=${domI} 5xx=${fiveI} extraWrites=${extraI}`, badI === 0 && domI === 0 && fiveI === 0 && extraI === 0);
    check('C', `visits same-key different-body x${M}: notExactly201+KEY_REUSE=${badV} domain409=${domV} 5xx=${fiveV} extraWrites=${extraV} (IDEMPOTENCY_CONFLICT seen=${conflictCode})`, badV === 0 && domV === 0 && fiveV === 0 && extraV === 0);
  });

  it('D different-key x2 concurrent conflicts (invitations + visits) + latency', async () => {
    const t: Record<string, number> = {}; let maskedI = 0, maskedV = 0, fiveI = 0, fiveV = 0, rowsI = 0, rowsV = 0, wrongI = 0, wrongV = 0; const latI: number[] = [], latV: number[] = [], lat5: number[] = [];
    for (let n = 0; n < N; n++) {
      const g = await mkUser(['guardian']);
      const rs = await Promise.all([jit(() => inv(g, randomUUID())), jit(() => inv(g, randomUUID()))]);
      const rows = await count(`SELECT COUNT(*) AS c FROM guardian_invitation WHERE guardian_user_id=?`, [g]);
      if (rs.every((r) => r.statusCode < 300)) maskedI++; if (rs.some((r) => r.statusCode >= 500)) { fiveI++; lat5.push(...rs.filter((r) => r.statusCode >= 500).map((r: any) => r.__ms)); } if (rows !== 1) rowsI++;
      const lI = rs.filter((r) => r.statusCode !== 201); if (lI.length !== 1 || lI[0].statusCode !== 409 || code(lI[0]) !== 'INVITATION_OPEN') wrongI++; latI.push(...lI.map((r: any) => r.__ms));
      tally(t, `inv ${rs.map(cm).sort().join('+')} rows=${rows}`);
      const sid = await sess(); const base = await dRows(sid);
      const vs = await Promise.all([jit(() => vis(sid, randomUUID())), jit(() => vis(sid, randomUUID()))]);
      const vrows = await norm1(sid, base); const vv = await count(`SELECT COUNT(*) AS c FROM vehicle_visit WHERE session_id=?`, [sid]);
      if (vs.every((r) => r.statusCode < 300)) maskedV++; if (vs.some((r) => r.statusCode >= 500)) { fiveV++; lat5.push(...vs.filter((r) => r.statusCode >= 500).map((r: any) => r.__ms)); } if (vrows !== 1 || vv !== 1) rowsV++;
      const lV = vs.filter((r) => r.statusCode !== 201); if (lV.length !== 1 || lV[0].statusCode !== 409 || code(lV[0]) !== 'DISMISSAL_EXISTS') wrongV++; latV.push(...lV.map((r: any) => r.__ms));
      tally(t, `vis ${vs.map(cm).sort().join('+')} dis=${vrows} visits=${vv}`);
    }
    const sI = stats(latI), sV = stats(latV), s5 = stats(lat5);
    note(`D tally ${JSON.stringify(t)} loserLatency inv=${JSON.stringify(sI)} vis=${JSON.stringify(sV)} 5xxLatency=${JSON.stringify(s5)}`); REC.sumD = { t, N, maskedI, maskedV, fiveI, fiveV, rowsI, rowsV, wrongI, wrongV, latI: sI, latV: sV, lat5: s5 };
    check('D', `invitations different-key x${N}: 5xx=${fiveI} masked=${maskedI} rows!=1=${rowsI} loserNot409INVITATION_OPEN=${wrongI}`, fiveI === 0 && maskedI === 0 && rowsI === 0 && wrongI === 0);
    check('D', `visits different-key x${N}: 5xx=${fiveV} masked=${maskedV} rows!=1=${rowsV} loserNot409DISMISSAL_EXISTS=${wrongV}`, fiveV === 0 && maskedV === 0 && rowsV === 0 && wrongV === 0);
    finding('NF-29', `different-key loser latency p95 < 400 ms (inv p95=${(sI as any).p95} vis p95=${(sV as any).p95}; max inv=${(sI as any).max} vis=${(sV as any).max})`, ((sI as any).p95 ?? 0) < 400 && ((sV as any).p95 ?? 0) < 400);
  });

  it('E non-unique errors are not masked (direct createIdempotentInTx)', async () => {
    const g = await mkUser(['guardian']); const seed = await inv(g, randomUUID()); check('E', `seed invitation ${cm(seed)}`, seed.statusCode === 201);
    const invId = String(js(seed).invitationId); const before = await db().get(`SELECT guardian_user_id, state, student_id FROM guardian_invitation WHERE id=?`, [invId]);
    const opts = (k: string, body: unknown = { p: 's7' }) => ({ actorId: ADM, route: 'POST /s7/probe', target: 's7', key: k, requestBody: body, status: 201 });
    const run = async (label: string, create: () => Promise<unknown>, k = randomUUID(), body: unknown = { p: 's7' }) => {
      const t0 = Date.now(); let res: any = null, err: any = null;
      try { res = await IDEM.createIdempotentInTx(db(), opts(k, body), create, (x: unknown) => x); } catch (e) { err = e; }
      const ms = Date.now() - t0; const idem = await count(`SELECT COUNT(*) AS c FROM idempotency_record WHERE key=?`, [k]);
      const after = await db().get(`SELECT guardian_user_id, state, student_id FROM guardian_invitation WHERE id=?`, [invId]);
      const unchanged = JSON.stringify(after) === JSON.stringify(before);
      const o = { label, res: res ? { status: res.status, replay: res.replay } : null, errName: err?.constructor?.name, errStatus: err?.statusCode ?? null, errCode: String(err?.code ?? ''), errMsg: String(err?.message ?? '').slice(0, 120), ms, idem, unchanged };
      note(`E ${JSON.stringify(o)}`); (REC.nonMask ??= []).push(o); return o;
    };
    const notMasked = (o: any) => !o.res && o.errStatus !== 409 && !(o.errName === 'ApiError' && o.errStatus === 409) && o.idem === 0 && o.unchanged;
    const fk = await run('FK violation (guardian_user_id -> missing app_user)', async () => { await db().run(`UPDATE guardian_invitation SET guardian_user_id=? WHERE id=?`, [randomUUID(), invId]); return 1; });
    check('E', `FK violation rethrown raw (not 409/replay), 0 idem, row unchanged: ${fk.errName}/${fk.errStatus}/${fk.errCode}`, notMasked(fk));
    const ck = await run('CHECK violation (state=bogus)', async () => { await db().run(`UPDATE guardian_invitation SET state='s7_bogus' WHERE id=?`, [invId]); return 1; });
    check('E', `CHECK violation rethrown raw (not 409/replay), 0 idem, row unchanged: ${ck.errName}/${ck.errStatus}/${ck.errCode}`, notMasked(ck));
    const nn = await run('NOT NULL violation (student_id=NULL)', async () => { await db().run(`UPDATE guardian_invitation SET student_id=NULL WHERE id=?`, [invId]); return 1; });
    check('E', `NOT NULL violation rethrown raw (not 409/replay), 0 idem, row unchanged: ${nn.errName}/${nn.errStatus}/${nn.errCode}`, notMasked(nn));
    const pe = await run('plain Error after a write', async () => { await db().run(`UPDATE guardian_invitation SET state='revoked' WHERE id=?`, [invId]); throw new Error('s7 unexpected'); });
    check('E', `plain Error rethrown as-is, write rolled back: ${pe.errName}/${pe.errMsg}`, notMasked(pe) && pe.errMsg === 's7 unexpected');
    const a422 = await run('ApiError 422', async () => { throw new ApiError(422, 'VALIDATION_FAILED', 's7'); });
    check('E', `ApiError 422 rethrown as-is: ${a422.errStatus}/${a422.errCode}`, !a422.res && a422.errStatus === 422 && a422.errCode === 'VALIDATION_FAILED' && a422.idem === 0);
    const d409 = await run('domain ApiError 409 with no same-key record', async () => { throw new ApiError(409, 'S7_DOMAIN', 's7'); });
    check('E', `domain 409 with no same-key record rethrown as the same domain 409 (not replay): ${d409.errStatus}/${d409.errCode} ${d409.ms}ms`, !d409.res && d409.errStatus === 409 && d409.errCode === 'S7_DOMAIN' && d409.idem === 0);
    const k = randomUUID(); const first = await run('seed same-key record', async () => ({ ok: 1 }), k);
    check('E', `seed record created`, !!first.res && first.res.status === 201 && first.idem === 1);
    const rep = await run('domain 409 with same-key same-body record', async () => { throw new ApiError(409, 'S7_DOMAIN', 's7'); }, k);
    check('E', `domain 409 + same-key same-body record -> replay of stored record (by design): ${JSON.stringify(rep.res)}`, !!rep.res && rep.res.replay === true && rep.res.status === 201 && rep.idem === 1);
    const reuse = await run('domain 409 with same-key DIFFERENT-body record', async () => { throw new ApiError(409, 'S7_DOMAIN', 's7'); }, k, { p: 'other' });
    check('E', `domain 409 + same-key different-body -> 409 IDEMPOTENCY_KEY_REUSE: ${reuse.errStatus}/${reuse.errCode}`, !reuse.res && reuse.errStatus === 409 && reuse.errCode === 'IDEMPOTENCY_KEY_REUSE' && reuse.idem === 1);
    const pk = await run('non-domain unique (app_user PK collision)', async () => { await db().run(`INSERT INTO app_user (id,display_name,email) VALUES (?,'S7dup',?)`, [g, `${randomUUID()}@synthetic.invalid`]); return 1; });
    note(`E Info non-domain unique -> ${pk.errName}/${pk.errStatus}/${pk.errCode} (generic mapping; idem=${pk.idem})`); REC.Epk = pk;
    check('E', `non-domain unique never replayed / never 5xx, 0 idem: ${pk.errName}/${pk.errStatus}/${pk.errCode}`, !pk.res && pk.idem === 0 && pk.unchanged && (pk.errStatus ?? 500) < 500, '', { expectGapAtControl: true });
  });

  it('F sequential (non-race) domain refusal latency (Info)', async () => {
    const li: number[] = [], lv: number[] = []; let bad = 0;
    for (let n = 0; n < 12; n++) {
      const g = await mkUser(['guardian']); await inv(g, randomUUID()); const r = await jit(() => inv(g, randomUUID())); li.push((r as any).__ms); if (r.statusCode !== 409 || code(r) !== 'INVITATION_OPEN') bad++;
      const sid = await sess(); await vis(sid, randomUUID()); const v = await jit(() => vis(sid, randomUUID())); lv.push((v as any).__ms); if (v.statusCode !== 409 || code(v) !== 'DISMISSAL_EXISTS') bad++;
    }
    note(`F sequential refusal latency inv=${JSON.stringify(stats(li))} vis=${JSON.stringify(stats(lv))}`); REC.sumF = { inv: stats(li), vis: stats(lv), bad };
    check('F', `sequential different-key refusals are exact 409 INVITATION_OPEN / DISMISSAL_EXISTS (bad=${bad})`, bad === 0);
  });
});
