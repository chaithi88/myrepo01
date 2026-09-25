import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { delegationChip, delegatePassPath } from '../src/lib/delegationChips.ts';
import type { DelegationDto } from '../src/api/types.ts';

function base(over: Partial<DelegationDto>): DelegationDto {
  return {
    delegationId: 'd1',
    studentId: 's1',
    schoolId: 'sch',
    schoolDate: '2026-09-25',
    windowStart: '2026-09-25T12:00:00Z',
    windowEnd: '2026-09-25T20:00:00Z',
    delegateName: 'Pat',
    state: 'active',
    parentStatus: 'completed',
    authorizationRevision: 1,
    version: 1,
    createdAt: '2026-09-25T12:00:00Z',
    ...over,
  };
}

describe('delegationChip (parentStatus vs state)', () => {
  it('shows Active when state=active even if parentStatus=completed', () => {
    const c = delegationChip(base({ state: 'active', parentStatus: 'completed' }));
    assert.equal(c.label, 'Active');
    assert.equal(c.tone, 'active');
  });

  it('shows Completed (used) when state=consumed', () => {
    const c = delegationChip(base({ state: 'consumed', parentStatus: 'completed' }));
    assert.equal(c.label, 'Completed (used)');
    assert.equal(c.tone, 'completed');
  });

  it('maps revoked/expired/pending', () => {
    assert.equal(delegationChip(base({ state: 'revoked', parentStatus: 'revoked' })).shorthand, 'revoked');
    assert.equal(delegationChip(base({ state: 'expired', parentStatus: 'expired' })).shorthand, 'expired');
    assert.equal(
      delegationChip(base({ state: 'pending_school_approval', parentStatus: 'pending' })).label,
      'School approval needed',
    );
  });

  it('builds opaque delegate path', () => {
    assert.equal(delegatePassPath('synth-claim-jordan'), '/d/synth-claim-jordan');
  });
});
