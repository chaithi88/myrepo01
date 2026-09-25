import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { parentViewDismissalLabel, suggestsEnhancedMode } from '../src/lib/dismissalLabels.ts';

describe('parentViewDismissalLabel', () => {
  it('maps Enhanced chain labels for Parent/RCC parity', () => {
    assert.equal(parentViewDismissalLabel('ready_for_pickup'), 'Ready for pickup');
    assert.equal(parentViewDismissalLabel('release_authorized'), 'Release authorized');
    assert.equal(parentViewDismissalLabel('handed_over'), 'Handed over');
  });

  it('flags Enhanced-relevant states', () => {
    assert.equal(suggestsEnhancedMode('release_authorized'), true);
    assert.equal(suggestsEnhancedMode('expected'), false);
  });
});
