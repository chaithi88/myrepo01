import { describe, expect, it } from 'vitest';
import { forcedStateFromSearch, resolveScreenState } from './screenState.js';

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

describe('forcedStateFromSearch', () => {
  it('parses forceState query', () => {
    expect(forcedStateFromSearch('?forceState=stale')).toBe('stale');
    expect(forcedStateFromSearch('?forceState=nope')).toBeNull();
  });
});
