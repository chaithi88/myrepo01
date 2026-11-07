/** P2-123a / Q5: explicit guardian acceptance before administrative approval. */
import { before, after, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import type { DbClient } from '../src/db/client.js';
import { buildApp } from '../src/app.js';
import { IDS } from '../src/db/ids.js';
import { authHeaders } from './helpers/authHeaders.js';
import { TEST_DRIVERS, openTestDb } from './helpers/testDrivers.js';

if (process.env.RG_TEST_TCP_PG === '1' && !TEST_DRIVERS.includes('pg')) throw Error('TCP pg required; no fallback');
for (const driver of TEST_DRIVERS) {
 describe(`P2-123a accepted-before-approve (${driver})`, { concurrency: 1 }, () => {
  let db: DbClient; let app: FastifyInstance;
  let afterGet: null | (() => Promise<void>) = null;
  before(async () => {
   db = await openTestDb(driver); assert.equal(db.driver, driver);
   const proxy = new Proxy(db, { get(target, prop, receiver) {
    if (prop === 'get') return async (sql: string, args?: unknown[]) => {
     const row = await target.get(sql, args as never);
     if (afterGet && /FROM guardian_invitation WHERE id = \?/.test(sql)) {
      const hook = afterGet; afterGet = null; await hook();
     }
     return row;
    };
    const value = Reflect.get(target, prop, receiver);
    return typeof value === 'function' ? value.bind(target) : value;
   }});
   app = await buildApp(proxy); await app.ready();
  });
  after(async () => { await app.close(); await db.close(); });
  const post = (url: string, actor: string, payload: object, key = randomUUID()) =>
   app.inject({ method: 'POST', url, headers: authHeaders(actor, IDS.schoolOak, key), payload });
  async function create(accepted = false) {
   const guardian = randomUUID();
   await db.run(`INSERT INTO app_user (id,display_name,email) VALUES (?,'P2-123a synthetic guardian',?)`, [guardian, `${guardian}@synthetic.invalid`]);
   await db.run(`INSERT INTO membership (id,tenant_id,school_id,user_id,roles_json,version) VALUES (?,?,?,?,?,1)`, [randomUUID(), IDS.tenant, IDS.schoolOak, guardian, JSON.stringify(['guardian'])]);
   const r = await post('/v1/invitations', IDS.userOakAdmin, {guardianUserId: guardian, studentId: IDS.studentAlice});
   assert.equal(r.statusCode, 201);
   const inv = {id: String(r.json().invitationId), guardian, token: String(r.json().acceptToken), version: 1};
   if (accepted) {
    const a = await post('/v1/invitations/accept', guardian, {token: inv.token});
    assert.equal(a.statusCode, 200, a.body); inv.version = 2;
   }
   return inv;
  }
  type Invite = Awaited<ReturnType<typeof create>>;
  const approve = (i: Invite, version = i.version, key = randomUUID()) => post(`/v1/invitations/${i.id}/approve`, IDS.userOakAdmin, {expectedVersion: version}, key);
  const deny = (i: Invite, key = randomUUID()) => post(`/v1/invitations/${i.id}/deny`, IDS.userOakAdmin, {expectedVersion: i.version}, key);
  async function number(sql: string, args: unknown[] = []) { return Number((await db.get<{c:number}>(sql, args as never))?.c); }
  const idem = (key: string) => number(`SELECT COUNT(*) AS c FROM idempotency_record WHERE key = ?`, [key]);
  const rels = (i: Invite) => number(`SELECT COUNT(*) AS c FROM guardian_student_relationship WHERE guardian_user_id = ?`, [i.guardian]);
  const row = (i: Invite) => db.get<{state:string;version:number;accepted_at:unknown}>(`SELECT state,version,accepted_at FROM guardian_invitation WHERE id = ?`, [i.id]);
  async function snapshot() {
   return JSON.stringify({invitations: await db.all(`SELECT * FROM guardian_invitation ORDER BY id`),
    relationships: await db.all(`SELECT * FROM guardian_student_relationship ORDER BY id`),
    audit: await db.all(`SELECT * FROM audit_event ORDER BY id`),
    outbox: await db.all(`SELECT * FROM outbox_event ORDER BY id`),
    idem: await db.all(`SELECT * FROM idempotency_record ORDER BY actor_id,route,target,key`)});
  }
  function refused(r: Awaited<ReturnType<typeof post>>, code: string) {
   assert.equal(r.statusCode, 409, r.body); assert.equal(r.json().code, code, r.body);
  }
  for (const state of ['proposed', 'pending_guardian_approval', 'pending_school_approval']) {
   it(`${state}: accepted_at null refuses before version conflict, with zero writes/idem`, async () => {
    const i = await create(); await db.run(`UPDATE guardian_invitation SET state = ? WHERE id = ?`, [state, i.id]);
    const before = await snapshot(), key = randomUUID();
    refused(await approve(i, 999, key), 'INVITATION_NOT_ACCEPTED');
    assert.equal(await snapshot(), before); assert.equal(await idem(key), 0);
   });
  }
  it('unaccepted refusal does not lazy-expire an unrelated invitation', async () => {
   const expired = await create(); await db.run(`UPDATE guardian_invitation SET expires_at = ? WHERE id = ?`, ['2000-01-01T00:00:00.000Z', expired.id]);
   const i = await create(), before = await snapshot(), key = randomUUID();
   refused(await approve(i, 1, key), 'INVITATION_NOT_ACCEPTED'); assert.equal(await snapshot(), before); assert.equal(await idem(key), 0);
  });
  it('NOT_OPEN and EXPIRED retain precedence over missing acceptance and version', async () => {
   for (const state of ['denied', 'revoked']) {
    const i = await create(); await db.run(`UPDATE guardian_invitation SET state = ? WHERE id = ?`, [state, i.id]);
    refused(await approve(i, 999), 'INVITATION_NOT_OPEN');
   }
   const i = await create(); await db.run(`UPDATE guardian_invitation SET expires_at = ? WHERE id = ?`, ['2000-01-01T00:00:00.000Z', i.id]);
   refused(await approve(i, 999), 'INVITATION_EXPIRED');
  });
  it('accepted guardian allows approve and same-key lost-ack replay; stale version still conflicts', async () => {
   const i = await create(true); refused(await approve(i, 1), 'VERSION_CONFLICT');
   const key = randomUUID(), r = await approve(i, 2, key); assert.equal(r.statusCode, 200, r.body);
   const replay = await approve(i, 2, key); assert.equal(replay.statusCode, 200, replay.body);
   assert.deepEqual(replay.json(), r.json()); assert.equal(await rels(i), 1); assert.equal(await idem(key), 1);
  });
  it('refused key remains reusable after real guardian acceptance with fresh version', async () => {
   const i = await create(), key = randomUUID(); refused(await approve(i, 1, key), 'INVITATION_NOT_ACCEPTED');
   assert.equal(await idem(key), 0);
   const a = await post('/v1/invitations/accept', i.guardian, {token:i.token}); assert.equal(a.statusCode, 200, a.body);
   const r = await approve(i, 2, key); assert.equal(r.statusCode, 200, r.body); assert.equal(await idem(key), 1); assert.equal(await rels(i), 1);
  });
  it('lost-acceptance CAS rolls back unrelated lazy expiry as well as relationship/idem', async () => {
   const i = await create(true), expired = await create();
   await db.run(`UPDATE guardian_invitation SET expires_at = ? WHERE id = ?`, ['2000-01-01T00:00:00.000Z', expired.id]);
   const key = randomUUID(); let afterExternalChange = '';
   afterGet = async () => { await db.run(`UPDATE guardian_invitation SET accepted_at = NULL WHERE id = ?`, [i.id]); afterExternalChange = await snapshot(); };
   refused(await approve(i, 2, key), 'INVITATION_NOT_ACCEPTED');
   assert.equal(await snapshot(), afterExternalChange); assert.equal(await idem(key), 0); assert.equal(await rels(i), 0);
  });
  it('deny does not require acceptance', async () => {
   const i = await create(); const r = await deny(i); assert.equal(r.statusCode, 200, r.body); assert.equal((await row(i))?.state, 'denied'); assert.equal(await rels(i), 0);
  });
  it('CAS rechecks accepted_at; loss classified before VERSION_CONFLICT and stores nothing', async () => {
   const i = await create(true), key = randomUUID();
   afterGet = () => db.run(`UPDATE guardian_invitation SET accepted_at = NULL WHERE id = ?`, [i.id]).then(() => {});
   refused(await approve(i, 2, key), 'INVITATION_NOT_ACCEPTED');
   assert.equal((await row(i))?.state, 'pending_school_approval'); assert.equal(Number((await row(i))?.version), 2);
   assert.equal(await rels(i), 0); assert.equal(await idem(key), 0);
  });
  for (const terminal of ['denied', 'revoked']) {
   it(`post-read concurrent ${terminal} wins: no orphan relationship or success idem`, async () => {
    const i = await create(true), key = randomUUID();
    afterGet = () => db.run(`UPDATE guardian_invitation SET state = ?,version = version + 1 WHERE id = ?`, [terminal, i.id]).then(() => {});
    refused(await approve(i, 2, key), 'INVITATION_NOT_OPEN');
    assert.equal((await row(i))?.state, terminal); assert.equal(await rels(i), 0); assert.equal(await idem(key), 0);
   });
  }
  it('real concurrent accepted approve/deny: one winner, relationship iff active', async () => {
   const rounds = driver === 'pg' ? 24 : 6;
   for (let n = 0; n < rounds; n++) {
    const i = await create(true), ak = randomUUID(), dk = randomUUID();
    const rs = await Promise.all([approve(i, 2, ak), deny(i, dk)]);
    assert.deepEqual(rs.map(r => r.statusCode).sort(), [200,409], rs.map(r => r.body).join('\n'));
    assert.equal(rs.find(r => r.statusCode === 409)?.json().code, 'INVITATION_NOT_OPEN');
    const state = (await row(i))!.state; assert.ok(['active','denied'].includes(state));
    assert.equal(await rels(i), state === 'active' ? 1 : 0); assert.equal(await idem(rs[0].statusCode === 409 ? ak : dk), 0);
   }
  });
  it('real concurrent unaccepted approve/deny: no relationship under any ordering', async () => {
   for (let n = 0; n < (driver === 'pg' ? 24 : 6); n++) {
    const i = await create(), key = randomUUID(); const [a,d] = await Promise.all([approve(i, 1, key), deny(i)]);
    assert.equal(d.statusCode, 200, d.body); assert.equal(a.statusCode, 409, a.body);
    assert.ok(['INVITATION_NOT_ACCEPTED','INVITATION_NOT_OPEN'].includes(a.json().code));
    assert.equal((await row(i))?.state, 'denied'); assert.equal(await rels(i), 0); assert.equal(await idem(key), 0);
   }
  });
  it('real pg revoke-state CAS versus approve preserves one terminal winner', async () => {
   // There is no invitation revoke HTTP route on this base. Model its existing terminal state via a conditional DB writer; do not invent an API.
   for (let n = 0; n < (driver === 'pg' ? 24 : 6); n++) {
    const i = await create(true), key = randomUUID();
    const [a,revoked] = await Promise.all([approve(i, 2, key), db.run(`UPDATE guardian_invitation SET state = 'revoked',version = version + 1 WHERE id = ? AND state IN ('proposed','pending_guardian_approval','pending_school_approval')`, [i.id])]);
    const state = (await row(i))!.state; assert.ok(['active','revoked'].includes(state));
    if (state === 'revoked') { refused(a, 'INVITATION_NOT_OPEN'); assert.equal(await idem(key), 0); assert.equal(revoked.changes, 1); }
    else { assert.equal(a.statusCode, 200, a.body); assert.equal(revoked.changes, 0); }
    assert.equal(await rels(i), state === 'active' ? 1 : 0);
   }
  });
 });
}
