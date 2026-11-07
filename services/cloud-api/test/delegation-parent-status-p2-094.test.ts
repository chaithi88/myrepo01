import {pickupPersonFixture} from './helpers/pickupPersonFixture.js';
/**
 * TASK-P2-094 (item from Parent P2-095 @ 8839dac, guardian-pickup-live.json) — Delegation.parentStatus
 * after a guardian Enhanced pickup that used no delegation.
 * Finding: parentStatus is derived only from the grant's own `state` (delegationService.toDto →
 * mapParentDelegationStatus(state)); no dismissal/visit/release input. The contract
 * (openapi.yaml Delegation.parentStatus, P2-020a) maps `active / consumed → completed` and its enum has
 * no `active` value, so an active grant reads state 'active' + parentStatus 'completed' BY CONTRACT,
 * before and after the guardian pickup. No code change (Architect question raised in the handoff).
 * These tests pin: grant-state derivation, contract mapping, consumed → completed, and D9 (no
 * auto-void: the grant row is byte-identical after the guardian pickup).
 * Drivers: RG_P2094_DRIVERS (default sqljs,pglite; 'pg' via the QA TCP harness). Synthetic only.
 */
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID, createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import type { FastifyInstance } from 'fastify';
import type { DbClient } from '../src/db/client.js';
import { SEED_SCHOOL_DATE } from '../src/db/seed.js';
import { IDS } from '../src/db/ids.js';
import { buildApp } from '../src/app.js';
import { mapParentDelegationStatus } from '../src/services/delegationService.js';
import { authHeaders } from './helpers/authHeaders.js';
import { openTestDb, type TestDriver } from './helpers/testDrivers.js';

const drivers: TestDriver[] = (process.env.RG_P2094_DRIVERS ?? 'sqljs,pglite')
  .split(',').map((d) => d.trim()).filter((d): d is TestDriver => d === 'sqljs' || d === 'pglite' || d === 'pg');
const hash = (t: string) => createHash('sha256').update(t).digest('hex');
const GUARDIAN = IDS.userOakGuardianAvery;

for (const driver of drivers) {
  describe(`P2-094 delegation parentStatus vs guardian pickup (${driver})`, { concurrency: 1 }, () => {
    let db: DbClient;
    let app: FastifyInstance;
    const post = (url: string, actor: string, body: unknown, idem = randomUUID()) =>
      app.inject({ method: 'POST', url, headers: authHeaders(actor, IDS.schoolOak, idem), payload: body as object });
    const grantRow = async (id: string) => JSON.stringify(await db.get(`SELECT * FROM delegation WHERE id = ?`, [id]));
    async function newVisit() {
      const id = randomUUID();
      await db.run(`INSERT INTO vehicle_visit (id, tenant_id, school_id, session_id, lane_id, vehicle_id, family_id, state, version) VALUES (?, ?, ?, ?, 'L1', NULL, NULL, 'queued', 1)`, [id, IDS.tenant, IDS.schoolOak, IDS.sessionOakEnhanced]);
      await db.run(`INSERT INTO visit_student (visit_id, student_id) VALUES (?, ?)`, [id, IDS.studentJordan]);
      return id;
    }
    async function newDismissal(visitId: string) {
      await db.run(`DELETE FROM student_dismissal WHERE session_id = ? AND student_id = ?`, [IDS.sessionOakEnhanced, IDS.studentJordan]);
      const id = randomUUID();
      await db.run(`INSERT INTO student_dismissal (id, tenant_id, school_id, session_id, student_id, visit_id, state, version) VALUES (?, ?, ?, ?, ?, ?, 'ready_for_pickup', 1)`, [id, IDS.tenant, IDS.schoolOak, IDS.sessionOakEnhanced, IDS.studentJordan, visitId]);
      return id;
    }
    const verify = async (visitId: string) =>
      db.run(`INSERT INTO driver_verification (id, visit_id, verifier_user_id, method, person_ref, authorization_revision) VALUES (?, ?, ?, 'staff_visual_id', ?, 1)`, [randomUUID(), visitId, IDS.userOakVerifier, await pickupPersonFixture(db,visitId)]);
    async function newGrant() {
      const id = randomUUID();
      const now = Date.now();
      await db.run(
        `INSERT INTO delegation (id, tenant_id, school_id, student_id, delegate_name, delegate_contact, school_date, window_start, window_end, creator_user_id, authorization_revision, state, version)
         VALUES (?, ?, ?, ?, 'P2094 Delegate', '+15555550943', ?, ?, ?, ?, 1, 'active', 1)`,
        [id, IDS.tenant, IDS.schoolOak, IDS.studentJordan, SEED_SCHOOL_DATE, new Date(now - 3600_000).toISOString(), new Date(now + 86400_000).toISOString(), GUARDIAN],
      );
      return id;
    }
    async function read(id: string) {
      const list = await app.inject({ method: 'GET', url: `/v1/delegations?schoolDate=${SEED_SCHOOL_DATE}`, headers: authHeaders(GUARDIAN, IDS.schoolOak) });
      assert.equal(list.statusCode, 200, list.body);
      const listed = (list.json().delegations as Array<Record<string, unknown>>).find((d) => d.delegationId === id);
      assert.ok(listed, 'grant listed');
      const byId = await app.inject({ method: 'GET', url: `/v1/delegations/${id}`, headers: authHeaders(GUARDIAN, IDS.schoolOak) });
      assert.equal(byId.statusCode, 200, byId.body);
      return { listed: listed!, byId: byId.json() as Record<string, unknown> };
    }
    /** Guardian Enhanced pickup of Jordan with no delegation: arrival → reserve → commit → handoff → confirm. */
    async function guardianPickup() {
      const visit = await newVisit();
      const dis = await newDismissal(visit);
      const a = await post(`/v1/visits/${visit}/guardian-arrival`, IDS.userOakRcc, { studentId: IDS.studentJordan, guardianUserId: GUARDIAN });
      assert.ok(a.statusCode === 200 || a.statusCode === 201, a.body);
      await verify(visit);
      const r = await post(`/v1/visits/${visit}/students/${IDS.studentJordan}/reserve-release`, IDS.userOakRcc, { sessionId: IDS.sessionOakEnhanced, edgeEpoch: 1 });
      assert.equal(r.statusCode, 200, r.body);
      assert.equal(r.json().partyType, 'guardian');
      const c = await post(`/v1/release-reservations/${String(r.json().reservationId)}/commit-consumption`, IDS.userOakRcc, {});
      assert.equal(c.statusCode, 200, c.body);
      assert.equal(c.json().delegationId, null);
      const h = await post(`/v1/dismissals/${dis}/handoff`, IDS.userOakRcc, { expectedVersion: 1, visitId: visit });
      assert.equal(h.statusCode, 200, h.body);
      const p = await post(`/v1/dismissals/${dis}/confirm-physical-handoff`, IDS.userOakRcc, { expectedVersion: 2, releaseCommitId: c.json().releaseCommitId });
      assert.equal(p.statusCode, 200, p.body);
      const d = await db.get<{ state: string }>(`SELECT state FROM student_dismissal WHERE id = ?`, [dis]);
      assert.equal(d?.state, 'handed_over');
    }

    before(async () => {
      db = await openTestDb(driver);
      app = await buildApp(db);
      await app.ready();
    });
    after(async () => {
      await app.close();
      await db.close();
    });

    it('contract text: Delegation.parentStatus enum has no "active" and maps "active / consumed → completed" (P2-020a)', () => {
      const yaml = readFileSync(new URL('../../../packages/contracts/openapi/openapi.yaml', import.meta.url), 'utf8');
      const block = yaml.slice(yaml.indexOf('        parentStatus:\n          type: string\n          description: |\n            Parent-facing chip mapping (P2-020a)'));
      assert.ok(block.length > 0, 'Delegation.parentStatus block found');
      const head = block.slice(0, 600);
      assert.match(head, /active \/ consumed → completed;/);
      assert.match(head, /Domain `state` remains authoritative for protocol\./);
      assert.match(head, /enum: \[pending, failed, expired, revoked, completed\]/);
      for (const s of ['proposed', 'pending_guardian_approval', 'pending_school_approval']) assert.equal(mapParentDelegationStatus(s), 'pending');
      assert.equal(mapParentDelegationStatus('active'), 'completed');
      assert.equal(mapParentDelegationStatus('consumed'), 'completed');
      assert.equal(mapParentDelegationStatus('revoked'), 'revoked');
      assert.equal(mapParentDelegationStatus('expired'), 'expired');
    });

    it('guardian Enhanced pickup with no delegation: active grant still reads state active (parentStatus unchanged = contract value for active); grant row unchanged (D9)', async () => {
      const id = await newGrant();
      const rowBefore = await grantRow(id);
      const before = await read(id);
      for (const v of [before.listed, before.byId]) {
        assert.equal(v.state, 'active');
        assert.equal(v.parentStatus, mapParentDelegationStatus('active'));
      }
      await guardianPickup();
      const afterRead = await read(id);
      for (const [what, v] of [['list', afterRead.listed], ['by-id', afterRead.byId]] as const) {
        assert.equal(v.state, 'active', `${what}.state`);
        assert.equal(v.parentStatus, before.listed.parentStatus, `${what}.parentStatus changed after the guardian pickup`);
        assert.equal(v.consumptionReleaseCommitId, null, `${what}.consumptionReleaseCommitId`);
        assert.equal(v.version, before.listed.version, `${what}.version`);
      }
      assert.equal(await grantRow(id), rowBefore, 'grant row changed (no auto-void, D9)');
    });

    it("the delegate's own consumed grant reads state consumed, parentStatus completed, with its release commit id", async () => {
      const id = await newGrant();
      const visit = await newVisit();
      await newDismissal(visit);
      const token = `tok-${randomUUID()}`;
      await db.run(`INSERT INTO qr_presentation (id, delegation_id, nonce_hash, expires_at, key_version) VALUES (?, ?, ?, '2099-01-01T00:00:00.000Z', 1)`, [randomUUID(), id, hash(token)]);
      const v = await post('/v1/qr-presentations/validate', IDS.userOakVerifier, { opaqueToken: token, visitId: visit });
      assert.equal(v.statusCode, 200, v.body);
      const r = await post(`/v1/delegations/${id}/reserve-release`, IDS.userOakRcc, { studentId: IDS.studentJordan, sessionId: IDS.sessionOakEnhanced, visitId: visit, authorizationRevision: 1, edgeEpoch: 1 });
      assert.equal(r.statusCode, 200, r.body);
      const c = await post(`/v1/delegations/${id}/commit-consumption`, IDS.userOakRcc, { reservationId: String(r.json().reservationId) });
      assert.equal(c.statusCode, 200, c.body);
      const got = await read(id);
      for (const [what, d] of [['list', got.listed], ['by-id', got.byId]] as const) {
        assert.equal(d.state, 'consumed', `${what}.state`);
        assert.equal(d.parentStatus, 'completed', `${what}.parentStatus`);
        assert.equal(d.consumptionReleaseCommitId, c.json().releaseCommitId, `${what}.consumptionReleaseCommitId`);
      }
    });

    it('every listed grant: parentStatus is a function of its own state only', async () => {
      const list = await app.inject({ method: 'GET', url: '/v1/delegations', headers: authHeaders(GUARDIAN, IDS.schoolOak) });
      assert.equal(list.statusCode, 200, list.body);
      const rows = list.json().delegations as Array<Record<string, unknown>>;
      assert.ok(rows.length >= 2);
      for (const d of rows) assert.equal(d.parentStatus, mapParentDelegationStatus(String(d.state)), `grant ${String(d.delegationId)}`);
    });
  });
}
