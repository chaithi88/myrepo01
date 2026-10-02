import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  sortPlanChangeHistory,
  summarizePlanChangeHistory,
} from '../src/lib/planChangeHistory';
import type { PickupPlanChangeRequestDto } from '../src/api/types';

function req(partial: Partial<PickupPlanChangeRequestDto> & Pick<PickupPlanChangeRequestDto, 'changeRequestId' | 'createdAt' | 'disposition'>): PickupPlanChangeRequestDto {
  return {
    studentId: 's',
    schoolId: 'sch',
    planDate: '2026-09-17',
    requestedByUserId: 'g',
    fromMethod: 'car',
    toMethod: 'walker',
    cutoffClass: 'within_cutoff',
    reason: null,
    decidedByUserId: null,
    decidedAt: null,
    version: 1,
    ...partial,
  };
}

describe('plan change history', () => {
  it('sorts newest createdAt first', () => {
    const sorted = sortPlanChangeHistory([
      req({ changeRequestId: 'a', createdAt: '2026-09-01T00:00:00Z', disposition: 'applied' }),
      req({ changeRequestId: 'c', createdAt: '2026-09-03T00:00:00Z', disposition: 'rejected' }),
      req({ changeRequestId: 'b', createdAt: '2026-09-02T00:00:00Z', disposition: 'pending_school_review' }),
    ]);
    assert.deepEqual(sorted.map((r) => r.changeRequestId), ['c', 'b', 'a']);
  });

  it('summarizes dispositions without dropping rows', () => {
    const rows = [
      req({ changeRequestId: 'a', createdAt: '2026-09-01T00:00:00Z', disposition: 'applied' }),
      req({ changeRequestId: 'b', createdAt: '2026-09-02T00:00:00Z', disposition: 'applied' }),
      req({ changeRequestId: 'c', createdAt: '2026-09-03T00:00:00Z', disposition: 'pending_school_review' }),
    ];
    const summary = summarizePlanChangeHistory(rows);
    assert.equal(summary.total, 3);
    assert.equal(summary.byDisposition.applied, 2);
    assert.equal(summary.byDisposition.pending_school_review, 1);
  });
});
