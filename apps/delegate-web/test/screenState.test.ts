import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { resolveScreenState, STALE_BANNER } from '../src/lib/screenState';

describe('resolveScreenState', () => {
  it('orders loading > offline > denied > error > stale > normal', () => {
    assert.equal(
      resolveScreenState({
        loading: true,
        offline: true,
        error: true,
        stale: true,
        outcome: 'denied',
      }),
      'loading',
    );
    assert.equal(
      resolveScreenState({
        loading: false,
        offline: true,
        error: true,
        stale: true,
        outcome: 'denied',
      }),
      'offline',
    );
    assert.equal(
      resolveScreenState({
        loading: false,
        offline: false,
        error: true,
        stale: true,
        outcome: 'denied',
      }),
      'denied',
    );
    assert.equal(
      resolveScreenState({
        loading: false,
        offline: false,
        error: true,
        stale: true,
        outcome: 'eligible',
      }),
      'error',
    );
    assert.equal(
      resolveScreenState({
        loading: false,
        offline: false,
        error: false,
        stale: true,
        outcome: 'eligible',
      }),
      'stale',
    );
    assert.equal(
      resolveScreenState({
        loading: false,
        offline: false,
        error: false,
        stale: false,
        outcome: 'eligible',
      }),
      'normal',
    );
  });

  it('maps invalid to denied family', () => {
    assert.equal(
      resolveScreenState({
        loading: false,
        offline: false,
        error: false,
        stale: false,
        outcome: 'invalid',
      }),
      'denied',
    );
  });

  it('stale banner mentions refresh', () => {
    assert.match(STALE_BANNER.body, /Refresh/i);
  });
});
