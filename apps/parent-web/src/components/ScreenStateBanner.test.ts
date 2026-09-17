import { describe, expect, it } from 'vitest';
import { STALE_BANNER } from '../lib/screenState.js';

/**
 * Banner copy contract (component renders these strings).
 * Full DOM render covered indirectly via App; this locks stale acceptance copy.
 */
describe('ScreenStateBanner stale contract', () => {
  it('stale title matches parentview-today.md', () => {
    expect(STALE_BANNER.title).toMatch(/out of date/i);
  });

  it('stale body requires Refresh guidance', () => {
    expect(STALE_BANNER.body).toMatch(/Refresh/i);
    expect(STALE_BANNER.body.toLowerCase()).toMatch(/soft-disabl/);
  });
});
