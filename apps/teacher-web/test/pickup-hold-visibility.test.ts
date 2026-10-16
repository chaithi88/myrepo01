import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  FORBIDDEN_HOLD_NARRATIVE_KEYS,
  HOLD_STAFF_UNAVAILABLE,
  HOLD_TIMING_UNAVAILABLE,
  PICKUP_HOLD_MUTATION_CONTROL_IDS,
  PICKUP_HOLD_STALE_MESSAGE,
  canViewPickupHoldStatus,
  handoffBlockedByActiveHold,
  heldDismissalsForPickup,
  isForbiddenHoldNarrativeKey,
  pickupHoldRenderedFieldKeys,
  pickupHoldStatusMayBeStale,
  pickupHoldStatusView,
} from '../src/lib/pickupHoldVisibility';
import { HOLD_REASON_UNAVAILABLE } from '../src/lib/holdDisplay';
import { canUseHoldRetainControls } from '../src/lib/holdRetainRoles';
import type { DismissalDto } from '../src/lib/types';

function dto(partial: Partial<DismissalDto> & { state: string }): DismissalDto {
  return {
    dismissalId: partial.dismissalId ?? 'd-hold-1',
    sessionId: 's1',
    schoolId: 'sch1',
    studentId: partial.studentId ?? 'stu1',
    visitId: partial.visitId ?? null,
    state: partial.state,
    releaseCommitId: null,
    version: partial.version ?? 3,
    disposition: partial.disposition,
    reason: partial.reason,
    responsibleStaffId: partial.responsibleStaffId,
    safeDisposition: partial.safeDisposition,
    classroomId: partial.classroomId ?? 'room-101',
  };
}

describe('pickup Hold visibility — role gate', () => {
  it('shows Hold status panel for pickup_staff and rcc_operator', () => {
    assert.equal(canViewPickupHoldStatus(['pickup_staff']), true);
    assert.equal(canViewPickupHoldStatus(['rcc_operator']), true);
    assert.equal(canViewPickupHoldStatus(['rcc_operator', 'pickup_staff']), true);
  });

  it('classroom_staff alone sees nothing new on pickup (no Hold visibility)', () => {
    assert.equal(canViewPickupHoldStatus(['classroom_staff']), false);
    assert.equal(canViewPickupHoldStatus([]), false);
    assert.equal(canViewPickupHoldStatus(['enhanced_verifier']), false);
    assert.equal(canViewPickupHoldStatus(['school_admin']), false);
  });

  it('visibility roles match hold/retain control roles (no wider client gate)', () => {
    const samples = [
      ['classroom_staff'],
      ['pickup_staff'],
      ['rcc_operator'],
      ['classroom_staff', 'pickup_staff'],
      ['enhanced_verifier'],
    ];
    for (const roles of samples) {
      assert.equal(
        canViewPickupHoldStatus(roles),
        canUseHoldRetainControls(roles),
        `roles ${roles.join(',')}`,
      );
    }
  });
});

describe('pickup Hold visibility — status from DTO (no invention)', () => {
  it('renders held status + known operational reason/staff when DTO carries them', () => {
    const view = pickupHoldStatusView(
      dto({
        state: 'held',
        disposition: 'held',
        reason: 'sibling_delay',
        responsibleStaffId: '33333333-3333-4333-8333-333333333302',
      }),
    );
    assert.equal(view.kind, 'held');
    if (view.kind !== 'held') return;
    assert.equal(view.statusLabel, 'Held — not collected');
    assert.deepEqual(view.reason, { kind: 'known', text: 'sibling_delay' });
    assert.deepEqual(view.responsibleStaffId, {
      kind: 'known',
      text: '33333333-3333-4333-8333-333333333302',
    });
    assert.deepEqual(view.timing, { kind: 'unavailable', text: HOLD_TIMING_UNAVAILABLE });
  });

  it('shows honest unavailable when reason/staff/timing missing from server DTO', () => {
    const view = pickupHoldStatusView(dto({ state: 'held' }));
    assert.equal(view.kind, 'held');
    if (view.kind !== 'held') return;
    assert.deepEqual(view.reason, { kind: 'unavailable', text: HOLD_REASON_UNAVAILABLE });
    assert.deepEqual(view.responsibleStaffId, {
      kind: 'unavailable',
      text: HOLD_STAFF_UNAVAILABLE,
    });
    assert.deepEqual(view.timing, { kind: 'unavailable', text: HOLD_TIMING_UNAVAILABLE });
  });

  it('non-held rows produce no Hold visibility view', () => {
    assert.equal(pickupHoldStatusView(dto({ state: 'ready_for_pickup' })).kind, 'none');
    assert.equal(pickupHoldStatusView(dto({ state: 'handed_over' })).kind, 'none');
    assert.equal(
      pickupHoldStatusView(dto({ state: 'dismissed_other_method', disposition: 'retained' }))
        .kind,
      'none',
    );
  });

  it('lists only held dismissals from the live board', () => {
    const list = heldDismissalsForPickup([
      dto({ dismissalId: 'a', state: 'held' }),
      dto({ dismissalId: 'b', state: 'ready_for_pickup' }),
      dto({ dismissalId: 'c', state: 'held', reason: 'office' }),
      dto({ dismissalId: 'd', state: 'dismissed_other_method' }),
    ]);
    assert.deepEqual(
      list.map((d) => d.dismissalId),
      ['a', 'c'],
    );
  });
});

describe('pickup Hold visibility — no mutation controls', () => {
  it('documents that create/clear/override/mark-held controls are not part of visibility UI', () => {
    assert.ok(PICKUP_HOLD_MUTATION_CONTROL_IDS.includes('create-hold'));
    assert.ok(PICKUP_HOLD_MUTATION_CONTROL_IDS.includes('clear-hold'));
    assert.ok(PICKUP_HOLD_MUTATION_CONTROL_IDS.includes('override-hold'));
    assert.ok(PICKUP_HOLD_MUTATION_CONTROL_IDS.includes('mark-held'));
    assert.ok(PICKUP_HOLD_MUTATION_CONTROL_IDS.includes('hold-control'));
    // Visibility view never exposes mutation affordances — only field keys.
    const view = pickupHoldStatusView(
      dto({ state: 'held', reason: 'wait', responsibleStaffId: '33333333-3333-4333-8333-333333333301' }),
    );
    const fields = pickupHoldRenderedFieldKeys(view);
    for (const id of PICKUP_HOLD_MUTATION_CONTROL_IDS) {
      assert.equal((fields as readonly string[]).includes(id), false);
    }
  });

  it('blocks handoff / authorize-release while held (matches server)', () => {
    assert.equal(handoffBlockedByActiveHold(dto({ state: 'held' })), true);
    assert.equal(handoffBlockedByActiveHold(dto({ state: 'ready_for_pickup' })), false);
    assert.equal(handoffBlockedByActiveHold(dto({ state: 'release_authorized' })), false);
  });
});

describe('pickup Hold visibility — stale / disconnected indicator', () => {
  it('marks Hold status possibly out of date when board is stale or offline', () => {
    assert.equal(pickupHoldStatusMayBeStale({ dataStale: true, online: true }), true);
    assert.equal(pickupHoldStatusMayBeStale({ dataStale: false, online: false }), true);
    assert.equal(pickupHoldStatusMayBeStale({ dataStale: true, online: false }), true);
    assert.equal(pickupHoldStatusMayBeStale({ dataStale: false, online: true }), false);
  });

  it('exposes a clear stale message (no custody narrative)', () => {
    assert.match(PICKUP_HOLD_STALE_MESSAGE, /Hold status may be out of date/i);
    assert.match(PICKUP_HOLD_STALE_MESSAGE, /stale or disconnected/i);
    for (const key of FORBIDDEN_HOLD_NARRATIVE_KEYS) {
      assert.equal(PICKUP_HOLD_STALE_MESSAGE.toLowerCase().includes(key.toLowerCase()), false);
    }
  });
});

describe('pickup Hold visibility — no custody narrative fields', () => {
  it('rendered field keys are operational only', () => {
    const view = pickupHoldStatusView(
      dto({
        state: 'held',
        disposition: 'held',
        reason: 'sibling_delay',
        responsibleStaffId: '33333333-3333-4333-8333-333333333302',
      }),
    );
    const keys = pickupHoldRenderedFieldKeys(view);
    assert.deepEqual([...keys], ['statusLabel', 'reason', 'responsibleStaffId', 'timing']);
    for (const forbidden of FORBIDDEN_HOLD_NARRATIVE_KEYS) {
      assert.equal(keys.includes(forbidden as never), false);
      assert.equal(isForbiddenHoldNarrativeKey(forbidden), true);
    }
  });

  it('never treats custody-narrative payload keys as hold detail', () => {
    // Even if a rogue client object carried narrative keys, visibility helpers
    // only read state/reason/responsibleStaffId — not narrative fields.
    const rogue = dto({ state: 'held', reason: 'office_wait' }) as DismissalDto &
      Record<string, string>;
    rogue.custodyNarrative = 'do not show this custody story';
    rogue.restrictionDetail = 'secret restriction text';
    rogue.narrative = 'free text';
    const view = pickupHoldStatusView(rogue);
    assert.equal(view.kind, 'held');
    if (view.kind !== 'held') return;
    const blob = JSON.stringify(view);
    assert.equal(blob.includes('do not show this custody story'), false);
    assert.equal(blob.includes('secret restriction text'), false);
    assert.equal(blob.includes('free text'), false);
    assert.equal(view.reason.kind, 'known');
    assert.equal(view.reason.text, 'office_wait');
  });
});
