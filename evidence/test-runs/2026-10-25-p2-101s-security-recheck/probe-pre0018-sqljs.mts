/** P2-088s item 6: pre-0018 sql.js file caveat. Step 1 (BASE=1): build a file with 8b69f24 code+schema+seed.
 * Step 2: open that file with the reviewed code and drive guardian + delegate reserve/commit. Synthetic only. */
import { randomUUID } from 'node:crypto';
const FILE = '/tmp/p2091s-work/pre0018.sqlite';
const W = '/workspace/rideguard-wt-security-p2101s';
if (process.env.BASE === '1') {
  const B = `/workspace/rideguard-wt-security-p2101s-base8b69f24/services/cloud-api`;
  const { openCloudDb } = await import(`${B}/src/db/client.ts`); const { seedSyntheticFixture } = await import(`${B}/src/db/seed.ts`);
  const db = await openCloudDb({ driver: 'sqljs', filePath: FILE, seed: seedSyntheticFixture, reset: true });
  const t = await db.get(`SELECT sql FROM sqlite_master WHERE name = 'release_reservation'`); console.log(`BASE schema has guardian_user_id=${/guardian_user_id/.test(t.sql)} delegation_id NOT NULL=${/delegation_id\s+\S+\s+NOT NULL/.test(t.sql)}`);
  await (db as any).persist?.(); await db.close(); console.log('BASE file written');
} else {
  const R = `${W}/services/cloud-api`;
  const { openCloudDb } = await import(`${R}/src/db/client.ts`); const { seedSyntheticFixture } = await import(`${R}/src/db/seed.ts`);
  const { IDS } = await import(`${R}/src/db/ids.ts`); const { buildApp } = await import(`${R}/src/app.ts`); const { authHeaders } = await import(`${R}/test/helpers/authHeaders.ts`);
  const db = await openCloudDb({ driver: 'sqljs', filePath: FILE, seed: seedSyntheticFixture });
  const t = await db.get(`SELECT sql FROM sqlite_master WHERE name = 'release_reservation'`);
  const idx = await db.all(`SELECT name FROM sqlite_master WHERE tbl_name = 'release_reservation' AND type = 'index'`);
  console.log(`NEW-CODE on pre-0018 file: guardian_user_id col=${/guardian_user_id/.test(t.sql)} XOR check=${/exactly_one_party/.test(t.sql)} indexes=${idx.map((i: any) => i.name)}`);
  const app = await buildApp(db); await app.ready();
  const inj = (url: string, a: string, body: unknown) => app.inject({ method: 'POST', url, headers: authHeaders(a, IDS.schoolOak, randomUUID()), payload: body as object });
  const S = randomUUID(); await db.run(`INSERT INTO dismissal_session (id, tenant_id, school_id, school_date, mode, policy_revision, status, version) VALUES (?, ?, ?, '2026-11-30', 'ENHANCED_SECURITY', 1, 'active', 1)`, [S, IDS.tenant, IDS.schoolOak]); const v = randomUUID(); const g = IDS.userOakGuardianAvery;
  await db.run(`INSERT INTO vehicle_visit (id, tenant_id, school_id, session_id, lane_id, vehicle_id, family_id, state, version) VALUES (?, ?, ?, ?, 'L1', NULL, NULL, 'queued', 1)`, [v, IDS.tenant, IDS.schoolOak, S]);
  const st = (await db.get(`SELECT student_id FROM guardian_student_relationship WHERE guardian_user_id = ? AND restriction_ref IS NULL LIMIT 1`, [g])).student_id;
  await db.run(`INSERT INTO visit_student (visit_id, student_id) VALUES (?, ?)`, [v, st]); await db.run(`INSERT INTO student_dismissal (id, tenant_id, school_id, session_id, student_id, visit_id, state, version) VALUES (?, ?, ?, ?, ?, ?, 'ready_for_pickup', 1)`, [randomUUID(), IDS.tenant, IDS.schoolOak, S, st, v]);
  const a = await inj(`/v1/visits/${v}/guardian-arrival`, IDS.userOakRcc, { studentId: st, guardianUserId: g }); console.log(`arrival -> ${a.statusCode} ${a.body.slice(0, 120)}`);
  const before = (await db.get(`SELECT COUNT(*) AS n FROM release_reservation`)).n;
  const r = await inj(`/v1/visits/${v}/students/${st}/reserve-release`, IDS.userOakRcc, { sessionId: S, authorizationRevision: 1, edgeEpoch: 1 });
  const after = (await db.get(`SELECT COUNT(*) AS n FROM release_reservation`)).n;
  console.log(`guardian reserve on pre-0018 file -> ${r.statusCode} ${r.body.slice(0, 160)} reservationsBefore=${before} after=${after}`);
  const raw = await db.run(`INSERT INTO release_reservation (id, tenant_id, school_id, session_id, delegation_id, student_id, visit_id, authorization_revision, edge_epoch, idempotency_key, expires_at) VALUES (?, ?, ?, ?, NULL, ?, ?, 0, 1, ?, '2099-01-01T00:00:00.000Z')`, [randomUUID(), IDS.tenant, IDS.schoolOak, S, st, v, randomUUID()]).then(() => 'INSERTED', (e: Error) => `REJECTED ${e.message.slice(0, 80)}`);
  console.log(`raw delegation_id NULL insert on pre-0018 file -> ${raw}`);
  const h = await inj(`/v1/dismissals/${randomUUID()}/handoff`, IDS.userOakRcc, { expectedVersion: 1, visitId: v }); console.log(`handoff (unknown dismissal, sanity) -> ${h.statusCode}`);
  console.log(`RESULT failClosed=${r.statusCode !== 200 && after === before}`);
  await app.close(); await db.close();
}
