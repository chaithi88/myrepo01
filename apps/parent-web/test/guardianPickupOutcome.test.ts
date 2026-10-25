import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mapParentTodayToSnapshot } from '../src/api/mapParentToday.ts';
import { resolveTodayContent } from '../src/lib/todayViewModel.ts';
import { delegationChip } from '../src/lib/delegationChips.ts';
import { delegationOutcomeNote, pickupParty } from '../src/lib/pickupOutcome.ts';
import { parentViewDismissalLabel } from '../src/lib/dismissalLabels.ts';
import type { DelegationDto, ParentTodayResponse } from '../src/api/types.ts';

const JORDAN = '44444444-4444-4444-8444-444444444404';
const DATE = '2026-10-26';

/** Shape of cloud-api getParentToday after a guardian (partyType guardian) Enhanced commit +
 * handed_over transition: no party fields are exposed to Parent (D7). */
function todayDto(over: Partial<ParentTodayResponse['children'][number]> = {}): ParentTodayResponse {
  return {
    generatedAt: '2026-10-26T20:10:00.000Z',
    schoolId: '22222222-2222-4222-8222-222222222201',
    schoolName: 'Oakridge Elementary (synthetic)',
    timezone: 'America/Chicago',
    schoolDate: DATE,
    guardian: { userId: 'g', displayName: 'Guardian (synthetic)' },
    children: [
      {
        studentId: JORDAN,
        displayName: 'Jordan (synthetic)',
        relationshipStatus: 'active',
        permissions: ['view_status'],
        pickupMethod: 'car',
        broadStatus: 'completed',
        dismissalState: 'handed_over',
        familyId: null,
        ...over,
      },
    ],
    privacyNote: 'Fictional — synthetic demo data',
  } as ParentTodayResponse;
}

function deleg(state: string, over: Partial<DelegationDto> = {}): DelegationDto {
  return {
    delegationId: 'd1',
    studentId: JORDAN,
    schoolId: 's',
    schoolDate: DATE,
    windowStart: '2026-10-26T19:45:00.000Z',
    windowEnd: '2026-10-26T20:30:00.000Z',
    delegateName: 'Pat Delegate (demo)',
    state,
    authorizationRevision: 1,
    version: 1,
    createdAt: '2026-10-26T15:00:00.000Z',
    ...over,
  };
}

test('guardian Enhanced pickup: Today status, dismissal label and content agree', () => {
  const snap = mapParentTodayToSnapshot(todayDto());
  const c = snap.children[0]!;
  assert.equal(c.broadStatus, 'completed');
  assert.equal(c.dismissalState, 'handed_over');
  assert.equal(c.dismissalLabel, 'Handed over');
  assert.equal(c.dismissalLabel, parentViewDismissalLabel('handed_over')); // RCC-shared label
  assert.equal(snap.operatingMode, 'ENHANCED_SECURITY');
  assert.equal(snap.emptyDay, false);
  assert.equal(resolveTodayContent({ screenState: 'normal' as never, snapshot: snap }), 'children');
});

test('guardian pickup with no pickup plan row is not shown as "No pickup planned"', () => {
  const snap = mapParentTodayToSnapshot(todayDto({ pickupMethod: null }));
  assert.equal(snap.children[0]!.broadStatus, 'completed');
  assert.equal(snap.emptyDay, false);
  assert.notEqual(resolveTodayContent({ screenState: 'normal' as never, snapshot: snap }), 'empty-day');
  // Even if broadStatus were missing, dismissal state still drives it.
  const snap2 = mapParentTodayToSnapshot(todayDto({ pickupMethod: null, broadStatus: null }));
  assert.equal(snap2.children[0]!.broadStatus, 'completed');
  assert.equal(snap2.emptyDay, false);
});

test('no delegation: party is not-delegate and no delegate/pass outcome anywhere', () => {
  const snap = mapParentTodayToSnapshot(todayDto());
  assert.equal(pickupParty(snap.children[0]!, [], DATE), 'not-delegate');
  // Nothing in the child card refers to a delegate/pass.
  assert.doesNotMatch(JSON.stringify(snap.children[0]), /delegate|pass|consumed|used/i);
});

test('active same-day delegation left unused: chip stays Active, note explains it was not used', () => {
  const snap = mapParentTodayToSnapshot(todayDto());
  const d = deleg('active', { parentStatus: 'completed' }); // backend maps active→completed
  assert.equal(delegationChip(d).label, 'Active');
  assert.notEqual(delegationChip(d).label, 'Completed (used)');
  assert.equal(pickupParty(snap.children[0]!, [d], DATE), 'not-delegate');
  assert.equal(
    delegationOutcomeNote(d, snap.children, DATE),
    'Not used — child already handed over without this pass',
  );
  // other day / other student / not yet handed over → no note
  assert.equal(delegationOutcomeNote(deleg('active', { schoolDate: '2026-10-27' }), snap.children, DATE), null);
  assert.equal(delegationOutcomeNote(deleg('active', { studentId: 'other' }), snap.children, DATE), null);
  const ready = mapParentTodayToSnapshot(todayDto({ dismissalState: 'release_authorized', broadStatus: 'in-progress' }));
  assert.equal(delegationOutcomeNote(d, ready.children, DATE), null);
});

test('contrast: delegate pickup (consumed) is the only case attributed to a delegate', () => {
  const snap = mapParentTodayToSnapshot(todayDto());
  const d = deleg('consumed', { consumptionReleaseCommitId: 'rc1' });
  assert.equal(pickupParty(snap.children[0]!, [d], DATE), 'delegate');
  assert.equal(delegationChip(d).label, 'Completed (used)');
  assert.equal(delegationOutcomeNote(d, snap.children, DATE), null);
  // Revoked grant + guardian handed over → still not-delegate.
  assert.equal(pickupParty(snap.children[0]!, [deleg('revoked')], DATE), 'not-delegate');
});

test('in-progress Enhanced states map consistently (Ready for pickup / Release authorized)', () => {
  for (const [state, label] of [
    ['ready_for_pickup', 'Ready for pickup'],
    ['release_authorized', 'Release authorized'],
  ] as const) {
    const snap = mapParentTodayToSnapshot(todayDto({ dismissalState: state, broadStatus: 'in-progress' }));
    assert.equal(snap.children[0]!.broadStatus, 'in_progress');
    assert.equal(snap.children[0]!.dismissalLabel, label);
    assert.equal(pickupParty(snap.children[0]!, [], DATE), 'unknown');
  }
});
