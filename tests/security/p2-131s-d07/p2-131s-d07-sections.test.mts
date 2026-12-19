/** P2-131s-d07 sections probe (RG Security, Sat 2026-12-12 CT): plan sections S1 role matrix, S1 admin reasonCode, S2 vehicle fields + unavailable,
 * S4 hold, S6 sentinel, S7 write-set, S9 roster/start, S12 close chain, S13 revert (session state, release blockers, history) on d07af09b.
 * Local synthetic only. PROBE_DRIVER=sqljs|pglite|pg PROBE_EXPECT=fixed. Oracles from docs/security/P2-131s-recheck-plan.md + policy/p2-131-disposition-policy.ts. */
import { describe, it, before, after } from 'node:test';
import { randomUUID } from 'node:crypto';
import { DRIVER, IDS, J, RILEY, OAK, RCC, ADM, VER, G, REC, setTag, note, openCtx, closeCtx, db, cm, post, check, finding, snap, diff, freshDate } from '../p2-125s2/r2-lib.mts';
setTag('D07S');
const TEACH = IDS.userOakTeacher; const ALICE = IDS.studentAlice; const BOB = IDS.studentBob; const PSTAFF = IDS.userOakExceptionCover; const PINE = IDS.userPineRcc;
const js = (r: any) => { try { return r.json(); } catch { return {}; } };
const must = async (r: any, what: string) => { if (r.statusCode >= 300) throw new Error(what + ' ' + cm(r) + ' ' + String(r.body).slice(0, 200)); return js(r); };
const vVer = async (id: string) => Number((await db().get('SELECT version FROM vehicle_visit WHERE id=?', [id])).version);
async function dis(sid: string, stu = J) { const r = await db().get('SELECT id, version, state, visit_id FROM student_dismissal WHERE session_id=? AND student_id=?', [sid, stu]); return { id: String(r.id), version: Number(r.version), state: String(r.state), visitId: r.visit_id ? String(r.visit_id) : null }; }
const nextDate = () => freshDate(Date.UTC(2071, 0, 1) + 86400_000 * 4000 * (process.pid % 7));
async function newSession(mode = 'STANDARD', start = true) { const c = await post('/v1/sessions', ADM, { schoolId: OAK, schoolDate: nextDate(), mode, policyRevision: 1 }); if (c.statusCode !== 201) throw new Error('session ' + cm(c)); const sid = String(js(c).sessionId ?? js(c).id); if (start) await must(await post('/v1/sessions/' + sid + '/start', ADM, { expectedVersion: 1 }), 'start'); await putPlan(sid, BOB, 'bus'); return sid; }
async function visit(sid: string, s: string[]) { return String((await must(await post('/v1/visits', RCC, { sessionId: sid, laneId: 'lane-1', vehicleId: IDS.vehicleOak, studentIds: s, queueImmediately: true }), 'visit')).visitId); }
const absent = async (sid: string, stu = J, who = TEACH, extra: any = {}) => { const d = await dis(sid, stu); return post('/v1/dismissals/' + d.id + '/mark-absent', who, { expectedVersion: d.version, ...(who === ADM ? { reasonCode: 'school_record' } : {}), ...extra }); };
async function putPlan(sid: string, studentId: string, method: string) { const x = await db().get('SELECT school_date FROM dismissal_session WHERE id=?', [sid]); const d = String(x.school_date instanceof Date ? x.school_date.toISOString() : x.school_date).slice(0, 10);
  const ex = await db().get('SELECT id FROM pickup_plan WHERE school_id=? AND student_id=? AND plan_date=?', [OAK, studentId, d]);
  if (ex) await db().run('UPDATE pickup_plan SET method=? WHERE id=?', [method, ex.id]); else await db().run('INSERT INTO pickup_plan (id,tenant_id,school_id,student_id,plan_date,method,version) VALUES (?,?,?,?,?,?,1)', [randomUUID(), IDS.tenant, OAK, studentId, d, method]); }
const other = async (sid: string, stu = BOB, who = TEACH, extra: any = {}) => { const d = await dis(sid, stu); return post('/v1/dismissals/' + d.id + '/dismiss-other-method', who, { expectedVersion: d.version, method: 'bus', ...(who === ADM ? { reasonCode: 'school_record' } : {}), ...extra }); };
const revert = async (sid: string, stu = J, who = ADM, extra: any = {}) => { const d = await dis(sid, stu); return post('/v1/dismissals/' + d.id + '/revert', who, { expectedVersion: d.version, reasonCode: 'recorded_in_error', ...extra }); };
const cancel = async (v: string, who = RCC, extra: any = {}) => post('/v1/visits/' + v + '/cancel', who, { expectedVersion: await vVer(v), reasonCode: 'all_students_non_car', ...extra });
async function cancelledBatch() { const sid = await newSession(); const v = await visit(sid, [J]); const b = String((await must(await post('/v1/batches', RCC, { sessionId: sid, laneId: 'lane-1', visitIds: [v] }), 'batch')).batchId);
  await must(await absent(sid), 'absent'); await must(await cancel(v), 'cancel'); return { sid, v, b, bver: Number((await db().get('SELECT version FROM batch WHERE id=?', [b])).version) }; }
const discard = (b: string, ver: number, who = RCC, extra: any = {}) => post('/v1/batches/' + b + '/discard', who, { expectedVersion: ver, ...extra });
const ALLOWED_TABLES = new Set(['student_dismissal', 'vehicle_visit', 'batch', 'batch_visit', 'audit_event', 'outbox_event', 'idempotency_record', 'idempotency']);
const SENT = 'ZZSENTINEL-PII-7f3a';
async function dbHasSentinel() { const tabs = ['audit_event', 'outbox_event', 'student_dismissal', 'vehicle_visit', 'batch', 'idempotency_record'];
  for (const t of tabs) { try { const rows = await db().all('SELECT * FROM ' + t, []); if (JSON.stringify(rows).includes(SENT)) return t; } catch { /* table name differs per driver build; skip */ } } return null; }

describe('P2-131s-d07 sections [' + DRIVER + ']', { concurrency: 1 }, () => {
  before(async () => { await openCtx(); });
  after(async () => { await closeCtx('p2-131s-d07-sections'); });

  it('S1-ROLE denial matrix (8 routes x non-allowed roles): 403, zero writes; cross-school 403/404', async () => {
    const sid = await newSession(); const v = await visit(sid, [J]); await must(await absent(sid, ALICE), 'absent alice'); const cb = await cancelledBatch();
    const routes: [string, string[], (who: string) => Promise<any>][] = [
      ['mark-absent', [RCC, VER, G, PSTAFF], (w) => absent(sid, RILEY, w)],
      ['dismiss-other-method', [RCC, VER, G, PSTAFF], (w) => other(sid, BOB, w)],
      ['revert', [TEACH, RCC, VER, G, PSTAFF], (w) => revert(sid, ALICE, w)],
      ['cancel', [ADM, TEACH, VER, G, PSTAFF], (w) => cancel(v, w)],
      ['discard', [ADM, TEACH, VER, G, PSTAFF], (w) => discard(cb.b, cb.bver, w)],
      ['exit', [ADM, TEACH, VER, G, PSTAFF], async (w) => post('/v1/visits/' + v + '/exit', w, { expectedVersion: await vVer(v), physicalExitConfirmed: true })],
      ['begin-clearing', [ADM, TEACH, VER, G, PSTAFF], (w) => post('/v1/batches/' + cb.b + '/begin-clearing', w, { expectedVersion: cb.bver })],
      ['batch-close', [ADM, TEACH, VER, G, PSTAFF], (w) => post('/v1/batches/' + cb.b + '/close', w, { expectedVersion: cb.bver })],
    ];
    const bad: string[] = []; const seen: string[] = []; let n = 0;
    for (const [name, roles, fn] of routes) for (const who of [...roles, PINE]) { n++;
      const b = await snap(); const r = await fn(who); const a = await snap(); const ch = diff(b, a); seen.push(name + '/' + who.slice(-2) + '=' + cm(r));
      const ok = who === PINE ? (r.statusCode === 403 || r.statusCode === 404) : (r.statusCode === 403);
      if (!ok || ch.length) bad.push(name + '/' + who.slice(-2) + ' ' + cm(r) + (ch.length ? ' WROTE ' + ch.join(',') : '')); }
    REC.dataS1 = seen; note('S1 ' + JSON.stringify(seen));
    check('S1-ROLE', 'role denial matrix: every non-allowed role 403 and cross-school 403/404, zero writes (' + n + ' cells, ' + bad.length + ' bad)', bad.length === 0, bad.slice(0, 8).join(' | '));
  });

  it('S1-ALLOW + S7 write-set: each allowed role succeeds and writes only allowed tables, 1 audit', async () => {
    const bad: string[] = []; const seen: string[] = [];
    const cases: [string, () => Promise<{ run: () => Promise<any> }>][] = [
      ['mark-absent/TEACH', async () => { const s = await newSession(); return { run: () => absent(s, J, TEACH) }; }],
      ['mark-absent/ADM', async () => { const s = await newSession(); return { run: () => absent(s, J, ADM) }; }],
      ['dismiss-other/TEACH', async () => { const s = await newSession(); return { run: () => other(s, BOB, TEACH) }; }],
      ['dismiss-other/ADM', async () => { const s = await newSession(); return { run: () => other(s, BOB, ADM) }; }],
      ['revert/ADM', async () => { const s = await newSession(); await must(await absent(s), 'absent'); return { run: () => revert(s) }; }],
      ['cancel/RCC', async () => { const s = await newSession(); const v = await visit(s, [J]); await must(await absent(s), 'absent'); return { run: () => cancel(v) }; }],
      ['discard/RCC', async () => { const c = await cancelledBatch(); return { run: () => discard(c.b, c.bver) }; }],
    ];
    for (const [name, mk] of cases) { const c = await mk(); const b = await snap(); const ab = Number((await db().get('SELECT count(*) AS n FROM audit_event', [])).n); const r = await c.run(); const a = await snap();
      const aa = Number((await db().get('SELECT count(*) AS n FROM audit_event', [])).n); const ch = diff(b, a); const extra = ch.filter((t: string) => !ALLOWED_TABLES.has(t.split(/[:\s(]/)[0]));
      seen.push(name + '=' + cm(r) + ' tables=' + ch.join(',') + ' audits+' + (aa - ab));
      if (r.statusCode !== 200 && r.statusCode !== 201) bad.push(name + ' ' + cm(r) + ' ' + String(r.body).slice(0, 120)); if (extra.length) bad.push(name + ' wrote outside allowed set: ' + extra.join(',')); if (aa - ab !== 1) bad.push(name + ' audits+' + (aa - ab)); }
    REC.dataS7 = seen; note('S7 ' + JSON.stringify(seen));
    check('S1-ALLOW/S7', 'allowed roles succeed; write-set within {dismissal, visit, batch, audit, outbox, idempotency}; exactly 1 audit per write (' + cases.length + ' cases, ' + bad.length + ' bad)', bad.length === 0, bad.join(' | '));
  });

  it('S1-ADMIN-REASON + S2-FIELDS + S6-SENTINEL: refusals before any write, sentinel never stored or echoed', async () => {
    const sid = await newSession(); const v = await visit(sid, [J]); await must(await absent(sid, ALICE), 'absent alice'); const cb = await cancelledBatch();
    const bodies: [string, () => Promise<any>][] = [
      ['admin absent no reasonCode', async () => { const d = await dis(sid, RILEY); return post('/v1/dismissals/' + d.id + '/mark-absent', ADM, { expectedVersion: d.version }); }],
      ['admin absent bad reasonCode', () => absent(sid, RILEY, ADM, { reasonCode: SENT })],
      ['admin other free-text note', () => other(sid, BOB, ADM, { note: SENT })],
      ['revert bad reasonCode', () => revert(sid, ALICE, ADM, { reasonCode: SENT })],
      ['revert free text', () => revert(sid, ALICE, ADM, { comment: SENT })],
      ['cancel bad reasonCode', () => cancel(v, RCC, { reasonCode: SENT })],
      ...(['plate', 'vehicleId', 'licensePlate', 'visitId', 'vehicle'] as const).flatMap((k) => [
        ['absent +' + k, () => absent(sid, RILEY, TEACH, { [k]: k === 'vehicle' ? { plate: SENT } : SENT })],
        ['other +' + k, () => other(sid, BOB, TEACH, { [k]: k === 'vehicle' ? { plate: SENT } : SENT })],
        ['revert +' + k, () => revert(sid, ALICE, ADM, { [k]: k === 'vehicle' ? { plate: SENT } : SENT })],
        ['discard +' + k, () => discard(cb.b, cb.bver, RCC, { [k]: k === 'vehicle' ? { plate: SENT } : SENT })],
      ] as [string, () => Promise<any>][]),
    ];
    const bad: string[] = []; const seen: string[] = [];
    for (const [name, fn] of bodies) { const b = await snap(); const r = await fn(); const a = await snap(); const ch = diff(b, a); seen.push(name + '=' + cm(r));
      if (!(r.statusCode === 422 || r.statusCode === 400) || ch.length) bad.push(name + ' ' + cm(r) + (ch.length ? ' WROTE ' + ch.join(',') : ''));
      if (String(r.body).includes(SENT)) bad.push(name + ' echoed sentinel'); }
    const leaked = await dbHasSentinel(); if (leaked) bad.push('sentinel stored in ' + leaked);
    REC.dataS2 = seen; note('S2/S6 ' + JSON.stringify(seen));
    check('S2-FIELDS/S6', 'reasonCode enum, free text and vehicle/visit keys refused 4xx with zero writes; sentinel never echoed or stored (' + bodies.length + ' cells, ' + bad.length + ' bad)', bad.length === 0, bad.slice(0, 8).join(' | '));
  });

  it('S2-UNAVAILABLE: absent/bus student cannot be put on a car visit', async () => {
    const sid = await newSession(); await must(await absent(sid, J), 'absent'); await must(await other(sid, BOB), 'bus');
    const bad: string[] = [];
    for (const stu of [J, BOB]) { const b = await snap(); const r = await post('/v1/visits', RCC, { sessionId: sid, laneId: 'lane-1', vehicleId: IDS.vehicleOak, studentIds: [stu], queueImmediately: true }); const a = await snap(); note('S2-UNAV ' + stu.slice(-2) + ' ' + cm(r));
      if (!(r.statusCode === 409 && js(r).code === 'STUDENT_UNAVAILABLE') || diff(b, a).length) bad.push(stu.slice(-2) + ' ' + cm(r) + ' ' + diff(b, a)); }
    check('S2-UNAVAILABLE', 'POST /v1/visits with an absent or bus student -> 409 STUDENT_UNAVAILABLE, 0 writes', bad.length === 0, bad.join(' | '));
  });

  it('S4-HOLD: held row refuses mark-absent / dismiss-other / revert with hold unchanged', async () => {
    const sid = await newSession(); let d = await dis(sid, J);
    const h = await post('/v1/dismissals/' + d.id + '/hold', RCC, { expectedVersion: d.version, reason: 'HOLD-FOR-SAFETY', responsibleStaffId: PSTAFF }); note('S4 hold ' + cm(h) + ' ' + String(h.body).slice(0, 160));
    if (h.statusCode !== 200) { finding('S4-HOLD-SETUP', 'hold fixture via product route', false, cm(h)); return; }
    const bad: string[] = [];
    for (const [n, fn] of [['absent', () => absent(sid, J)], ['absent-admin', () => absent(sid, J, ADM)], ['other', async () => { const x = await dis(sid, J); return post('/v1/dismissals/' + x.id + '/dismiss-other-method', TEACH, { expectedVersion: x.version, method: 'walker' }); }], ['revert', () => revert(sid, J)]] as [string, () => Promise<any>][]) {
      const b = await snap(); const r = await fn(); const a = await snap(); note('S4 ' + n + ' ' + cm(r)); if (r.statusCode < 400 || r.statusCode >= 500 || diff(b, a).length) bad.push(n + ' ' + cm(r) + ' ' + diff(b, a)); }
    check('S4-HOLD', 'held dismissal: absent/other/revert refused 4xx, zero writes (hold row unchanged)', bad.length === 0 && (await dis(sid, J)).state === 'held', bad.join(' | '));
  });

  it('S9-ROSTER: start provisions each active Oak student once; teacher cannot start; second start refused', async () => {
    const sid = await newSession('STANDARD', false); const bad: string[] = [];
    { const b = await snap(); const r = await post('/v1/sessions/' + sid + '/start', TEACH, { expectedVersion: 1 }); const a = await snap(); note('S9 teacher start ' + cm(r)); if (r.statusCode !== 403 || diff(b, a).length) bad.push('teacher start ' + cm(r) + ' ' + diff(b, a)); }
    await must(await post('/v1/sessions/' + sid + '/start', ADM, { expectedVersion: 1 }), 'start');
    const rows = await db().all('SELECT student_id, count(*) AS n FROM student_dismissal WHERE session_id=? GROUP BY student_id', [sid]);
    const exp = await db().all('SELECT id FROM student WHERE school_id=?', [OAK]);
    note('S9 provisioned=' + rows.length + ' oakStudents=' + exp.length);
    if (rows.some((x: any) => Number(x.n) !== 1)) bad.push('duplicate dismissal rows');
    const pine = await db().get('SELECT count(*) AS n FROM student_dismissal d JOIN student s ON s.id=d.student_id WHERE d.session_id=? AND s.school_id<>?', [sid, OAK]); if (Number(pine.n) !== 0) bad.push('cross-school student provisioned');
    if (rows.length === 0 || rows.length > exp.length) bad.push('provisioned ' + rows.length + ' of ' + exp.length);
    const b = await snap(); const r2 = await post('/v1/sessions/' + sid + '/start', ADM, { expectedVersion: 2 }); const a = await snap(); note('S9 second start ' + cm(r2)); if (r2.statusCode < 400 || diff(b, a).length) bad.push('second start ' + cm(r2) + ' ' + diff(b, a));
    check('S9-ROSTER', 'roster provisioning: 1 row per Oak student, none cross-school; teacher start 403; second start refused, zero writes', bad.length === 0, bad.join(' | '));
  });

  it('S12/S13: close blocked by reverted-to-expected row; revert release blockers; revert history; revert on closed session', async () => {
    const bad: string[] = [];
    { const c = await cancelledBatch(); await must(await discard(c.b, c.bver), 'discard'); await must(await revert(c.sid), 'revert');
      const sv = Number((await db().get('SELECT version FROM dismissal_session WHERE id=?', [c.sid])).version);
      const b = await snap(); const r = await post('/v1/sessions/' + c.sid + '/close', ADM, { expectedVersion: sv, reconciliationReportId: randomUUID(), unresolvedCaseAcknowledgements: [] }); const a = await snap(); note('S12 close with expected row ' + cm(r) + ' ' + String(r.body).slice(0, 200));
      if (!(r.statusCode === 409) || diff(b, a).length) bad.push('close with expected row ' + cm(r) + ' ' + diff(b, a)); }
    { const sid = await newSession(); await must(await absent(sid, ALICE), 'absent');
      const audit0 = JSON.stringify(await db().all("SELECT * FROM audit_event WHERE reason='marked_absent' ORDER BY id", []));
      const d = await dis(sid, ALICE); const rid = randomUUID();
      await db().run('INSERT INTO release_reservation (id, tenant_id, school_id, session_id, delegation_id, guardian_user_id, student_id, visit_id, authorization_revision, edge_epoch, idempotency_key, expires_at) VALUES (?,?,?,?,?,?,?,?,1,1,?,?)', [rid, IDS.tenant, OAK, sid, null, G, ALICE, null, 'd07s-' + rid, new Date(Date.now() + 600_000).toISOString()]).catch((e: any) => { note('S13 reservation fixture failed: ' + e.message); });
      const b = await snap(); const r = await revert(sid, ALICE); const a = await snap(); const bl = (js(r).details?.blockers ?? []).map((x: any) => x.code); note('S13 revert with live reservation ' + cm(r) + ' blockers=' + JSON.stringify(bl));
      if (!(r.statusCode === 409) || diff(b, a).length) bad.push('revert with live reservation ' + cm(r) + ' ' + diff(b, a));
      await db().run('DELETE FROM release_reservation WHERE id=?', [rid]).catch(() => {});
      const r2 = await revert(sid, ALICE); note('S13 revert after fixture removed ' + cm(r2)); if (r2.statusCode !== 200) bad.push('revert after fixture removed ' + cm(r2));
      const audit1 = JSON.stringify(await db().all("SELECT * FROM audit_event WHERE reason='marked_absent' ORDER BY id", [])); if (audit0 !== audit1) bad.push('original marked_absent audit changed by revert'); void d; }
    check('S12/S13', 'session close refused while a reverted row is expected; revert refused with a live reservation (0 writes); revert keeps the original audit byte-identical (' + bad.length + ')', bad.length === 0, bad.join(' | '));
  });
});
