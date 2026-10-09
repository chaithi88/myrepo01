/**
 * TASK-P2-050 — hold reason / disposition after refresh, snapshot replace, reconnect.
 *
 * Fixtures mirror cloud-api shapes (read from source, no live calls):
 * - action responses: dismissalService.ts holdDismissal L371-376, retainDismissal L452-458
 * - list / snapshot / SSE rows: toDto L30-48 (no disposition / reason / safeDisposition)
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  HOLD_REASON_UNAVAILABLE,
  RETAIN_REASON_UNAVAILABLE,
  SAFE_DISPOSITION_UNAVAILABLE,
  applyActionDismissal,
  reconcileDismissals,
  supervisionSummary,
  supervisionView,
} from '../src/lib/holdDisplay.ts';
import { mapDismissalToBroad, domainOutcomeLabel } from '../src/lib/dismissalOutcome.ts';
import { dismissalCanHold, dismissalCanRetain } from '../src/lib/eligibility.ts';
import type { DismissalDto } from '../src/lib/types.ts';

const SESSION = '00000000-0000-4000-8000-0000000000a1';
const SCHOOL = '00000000-0000-4000-8000-0000000000b1';

/** Exact key set of cloud-api toDto (list / snapshot / SSE). */
function listRow(id: string, state: string, version: number): DismissalDto {
  return {
    dismissalId: id,
    sessionId: SESSION,
    schoolId: SCHOOL,
    studentId: `stu-${id}`,
    visitId: null,
    state,
    releaseCommitId: null,
    version,
    classroomId: 'room-101',
  };
}

function holdResponse(id: string, version: number, reason: string | null): DismissalDto {
  return {
    ...listRow(id, 'held', version),
    disposition: 'held',
    reason,
    responsibleStaffId: null,
  };
}

function retainResponse(id: string, version: number): DismissalDto {
  return {
    ...listRow(id, 'dismissed_other_method', version),
    disposition: 'retained',
    reason: 'Parent delayed (synthetic)',
    responsibleStaffId: 'staff-1',
    safeDisposition: 'supervised_in_office',
  };
}

const TOP_DTO_KEYS = [
  'dismissalId', 'sessionId', 'schoolId', 'studentId', 'visitId', 'state',
  'releaseCommitId', 'version', 'classroomId',
].sort();

describe('P2-050 hold reason / disposition across refresh', () => {
  it('fixture list row matches cloud-api toDto keys (no hold/retain detail)', () => {
    assert.deepEqual(Object.keys(listRow('a', 'held', 3)).sort(), TOP_DTO_KEYS);
  });

  it('hold action response shows the server reason immediately', () => {
    const board = applyActionDismissal(
      [listRow('a', 'staging_acknowledged', 2)],
      holdResponse('a', 3, 'Sibling delay (synthetic)'),
    );
    const v = supervisionView(board[0]);
    assert.equal(v.kind, 'held');
    assert.deepEqual(v.kind === 'held' && v.reason, { kind: 'known', text: 'Sibling delay (synthetic)' });
  });

  it('after explicit refresh (plain replace) held stays held with honest unavailable reason', () => {
    // refresh() replaces outright — no client cache of the reason survives.
    const afterRefresh: DismissalDto[] = [listRow('a', 'held', 3)];
    const v = supervisionView(afterRefresh[0]);
    assert.equal(v.kind, 'held');
    if (v.kind !== 'held') return;
    assert.equal(v.label, 'Held — not collected');
    assert.deepEqual(v.reason, { kind: 'unavailable', text: HOLD_REASON_UNAVAILABLE });
  });

  it('live snapshot replace at same version drops action-only fields (no client cache)', () => {
    const cur = [holdResponse('a', 3, 'Sibling delay (synthetic)')];
    const next = reconcileDismissals(cur, [listRow('a', 'held', 3)]);
    assert.equal(next[0].reason, undefined);
    assert.equal(next[0].disposition, undefined);
    const v = supervisionView(next[0]);
    assert.equal(v.kind, 'held');
    assert.equal(v.kind === 'held' && v.reason.kind, 'unavailable');
  });

  it('late snapshot built before the hold cannot regress a held row to unheld', () => {
    const cur = [holdResponse('a', 3, 'Sibling delay (synthetic)')];
    const stale = [listRow('a', 'staging_acknowledged', 2)];
    const next = reconcileDismissals(cur, stale);
    assert.equal(next[0].state, 'held');
    assert.equal(supervisionView(next[0]).kind, 'held');
    // next snapshot at the committed version replaces it
    const after = reconcileDismissals(next, [listRow('a', 'held', 3)]);
    assert.equal(after[0].reason, undefined);
    assert.equal(supervisionView(after[0]).kind, 'held');
  });

  it('newer server version always wins (e.g. held then retained elsewhere)', () => {
    const cur = [holdResponse('a', 3, 'x')];
    const next = reconcileDismissals(cur, [listRow('a', 'dismissed_other_method', 4)]);
    assert.equal(next[0].state, 'dismissed_other_method');
    assert.equal(supervisionView(next[0]).kind, 'retained');
  });

  it('snapshot replace is not a union: rows absent from incoming are dropped', () => {
    const cur = [holdResponse('a', 3, 'x'), listRow('b', 'ready_for_pickup', 5)];
    const next = reconcileDismissals(cur, [listRow('c', 'staging_requested', 1)]);
    assert.deepEqual(next.map((d) => d.dismissalId), ['c']);
  });

  it('reconnect (board cleared then snapshot) keeps held visible with unavailable reason', () => {
    const cleared: DismissalDto[] = [];
    const next = reconcileDismissals(cleared, [listRow('a', 'held', 3)]);
    const v = supervisionView(next[0]);
    assert.equal(v.kind, 'held');
    assert.equal(v.kind === 'held' && v.reason.text, HOLD_REASON_UNAVAILABLE);
  });

  it('hold without a reason is shown as unavailable, never invented', () => {
    const v = supervisionView(holdResponse('a', 3, '   '));
    assert.equal(v.kind === 'held' && v.reason.kind, 'unavailable');
  });

  it('server-sent detail is used if Backend later adds it to list rows', () => {
    const row = { ...listRow('a', 'held', 3), reason: 'Office hold (synthetic)' };
    const v = supervisionView(row);
    assert.deepEqual(v.kind === 'held' && v.reason, { kind: 'known', text: 'Office hold (synthetic)' });
  });
});

describe('P2-050 retained stays distinct from collected', () => {
  it('retain response shows reason + safe disposition', () => {
    const v = supervisionView(retainResponse('r', 4));
    assert.equal(v.kind, 'retained');
    if (v.kind !== 'retained') return;
    assert.equal(v.safeDisposition.text, 'supervised_in_office');
    assert.equal(v.reason.kind, 'known');
    assert.match(v.label, /not collected/);
  });

  it('after refresh retained row stays retained with unavailable detail', () => {
    const next = reconcileDismissals([retainResponse('r', 4)], [listRow('r', 'dismissed_other_method', 4)]);
    const v = supervisionView(next[0]);
    assert.equal(v.kind, 'retained');
    if (v.kind !== 'retained') return;
    assert.deepEqual(v.safeDisposition, { kind: 'unavailable', text: SAFE_DISPOSITION_UNAVAILABLE });
    assert.deepEqual(v.reason, { kind: 'unavailable', text: RETAIN_REASON_UNAVAILABLE });
    assert.match(supervisionSummary(next[0]), /retained, not collected/);
  });

  it('retained is never collected / handed_over', () => {
    const row = listRow('r', 'dismissed_other_method', 4);
    assert.notEqual(mapDismissalToBroad(row.state), 'completed');
    assert.match(domainOutcomeLabel(row.state), /not collected/);
    assert.equal(dismissalCanRetain(row).ok, false);
    assert.equal(dismissalCanHold(row).ok, false);
  });

  it('handed_over has no supervision view (collected ≠ retained ≠ held)', () => {
    assert.equal(supervisionView(listRow('h', 'handed_over', 6)).kind, 'none');
    assert.equal(supervisionSummary(listRow('h', 'handed_over', 6)), '');
  });

  it('unheld active rows have no supervision view', () => {
    for (const s of ['staging_requested', 'staging_acknowledged', 'ready_for_pickup', 'release_authorized']) {
      assert.equal(supervisionView(listRow('x', s, 1)).kind, 'none', s);
    }
  });

  it('held summary is explicit about not collected', () => {
    assert.equal(
      supervisionSummary(listRow('a', 'held', 3)),
      `held, not collected · ${HOLD_REASON_UNAVAILABLE}`,
    );
  });
});
