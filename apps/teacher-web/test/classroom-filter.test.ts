/**
 * P2-030b — classroom scope from GET /v1/me assignments and dismissal.classroomId.
 * No network. No seed-roster classroom mirror.
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { SYNTHETIC_IDS } from '../src/lib/actors.ts';
import { assignmentsFromMembership } from '../src/lib/classroom-assignments.ts';
import {
  boardAfterReconnect,
  classroomChoices,
  classroomIdOfDismissal,
  projectClassroomBoard,
  resolveClassroomScope,
  type ClassroomAssignment,
  type DismissalLike,
} from '../src/lib/classroomFilter.ts';
import { dismissalListPath, sessionSnapshotPath } from '../src/lib/api.ts';
import { sessionEventsPath } from '../src/lib/sse.ts';

const OAK_MEMBERSHIP = {
  classroomAssignments: [{ classroomId: 'room-101' }],
};

const TWO_ROOMS: ClassroomAssignment[] = [
  { classroomId: 'room-101' },
  { classroomId: 'room-202' },
];

function row(
  dismissalId: string,
  studentId: string,
  classroomId?: string | null,
): DismissalLike {
  return { dismissalId, studentId, classroomId };
}

const alice = row('d-alice', SYNTHETIC_IDS.studentAlice, 'room-101');
const bob = row('d-bob', SYNTHETIC_IDS.studentBob, 'room-101');
const carol = row('d-carol', SYNTHETIC_IDS.studentCarol, 'room-202');
const jordan = row('d-jordan', SYNTHETIC_IDS.studentJordan, 'room-101');
const riley = row('d-riley', SYNTHETIC_IDS.studentRiley, 'room-101');
const aliceMissing = row('d-alice-missing', SYNTHETIC_IDS.studentAlice, null);
const stranger = row('d-stranger', '00000000-0000-4000-8000-000000000099', null);
const aliceIn202 = row('d-alice-202', SYNTHETIC_IDS.studentAlice, 'room-202');

const sessionRoster = [alice, bob, carol, jordan, riley, aliceMissing, stranger];

describe('assignments from GET /v1/me', () => {
  it('Oak classroom staff membership is room-101 only and does not invent rooms', () => {
    const choices = assignmentsFromMembership(OAK_MEMBERSHIP);
    assert.deepEqual(
      choices.map((c) => c.classroomId),
      ['room-101'],
    );
    assert.equal(choices.some((c) => c.classroomId === 'room-202'), false);
    assert.equal(choices[0].label, 'room-101');
    assert.equal(classroomChoices(choices).length, 1);
  });

  it('ignores a missing assignment list and blank ids', () => {
    assert.deepEqual(assignmentsFromMembership(null), []);
    assert.deepEqual(assignmentsFromMembership({}), []);
    assert.deepEqual(
      assignmentsFromMembership({
        classroomAssignments: [{ classroomId: '  ' }, { classroomId: 'room-101' }, { classroomId: 'room-101' }],
      }).map((c) => c.classroomId),
      ['room-101'],
    );
  });

  it('single assignment with no pick auto-scopes to that room', () => {
    const oak = assignmentsFromMembership(OAK_MEMBERSHIP);
    assert.deepEqual(resolveClassroomScope(oak, null), {
      kind: 'scoped',
      classroomId: 'room-101',
    });
    assert.deepEqual(resolveClassroomScope(oak, '   '), {
      kind: 'scoped',
      classroomId: 'room-101',
    });
  });

  it('two or more assignments and no query is CLASSROOM_REQUIRED', () => {
    const decision = resolveClassroomScope(TWO_ROOMS, null);
    assert.deepEqual(decision, {
      kind: 'required',
      code: 'CLASSROOM_REQUIRED',
      status: 400,
    });
  });

  it('unknown or out-of-assignment classroom is CLASSROOM_DENIED', () => {
    const oak = assignmentsFromMembership(OAK_MEMBERSHIP);
    assert.deepEqual(resolveClassroomScope(oak, 'room-202'), {
      kind: 'denied',
      code: 'CLASSROOM_DENIED',
      status: 403,
    });
    assert.deepEqual(resolveClassroomScope(TWO_ROOMS, 'room-303'), {
      kind: 'denied',
      code: 'CLASSROOM_DENIED',
      status: 403,
    });
    assert.deepEqual(resolveClassroomScope([], 'room-101'), {
      kind: 'denied',
      code: 'CLASSROOM_DENIED',
      status: 403,
    });
  });

  it('zero assignments and no pick stays empty rather than the school roster', () => {
    assert.deepEqual(resolveClassroomScope([], null), { kind: 'none' });
  });
});

describe('projectClassroomBoard', () => {
  it('auto-scopes a single assignment and hides other rooms', () => {
    const visible = projectClassroomBoard({
      dismissals: sessionRoster,
      assignments: assignmentsFromMembership(OAK_MEMBERSHIP),
      pickedClassroomId: null,
    });
    assert.deepEqual(
      visible.map((d) => d.dismissalId),
      ['d-alice', 'd-bob', 'd-jordan', 'd-riley'],
    );
  });

  it('does not fill a missing dismissal.classroomId from the student name', () => {
    assert.equal(classroomIdOfDismissal(aliceMissing), null);
    const visible = projectClassroomBoard({
      dismissals: [aliceMissing, alice],
      assignments: assignmentsFromMembership(OAK_MEMBERSHIP),
      pickedClassroomId: null,
    });
    assert.deepEqual(
      visible.map((d) => d.dismissalId),
      ['d-alice'],
    );
  });

  it('multi assignment without a query returns CLASSROOM_REQUIRED and no mixed list', () => {
    const decision = resolveClassroomScope(TWO_ROOMS, undefined);
    assert.equal(decision.kind, 'required');
    if (decision.kind === 'required') {
      assert.equal(decision.code, 'CLASSROOM_REQUIRED');
      assert.equal(decision.status, 400);
    }
    const visible = projectClassroomBoard({
      dismissals: sessionRoster,
      assignments: TWO_ROOMS,
      pickedClassroomId: null,
    });
    assert.deepEqual(visible, []);
  });

  it('out-of-assignment selection hides every student', () => {
    const visible = projectClassroomBoard({
      dismissals: sessionRoster,
      assignments: assignmentsFromMembership(OAK_MEMBERSHIP),
      pickedClassroomId: 'room-202',
    });
    assert.deepEqual(visible, []);
  });

  it('uses dismissal.classroomId, including when the same student id is in another room', () => {
    const visible = projectClassroomBoard({
      dismissals: [aliceIn202, carol, alice],
      assignments: TWO_ROOMS,
      pickedClassroomId: 'room-202',
    });
    assert.deepEqual(
      visible.map((d) => d.dismissalId),
      ['d-alice-202', 'd-carol'],
    );
  });

  it('switching classrooms replaces the visible set and does not union', () => {
    const room101 = projectClassroomBoard({
      dismissals: sessionRoster,
      assignments: TWO_ROOMS,
      pickedClassroomId: 'room-101',
    });
    const room202 = projectClassroomBoard({
      dismissals: sessionRoster,
      assignments: TWO_ROOMS,
      pickedClassroomId: 'room-202',
      previousVisibleIds: room101.map((d) => d.dismissalId),
    });
    assert.deepEqual(room101.map((d) => d.dismissalId).includes('d-alice'), true);
    assert.deepEqual(
      room202.map((d) => d.dismissalId),
      ['d-carol'],
    );
    const previous = new Set(room101.map((d) => d.dismissalId));
    assert.equal(room202.some((d) => previous.has(d.dismissalId)), false);
  });

  it('reconnect replaces the board and does not resurrect the previous classroom', () => {
    const previous = projectClassroomBoard({
      dismissals: [alice, bob, carol],
      assignments: TWO_ROOMS,
      pickedClassroomId: 'room-101',
    });
    const snapshot = [bob, carol, stranger, aliceIn202];
    const next = boardAfterReconnect({
      previous,
      snapshot,
      assignments: TWO_ROOMS,
      pickedClassroomId: 'room-202',
    });
    assert.deepEqual(
      next.map((d) => d.dismissalId),
      ['d-carol', 'd-alice-202'],
    );
    assert.equal(next.some((d) => d.dismissalId === 'd-alice' || d.dismissalId === 'd-bob'), false);
    assert.equal(next.some((d) => d.dismissalId === 'd-stranger'), false);
  });

  it('reconnect to an empty snapshot clears the previous classroom', () => {
    const next = boardAfterReconnect({
      previous: [alice, bob],
      snapshot: [],
      assignments: TWO_ROOMS,
      pickedClassroomId: 'room-101',
    });
    assert.deepEqual(next, []);
  });

  it('reconnect without a classroom choice does not union the previous room', () => {
    const next = boardAfterReconnect({
      previous: [alice, bob, carol],
      snapshot: sessionRoster,
      assignments: TWO_ROOMS,
      pickedClassroomId: null,
    });
    assert.deepEqual(next, []);
  });
});

describe('classroom query paths', () => {
  it('scopes dismissal, snapshot, and SSE paths and leaves pickup unscoped when omitted', () => {
    assert.equal(
      dismissalListPath('sess-1', 'room-101'),
      '/v1/dismissals?sessionId=sess-1&classroomId=room-101',
    );
    assert.equal(dismissalListPath('sess-1'), '/v1/dismissals?sessionId=sess-1');
    assert.equal(
      sessionSnapshotPath('sess-1', 'room-101'),
      '/v1/sessions/sess-1/snapshot?classroomId=room-101',
    );
    assert.equal(sessionSnapshotPath('sess-1', null), '/v1/sessions/sess-1/snapshot');
    assert.equal(
      sessionEventsPath('sess-1', { classroomId: 'room-101', heartbeatMs: 15000 }),
      '/v1/sessions/sess-1/events?heartbeatMs=15000&classroomId=room-101',
    );
    assert.equal(sessionEventsPath('sess-1'), '/v1/sessions/sess-1/events');
  });
});
