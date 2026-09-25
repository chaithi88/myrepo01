import { describe, expect, it } from 'vitest';
import {
  broadStatusLabel,
  dismissalOutcomeView,
  domainOutcomeLabel,
  formatOutcomeSummary,
  mapDismissalToBroad,
} from './dismissalOutcome.js';

describe('mapDismissalToBroad (Parent-aligned)', () => {
  it('maps staging / ready / release_authorized → in-progress', () => {
    expect(mapDismissalToBroad('staging_requested')).toBe('in-progress');
    expect(mapDismissalToBroad('staging_acknowledged')).toBe('in-progress');
    expect(mapDismissalToBroad('ready_for_pickup')).toBe('in-progress');
    expect(mapDismissalToBroad('release_authorized')).toBe('in-progress');
  });

  it('maps handed_over → completed', () => {
    expect(mapDismissalToBroad('handed_over')).toBe('completed');
  });

  it('maps expected / held / other terminals', () => {
    expect(mapDismissalToBroad('expected')).toBe('expected');
    expect(mapDismissalToBroad('held')).toBe('held');
    expect(mapDismissalToBroad('absent')).toBe('other');
    expect(mapDismissalToBroad('dismissed_other_method')).toBe('other');
    expect(mapDismissalToBroad(null)).toBe(null);
    expect(mapDismissalToBroad(undefined)).toBe(null);
  });
});

describe('Parent broad labels', () => {
  it('matches ChildCard wording for in-progress and completed', () => {
    expect(broadStatusLabel('in-progress')).toBe('Pickup in progress');
    expect(broadStatusLabel('completed')).toBe('Completed');
    expect(broadStatusLabel('held')).toBe('Held');
    expect(broadStatusLabel('expected')).toBe('Expected');
  });
});

describe('domain outcome labels (authorized ≠ handed_over ≠ staging)', () => {
  it('ready_for_pickup is staging only', () => {
    const label = domainOutcomeLabel('ready_for_pickup');
    expect(label.toLowerCase()).toContain('staging');
    expect(label.toLowerCase()).toContain('not handoff');
  });

  it('release_authorized is authorized release', () => {
    expect(domainOutcomeLabel('release_authorized')).toBe('Authorized release');
  });

  it('handed_over is physical handoff confirmed', () => {
    expect(domainOutcomeLabel('handed_over')).toBe('Physical handoff confirmed');
  });
});

describe('dismissalOutcomeView / formatOutcomeSummary', () => {
  it('Jordan Enhanced seed: ready_for_pickup → in-progress, not handoff', () => {
    const v = dismissalOutcomeView({ state: 'ready_for_pickup', releaseCommitId: null });
    expect(v.broad).toBe('in-progress');
    expect(v.broadLabel).toBe('Pickup in progress');
    expect(v.hasReleaseCommit).toBe(false);
    expect(v.domainLabel).toMatch(/staging only/i);
  });

  it('after authorize-release: release_authorized + commit → in-progress', () => {
    const v = dismissalOutcomeView({
      state: 'release_authorized',
      releaseCommitId: 'rc-minted-at-handoff',
    });
    expect(v.broad).toBe('in-progress');
    expect(v.broadLabel).toBe('Pickup in progress');
    expect(v.domainLabel).toBe('Authorized release');
    expect(v.hasReleaseCommit).toBe(true);
    expect(formatOutcomeSummary({
      state: 'release_authorized',
      releaseCommitId: 'rc-minted-at-handoff',
    })).toContain('release_authorized');
    expect(formatOutcomeSummary({
      state: 'release_authorized',
      releaseCommitId: 'rc-minted-at-handoff',
    })).toContain('Pickup in progress');
  });

  it('after confirm-physical: handed_over → completed', () => {
    const v = dismissalOutcomeView({
      state: 'handed_over',
      releaseCommitId: 'rc-minted-at-handoff',
    });
    expect(v.broad).toBe('completed');
    expect(v.broadLabel).toBe('Completed');
    expect(v.domainLabel).toBe('Physical handoff confirmed');
    expect(v.tone).toBe('done');
  });
});
