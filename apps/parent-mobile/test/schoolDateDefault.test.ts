/** P2-095: parent-mobile has no fixed/env default school date. */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { SEED_IDS, syntheticFixtureSchoolDate } from '../src/auth/demoActors';
import { buildSyntheticToday } from '../src/api/syntheticToday';
import { defaultConfig } from '../src/api/client';

describe('parent-mobile school date default (P2-095)', () => {
  it('no seedSchoolDate constant; defaultConfig has no date even if EXPO_PUBLIC_SCHOOL_DATE is set', () => {
    assert.equal('seedSchoolDate' in SEED_IDS, false);
    const prev = process.env.EXPO_PUBLIC_SCHOOL_DATE;
    process.env.EXPO_PUBLIC_SCHOOL_DATE = '2026-09-17';
    try {
      assert.equal(defaultConfig().schoolDate, undefined);
    } finally {
      if (prev === undefined) delete process.env.EXPO_PUBLIC_SCHOOL_DATE;
      else process.env.EXPO_PUBLIC_SCHOOL_DATE = prev;
    }
  });
  it('synthetic mock today follows the injected clock in its school zone (04:30Z → Oct 24 Chicago)', () => {
    const clock = () => new Date('2026-10-25T04:30:00Z');
    assert.equal(syntheticFixtureSchoolDate(clock()), '2026-10-24');
    assert.equal(buildSyntheticToday({ clock }).schoolDate, '2026-10-24');
    assert.equal(buildSyntheticToday({ schoolDate: '2026-11-02', clock }).schoolDate, '2026-11-02');
  });
});
