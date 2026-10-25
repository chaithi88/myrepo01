/**
 * TASK-P2-014 / SEC-012 + SEC-013 — Relationship isolation + invitation hardening.
 * Synthetic only. Negative API coverage. No G1 claim. Does not mark findings closed.
 */
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { openCloudDb, type DbClient } from '../src/db/client.js';
import { seedSyntheticFixture, SEED_SCHOOL_DATE } from '../src/db/seed.js';
import { IDS } from '../src/db/ids.js';
import { buildApp } from '../src/app.js';
import { sha256 } from '../src/util/hash.js';
import type { FastifyInstance } from 'fastify';
import { authHeaders } from './helpers/authHeaders.js';

let db: DbClient;
let app: FastifyInstance;

function headers(actorId: string, schoolId: string, idem?: string) {
  return authHeaders(actorId, schoolId, idem);
}

async function inject(
  method: string,
  url: string,
  opts: { actorId: string; schoolId: string; idem?: string; body?: unknown },
) {
  return app.inject({
    method,
    url,
    headers: headers(opts.actorId, opts.schoolId, opts.idem),
    payload: opts.body as object | undefined,
  });
}

before(async () => {
  db = await openCloudDb({
    filePath: null,
    seed: seedSyntheticFixture,
  });
  app = await buildApp(db);
  await app.ready();
});

after(async () => {
  await app.close();
  await db.close();
});

describe('SEC-012 relationship isolation', () => {
  it('cross-family: Avery relationships exclude Alice/Bob/Carol', async () => {
    const res = await inject('GET', '/v1/relationships', {
      actorId: IDS.userOakGuardianAvery,
      schoolId: IDS.schoolOak,
    });
    assert.equal(res.statusCode, 200, res.body);
    const ids = (res.json().relationships as Array<{ studentId: string }>).map((r) => r.studentId);
    assert.ok(ids.includes(IDS.studentJordan));
    assert.ok(ids.includes(IDS.studentRiley));
    assert.ok(!ids.includes(IDS.studentAlice));
    assert.ok(!ids.includes(IDS.studentBob));
    assert.ok(!ids.includes(IDS.studentCarol));
  });

  it('sibling over-scope: Casey linked to Jordan only — not Riley until approved', async () => {
    const rels = await inject('GET', '/v1/relationships', {
      actorId: IDS.userOakGuardianCasey,
      schoolId: IDS.schoolOak,
    });
    assert.equal(rels.statusCode, 200, rels.body);
    const ids = (rels.json().relationships as Array<{ studentId: string }>).map((r) => r.studentId);
    // P2-083 (RF-1): Casey's only active link (Jordan) is restricted → not listed.
    assert.deepEqual(ids, []);
    assert.ok(!ids.includes(IDS.studentRiley));

    const today = await inject('GET', `/v1/parent/today?schoolDate=${SEED_SCHOOL_DATE}`, {
      actorId: IDS.userOakGuardianCasey,
      schoolId: IDS.schoolOak,
    });
    assert.equal(today.statusCode, 200, today.body);
    const children = today.json().children as Array<{
      studentId: string;
      relationshipStatus: string;
      accessGranted: boolean;
      pickupMethod: string | null;
      broadStatus: string | null;
      permissions: string[];
    }>;
    // P2-083 (RF-1): restricted Jordan link is not presented on Today.
    assert.equal(children.find((c) => c.studentId === IDS.studentJordan), undefined);

    const riley = children.find((c) => c.studentId === IDS.studentRiley)!;
    assert.equal(riley.relationshipStatus, 'pending-school-approval');
    assert.equal(riley.accessGranted, false);
    assert.equal(riley.pickupMethod, null);
    assert.equal(riley.broadStatus, null);
    assert.deepEqual(riley.permissions, []);
  });

  it('wrong guardian: Avery cannot list Casey invitations', async () => {
    const res = await inject('GET', '/v1/invitations', {
      actorId: IDS.userOakGuardianAvery,
      schoolId: IDS.schoolOak,
    });
    assert.equal(res.statusCode, 200, res.body);
    const mine = res.json().invitations as Array<{ invitationId: string }>;
    assert.ok(!mine.some((i) => i.invitationId === IDS.inviteCaseyRileyPending));
  });

  it('cross-school: Pine guardian denied on Oak relationships/Today', async () => {
    const rels = await inject('GET', '/v1/relationships', {
      actorId: IDS.userPineGuardian,
      schoolId: IDS.schoolOak,
    });
    assert.equal(rels.statusCode, 403);
    assert.equal(rels.json().code, 'CROSS_SCHOOL_DENIED');

    const today = await inject('GET', `/v1/parent/today?schoolDate=${SEED_SCHOOL_DATE}`, {
      actorId: IDS.userPineGuardian,
      schoolId: IDS.schoolOak,
    });
    assert.equal(today.statusCode, 403);
    assert.equal(today.json().code, 'CROSS_SCHOOL_DENIED');
  });

  it('cross-family mutation: Avery cannot create delegation for unlinked Alice', async () => {
    const res = await inject('POST', '/v1/delegations', {
      actorId: IDS.userOakGuardianAvery,
      schoolId: IDS.schoolOak,
      idem: 'p2-014-avery-alice-delegation',
      body: {
        studentId: IDS.studentAlice,
        schoolDate: SEED_SCHOOL_DATE,
        windowStart: new Date(Date.now() - 3600_000).toISOString(),
        windowEnd: new Date(Date.now() + 3600_000).toISOString(),
        delegateName: 'Unauthorized Pat',
        delegateContact: '+15555550100',
        consentAcknowledged: true,
      },
    });
    assert.equal(res.statusCode, 403, res.body);
    assert.equal(res.json().code, 'RELATIONSHIP_REQUIRED');
  });

  it('sibling over-scope mutation: Casey cannot create delegation for pending Riley', async () => {
    const res = await inject('POST', '/v1/delegations', {
      actorId: IDS.userOakGuardianCasey,
      schoolId: IDS.schoolOak,
      idem: 'p2-014-casey-riley-delegation',
      body: {
        studentId: IDS.studentRiley,
        schoolDate: SEED_SCHOOL_DATE,
        windowStart: new Date(Date.now() - 3600_000).toISOString(),
        windowEnd: new Date(Date.now() + 3600_000).toISOString(),
        delegateName: 'Over-scope Pat',
        delegateContact: '+15555550101',
        consentAcknowledged: true,
      },
    });
    assert.equal(res.statusCode, 403, res.body);
    assert.equal(res.json().code, 'RELATIONSHIP_REQUIRED');
  });
});

describe('SEC-013 invitation / linking abuse', () => {
  it('self-link without school review → LINK_REVIEW_REQUIRED', async () => {
    const res = await inject('POST', '/v1/relationships/self-link', {
      actorId: IDS.userOakGuardianAvery,
      schoolId: IDS.schoolOak,
      body: {
        studentId: IDS.studentAlice,
        verifiedPhone: '+15555559999',
        verifiedEmail: 'attacker@synthetic.invalid',
      },
    });
    assert.equal(res.statusCode, 403, res.body);
    assert.equal(res.json().code, 'LINK_REVIEW_REQUIRED');

    const rels = await inject('GET', '/v1/relationships', {
      actorId: IDS.userOakGuardianAvery,
      schoolId: IDS.schoolOak,
    });
    const ids = (rels.json().relationships as Array<{ studentId: string }>).map((r) => r.studentId);
    assert.ok(!ids.includes(IDS.studentAlice));
  });

  it('guardian cannot create/approve invitations (no self-approve via role)', async () => {
    const create = await inject('POST', '/v1/invitations', {
      actorId: IDS.userOakGuardianCasey,
      schoolId: IDS.schoolOak,
      idem: 'p2-014-casey-create',
      body: {
        guardianUserId: IDS.userOakGuardianCasey,
        studentId: IDS.studentAlice,
      },
    });
    assert.equal(create.statusCode, 403);
    assert.equal(create.json().code, 'ROLE_DENIED');

    const approve = await inject('POST', `/v1/invitations/${IDS.inviteCaseyRileyPending}/approve`, {
      actorId: IDS.userOakGuardianCasey,
      schoolId: IDS.schoolOak,
      idem: 'p2-014-casey-approve-role',
      body: { expectedVersion: 1 },
    });
    assert.equal(approve.statusCode, 403);
    assert.equal(approve.json().code, 'ROLE_DENIED');
  });

  it('dual-role self-approve forbidden at service gate', async () => {
    // Temporarily grant Casey school_admin so requireRole passes; service must still deny.
    const rolesCol = db.driver === 'sqljs' ? 'roles_json' : 'roles';
    const roleVal =
      db.driver === 'sqljs'
        ? JSON.stringify(['guardian', 'school_admin'])
        : ['guardian', 'school_admin'];
    await db.run(`UPDATE membership SET ${rolesCol} = ? WHERE user_id = ? AND school_id = ?`, [
      roleVal,
      IDS.userOakGuardianCasey,
      IDS.schoolOak,
    ]);

    try {
      const invite = await db.get<{ version: number }>(
        `SELECT version FROM guardian_invitation WHERE id = ?`,
        [IDS.inviteCaseyRileyPending],
      );
      assert.ok(invite);
      const approve = await inject('POST', `/v1/invitations/${IDS.inviteCaseyRileyPending}/approve`, {
        actorId: IDS.userOakGuardianCasey,
        schoolId: IDS.schoolOak,
        idem: 'p2-014-casey-self-approve',
        body: { expectedVersion: Number(invite!.version) },
      });
      assert.equal(approve.statusCode, 403, approve.body);
      assert.equal(approve.json().code, 'SELF_APPROVE_FORBIDDEN');
    } finally {
      const restore =
        db.driver === 'sqljs' ? JSON.stringify(['guardian']) : ['guardian'];
      await db.run(`UPDATE membership SET ${rolesCol} = ? WHERE user_id = ? AND school_id = ?`, [
        restore,
        IDS.userOakGuardianCasey,
        IDS.schoolOak,
      ]);
    }
  });

  it('accept invite does not grant guardianship until school approve', async () => {
    const accept = await inject('POST', '/v1/invitations/accept', {
      actorId: IDS.userOakGuardianCasey,
      schoolId: IDS.schoolOak,
      idem: 'p2-014-casey-accept',
      body: { token: IDS.inviteAcceptTokenCaseyRiley },
    });
    assert.equal(accept.statusCode, 200, accept.body);
    assert.equal(accept.json().state, 'pending_school_approval');
    assert.ok(accept.json().acceptedAt);

    const rels = await inject('GET', '/v1/relationships', {
      actorId: IDS.userOakGuardianCasey,
      schoolId: IDS.schoolOak,
    });
    const ids = (rels.json().relationships as Array<{ studentId: string }>).map((r) => r.studentId);
    assert.ok(!ids.includes(IDS.studentRiley), 'accept alone must not create relationship');

    const today = await inject('GET', `/v1/parent/today?schoolDate=${SEED_SCHOOL_DATE}`, {
      actorId: IDS.userOakGuardianCasey,
      schoolId: IDS.schoolOak,
    });
    const riley = (today.json().children as Array<{ studentId: string; accessGranted: boolean }>).find(
      (c) => c.studentId === IDS.studentRiley,
    )!;
    assert.equal(riley.accessGranted, false);

    const del = await inject('POST', '/v1/delegations', {
      actorId: IDS.userOakGuardianCasey,
      schoolId: IDS.schoolOak,
      idem: 'p2-014-casey-riley-after-accept',
      body: {
        studentId: IDS.studentRiley,
        schoolDate: SEED_SCHOOL_DATE,
        windowStart: new Date(Date.now() - 3600_000).toISOString(),
        windowEnd: new Date(Date.now() + 3600_000).toISOString(),
        delegateName: 'Still Denied',
        delegateContact: '+15555550102',
        consentAcknowledged: true,
      },
    });
    assert.equal(del.statusCode, 403);
    assert.equal(del.json().code, 'RELATIONSHIP_REQUIRED');
  });

  it('reuse accept token → INVITATION_TOKEN_CONSUMED', async () => {
    const reuse = await inject('POST', '/v1/invitations/accept', {
      actorId: IDS.userOakGuardianCasey,
      schoolId: IDS.schoolOak,
      idem: 'p2-014-casey-accept-reuse',
      body: { token: IDS.inviteAcceptTokenCaseyRiley },
    });
    assert.equal(reuse.statusCode, 409, reuse.body);
    assert.equal(reuse.json().code, 'INVITATION_TOKEN_CONSUMED');
  });

  it('school_admin create returns opaque acceptToken; raw hash only in DB', async () => {
    const create = await inject('POST', '/v1/invitations', {
      actorId: IDS.userOakAdmin,
      schoolId: IDS.schoolOak,
      idem: 'p2-014-admin-create-bob',
      body: {
        guardianUserId: IDS.userOakGuardianAvery,
        studentId: IDS.studentBob,
        permissions: ['view_today'],
        note: 'P2-014 entropy fixture',
      },
    });
    assert.equal(create.statusCode, 201, create.body);
    const token = create.json().acceptToken as string;
    assert.ok(token);
    assert.ok(token.startsWith('inv_'));
    assert.ok(token.length >= 28);
    assert.equal(create.json().state, 'pending_school_approval');
    assert.ok(create.json().expiresAt);

    const row = await db.get<{ accept_token_hash: string | null }>(
      `SELECT accept_token_hash FROM guardian_invitation WHERE id = ?`,
      [create.json().invitationId],
    );
    assert.ok(row?.accept_token_hash);
    assert.equal(row!.accept_token_hash, sha256(token));
    assert.notEqual(row!.accept_token_hash, token);
  });

  it('cross-school accept of Oak token from Pine scope denied', async () => {
    const create = await inject('POST', '/v1/invitations', {
      actorId: IDS.userOakAdmin,
      schoolId: IDS.schoolOak,
      idem: 'p2-014-admin-create-alice-cross',
      body: {
        guardianUserId: IDS.userOakGuardianAvery,
        studentId: IDS.studentAlice,
        permissions: ['view_today'],
      },
    });
    assert.equal(create.statusCode, 201, create.body);
    const token = create.json().acceptToken as string;

    const pine = await inject('POST', '/v1/invitations/accept', {
      actorId: IDS.userPineGuardian,
      schoolId: IDS.schoolPine,
      idem: 'p2-014-pine-accept-oak-token',
      body: { token },
    });
    assert.equal(pine.statusCode, 403, pine.body);
    assert.ok(
      ['CROSS_SCHOOL_DENIED', 'INVITATION_NOT_YOURS'].includes(pine.json().code),
      pine.body,
    );
  });

  it('cross-tenant invite accept denied', async () => {
    const otherTenant = '11111111-1111-4111-8111-111111111199';
    const otherSchool = '22222222-2222-4222-8222-222222222299';
    const otherInvite = randomUUID();
    const foreignToken = 'inv_foreign_tenant_token_aaaaaaaaaaaaaaaa';
    await db.run(`INSERT INTO tenant (id, name) VALUES (?, ?)`, [
      otherTenant,
      'Foreign Synthetic Tenant',
    ]);
    await db.run(
      `INSERT INTO school (id, tenant_id, name, timezone, policy_revision) VALUES (?, ?, ?, ?, ?)`,
      [otherSchool, otherTenant, 'Foreign School', 'America/Chicago', 1],
    );
    // Minimal student + guardian rows reused from Oak ids would violate FK school — use synthetic copies.
    const foreignStudent = '44444444-4444-4444-8444-444444444499';
    const foreignGuardian = '33333333-3333-4333-8333-333333333399';
    await db.run(
      `INSERT INTO app_user (id, display_name, email) VALUES (?, ?, ?)`,
      [foreignGuardian, 'Foreign Guardian', 'foreign.guardian@synthetic.invalid'],
    );
    await db.run(
      `INSERT INTO student (id, tenant_id, school_id, display_name, active) VALUES (?, ?, ?, ?, ?)`,
      [foreignStudent, otherTenant, otherSchool, 'Foreign Student', 1],
    );
    const rolesCol = db.driver === 'sqljs' ? 'roles_json' : 'roles';
    const permsCol = db.driver === 'sqljs' ? 'permissions_json' : 'permissions';
    const roleVal = db.driver === 'sqljs' ? JSON.stringify(['guardian']) : ['guardian'];
    const permVal = db.driver === 'sqljs' ? JSON.stringify(['view_today']) : ['view_today'];
    await db.run(
      `INSERT INTO membership (id, tenant_id, school_id, user_id, ${rolesCol}) VALUES (?, ?, ?, ?, ?)`,
      [randomUUID(), otherTenant, otherSchool, foreignGuardian, roleVal],
    );
    // Put Oak Casey also in foreign school membership so resolveActor can use foreign school —
    // instead: accept as Oak Casey against foreign token while on Oak → CROSS_TENANT via hash lookup.
    await db.run(
      `INSERT INTO guardian_invitation
        (id, tenant_id, school_id, family_id, guardian_user_id, student_id, issued_by_user_id, state, ${permsCol}, note, accept_token_hash, expires_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        otherInvite,
        otherTenant,
        otherSchool,
        null,
        foreignGuardian,
        foreignStudent,
        foreignGuardian,
        'pending_school_approval',
        permVal,
        'foreign invite',
        sha256(foreignToken),
        new Date(Date.now() + 86_400_000).toISOString(),
      ],
    );

    // Casey (Oak membership) presents foreign token under Oak school → tenant mismatch.
    const res = await inject('POST', '/v1/invitations/accept', {
      actorId: IDS.userOakGuardianCasey,
      schoolId: IDS.schoolOak,
      idem: 'p2-014-cross-tenant-accept',
      body: { token: foreignToken },
    });
    assert.equal(res.statusCode, 403, res.body);
    assert.equal(res.json().code, 'CROSS_TENANT_DENIED');
  });

  it('expired invitation cannot be accepted or approved', async () => {
    const create = await inject('POST', '/v1/invitations', {
      actorId: IDS.userOakAdmin,
      schoolId: IDS.schoolOak,
      idem: 'p2-014-admin-create-expire',
      body: {
        guardianUserId: IDS.userOakGuardianCasey,
        studentId: IDS.studentAlice,
        permissions: ['view_today'],
      },
    });
    assert.equal(create.statusCode, 201, create.body);
    const invitationId = create.json().invitationId as string;
    const token = create.json().acceptToken as string;
    const version = Number(create.json().version);

    await db.run(`UPDATE guardian_invitation SET expires_at = ? WHERE id = ?`, [
      '2020-01-01T00:00:00.000Z',
      invitationId,
    ]);

    const accept = await inject('POST', '/v1/invitations/accept', {
      actorId: IDS.userOakGuardianCasey,
      schoolId: IDS.schoolOak,
      idem: 'p2-014-accept-expired',
      body: { token },
    });
    // P2-091/P2-104: an expired invitation must be refused as expired specifically
    // (OpenAPI acceptInvitation/approveInvitation 409; code per TASK-P2-014 + TASK-P2-104), not just "not open".
    assert.equal(accept.statusCode, 409, accept.body);
    assert.equal(accept.json().code, 'INVITATION_EXPIRED', accept.body);

    const approve = await inject('POST', `/v1/invitations/${invitationId}/approve`, {
      actorId: IDS.userOakAdmin,
      schoolId: IDS.schoolOak,
      idem: 'p2-014-approve-expired',
      body: { expectedVersion: version },
    });
    // P2-091/P2-104: an expired invitation must be refused as expired specifically
    // (OpenAPI acceptInvitation/approveInvitation 409; code per TASK-P2-014 + TASK-P2-104), not just "not open".
    assert.equal(approve.statusCode, 409, approve.body);
    assert.equal(approve.json().code, 'INVITATION_EXPIRED', approve.body);
  });
});
