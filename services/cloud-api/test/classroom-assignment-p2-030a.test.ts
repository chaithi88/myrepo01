/**
 * TASK-P2-030a — publish scoped classroom assignment.
 * Rule: specs/08 assigned students only, unless a broader role is granted;
 * specs/18 staging only for assigned classroom staff (no delegated-staff record).
 */
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { openCloudDb, type DbClient } from '../src/db/client.js';
import {seedSyntheticFixture, SEED_SCHOOL_DATE} from '../src/db/seed.js';
import { IDS } from '../src/db/ids.js';
import { buildApp } from '../src/app.js';
import type { FastifyInstance } from 'fastify';
import { mintTestToken } from './helpers/authHeaders.js';

/** Days after the seeded school-local date. UTC date-only math so DST cannot skip or duplicate a day. */
function schoolDateOffset(days: number): string {
  const [y, m, d] = SEED_SCHOOL_DATE.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

const UNASSIGNED_STAFF = '33333333-3333-4333-8333-333333333398';
const STUDENT_ROOM_202 = '44444444-4444-4444-8444-444444444491';
const STUDENT_NO_ROOM = '44444444-4444-4444-8444-444444444492';
const STUDENT_ROOM_303 = '44444444-4444-4444-8444-444444444493';
/** P2-131b: start provisions expected rows for every active Oak student in room-101. */
const ROOM_101_STUDENTS = [IDS.studentAlice, IDS.studentBob, IDS.studentJordan, IDS.studentRiley];

let db: DbClient;
let app: FastifyInstance;

function headers(actorId: string, schoolId: string, idem?: string) {
  const h: Record<string, string> = {
    authorization: `Bearer ${mintTestToken(actorId)}`,
    'x-school-id': schoolId,
    'content-type': 'application/json',
  };
  if (idem) h['idempotency-key'] = idem;
  return h;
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

async function resetTeacherToRoom101() {
  await db.run(`DELETE FROM staff_classroom_assignment WHERE user_id = ? AND school_id = ?`, [
    IDS.userOakTeacher,
    IDS.schoolOak,
  ]);
  await db.run(
    `INSERT INTO staff_classroom_assignment (id, tenant_id, school_id, user_id, classroom_id) VALUES (?, ?, ?, ?, ?)`,
    [
      'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbb101',
      IDS.tenant,
      IDS.schoolOak,
      IDS.userOakTeacher,
      'room-101',
    ],
  );
}

async function openSession(schoolDate: string, idemPrefix: string, actor = IDS.userOakRcc, school = IDS.schoolOak) {
  const create = await inject('POST', '/v1/sessions', {
    actorId: actor,
    schoolId: school,
    idem: `${idemPrefix}-create`,
    body: { schoolId: school, schoolDate, mode: 'STANDARD', policyRevision: 1 },
  });
  assert.equal(create.statusCode, 201, create.body);
  const sessionId = create.json().sessionId as string;
  const start = await inject('POST', `/v1/sessions/${sessionId}/start`, {
    actorId: actor,
    schoolId: school,
    idem: `${idemPrefix}-start`,
    body: { expectedVersion: 1 },
  });
  assert.equal(start.statusCode, 200, start.body);
  return sessionId;
}

async function queueStudents(sessionId: string, studentIds: string[], idem: string) {
  const res = await inject('POST', '/v1/visits', {
    actorId: IDS.userOakRcc,
    schoolId: IDS.schoolOak,
    idem,
    body: {
      sessionId,
      laneId: 'lane-a',
      studentIds,
      queueImmediately: true,
    },
  });
  assert.equal(res.statusCode, 201, res.body);
}

before(async () => {
  db = await openCloudDb({ filePath: null, seed: seedSyntheticFixture });
  app = await buildApp(db);
  await app.ready();

  const rolesCol = db.driver === 'sqljs' ? 'roles_json' : 'roles';
  const roleVal = db.driver === 'sqljs' ? JSON.stringify(['classroom_staff']) : ['classroom_staff'];
  await db.run(
    `INSERT INTO app_user (id, display_name, email) VALUES (?, ?, ?)`,
    [UNASSIGNED_STAFF, 'Oak Unassigned Classroom', 'oak-unassigned@synthetic.invalid'],
  );
  await db.run(
    `INSERT INTO membership (id, tenant_id, school_id, user_id, ${rolesCol}) VALUES (?, ?, ?, ?, ?)`,
    [
      'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa98',
      IDS.tenant,
      IDS.schoolOak,
      UNASSIGNED_STAFF,
      roleVal,
    ],
  );
  for (const [id, name, room] of [
    [STUDENT_ROOM_202, 'Oak Room 202 Synthetic', 'room-202'],
    [STUDENT_NO_ROOM, 'Oak No Classroom Synthetic', null],
    [STUDENT_ROOM_303, 'Oak Room 303 Synthetic', 'room-303'],
  ] as const) {
    await db.run(
      `INSERT INTO student (id, tenant_id, school_id, external_id, display_name, classroom_id, active) VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [id, IDS.tenant, IDS.schoolOak, id.slice(0, 13), name, room, 1],
    );
  }
});

after(async () => {
  await app.close();
  await db.close();
});

describe('TASK-P2-030a classroom assignment', () => {
  it('GET /v1/me publishes only the actor school assignments (Oak teacher → room-101)', async () => {
    await resetTeacherToRoom101();
    const teacher = await inject('GET', '/v1/me', {
      actorId: IDS.userOakTeacher,
      schoolId: IDS.schoolOak,
    });
    assert.equal(teacher.statusCode, 200, teacher.body);
    const membership = teacher.json().memberships[0];
    assert.deepEqual(membership.classroomAssignments, [{ classroomId: 'room-101' }]);
    assert.equal(membership.schoolId, IDS.schoolOak);
    assert.ok(!('label' in membership.classroomAssignments[0]));

    const rcc = await inject('GET', '/v1/me', {
      actorId: IDS.userOakRcc,
      schoolId: IDS.schoolOak,
    });
    assert.equal(rcc.statusCode, 200, rcc.body);
    assert.deepEqual(rcc.json().memberships[0].classroomAssignments, []);

    const none = await inject('GET', '/v1/me', {
      actorId: UNASSIGNED_STAFF,
      schoolId: IDS.schoolOak,
    });
    assert.equal(none.statusCode, 200, none.body);
    assert.deepEqual(none.json().memberships[0].classroomAssignments, []);
    assert.deepEqual(none.json().memberships[0].roles, ['classroom_staff']);
  });

  it('classroom staff dismissal list and snapshot stay on the one assigned room', async () => {
    await resetTeacherToRoom101();
    const sessionId = await openSession(schoolDateOffset(1), 'p2030a-one');
    await queueStudents(sessionId, [IDS.studentAlice, STUDENT_ROOM_202, STUDENT_NO_ROOM], 'p2030a-one-visit');

    const list = await inject('GET', `/v1/dismissals?sessionId=${sessionId}`, {
      actorId: IDS.userOakTeacher,
      schoolId: IDS.schoolOak,
    });
    assert.equal(list.statusCode, 200, list.body);
    const dismissals = list.json().dismissals as Array<{ studentId: string; classroomId: string | null }>;
    // P2-131b: start-time rows for every active room-101 student, not only the queued Alice row.
    assert.deepEqual(dismissals.map((d) => d.studentId).sort(), [...ROOM_101_STUDENTS].sort());
    assert.ok(dismissals.every((d) => d.classroomId === 'room-101'));
    assert.ok(!dismissals.some((d) => [STUDENT_ROOM_202, STUDENT_NO_ROOM, STUDENT_ROOM_303].includes(d.studentId)));

    const snap = await inject('GET', `/v1/sessions/${sessionId}/snapshot`, {
      actorId: IDS.userOakTeacher,
      schoolId: IDS.schoolOak,
    });
    assert.equal(snap.statusCode, 200, snap.body);
    const body = snap.json();
    assert.equal(body.classroomScope.mode, 'assigned');
    assert.equal(body.classroomScope.classroomId, 'room-101');
    assert.deepEqual(body.classroomAssignments, [{ classroomId: 'room-101' }]);
    assert.deepEqual(
      body.dismissals.map((d: { studentId: string }) => d.studentId).sort(),
      [...ROOM_101_STUDENTS].sort(),
    );
    const visitStudents = (body.visits as Array<{ studentIds: string[] }>).flatMap((v) => v.studentIds);
    assert.deepEqual(visitStudents, [IDS.studentAlice]);
    assert.ok(!JSON.stringify(body).includes(STUDENT_ROOM_202));
    assert.ok(!JSON.stringify(body).includes(STUDENT_NO_ROOM));
  });

  it('switch and reconnect do not union rooms', async () => {
    await resetTeacherToRoom101();
    await db.run(
      `INSERT INTO staff_classroom_assignment (id, tenant_id, school_id, user_id, classroom_id) VALUES (?, ?, ?, ?, ?)`,
      [
        'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbb202',
        IDS.tenant,
        IDS.schoolOak,
        IDS.userOakTeacher,
        'room-202',
      ],
    );
    const sessionId = await openSession(schoolDateOffset(2), 'p2030a-switch');
    await queueStudents(sessionId, [IDS.studentAlice], 'p2030a-switch-a');
    await queueStudents(sessionId, [STUDENT_ROOM_202], 'p2030a-switch-b');

    const union = await inject('GET', `/v1/dismissals?sessionId=${sessionId}`, {
      actorId: IDS.userOakTeacher,
      schoolId: IDS.schoolOak,
    });
    assert.equal(union.statusCode, 400, union.body);
    assert.equal(union.json().code, 'CLASSROOM_REQUIRED');
    assert.ok(!Array.isArray(union.json().dismissals));

    const snapUnion = await inject('GET', `/v1/sessions/${sessionId}/snapshot`, {
      actorId: IDS.userOakTeacher,
      schoolId: IDS.schoolOak,
    });
    assert.equal(snapUnion.statusCode, 400, snapUnion.body);
    assert.equal(snapUnion.json().code, 'CLASSROOM_REQUIRED');

    const sseUnion = await app.inject({
      method: 'GET',
      url: `/v1/sessions/${sessionId}/events?maxDurationMs=100`,
      headers: headers(IDS.userOakTeacher, IDS.schoolOak),
    });
    assert.equal(sseUnion.statusCode, 400, sseUnion.body);
    assert.equal(sseUnion.json().code, 'CLASSROOM_REQUIRED');
    assert.ok(!String(sseUnion.body).includes('event: snapshot'));

    const room101 = await inject('GET', `/v1/sessions/${sessionId}/snapshot?classroomId=room-101`, {
      actorId: IDS.userOakTeacher,
      schoolId: IDS.schoolOak,
    });
    assert.equal(room101.statusCode, 200, room101.body);
    const ids101 = (room101.json().dismissals as Array<{ studentId: string; dismissalId: string }>).map(
      (d) => d.studentId,
    );
    // P2-131b: room-101 now includes every start-provisioned Oak student in that room.
    assert.deepEqual(ids101.slice().sort(), [...ROOM_101_STUDENTS].sort());
    assert.ok(!ids101.includes(STUDENT_ROOM_202));

    const room202 = await inject('GET', `/v1/sessions/${sessionId}/snapshot?classroomId=room-202`, {
      actorId: IDS.userOakTeacher,
      schoolId: IDS.schoolOak,
    });
    assert.equal(room202.statusCode, 200, room202.body);
    const ids202 = (room202.json().dismissals as Array<{ studentId: string }>).map((d) => d.studentId);
    assert.deepEqual(ids202, [STUDENT_ROOM_202]);
    assert.equal(room202.json().classroomScope.classroomId, 'room-202');
    const overlap = ids101.filter((id) => ids202.includes(id));
    assert.deepEqual(overlap, []);

    const sse = await app.inject({
      method: 'GET',
      url: `/v1/sessions/${sessionId}/events?classroomId=room-202&heartbeatMs=80&pollMs=200&maxDurationMs=200`,
      headers: headers(IDS.userOakTeacher, IDS.schoolOak),
    });
    assert.equal(sse.statusCode, 200, sse.body);
    assert.ok(sse.body.includes('event: snapshot'));
    assert.ok(sse.body.includes(STUDENT_ROOM_202));
    assert.ok(!sse.body.includes(IDS.studentAlice));
  });

  it('unauthorized classroom and cross-school fail closed', async () => {
    await resetTeacherToRoom101();
    const sessionId = await openSession(schoolDateOffset(3), 'p2030a-deny');
    await queueStudents(sessionId, [STUDENT_ROOM_303, IDS.studentAlice], 'p2030a-deny-visit');

    const denied = await inject('GET', `/v1/dismissals?sessionId=${sessionId}&classroomId=room-303`, {
      actorId: IDS.userOakTeacher,
      schoolId: IDS.schoolOak,
    });
    assert.equal(denied.statusCode, 403, denied.body);
    assert.equal(denied.json().code, 'CLASSROOM_DENIED');

    const list = await inject('GET', `/v1/dismissals?sessionId=${sessionId}`, {
      actorId: IDS.userOakTeacher,
      schoolId: IDS.schoolOak,
    });
    assert.equal(list.statusCode, 200, list.body);
    assert.ok(
      !(list.json().dismissals as Array<{ studentId: string }>).some((d) => d.studentId === STUDENT_ROOM_303),
    );

    const dismissal303 = await db.get<{ id: string }>(
      `SELECT id FROM student_dismissal WHERE session_id = ? AND student_id = ?`,
      [sessionId, STUDENT_ROOM_303],
    );
    assert.ok(dismissal303);
    const ack = await inject('POST', `/v1/dismissals/${dismissal303.id}/acknowledge-staging`, {
      actorId: IDS.userOakTeacher,
      schoolId: IDS.schoolOak,
      idem: 'p2030a-ack-deny',
      body: { expectedVersion: 1 },
    });
    assert.equal(ack.statusCode, 403, ack.body);
    assert.equal(ack.json().code, 'CLASSROOM_DENIED');

    const ready = await inject('POST', `/v1/dismissals/${dismissal303.id}/ready`, {
      actorId: IDS.userOakTeacher,
      schoolId: IDS.schoolOak,
      idem: 'p2030a-ready-deny',
      body: { expectedVersion: 1 },
    });
    assert.equal(ready.statusCode, 403, ready.body);
    assert.equal(ready.json().code, 'CLASSROOM_DENIED');

    const crossHeader = await inject('GET', '/v1/me', {
      actorId: IDS.userOakTeacher,
      schoolId: IDS.schoolPine,
    });
    assert.equal(crossHeader.statusCode, 403, crossHeader.body);
    assert.equal(crossHeader.json().code, 'CROSS_SCHOOL_DENIED');

    const pineSession = await openSession(schoolDateOffset(4), 'p2030a-pine', IDS.userPineRcc, IDS.schoolPine);
    const crossSnap = await inject('GET', `/v1/sessions/${pineSession}/snapshot`, {
      actorId: IDS.userOakTeacher,
      schoolId: IDS.schoolOak,
    });
    assert.equal(crossSnap.statusCode, 404, crossSnap.body);
    assert.equal(crossSnap.json().code, 'SESSION_NOT_FOUND');

    const unassignedList = await inject('GET', `/v1/dismissals?sessionId=${sessionId}`, {
      actorId: UNASSIGNED_STAFF,
      schoolId: IDS.schoolOak,
    });
    assert.equal(unassignedList.statusCode, 200, unassignedList.body);
    assert.deepEqual(unassignedList.json().dismissals, []);

    const unassignedSnap = await inject('GET', `/v1/sessions/${sessionId}/snapshot`, {
      actorId: UNASSIGNED_STAFF,
      schoolId: IDS.schoolOak,
    });
    assert.equal(unassignedSnap.statusCode, 200, unassignedSnap.body);
    assert.equal(unassignedSnap.json().classroomScope.mode, 'none');
    assert.deepEqual(unassignedSnap.json().dismissals, []);
    assert.deepEqual(unassignedSnap.json().visits, []);
  });

  it('broader role still receives school dismissals, each with classroomId', async () => {
    const sessionId = await openSession(schoolDateOffset(5), 'p2030a-rcc');
    await queueStudents(sessionId, [IDS.studentAlice, STUDENT_ROOM_202], 'p2030a-rcc-visit');
    const list = await inject('GET', `/v1/dismissals?sessionId=${sessionId}`, {
      actorId: IDS.userOakRcc,
      schoolId: IDS.schoolOak,
    });
    assert.equal(list.statusCode, 200, list.body);
    const rows = list.json().dismissals as Array<{ studentId: string; classroomId: string | null }>;
    const byStudent = Object.fromEntries(rows.map((r) => [r.studentId, r.classroomId]));
    assert.equal(byStudent[IDS.studentAlice], 'room-101');
    assert.equal(byStudent[STUDENT_ROOM_202], 'room-202');
    assert.equal(byStudent[IDS.studentBob], 'room-101');
    assert.equal(byStudent[IDS.studentJordan], 'room-101');
    assert.equal(byStudent[IDS.studentRiley], 'room-101');
    assert.equal(byStudent[STUDENT_NO_ROOM], null);
    assert.equal(byStudent[STUDENT_ROOM_303], 'room-303');
    // P2-131b: start provisions all 4 seed Oak students plus the 3 test-local actives.
    assert.equal(rows.length, 7);
    const snap = await inject('GET', `/v1/sessions/${sessionId}/snapshot?classroomId=room-202`, {
      actorId: IDS.userOakRcc,
      schoolId: IDS.schoolOak,
    });
    assert.equal(snap.statusCode, 200, snap.body);
    assert.equal(snap.json().classroomScope.mode, 'broader_role');
    assert.equal(snap.json().classroomScope.classroomId, null);
    assert.equal(snap.json().dismissals.length, 7);
  });
});
