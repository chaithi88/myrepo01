import { describe, expect, it } from 'vitest';
import type { DismissalDto } from '../api/types.js';
import { OAKRIDGE } from '../api/oakridge.js';
import {
  apiExceptionToView,
  decideExceptionResolve,
  deriveExceptionsFromDismissals,
  filterExceptions,
  maskException,
  sanitizeAllowedResolutions,
  unresolvedCount,
} from './exceptions.js';

function dismissal(state: string, id = 'd1'): DismissalDto {
  return {
    dismissalId: id,
    sessionId: OAKRIDGE.sessionOakEnhanced,
    schoolId: OAKRIDGE.schoolId,
    studentId: OAKRIDGE.studentJordan,
    visitId: OAKRIDGE.visitOakEnhanced,
    state,
    releaseCommitId: null,
    version: 3,
  };
}

describe('deriveExceptionsFromDismissals', () => {
  it('maps held to a masked custody restriction and ignores Live outcomes', () => {
    const items = deriveExceptionsFromDismissals([
      dismissal('ready_for_pickup', 'ready'),
      dismissal('release_authorized', 'auth'),
      dismissal('handed_over', 'done'),
      dismissal('held', 'held-1'),
      dismissal('expected', 'exp'),
    ]);
    expect(items).toHaveLength(1);
    expect(items[0]?.type).toBe('custody_restriction');
    expect(items[0]?.severity).toBe('critical');
    expect(items[0]?.status).toBe('open');
    expect(items[0]?.allowedResolutions).toEqual([]);
    const masked = maskException(items[0]!, ['rcc_operator']);
    expect(masked.displayReason).toBe('Release blocked');
    expect(masked.displayReason).not.toMatch(/narrative|custody story/i);
  });

  it('maps retained dismissal to missing student and does not call it handed over', () => {
    const [item] = deriveExceptionsFromDismissals([dismissal('dismissed_other_method')]);
    expect(item?.type).toBe('missing_student');
    expect(item?.status).toBe('deferred');
    expect(item?.fullReason).toMatch(/not collected/i);
    expect(item?.fullReason).toMatch(/Not Handed over/);
    expect(item?.fullReason).toMatch(/not collected/i);
    expect(unresolvedCount([item!])).toBe(1);
  });
});

describe('decideExceptionResolve', () => {
  const held = deriveExceptionsFromDismissals([dismissal('held')])[0]!;

  it('does not send when the signed actor is only rcc_operator', () => {
    const plan = decideExceptionResolve({
      roles: ['rcc_operator', 'pickup_staff'],
      item: held,
      resolution: 'retain_missing_student',
      reason: 'supervised',
    });
    expect(plan.send).toBe(false);
    if (!plan.send) expect(plan.code).toBe('ROLE_DENIED');
  });

  it('does not send guardian grants or signal/handoff resolutions', () => {
    const item = {
      ...held,
      secondaryReviewerRequired: false,
      allowedResolutions: [],
    };
    for (const resolution of [
      'grant_guardian_authority',
      'authorize_exit',
      'confirm_physical_handoff',
      'mark_collected',
      'erase_history',
    ]) {
      const plan = decideExceptionResolve({
        roles: ['exception_operator'],
        item,
        resolution,
        reason: 'because',
      });
      expect(plan.send).toBe(false);
      if (!plan.send) expect(plan.code).toBe('RESOLUTION_FORBIDDEN');
    }
  });

  it('sends only a server-listed spec resolution to the exception resolve route', () => {
    const item = {
      ...deriveExceptionsFromDismissals([dismissal('dismissed_other_method')])[0]!,
      allowedResolutions: ['reject_invalid_delegation' as const],
      secondaryReviewerRequired: false,
    };
    const denied = decideExceptionResolve({
      roles: ['exception_operator'],
      item,
      resolution: 'reconcile_duplicate_visit',
      reason: 'not on the server list',
    });
    expect(denied.send).toBe(false);
    const plan = decideExceptionResolve({
      roles: ['exception_operator'],
      item,
      resolution: 'reject_invalid_delegation',
      reason: '  presentation expired  ',
    });
    expect(plan.send).toBe(true);
    if (plan.send) {
      expect(plan.path).toBe(`/v1/exceptions/${encodeURIComponent(item.exceptionId)}/resolve`);
      expect(plan.path).not.toMatch(/handoff|signal|dismissals/);
      expect(plan.body.reason).toBe('presentation expired');
      expect(plan.body.resolution).toBe('reject_invalid_delegation');
    }
  });

  it('blocks custody resolve until a secondary reviewer is named', () => {
    const plan = decideExceptionResolve({
      roles: ['exception_operator'],
      item: { ...held, allowedResolutions: ['retain_missing_student'] },
      resolution: 'retain_missing_student',
      reason: 'still in class',
    });
    expect(plan.send).toBe(false);
    if (!plan.send) expect(plan.code).toBe('SECONDARY_REVIEW');
  });

  it('does not queue a resolve while stale or offline', () => {
    const item = {
      ...held,
      secondaryReviewerRequired: false,
      allowedResolutions: ['retain_missing_student' as const],
    };
    expect(
      decideExceptionResolve({
        roles: ['exception_operator'],
        item,
        resolution: 'retain_missing_student',
        reason: 'x',
        stale: true,
      }).send,
    ).toBe(false);
    expect(
      decideExceptionResolve({
        roles: ['exception_operator'],
        item,
        resolution: 'retain_missing_student',
        reason: 'x',
        offline: true,
      }).send,
    ).toBe(false);
  });
});

describe('filters and API parse', () => {
  it('distinguishes no matches from an empty catalog', () => {
    const items = deriveExceptionsFromDismissals([dismissal('held')]);
    expect(filterExceptions(items, { type: 'late_parent' })).toHaveLength(0);
    expect(filterExceptions(items, {})).toHaveLength(1);
  });

  it('drops unknown types and forbidden resolutions from the server payload', () => {
    expect(apiExceptionToView({
      exceptionId: 'x',
      schoolId: OAKRIDGE.schoolId,
      sessionId: OAKRIDGE.sessionOakEnhanced,
      type: 'pickup_bay',
      reason: 'no',
      version: 1,
    })).toBeNull();
    const view = apiExceptionToView({
      exceptionId: 'case-1',
      schoolId: OAKRIDGE.schoolId,
      sessionId: OAKRIDGE.sessionOakEnhanced,
      type: 'invalid_qr',
      reason: 'Release blocked',
      allowedResolutions: ['reject_invalid_delegation', 'grant_guardian_authority', 'invented'],
      version: 2,
    });
    expect(view?.allowedResolutions).toEqual(['reject_invalid_delegation']);
    expect(sanitizeAllowedResolutions(['erase_history'])).toEqual([]);
  });
});
