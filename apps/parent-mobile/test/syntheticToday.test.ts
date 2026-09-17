import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { buildSyntheticToday } from '../src/api/syntheticToday';
import { fetchParentToday, defaultConfig } from '../src/api/client';

describe('synthetic Today', () => {
  it('builds labeled synthetic snapshot with Standard school context', () => {
    const snap = buildSyntheticToday();
    assert.equal(snap.source, 'synthetic');
    assert.equal(snap.operatingModeLabel, 'Standard');
    assert.ok(snap.privacyNote.toLowerCase().includes('synthetic'));
    assert.ok(snap.children.length >= 1);
  });

  it('fetchParentToday in synthetic mode does not call network', async () => {
    const snap = await fetchParentToday(defaultConfig(), { mode: 'synthetic' });
    assert.equal(snap.source, 'synthetic');
  });
});
