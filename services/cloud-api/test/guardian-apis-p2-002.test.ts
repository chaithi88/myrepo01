/**
 * TASK-P2-002 — Guardian relationships, invitations, Parent Today (family-scoped).
 * Synthetic Quinn family only. No RG-011 / Enhanced QR. Not G1.
 */
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { openCloudDb, type DbClient } from '../src/db/client.js';
import { seedSyntheticFixture, SEED_SCHOOL_DATE } from '../src/db/seed.js';
import { IDS } from '../src/db/ids.js';
import { buildApp } from '../src/app.js';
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

describe('P2-002 guardian relationships', () => {
  it('Avery lists linked Quinn children only (active)', async () => {
    const res = await inject('GET', '/v1/relationships', {
      actorId: IDS.userOakGuardianAvery,
      schoolId: IDS.schoolOak,
    });
    assert.equal(res.statusCode, 200, res.body);
    const rels = res.json().relationships as Array<{ studentId: string; status: string }>;
    const ids = rels.map((r) => r.studentId).sort();
    assert.deepEqual(ids, [IDS.studentJordan, IDS.studentRiley].sort());
    assert.ok(rels.every((r) => r.status === 'active'));
    assert.ok(!ids.includes(IDS.studentAlice));
    assert.ok(!ids.includes(IDS.studentCarol));
  });

  // P2-083 (RF-1): Casey's Jordan link carries a restriction_ref, so it is no longer listed (fail
  // closed; the contract has no restricted status). Riley is still pending → Casey lists nothing.
  it('Casey lists no children: Jordan restricted (hidden, P2-083), Riley not until approved', async () => {
    const res = await inject('GET', '/v1/relationships', {
      actorId: IDS.userOakGuardianCasey,
      schoolId: IDS.schoolOak,
    });
    assert.equal(res.statusCode, 200, res.body);
    const rels = res.json().relationships as Array<{ studentId: string; permissions: string[] }>;
    assert.equal(rels.length, 0);
    assert.doesNotMatch(res.body, /synthetic-restricted/);
  });

  it('classroom_staff denied on guardian relationships', async () => {
    const res = await inject('GET', '/v1/relationships', {
      actorId: IDS.userOakTeacher,
      schoolId: IDS.schoolOak,
    });
    assert.equal(res.statusCode, 403);
    assert.equal(res.json().code, 'ROLE_DENIED');
  });
});

describe('P2-002 invitations', () => {
  it('seed pending invitation visible to school_admin and Casey', async () => {
    const admin = await inject('GET', '/v1/relationships/pending', {
      actorId: IDS.userOakAdmin,
      schoolId: IDS.schoolOak,
    });
    assert.equal(admin.statusCode, 200, admin.body);
    const pending = admin.json().pending as Array<{ invitationId: string; studentId: string }>;
    assert.ok(pending.some((p) => p.invitationId === IDS.inviteCaseyRileyPending));
    assert.ok(pending.every((p) => p.studentId !== IDS.studentCarol));

    const casey = await inject('GET', '/v1/invitations', {
      actorId: IDS.userOakGuardianCasey,
      schoolId: IDS.schoolOak,
    });
    assert.equal(casey.statusCode, 200, casey.body);
    const mine = casey.json().invitations as Array<{ invitationId: string; state: string }>;
    assert.ok(mine.some((i) => i.invitationId === IDS.inviteCaseyRileyPending));
    assert.equal(
      mine.find((i) => i.invitationId === IDS.inviteCaseyRileyPending)?.state,
      'pending_school_approval',
    );
  });

  it('guardian cannot create or approve invitations', async () => {
    const create = await inject('POST', '/v1/invitations', {
      actorId: IDS.userOakGuardianAvery,
      schoolId: IDS.schoolOak,
      idem: 'p2-002-guardian-create',
      body: {
        guardianUserId: IDS.userOakGuardianAvery,
        studentId: IDS.studentAlice,
      },
    });
    assert.equal(create.statusCode, 403);
    assert.equal(create.json().code, 'ROLE_DENIED');

    const approve = await inject('POST', `/v1/invitations/${IDS.inviteCaseyRileyPending}/approve`, {
      actorId: IDS.userOakGuardianCasey,
      schoolId: IDS.schoolOak,
      idem: 'p2-002-guardian-approve',
      body: { expectedVersion: 1 },
    });
    assert.equal(approve.statusCode, 403);
    assert.equal(approve.json().code, 'ROLE_DENIED');
  });

  it('rcc can list pending but cannot approve', async () => {
    const list = await inject('GET', '/v1/relationships/pending', {
      actorId: IDS.userOakRcc,
      schoolId: IDS.schoolOak,
    });
    assert.equal(list.statusCode, 200, list.body);

    const approve = await inject('POST', `/v1/invitations/${IDS.inviteCaseyRileyPending}/approve`, {
      actorId: IDS.userOakRcc,
      schoolId: IDS.schoolOak,
      idem: 'p2-002-rcc-approve',
      body: { expectedVersion: 1 },
    });
    assert.equal(approve.statusCode, 403);
    assert.equal(approve.json().code, 'ROLE_DENIED');
  });

  it('school_admin creates invitation and can deny a separate one', async () => {
    const create = await inject('POST', '/v1/invitations', {
      actorId: IDS.userOakAdmin,
      schoolId: IDS.schoolOak,
      idem: 'p2-002-admin-create-alice',
      body: {
        guardianUserId: IDS.userOakGuardianAvery,
        studentId: IDS.studentAlice,
        familyId: IDS.familyOak,
        permissions: ['view_today'],
        note: 'Synthetic admin-issued invite',
      },
    });
    assert.equal(create.statusCode, 201, create.body);
    const invitationId = create.json().invitationId as string;
    assert.equal(create.json().state, 'pending_school_approval');

    const deny = await inject('POST', `/v1/invitations/${invitationId}/deny`, {
      actorId: IDS.userOakAdmin,
      schoolId: IDS.schoolOak,
      idem: 'p2-002-admin-deny-alice',
      body: { expectedVersion: 1, reason: 'synthetic deny' },
    });
    assert.equal(deny.statusCode, 200, deny.body);
    assert.equal(deny.json().state, 'denied');
  });

  it('Casey Today shows Riley as pending-school-approval before approve', async () => {
    const res = await inject('GET', `/v1/parent/today?schoolDate=${SEED_SCHOOL_DATE}`, {
      actorId: IDS.userOakGuardianCasey,
      schoolId: IDS.schoolOak,
    });
    assert.equal(res.statusCode, 200, res.body);
    const children = res.json().children as Array<{
      studentId: string;
      relationshipStatus: string;
      broadStatus: string | null;
    }>;
    const riley = children.find((c) => c.studentId === IDS.studentRiley);
    assert.ok(riley, 'Riley pending invite should appear on Today');
    assert.equal(riley!.relationshipStatus, 'pending-school-approval');
    assert.equal(riley!.broadStatus, null);
    // P2-083 (RF-1): restricted Jordan link is not presented as active on Today.
    assert.ok(!children.some((c) => c.studentId === IDS.studentJordan));
  });

  it('school_admin approves Casey→Riley; relationship appears', async () => {
    // P2-123a: real guardian acceptance is a prerequisite; do not change the seed.
    const accepted = await inject('POST', '/v1/invitations/accept', {
      actorId: IDS.userOakGuardianCasey, schoolId: IDS.schoolOak,
      idem: 'p2-002-casey-accept-riley', body: { token: IDS.inviteAcceptTokenCaseyRiley },
    });
    assert.equal(accepted.statusCode, 200, accepted.body);
    const approve = await inject('POST', `/v1/invitations/${IDS.inviteCaseyRileyPending}/approve`, {
      actorId: IDS.userOakAdmin,
      schoolId: IDS.schoolOak,
      idem: 'p2-002-admin-approve-riley',
      body: { expectedVersion: 2 },
    });
    assert.equal(approve.statusCode, 200, approve.body);
    assert.equal(approve.json().state, 'active');

    const rels = await inject('GET', '/v1/relationships', {
      actorId: IDS.userOakGuardianCasey,
      schoolId: IDS.schoolOak,
    });
    assert.equal(rels.statusCode, 200);
    const ids = (rels.json().relationships as Array<{ studentId: string }>).map((r) => r.studentId);
    assert.ok(!ids.includes(IDS.studentJordan)); // P2-083 (RF-1): restricted link hidden
    assert.ok(ids.includes(IDS.studentRiley));
  });
});

describe('P2-002 parent today (family-scoped)', () => {
  it('Avery Today shows Quinn children with broad status; not Carol/Alice queue', async () => {
    const res = await inject('GET', `/v1/parent/today?schoolDate=${SEED_SCHOOL_DATE}`, {
      actorId: IDS.userOakGuardianAvery,
      schoolId: IDS.schoolOak,
    });
    assert.equal(res.statusCode, 200, res.body);
    const body = res.json();
    assert.ok(body.generatedAt);
    assert.equal(body.schoolDate, SEED_SCHOOL_DATE);
    assert.equal(body.timezone, 'America/Chicago');
    assert.match(String(body.privacyNote), /synthetic/i);

    const children = body.children as Array<{
      studentId: string;
      displayName: string;
      relationshipStatus: string;
      broadStatus: string | null;
      pickupMethod: string | null;
    }>;
    const ids = children.map((c) => c.studentId);
    assert.ok(ids.includes(IDS.studentJordan));
    assert.ok(ids.includes(IDS.studentRiley));
    assert.ok(!ids.includes(IDS.studentCarol));
    assert.ok(!ids.includes(IDS.studentAlice));
    assert.ok(!ids.includes(IDS.studentBob));

    const jordan = children.find((c) => c.studentId === IDS.studentJordan)!;
    assert.equal(jordan.relationshipStatus, 'active');
    assert.equal(jordan.pickupMethod, 'car');
    // P2-015: Jordan seeded ready_for_pickup on Enhanced session → Parent Today in-progress
    assert.equal(jordan.broadStatus, 'in-progress');
  });

  it('Casey Today shows Riley active after school approval', async () => {
    const res = await inject('GET', `/v1/parent/today?schoolDate=${SEED_SCHOOL_DATE}`, {
      actorId: IDS.userOakGuardianCasey,
      schoolId: IDS.schoolOak,
    });
    assert.equal(res.statusCode, 200, res.body);
    const children = res.json().children as Array<{
      studentId: string;
      relationshipStatus: string;
    }>;
    const riley = children.find((c) => c.studentId === IDS.studentRiley);
    assert.ok(riley);
    assert.equal(riley!.relationshipStatus, 'active');
  });

  it('cross-family: Pine guardian cannot read Oak Today / relationships', async () => {
    const cross = await inject('GET', `/v1/parent/today?schoolDate=${SEED_SCHOOL_DATE}`, {
      actorId: IDS.userPineGuardian,
      schoolId: IDS.schoolOak,
    });
    assert.equal(cross.statusCode, 403);
    assert.equal(cross.json().code, 'CROSS_SCHOOL_DENIED');

    const pineToday = await inject('GET', `/v1/parent/today?schoolDate=${SEED_SCHOOL_DATE}`, {
      actorId: IDS.userPineGuardian,
      schoolId: IDS.schoolPine,
    });
    assert.equal(pineToday.statusCode, 200, pineToday.body);
    const ids = (pineToday.json().children as Array<{ studentId: string }>).map((c) => c.studentId);
    assert.deepEqual(ids, [IDS.studentCarol]);
    assert.ok(!ids.includes(IDS.studentJordan));
  });

  it('wrong role denied on Today', async () => {
    const res = await inject('GET', '/v1/parent/today', {
      actorId: IDS.userOakRcc,
      schoolId: IDS.schoolOak,
    });
    assert.equal(res.statusCode, 403);
    assert.equal(res.json().code, 'ROLE_DENIED');
  });
});
