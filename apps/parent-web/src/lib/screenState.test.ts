import { describe, expect, it } from 'vitest';
import {
  consequentialActionsDisabled,
  forcedStateFromSearch,
  resolveScreenState,
  STALE_BANNER,
} from './screenState.js';

describe('resolveScreenState', () => {
  it('prefers forced state', () => {
    expect(
      resolveScreenState({
        loading: true,
        offline: true,
        denied: true,
        error: true,
        stale: true,
        forced: 'normal',
      }),
    ).toBe('normal');
  });

  it('orders loading > offline > denied > error > stale > normal', () => {
    expect(
      resolveScreenState({
        loading: true,
        offline: true,
        denied: false,
        error: false,
        stale: false,
      }),
    ).toBe('loading');
    expect(
      resolveScreenState({
        loading: false,
        offline: true,
        denied: true,
        error: true,
        stale: true,
      }),
    ).toBe('offline');
    expect(
      resolveScreenState({
        loading: false,
        offline: false,
        denied: true,
        error: true,
        stale: true,
      }),
    ).toBe('denied');
    expect(
      resolveScreenState({
        loading: false,
        offline: false,
        denied: false,
        error: true,
        stale: true,
      }),
    ).toBe('error');
    expect(
      resolveScreenState({
        loading: false,
        offline: false,
        denied: false,
        error: false,
        stale: true,
      }),
    ).toBe('stale');
    expect(
      resolveScreenState({
        loading: false,
        offline: false,
        denied: false,
        error: false,
        stale: false,
      }),
    ).toBe('normal');
  });
});

describe('stale banner behavior', () => {
  it('exposes design-doc stale copy', () => {
    expect(STALE_BANNER.title).toBe("Today's plan may be out of date");
    expect(STALE_BANNER.body.toLowerCase()).toContain('refresh');
  });

  it('soft-disables consequential actions when stale', () => {
    expect(consequentialActionsDisabled('stale')).toBe(true);
    expect(consequentialActionsDisabled('offline')).toBe(true);
    expect(consequentialActionsDisabled('normal')).toBe(false);
  });
});

describe('forcedStateFromSearch', () => {
  it('parses forceState query', () => {
    expect(forcedStateFromSearch('?forceState=stale')).toBe('stale');
    expect(forcedStateFromSearch('?forceState=nope')).toBeNull();
  });
});
