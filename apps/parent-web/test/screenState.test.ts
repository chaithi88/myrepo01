import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  consequentialActionsDisabled,
  forcedStateFromSearch,
  resolveScreenState,
  STALE_BANNER,
} from '../src/lib/screenState';

describe('resolveScreenState', () => {
  it('prefers forced state', () => {
    assert.equal(
      resolveScreenState({
        loading: true,
        offline: true,
        denied: true,
        error: true,
        stale: true,
        forced: 'normal',
      }),
      'normal',
    );
  });

  it('orders loading > offline > denied > error > stale > normal', () => {
    assert.equal(
      resolveScreenState({
        loading: true,
        offline: true,
        denied: false,
        error: false,
        stale: false,
      }),
      'loading',
    );
    assert.equal(
      resolveScreenState({
        loading: false,
        offline: true,
        denied: true,
        error: true,
        stale: true,
      }),
      'offline',
    );
    assert.equal(
      resolveScreenState({
        loading: false,
        offline: false,
        denied: true,
        error: true,
        stale: true,
      }),
      'denied',
    );
    assert.equal(
      resolveScreenState({
        loading: false,
        offline: false,
        denied: false,
        error: true,
        stale: true,
      }),
      'error',
    );
    assert.equal(
      resolveScreenState({
        loading: false,
        offline: false,
        denied: false,
        error: false,
        stale: true,
      }),
      'stale',
    );
  });
});

describe('stale banner behavior', () => {
  it('matches design-doc stale copy and soft-disables actions', () => {
    assert.equal(STALE_BANNER.title, "Today's plan may be out of date");
    assert.match(STALE_BANNER.body, /Refresh/i);
    assert.equal(consequentialActionsDisabled('stale'), true);
    assert.equal(consequentialActionsDisabled('normal'), false);
  });
});

describe('forcedStateFromSearch', () => {
  it('parses forceState', () => {
    assert.equal(forcedStateFromSearch('?forceState=stale'), 'stale');
    assert.equal(forcedStateFromSearch('?forceState=nope'), null);
  });
});
