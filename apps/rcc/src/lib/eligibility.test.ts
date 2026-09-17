import { describe, expect, it } from 'vitest';
import type { BatchDto, DismissalDto } from '../api/types.js';
import {
  batchCanAuthorizeExit,
  batchCanHold,
  batchCanLock,
  batchCanStage,
  dismissalCanHold,
  dismissalCanRetain,
} from './eligibility.js';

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

  it('hold from mid-flow batch states', () => {
    expect(batchCanHold(batch('locked')).ok).toBe(true);
    expect(batchCanHold(batch('staging')).ok).toBe(true);
    expect(batchCanHold(batch('held')).ok).toBe(false);
    expect(batchCanHold(batch('closed')).ok).toBe(false);
  });

  it('exit requires staged batch and handed_over or retained students', () => {
    expect(batchCanAuthorizeExit(batch('staging'), [dismissal('staging_requested')]).ok).toBe(
      false,
    );
    expect(batchCanAuthorizeExit(batch('staging'), [dismissal('handed_over')]).ok).toBe(true);
    expect(
      batchCanAuthorizeExit(batch('staging'), [dismissal('dismissed_other_method')]).ok,
    ).toBe(true);
    expect(batchCanAuthorizeExit(batch('staging'), [dismissal('held')]).ok).toBe(false);
    expect(batchCanAuthorizeExit(batch('forming'), [dismissal('handed_over')]).ok).toBe(false);
  });

  it('dismissal hold/retain eligibility', () => {
    expect(dismissalCanHold(dismissal('staging_requested')).ok).toBe(true);
    expect(dismissalCanHold(dismissal('held')).ok).toBe(false);
    expect(dismissalCanRetain(dismissal('staging_requested')).ok).toBe(true);
    expect(dismissalCanRetain(dismissal('held')).ok).toBe(true);
    expect(dismissalCanRetain(dismissal('handed_over')).ok).toBe(false);
  });
});
