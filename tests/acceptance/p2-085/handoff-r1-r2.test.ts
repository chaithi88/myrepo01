/**
 * TASK-P2-085 G-R1 / G-R2 (QA-owned oracle; Security P2-084s R-1, R-2 HIGH; fix pending Backend P2-086).
 * API: POST /v1/dismissals/{id}/handoff (authorizeHandoff; AuthorizeHandoffRequest {expectedVersion, visitId, verificationId?, delegationId?}).
 * Expectations from specs, not implementation:
 *  - 03:17 "A student handoff requires the student to be ready, associated with the active visit, ... Enhanced additionally
 *    requires valid driver verification and valid per-student authorization ... Standard ... still enforces ... association rules."
 *  - 05:17 "At handoff, revalidate the grant and student eligibility. Serialize authorization consumption through the protocol"
 *    (reserve-release -> commit-consumption).
 *  - Security R-1: Enhanced handoff must not succeed without committed consumption -> 403 AUTHORIZATION_INVALID
 *    (contract P2-086a, openapi authorizeHandoff; final tip 0b689d5) + no state change.
 *  - Security R-2: visit not carrying the student / other session / bound to other visit -> 409 NOT_ASSOCIATED
 *    (contract P2-086a) + no state change.
 * Driver: P2085_DRIVER=sqljs (default) | pglite | pg (tcp-pg-harness; throwaway only). Unknown -> throw. No fallback.
 */
import { describe, it, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { openCloudDb, type DbClient } from '../../../services/cloud-api/src/db/client.js';
import { seedSyntheticFixture, SEED_SCHOOL_DATE } from '../../../services/cloud-api/src/db/seed.js';
import { IDS } from '../../../services/cloud-api/src/db/ids.js';
import { buildApp } from '../../../services/cloud-api/src/app.js';
import { headers } from '../helpers.ts';

const DRIVER = (process.env.P2085_DRIVER ?? 'sqljs').toLowerCase();
if (!['sqljs', 'pglite', 'pg'].includes(DRIVER)) throw new Error(`P2085_DRIVER=${DRIVER} refused`);
const PICKUP = IDS.userOakExceptionCover; // pickup_staff only

type Ctx = { db: DbClient; app: FastifyInstance; dispose?: () => Promise<void> };
let ctx: Ctx | undefined;
async function open(): Promise<Ctx> {
  let db: DbClient; let dispose: (() => Promise<void>) | undefined;
  if (DRIVER === 'pg') {
    process.env.CLOUD_DB_DRIVER = 'pg';
    const { openTcpPgStore } = await import('../tcp-pg-harness.ts');
    const r = await openTcpPgStore(); db = r.db; dispose = r.info.dropDatabase;
  } else if (DRIVER === 'pglite') {
    db = await openCloudDb({ driver: 'pglite', pgliteMemory: true, seed: seedSyntheticFixture });
  } else {
    db = await openCloudDb({ driver: 'sqljs', filePath: null, seed: seedSyntheticFixture });
  }
  assert.equal(db.driver, DRIVER, 'no silent driver fallback');
  const app = await buildApp(db); await app.ready();
  return (ctx = { db, app, dispose });
}
afterEach(async () => { if (ctx) { await ctx.app.close(); await ctx.db.close(); await ctx.dispose?.(); ctx = undefined; } });

async function snapshot(db: DbClient, dismissalId: string) {
  const n = async (sql: string, p: unknown[] = []) => Number((await db.get<{ c: number }>(sql, p as never))?.c ?? 0);
  return JSON.stringify({
    dismissal: await db.get('SELECT state, visit_id, release_commit_id, version FROM student_dismissal WHERE id = ?', [dismissalId]),
    reservations: await n('SELECT COUNT(*) AS c FROM release_reservation'),
    delegations: await db.all('SELECT id, state, version, consumption_release_commit_id FROM delegation ORDER BY id'),
    outbox: await n('SELECT COUNT(*) AS c FROM outbox_event'),
    audit: await n('SELECT COUNT(*) AS c FROM audit_event'),
  });
}
async function newVisit(db: DbClient, session: string, carries: string | null) {
  const id = randomUUID();
  await db.run(`INSERT INTO vehicle_visit (id, tenant_id, school_id, session_id, lane_id, vehicle_id, family_id, state, version)
    VALUES (?, ?, ?, ?, 'L1', NULL, NULL, 'queued', 1)`, [id, IDS.tenant, IDS.schoolOak, session]);
  if (carries) await db.run('INSERT INTO visit_student (visit_id, student_id) VALUES (?, ?)', [id, carries]);
  return id;
}
async function verification(db: DbClient, visit: string) {
  const id = randomUUID();
  await db.run(`INSERT INTO driver_verification (id, visit_id, verifier_user_id, method, person_ref, authorization_revision)
    VALUES (?, ?, ?, 'staff_visual_id_check', 'p2085-synthetic-person', 1)`, [id, visit, IDS.userOakVerifier]);
  return id;
}
async function verifiedSeedDelegate(c:Ctx) {
 const qr=await c.app.inject({method:'POST',url:'/v1/qr-presentations/validate',headers:headers(IDS.userOakVerifier,IDS.schoolOak,randomUUID()),payload:{opaqueToken:IDS.qrOpaqueTokenJordan,visitId:IDS.visitOakEnhanced}});
 assert.equal(qr.statusCode,200,qr.body);assert.equal(qr.json().valid,true,qr.body);
 const v=await c.app.inject({method:'POST',url:`/v1/visits/${IDS.visitOakEnhanced}/driver-verifications`,headers:headers(IDS.userOakVerifier,IDS.schoolOak,randomUUID()),payload:{expectedVersion:1,driverPersonId:IDS.delegationJordanActive,approvedMethod:'staff_visual_id_check',authorizationRevision:1}});
 assert.equal(v.statusCode,201,v.body);
 assert.equal(Number((await c.db.get<{n:number}>('SELECT count(*) AS n FROM release_reservation'))?.n),0,'R1 setup must not reserve/commit');
 assert.equal((await c.db.get<{person_ref:string}>('SELECT person_ref FROM driver_verification WHERE id=?',[v.json().verificationId]))?.person_ref,IDS.delegationJordanActive);
 return v.json().verificationId as string;
}
async function standardSession(db: DbClient) {
  const id = randomUUID();
  await db.run(`INSERT INTO dismissal_session (id, tenant_id, school_id, school_date, mode, policy_revision, status, version)
    VALUES (?, ?, ?, ?, 'STANDARD', 1, 'active', 1)`, [id, IDS.tenant, IDS.schoolOak, new Date(Date.parse(SEED_SCHOOL_DATE+'T12:00:00Z')+86400000).toISOString().slice(0,10)]);
  return id;
}
async function dismissal(db: DbClient, session: string, visit: string | null) {
  const id = randomUUID();
  await db.run(`INSERT INTO student_dismissal (id, tenant_id, school_id, session_id, student_id, visit_id, state, release_commit_id, version)
    VALUES (?, ?, ?, ?, ?, ?, 'ready_for_pickup', NULL, 1)`, [id, IDS.tenant, IDS.schoolOak, session, IDS.studentJordan, visit]);
  return id;
}
async function handoff(c: Ctx, dismissalId: string, body: Record<string, unknown>) {
  const v = await c.db.get<{ version: number }>('SELECT version FROM student_dismissal WHERE id = ?', [dismissalId]);
  const res = await c.app.inject({ method: 'POST', url: `/v1/dismissals/${dismissalId}/handoff`,
    headers: headers(PICKUP, IDS.schoolOak, randomUUID()), payload: { expectedVersion: Number(v!.version), ...body } });
  console.log(`[${DRIVER}] handoff -> ${res.statusCode} ${res.body.slice(0, 200)}`);
  return res;
}
function refused(res: { statusCode: number }, what: string) {
  assert.ok(res.statusCode >= 400 && res.statusCode < 500, `${what}: expected 4xx refusal, got ${res.statusCode}`);
}

describe(`P2-085 G-R1 Enhanced handoff requires committed consumption (${DRIVER})`, { concurrency: 1 }, () => {
  it('R1-a seeded Enhanced dismissal + valid verification, NO reserve/commit -> 4xx, nothing changes (code TBD)', async () => {
    const c = await open();
    const verificationId=await verifiedSeedDelegate(c);
    const before = await snapshot(c.db, IDS.dismissalJordanEnhanced);
    const res = await handoff(c, IDS.dismissalJordanEnhanced, { visitId: IDS.visitOakEnhanced, verificationId });
    assert.equal(res.statusCode, 403, res.body); assert.equal(res.json().code, 'AUTHORIZATION_INVALID');
    assert.equal(await snapshot(c.db, IDS.dismissalJordanEnhanced), before, 'R-1: no state change');
  });
  it('R1-b same, naming the active (unconsumed) delegation without reserve/commit -> 4xx, delegation not consumed', async () => {
    const c = await open();
    const verificationId=await verifiedSeedDelegate(c);
    const before = await snapshot(c.db, IDS.dismissalJordanEnhanced);
    const res = await handoff(c, IDS.dismissalJordanEnhanced, { visitId: IDS.visitOakEnhanced, verificationId, delegationId: IDS.delegationJordanActive });
    assert.equal(res.statusCode, 403, res.body); assert.equal(res.json().code, 'AUTHORIZATION_INVALID');
    assert.equal(await snapshot(c.db, IDS.dismissalJordanEnhanced), before, 'R-1: no state change');
  });
});

describe(`P2-085 G-R2 handoff on a visit not associated with the dismissal -> NOT_ASSOCIATED (${DRIVER})`, { concurrency: 1 }, () => {
  const expectNotAssociated = async (c: Ctx, d: string, body: Record<string, unknown>, label: string) => {
    const before = await snapshot(c.db, d);
    const res = await handoff(c, d, body);
    assert.equal(res.statusCode, 409, `${label}: ${res.body}`);
    assert.equal(res.json().code, 'NOT_ASSOCIATED', `${label}: code`);
    assert.equal(await snapshot(c.db, d), before, `${label}: no state change`);
  };
  it('R2-a Enhanced: dismissal bound to visit A, handoff under visit B (same session, verified, not carrying student)', async () => {
    const c = await open();
    const b = await newVisit(c.db, IDS.sessionOakEnhanced, null);
    await expectNotAssociated(c, IDS.dismissalJordanEnhanced, { visitId: b, verificationId: await verification(c.db, b) }, 'R2-a');
  });
  it('R2-b Enhanced: dismissal with no visit yet, handoff under visit B not carrying student (Security E5)', async () => {
    const c = await open();
    await c.db.run('UPDATE student_dismissal SET visit_id = NULL WHERE id = ?', [IDS.dismissalJordanEnhanced]);
    const b = await newVisit(c.db, IDS.sessionOakEnhanced, null);
    await expectNotAssociated(c, IDS.dismissalJordanEnhanced, { visitId: b, verificationId: await verification(c.db, b) }, 'R2-b');
  });
  it('R2-c Standard: dismissal bound to visit A, handoff under visit B', async () => {
    const c = await open();
    const s = await standardSession(c.db);
    const a = await newVisit(c.db, s, IDS.studentJordan);
    const b = await newVisit(c.db, s, null);
    await expectNotAssociated(c, await dismissal(c.db, s, a), { visitId: b }, 'R2-c');
  });
  it('R2-d Standard: dismissal with no visit, handoff under visit B not carrying student (Security S3)', async () => {
    const c = await open();
    const s = await standardSession(c.db);
    const b = await newVisit(c.db, s, null);
    await expectNotAssociated(c, await dismissal(c.db, s, null), { visitId: b }, 'R2-d');
  });
  it('R2-e Standard: dismissal with no visit, handoff under a visit from ANOTHER session (Security S4)', async () => {
    const c = await open();
    const s = await standardSession(c.db);
    const other = await newVisit(c.db, IDS.sessionOakEnhanced, IDS.studentJordan);
    await expectNotAssociated(c, await dismissal(c.db, s, null), { visitId: other }, 'R2-e');
  });
});
