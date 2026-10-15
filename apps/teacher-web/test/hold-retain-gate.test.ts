import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  canUseHoldRetainControls,
  DISMISSAL_HOLD_RETAIN_ROLES,
} from '../src/lib/holdRetainRoles';
import { decideWorkspaceRoute } from '../src/lib/sessionRestore';
import { dismissalCanHold, dismissalCanRetain } from '../src/lib/eligibility';
import type { DismissalDto } from '../src/lib/types';

function dto(state: string): DismissalDto {
  return {
    dismissalId: 'd1',
    sessionId: 's1',
    schoolId: 'sch1',
    studentId: 'stu1',
    visitId: null,
    state,
    releaseCommitId: null,
    version: 1,
  };
}

/**
 * UI visibility for Hold/Retain buttons — mirrors DismissalCard gating:
 * allowHoldRetain (roles) AND workspace AND state eligibility.
 */
function holdRetainUiVisible(opts: {
  roles: string[];
  workspace: 'classroom' | 'pickup';
  dismissal: DismissalDto;
}): { showHold: boolean; showRetain: boolean } {
  const allow = canUseHoldRetainControls(opts.roles);
  if (!allow) return { showHold: false, showRetain: false };
  const showHold =
    opts.workspace === 'classroom' && dismissalCanHold(opts.dismissal).ok;
  const showRetain =
    (opts.workspace === 'classroom' || opts.workspace === 'pickup') &&
    dismissalCanRetain(opts.dismissal).ok;
  return { showHold, showRetain };
}

describe('hold/retain role gate (DISMISSAL_HOLD_RETAIN)', () => {
  it('matches cloud-api role strings pickup_staff | rcc_operator', () => {
    assert.deepEqual([...DISMISSAL_HOLD_RETAIN_ROLES], ['pickup_staff', 'rcc_operator']);
  });

  it('allows pickup_staff and rcc_operator from /v1/me roles', () => {
    assert.equal(canUseHoldRetainControls(['pickup_staff']), true);
    assert.equal(canUseHoldRetainControls(['rcc_operator']), true);
    assert.equal(canUseHoldRetainControls(['rcc_operator', 'pickup_staff']), true);
    assert.equal(canUseHoldRetainControls(['classroom_staff', 'pickup_staff']), true);
  });

  it('hides Hold/Retain for classroom_staff alone', () => {
    assert.equal(canUseHoldRetainControls(['classroom_staff']), false);
    assert.equal(canUseHoldRetainControls([]), false);
    assert.equal(canUseHoldRetainControls(['enhanced_verifier']), false);
    assert.equal(canUseHoldRetainControls(['school_admin']), false);
  });

  it('classroom_staff does not see Hold or Retain controls even when state allows', () => {
    const staging = dto('staging_acknowledged');
    const ui = holdRetainUiVisible({
      roles: ['classroom_staff'],
      workspace: 'classroom',
      dismissal: staging,
    });
    assert.equal(ui.showHold, false);
    assert.equal(ui.showRetain, false);
    // State eligibility alone would allow — role gate is what hides them.
    assert.equal(dismissalCanHold(staging).ok, true);
    assert.equal(dismissalCanRetain(staging).ok, true);
  });

  it('pickup_staff / rcc_operator see Retain on pickup when state allows', () => {
    const ready = dto('ready_for_pickup');
    const pickup = holdRetainUiVisible({
      roles: ['pickup_staff'],
      workspace: 'pickup',
      dismissal: ready,
    });
    assert.equal(pickup.showHold, false); // Hold is classroom-workspace only
    assert.equal(pickup.showRetain, true);

    const rcc = holdRetainUiVisible({
      roles: ['rcc_operator'],
      workspace: 'pickup',
      dismissal: ready,
    });
    assert.equal(rcc.showRetain, true);
  });

  it('dual-role actor with classroom workspace sees Hold and Retain', () => {
    const staging = dto('staging_requested');
    const ui = holdRetainUiVisible({
      roles: ['classroom_staff', 'pickup_staff'],
      workspace: 'classroom',
      dismissal: staging,
    });
    assert.equal(ui.showHold, true);
    assert.equal(ui.showRetain, true);
  });
});

describe('session restore before workspace redirect', () => {
  it('waits while StaffProvider.loading — does not redirect to login yet', () => {
    assert.deepEqual(
      decideWorkspaceRoute({
        loading: true,
        hasActor: false,
        workspace: null,
        page: 'classroom',
      }),
      { kind: 'wait' },
    );
    assert.deepEqual(
      decideWorkspaceRoute({
        loading: true,
        hasActor: false,
        workspace: null,
        page: 'pickup',
      }),
      { kind: 'wait' },
    );
  });

  it('redirects home only after restore completes with no actor', () => {
    assert.deepEqual(
      decideWorkspaceRoute({
        loading: false,
        hasActor: false,
        workspace: null,
        page: 'classroom',
      }),
      { kind: 'redirect', to: '/' },
    );
    assert.deepEqual(
      decideWorkspaceRoute({
        loading: false,
        hasActor: false,
        workspace: 'classroom',
        page: 'pickup',
      }),
      { kind: 'redirect', to: '/' },
    );
  });

  it('stays on page when restore finishes with matching actor/workspace', () => {
    assert.deepEqual(
      decideWorkspaceRoute({
        loading: false,
        hasActor: true,
        workspace: 'classroom',
        page: 'classroom',
      }),
      { kind: 'ready' },
    );
    assert.deepEqual(
      decideWorkspaceRoute({
        loading: false,
        hasActor: true,
        workspace: 'pickup',
        page: 'pickup',
      }),
      { kind: 'ready' },
    );
    assert.deepEqual(
      decideWorkspaceRoute({
        loading: false,
        hasActor: true,
        workspace: null,
        page: 'classroom',
      }),
      { kind: 'ready' },
    );
  });

  it('cross-workspace redirect only after restore (not while loading)', () => {
    assert.deepEqual(
      decideWorkspaceRoute({
        loading: true,
        hasActor: true,
        workspace: 'pickup',
        page: 'classroom',
      }),
      { kind: 'wait' },
    );
    assert.deepEqual(
      decideWorkspaceRoute({
        loading: false,
        hasActor: true,
        workspace: 'pickup',
        page: 'classroom',
      }),
      { kind: 'redirect', to: '/pickup' },
    );
    assert.deepEqual(
      decideWorkspaceRoute({
        loading: false,
        hasActor: true,
        workspace: 'classroom',
        page: 'pickup',
      }),
      { kind: 'redirect', to: '/classroom' },
    );
  });
});
