import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  broadStatusLabel,
  domainOutcomeLabel,
  formatSharedDemoOutcome,
  mapDismissalToBroad,
} from '../src/lib/dismissalOutcome.ts';

describe('teacher-web dismissalOutcome (P2-023 / align P2-024)', () => {
  it('maps release_authorized → in-progress / Authorized release', () => {
    assert.equal(mapDismissalToBroad('release_authorized'), 'in-progress');
    assert.equal(broadStatusLabel('in-progress'), 'Pickup in progress');
    assert.equal(domainOutcomeLabel('release_authorized'), 'Authorized release');
  });

  it('maps handed_over → completed / Physical handoff confirmed', () => {
    assert.equal(mapDismissalToBroad('handed_over'), 'completed');
    assert.equal(broadStatusLabel('completed'), 'Completed');
    assert.equal(domainOutcomeLabel('handed_over'), 'Physical handoff confirmed');
  });

  it('ready_for_pickup is staging-only, not handoff', () => {
    assert.equal(mapDismissalToBroad('ready_for_pickup'), 'in-progress');
    assert.match(domainOutcomeLabel('ready_for_pickup'), /staging only/);
  });

  it('formatSharedDemoOutcome keeps consume ≠ physical', () => {
    const s = formatSharedDemoOutcome({
      state: 'handed_over',
      consumeCommitId: 'consume-aaaaaaaa',
      dismissalReleaseCommitId: 'release-bbbbbbbb',
    });
    assert.match(s, /handed_over/);
    assert.match(s, /Physical handoff confirmed/);
    assert.match(s, /Completed/);
    assert.match(s, /consume ≠ physical/);
  });
});
