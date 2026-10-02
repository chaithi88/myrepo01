/**
 * P2-030 — authorized classroom filter, switch, and reconnect replace.
 * Does not call the network. Roster classroom ids mirror the synthetic seed.
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { SYNTHETIC_IDS } from '../src/lib/actors.ts';
import { assignmentsForActor } from '../src/lib/classroom-assignments.ts';
import {
  boardAfterReconnect,
  classroomChoices,
  projectClassroomBoard,
  resolveSelectedClassroomId,
  type ClassroomAssignment,
  type DismissalLike,
} from '../src/lib/classroomFilter.ts';
import { rosterClassroomId } from '../src/lib/synthetic-roster.ts';

const TWO_ROOMS: ClassroomAssignment[] = [
  { classroomId: 'room-101', label: 'Room 101' },
  { classroomId: 'room-202', label: 'Room 202' },
];

function row(
  dismissalId: string,
  studentId: string,
  classroomId?: string | null,
): DismissalLike {
  return { dismissalId, studentId, classroomId };
}

const alice = row('d-alice', SYNTHETIC_IDS.studentAlice);
const bob = row('d-bob', SYNTHETIC_IDS.studentBob);
const carol = row('d-carol', SYNTHETIC_IDS.studentCarol);
const jordan = row('d-jordan', SYNTHETIC_IDS.studentJordan);
const riley = row('d-riley', SYNTHETIC_IDS.studentRiley);
const stranger = row('d-stranger', '00000000-0000-4000-8000-000000000099');
const dtoOverride = row('d-override', SYNTHETIC_IDS.studentAlice, 'room-202');

const sessionRoster = [alice, bob, carol, jordan, riley, stranger];

describe('authorized classroom assignments', () => {
  it('Oak classroom staff is assigned only to room-101', () => {
    const choices = assignmentsForActor(SYNTHETIC_IDS.userOakTeacher);
    assert.deepEqual(
      choices.map((c) => c.classroomId),
      ['room-101'],
    );
    assert.equal(classroomChoices(choices).length, 1);
  });

  it('actors without a classroom assignment get no choices', () => {
    assert.deepEqual(assignmentsForActor(SYNTHETIC_IDS.userOakRcc), []);
    assert.equal(resolveSelectedClassroomId([], 'room-101'), null);
  });

  it('does not keep an unauthorized classroom pick', () => {
    assert.equal(resolveSelectedClassroomId(TWO_ROOMS, 'room-303'), 'room-101');
    assert.equal(resolveSelectedClassroomId(TWO_ROOMS, 'room-202'), 'room-202');
    assert.equal(
      resolveSelectedClassroomId(assignmentsForActor(SYNTHETIC_IDS.userOakTeacher), 'room-202'),
      'room-101',
    );
  });
});

describe('projectClassroomBoard', () => {
  it('hides students outside the authorized classroom', () => {
    const visible = projectClassroomBoard({
      dismissals: sessionRoster,
      assignments: assignmentsForActor(SYNTHETIC_IDS.userOakTeacher),
      selectedClassroomId: 'room-101',
      rosterClassroomId,
    });
    assert.deepEqual(
      visible.map((d) => d.dismissalId),
      ['d-alice', 'd-bob', 'd-jordan', 'd-riley'],
    );
  });

  it('returns nothing when the actor has no assignment, even if the session has students', () => {
    const visible = projectClassroomBoard({
      dismissals: sessionRoster,
      assignments: [],
      selectedClassroomId: 'room-101',
      rosterClassroomId,
    });
    assert.deepEqual(visible, []);
  });

  it('returns nothing for a classroom the actor is not authorized for', () => {
    const visible = projectClassroomBoard({
      dismissals: sessionRoster,
      assignments: assignmentsForActor(SYNTHETIC_IDS.userOakTeacher),
      selectedClassroomId: 'room-202',
      rosterClassroomId,
    });
    assert.deepEqual(visible, []);
  });

  it('prefers dismissal.classroomId over the roster mirror', () => {
    const visible = projectClassroomBoard({
      dismissals: [dtoOverride, carol],
      assignments: TWO_ROOMS,
      selectedClassroomId: 'room-202',
      rosterClassroomId,
    });
    assert.deepEqual(
      visible.map((d) => d.dismissalId),
      ['d-override', 'd-carol'],
    );
  });

  it('switching classrooms drops the previous room immediately (no union)', () => {
    const room101 = projectClassroomBoard({
      dismissals: sessionRoster,
      assignments: TWO_ROOMS,
      selectedClassroomId: 'room-101',
      rosterClassroomId,
    });
    const room202 = projectClassroomBoard({
      dismissals: sessionRoster,
      assignments: TWO_ROOMS,
      selectedClassroomId: 'room-202',
      rosterClassroomId,
      previousVisibleIds: room101.map((d) => d.dismissalId),
    });
    assert.deepEqual(room101.map((d) => d.studentId).includes(SYNTHETIC_IDS.studentAlice), true);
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
      selectedClassroomId: 'room-101',
      rosterClassroomId,
    });
    const snapshot = [bob, carol, stranger, dtoOverride];
    const next = boardAfterReconnect({
      previous,
      snapshot,
      assignments: TWO_ROOMS,
      selectedClassroomId: 'room-202',
      rosterClassroomId,
    });
    assert.deepEqual(
      next.map((d) => d.dismissalId),
      ['d-carol', 'd-override'],
    );
    assert.equal(next.some((d) => d.dismissalId === 'd-alice' || d.dismissalId === 'd-bob'), false);
    assert.equal(next.some((d) => d.dismissalId === 'd-stranger'), false);
  });

  it('reconnect to an empty snapshot clears the previous classroom', () => {
    const previous = [alice, bob];
    const next = boardAfterReconnect({
      previous,
      snapshot: [],
      assignments: TWO_ROOMS,
      selectedClassroomId: 'room-101',
      rosterClassroomId,
    });
    assert.deepEqual(next, []);
  });
});
