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

describe('domain outcome labels (exact Parent Today chip parity)', () => {
  it('matches Parent Today for ready_for_pickup', () => {
    expect(domainOutcomeLabel('ready_for_pickup')).toBe('Ready for pickup');
  });

  it('matches Parent Today for release_authorized', () => {
    expect(domainOutcomeLabel('release_authorized')).toBe('Release authorized');
  });

  it('matches Parent Today for handed_over', () => {
    expect(domainOutcomeLabel('handed_over')).toBe('Handed over');
  });
});

describe('dismissalOutcomeView / formatOutcomeSummary', () => {
  it('Jordan Enhanced seed: ready_for_pickup → Ready for pickup / in-progress', () => {
    const v = dismissalOutcomeView({ state: 'ready_for_pickup', releaseCommitId: null });
    expect(v.broad).toBe('in-progress');
    expect(v.broadLabel).toBe('Pickup in progress');
    expect(v.hasReleaseCommit).toBe(false);
    expect(v.domainLabel).toBe('Ready for pickup');
  });

  it('after authorize-release: Release authorized / in-progress', () => {
    const v = dismissalOutcomeView({
      state: 'release_authorized',
      releaseCommitId: 'rc-minted-at-handoff',
    });
    expect(v.broad).toBe('in-progress');
    expect(v.broadLabel).toBe('Pickup in progress');
    expect(v.domainLabel).toBe('Release authorized');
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

  it('after confirm-physical: Handed over / completed', () => {
    const v = dismissalOutcomeView({
      state: 'handed_over',
      releaseCommitId: 'rc-minted-at-handoff',
    });
    expect(v.broad).toBe('completed');
    expect(v.broadLabel).toBe('Completed');
    expect(v.domainLabel).toBe('Handed over');
    expect(v.tone).toBe('done');
  });
});

describe('P2-124 dispositions are not releases', () => {
  it('labels absent and dismissed_other_method as dispositions, not vehicle pickup releases', () => {
    expect(domainOutcomeLabel('absent')).toMatch(/disposition/i);
    expect(domainOutcomeLabel('absent')).toMatch(/not a vehicle pickup release/i);
    expect(domainOutcomeLabel('dismissed_other_method')).toMatch(/disposition/i);
    expect(domainOutcomeLabel('dismissed_other_method')).toMatch(/not collected/i);
    expect(domainOutcomeLabel('held')).toMatch(/not collected/i);
    expect(broadStatusLabel('other')).toMatch(/not a release/i);
  });
});
