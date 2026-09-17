import { describe, expect, it } from 'vitest';
import type { BatchDto, DismissalDto } from '../api/types.js';
import { batchCanAuthorizeExit, batchCanLock, batchCanStage } from './eligibility.js';

const batch = (state: string, version = 2): BatchDto => ({
  batchId: 'b1',
  sessionId: 's1',
  schoolId: 'sch',
  laneId: 'lane-1',
  state,
  version,
  visitIds: ['v1'],
});

const dismissal = (state: string): DismissalDto => ({
  dismissalId: 'd1',
  sessionId: 's1',
  schoolId: 'sch',
  studentId: 'st1',
  visitId: 'v1',
  state,
  releaseCommitId: null,
  version: 1,
});

describe('batch eligibility (informational)', () => {
  it('lock only when forming', () => {
    expect(batchCanLock(batch('forming')).ok).toBe(true);
    expect(batchCanLock(batch('locked')).ok).toBe(false);
    expect(batchCanLock(batch('held')).ok).toBe(false);
  });

  it('stage only when locked', () => {
    expect(batchCanStage(batch('locked')).ok).toBe(true);
    expect(batchCanStage(batch('forming')).ok).toBe(false);
  });

  it('exit requires staged batch and handed_over students', () => {
    expect(batchCanAuthorizeExit(batch('staging'), [dismissal('staging_requested')]).ok).toBe(
      false,
    );
    expect(batchCanAuthorizeExit(batch('staging'), [dismissal('handed_over')]).ok).toBe(true);
    expect(batchCanAuthorizeExit(batch('staging'), [dismissal('held')]).ok).toBe(false);
    expect(batchCanAuthorizeExit(batch('forming'), [dismissal('handed_over')]).ok).toBe(false);
  });
});
