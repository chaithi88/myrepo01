/** P2-091s item 11: independent recheck of Backend P2-099 at main c1ff2c8 (lockBatch disassociation block; 0018 re-run safety).
 * PROBE_ROOT defaults to the P2-101s worktree's services/cloud-api. PROBE_DRIVER=sqljs|pglite|pg (pg = 127.0.0.1:55880 throwaway via probe-db). Synthetic only. */
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
const R = process.env.PROBE_ROOT ?? '/workspace/rideguard-wt-security-p2108s/services/cloud-api';
const { seedSyntheticFixture } = await import(`${R}/src/db/seed.ts`);
const { IDS } = await import(`${R}/src/db/ids.ts`);
const { buildApp } = await import(`${R}/src/app.ts`);
const { authHeaders } = await import(`${R}/test/helpers/authHeaders.ts`);
const { prepareSqlForPglite } = await import(`${R}/src/db/sql-prep.ts`);
const { openProbeDb, probeDrop } = await import('./probe-db.mts');
const DRIVER = process.env.PROBE_DRIVER ?? 'sqljs';
const N2 = Number(process.env.PROBE_N2 ?? (DRIVER === 'pg' ? 24 : 4)); const N3 = Number(process.env.PROBE_N3 ?? (DRIVER === 'pg' ? 12 : 2));
const M0018 = fs.readFileSync(`${R}/../../database/migrations/0018_p2_088_release_reservation_party.sql`, 'utf8');
const note = (s: string) => console.log(`PROBE[${DRIVER}] ${s}`);
const code = (r: any) => { try { return `${r.statusCode}/${r.json()?.code ?? 'ok'}`; } catch { return `${r.statusCode}/non-json`; } };
const ADMIN = '33333333-3333-4333-8333-33333334f912'; const RCC = IDS.userOakRcc;
let db: any, app: any, seq = 0;
const post = (url: string, a: string, body: unknown, key = randomUUID()) => app.inject({ method: 'POST', url, headers: authHeaders(a, IDS.schoolOak, key), payload: body as object });
const cnt = async (sql: string, p: unknown[] = []) => Number((await db.get(sql, p))?.c ?? 0);
async function session() { seq++; const d = new Date(Date.UTC(2029, 0, 1) + seq * 86400000).toISOString().slice(0, 10);
  const c = await post('/v1/sessions', ADMIN, { schoolId: IDS.schoolOak, schoolDate: d, mode: 'STANDARD', policyRevision: 1 }); assert.equal(c.statusCode, 201, c.body);
  const sid = c.json().sessionId; const s = await post(`/v1/sessions/${sid}/start`, ADMIN, { expectedVersion: 1 }); assert.equal(s.statusCode, 200, s.body); return sid; }
async function visitNR(sid: string) { const id = randomUUID(); await db.run(`INSERT INTO vehicle_visit (id, tenant_id, school_id, session_id, lane_id, vehicle_id, family_id, state, version) VALUES (?, ?, ?, ?, 'lane-1', ?, ?, 'needs_resolution', 2)`, [id, IDS.tenant, IDS.schoolOak, sid, IDS.vehicleOak, IDS.familyOak]); return id; }
async function batch(sid: string, vs: string[]) { const id = randomUUID(); await db.run(`INSERT INTO batch (id, tenant_id, school_id, session_id, lane_id, state, version) VALUES (?, ?, ?, ?, 'lane-1', 'forming', 1)`, [id, IDS.tenant, IDS.schoolOak, sid]);
  for (const [i, v] of vs.entries()) await db.run(`INSERT INTO batch_visit (batch_id, visit_id, ordinal) VALUES (?, ?, ?)`, [id, v, i + 1]); return id; }
const disassociateApi = (v: string) => post(`/v1/visits/${v}/resolve`, RCC, { expectedVersion: 2, unknown: true });
const lock = (b: string, key = randomUUID()) => post(`/v1/batches/${b}/lock`, RCC, { expectedVersion: 1, physicalOrderConfirmed: true }, key);
async function snap(b: string) { const r = await db.get(`SELECT state, version FROM batch WHERE id = ?`, [b]);
  return JSON.stringify({ s: r.state, v: Number(r.version), audits: await cnt(`SELECT COUNT(*) AS c FROM audit_event WHERE entity_id = ?`, [b]), signals: await cnt(`SELECT COUNT(*) AS c FROM signal_command`), outbox: await cnt(`SELECT COUNT(*) AS c FROM outbox_event`), idem: await cnt(`SELECT COUNT(*) AS c FROM idempotency_record WHERE target = ?`, [b]) }); }

describe(`P2-099 recheck at c1ff2c8 (${DRIVER}) N2=${N2} N3=${N3}`, { concurrency: 1 }, () => {
  before(async () => { db = await openProbeDb(R, DRIVER, seedSyntheticFixture);
    await db.run(`INSERT INTO app_user (id, display_name, email) VALUES (?, 'P2-091s admin', ?)`, [ADMIN, `${ADMIN.slice(-8)}@synthetic.invalid`]);
    await db.run(`INSERT INTO membership (id, tenant_id, school_id, user_id, roles_json, version) VALUES (?, ?, ?, ?, ?, 1)`, [randomUUID(), IDS.tenant, IDS.schoolOak, ADMIN, JSON.stringify(['school_admin'])]);
    app = await buildApp(db); await app.ready(); });
  after(async () => { await app?.close(); await db?.close(); await probeDrop(); });

  it('T0 guard', async () => { if (DRIVER === 'pg') { const p = await db.get(`SELECT inet_server_port() AS p, current_database() AS d`); note(`T0 port=${p.p} db=${p.d}`); assert.notEqual(Number(p.p), 5432); assert.ok(!/rideguard_cloud/.test(p.d)); } });

  it('L1 disassociation via the API (resolve unknown:true), then lock -> 409 VISIT_DISASSOCIATED, nothing written; same-key retry and fresh-key retry refused', async () => {
    const sid = await session(); const ok = await visitNR(sid); const dv = await visitNR(sid); const b = await batch(sid, [ok, dv]);
    const d = await disassociateApi(dv); assert.equal(d.statusCode, 200, d.body); assert.equal(await cnt(`SELECT COUNT(*) AS c FROM visit_disassociation WHERE visit_id = ?`, [dv]), 1);
    const s0 = await snap(b); const k = randomUUID(); const r1 = await lock(b, k); const r2 = await lock(b, k); const r3 = await lock(b); const s1 = await snap(b);
    note(`L1 resolve(unknown) -> ${code(d)}; lock -> ${code(r1)}, same-key -> ${code(r2)}, new-key -> ${code(r3)}; unchanged=${s0 === s1} ${s1}`);
    for (const r of [r1, r2, r3]) assert.equal(code(r), '409/VISIT_DISASSOCIATED'); assert.equal(s0, s1);
  });

  it('L2 control: forming batch without disassociation locks 200; after lock, a later disassociation blocks stage (409)', async () => {
    const sid = await session(); const v = await visitNR(sid); const b = await batch(sid, [v]); const r = await lock(b); assert.equal(r.statusCode, 200, r.body);
    // P2-106s port (P2-103 PF-3 contract 11e0899): an empty studentIds list is now 422 VALIDATION before any batch lookup,
    // so the old staging ([]) no longer reaches the disassociation check. Stage a real uuid instead (the disassociation
    // check runs before the per-student lookup) and record the empty-list 422 separately.
    const d = await disassociateApi(v); const st0 = await post(`/v1/batches/${b}/stage`, RCC, { expectedVersion: 2, studentIds: [] });
    const st = await post(`/v1/batches/${b}/stage`, RCC, { expectedVersion: 2, studentIds: [IDS.studentJordan] });
    note(`L2 lock -> ${code(r)}; resolve(unknown) after lock -> ${code(d)}; stage(empty) -> ${code(st0)}; stage([Jordan]) -> ${code(st)}`); assert.equal(code(st0), '422/VALIDATION'); assert.equal(code(st), '409/VISIT_DISASSOCIATED');
  });

  it(`L3 sequential: disassociation committed (200 returned) then lock, ${N2} rounds -> never 200`, async () => {
    const h: Record<string, number> = {};
    for (let i = 0; i < N2; i++) { const sid = await session(); const v = await visitNR(sid); const b = await batch(sid, [v]); const d = await disassociateApi(v); assert.equal(d.statusCode, 200, d.body); const r = await lock(b); h[code(r)] = (h[code(r)] ?? 0) + 1; }
    note(`L3 rounds=${N2} lock-after-disassociation histogram=${JSON.stringify(h)}`); assert.deepEqual(Object.keys(h), ['409/VISIT_DISASSOCIATED']);
  });

  async function race(label: string, n: number, locks: number) {
    const h: Record<string, number> = {}; let five = 0; const bad: string[] = []; let lockFirst = 0, refused = 0;
    for (let i = 0; i < n; i++) {
      const sid = await session(); const v = await visitNR(sid); const b = await batch(sid, [v]);
      const rs = await Promise.all([disassociateApi(v), ...Array.from({ length: locks }, () => lock(b))]);
      for (const r of rs) { h[code(r)] = (h[code(r)] ?? 0) + 1; if (r.statusCode >= 500) five++; }
      const dOk = rs[0].statusCode === 200; const lockOks = rs.slice(1).filter((r: any) => r.statusCode === 200).length;
      const st = await db.get(`SELECT state, version FROM batch WHERE id = ?`, [b]); const dis = await cnt(`SELECT COUNT(*) AS c FROM visit_disassociation WHERE visit_id = ?`, [v]);
      if (lockOks > 1) bad.push(`#${i} double lock`);
      if (lockOks === 1 && st.state !== 'locked') bad.push(`#${i} 200 but state ${st.state}`);
      if (lockOks === 0 && (st.state !== 'forming' || Number(st.version) !== 1)) bad.push(`#${i} refused but batch changed`);
      if (dOk !== (dis === 1)) bad.push(`#${i} disassociation row/response mismatch`);
      if (lockOks === 1 && dOk) lockFirst++; if (lockOks === 0) refused++;
      // after the race the disassociation is committed: any further lock attempt must be refused
      if (dOk) { const again = await post(`/v1/batches/${b}/lock`, RCC, { expectedVersion: Number(st.version), physicalOrderConfirmed: true }); if (again.statusCode === 200) bad.push(`#${i} post-commit lock 200`); h[`post:${code(again)}`] = (h[`post:${code(again)}`] ?? 0) + 1; }
    }
    note(`${label} rounds=${n} x${locks + 1} histogram=${JSON.stringify(h)} 5xx=${five} lockBeforeDisassociation(both 200)=${lockFirst} lockRefused=${refused} bad=${bad.length} ${bad.slice(0, 5).join(' | ')}`);
    assert.equal(five, 0); assert.deepEqual(bad, []);
  }
  it(`L4 race: resolve(unknown) vs lock x2`, () => race('L4 disassociate-vs-lock', N2, 1));
  it(`L5 race: resolve(unknown) vs two locks x3`, () => race('L5 disassociate-vs-2locks', N3, 2));

  it('M1 0018 re-run: applied 3x on the current schema (pg drivers), shape unchanged, XOR + one-commit index enforced', async () => {
    if (DRIVER === 'sqljs') {
      const t = await db.get(`SELECT sql FROM sqlite_master WHERE type='table' AND name='release_reservation'`); const idx = await db.get(`SELECT name FROM sqlite_master WHERE type='index' AND name='release_reservation_one_commit_per_visit_student'`);
      note(`M1 sqljs: 0018 is a pg migration (N/A); sqlite schema has XOR CHECK=${/release_reservation_exactly_one_party CHECK/.test(t.sql)} commit index=${Boolean(idx)}`); assert.ok(idx); assert.match(t.sql, /release_reservation_exactly_one_party CHECK/); return;
    }
    const sql = prepareSqlForPglite(M0018, { sourceLabel: '0018' }).sql;
    const shape = async () => JSON.stringify({ c: await db.all(`SELECT conname, convalidated FROM pg_constraint WHERE conrelid = 'release_reservation'::regclass AND conname = 'release_reservation_exactly_one_party'`), i: await db.all(`SELECT indexname, indexdef FROM pg_indexes WHERE tablename = 'release_reservation' AND indexname = 'release_reservation_one_commit_per_visit_student'`), n: await db.all(`SELECT column_name, is_nullable FROM information_schema.columns WHERE table_name = 'release_reservation' AND column_name IN ('delegation_id','guardian_user_id','visit_party_id') ORDER BY column_name`) });
    const s0 = await shape(); const errs: string[] = [];
    for (let i = 0; i < 3; i++) { try { await db.exec(sql); } catch (e) { errs.push((e as Error).message); } }
    const s1 = await shape(); note(`M1 3x apply errors=${JSON.stringify(errs)} shapeUnchanged=${s0 === s1} ${s1.slice(0, 220)}`); assert.deepEqual(errs, []); assert.equal(s0, s1);
    await enforce('M1');
  });

  it('M2 pre-0018 shaped table (rewound, throwaway DB) with a legacy delegation row: 0018 applied twice, then XOR + unique enforced, legacy row kept', async () => {
    if (DRIVER === 'sqljs') { note('M2 sqljs N/A (pg migration)'); return; }
    const del = await db.get(`SELECT id, tenant_id, school_id, student_id FROM delegation ORDER BY id LIMIT 1`); const ses = await db.get(`SELECT id FROM dismissal_session WHERE school_id = ? ORDER BY id LIMIT 1`, [del.school_id]);
    await db.run(`DELETE FROM release_reservation WHERE delegation_id IS NULL`);
    const legacy = randomUUID(); await db.run(`INSERT INTO release_reservation (id, tenant_id, school_id, session_id, delegation_id, student_id, authorization_revision, edge_epoch, idempotency_key, expires_at) VALUES (?, ?, ?, ?, ?, ?, 1, 1, ?, '2026-10-25T21:00:00Z')`, [legacy, del.tenant_id, del.school_id, ses.id, del.id, del.student_id, `p2091s-${randomUUID()}`]);
    await db.exec(`ALTER TABLE release_reservation DROP CONSTRAINT release_reservation_exactly_one_party; DROP INDEX release_reservation_one_commit_per_visit_student; ALTER TABLE release_reservation DROP COLUMN guardian_user_id; ALTER TABLE release_reservation DROP COLUMN visit_party_id; ALTER TABLE release_reservation ALTER COLUMN delegation_id SET NOT NULL;`);
    const n0 = await cnt(`SELECT COUNT(*) AS c FROM release_reservation`); const sql = prepareSqlForPglite(M0018, { sourceLabel: '0018' }).sql; const errs: string[] = [];
    for (let i = 0; i < 2; i++) { try { await db.exec(sql); } catch (e) { errs.push((e as Error).message); } }
    const c = await db.all(`SELECT conname, convalidated FROM pg_constraint WHERE conrelid = 'release_reservation'::regclass AND conname = 'release_reservation_exactly_one_party'`);
    const n1 = await cnt(`SELECT COUNT(*) AS c FROM release_reservation`); const keep = await cnt(`SELECT COUNT(*) AS c FROM release_reservation WHERE id = ? AND delegation_id = ? AND guardian_user_id IS NULL`, [legacy, del.id]);
    note(`M2 2x apply on rewound table errors=${JSON.stringify(errs)} constraint=${JSON.stringify(c)} rows ${n0}->${n1} legacyKept=${keep}`);
    assert.deepEqual(errs, []); assert.equal(c.length, 1); assert.equal(c[0].convalidated, true); assert.equal(n0, n1); assert.equal(keep, 1);
    await enforce('M2');
  });

  async function enforce(tag: string) {
    const del = await db.get(`SELECT id, tenant_id, school_id, student_id FROM delegation ORDER BY id LIMIT 1`); const ses = await db.get(`SELECT id FROM dismissal_session WHERE school_id = ? ORDER BY id LIMIT 1`, [del.school_id]);
    const g = await db.get(`SELECT guardian_user_id AS g FROM guardian_student_relationship WHERE student_id = ? LIMIT 1`, [del.student_id]);
    const ins = (delId: string | null, gId: string | null, commit: string | null, visit: string | null) => db.run(`INSERT INTO release_reservation (id, tenant_id, school_id, session_id, delegation_id, guardian_user_id, student_id, visit_id, authorization_revision, edge_epoch, idempotency_key, expires_at, release_commit_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, 1, ?, '2026-10-25T21:00:00Z', ?)`, [randomUUID(), del.tenant_id, del.school_id, ses.id, delId, gId, del.student_id, visit, `p2091s-${randomUUID()}`, commit]).then(() => 'ACCEPTED', (e: Error) => `REJECTED(${/exactly_one_party/.test(e.message) ? 'xor' : /one_commit|unique|duplicate/i.test(e.message) ? 'unique' : e.message.slice(0, 60)})`);
    const neither = await ins(null, null, null, null); const both = await ins(del.id, g?.g ?? null, null, null);
    const visit = randomUUID(); await db.run(`INSERT INTO vehicle_visit (id, tenant_id, school_id, session_id, lane_id, vehicle_id, family_id, state, version) VALUES (?, ?, ?, ?, 'lane-1', NULL, NULL, 'queued', 2)`, [visit, del.tenant_id, del.school_id, ses.id]); // fresh visit per check
    const c1 = visit ? await ins(del.id, null, randomUUID(), visit) : 'no-visit'; const c2 = visit ? await ins(del.id, null, randomUUID(), visit) : 'no-visit';
    note(`${tag} enforce: neither=${neither} both=${both} (guardian=${Boolean(g)}) firstCommit=${c1} secondCommitSameSessionStudentVisit=${c2}`);
    assert.match(neither, /REJECTED\(xor\)/); if (g) assert.match(both, /REJECTED\(xor\)/); if (visit) { assert.equal(c1, 'ACCEPTED'); assert.match(c2, /REJECTED\(unique\)/); }
  }
});
