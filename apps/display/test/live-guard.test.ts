import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { resolveDisplayLiveBase } from './liveGuard';

describe('P2-098 live guard (never the demo)', () => {
  it('refuses unset / empty', () => {
    assert.throws(() => resolveDisplayLiveBase(undefined), /unset/);
    assert.throws(() => resolveDisplayLiveBase('  '), /unset/);
  });
  it('refuses :4000 and :3002 on loopback hosts', () => {
    for (const u of ['http://127.0.0.1:4000', 'http://localhost:3002', 'http://[::1]:4000/x', 'http://0.0.0.0:3002']) {
      assert.throws(() => resolveDisplayLiveBase(u), /demo port/, u);
    }
  });
  it('accepts a temp port', () => {
    assert.equal(resolveDisplayLiveBase('http://127.0.0.1:4298/'), 'http://127.0.0.1:4298');
  });
  it('refuses junk', () => {
    assert.throws(() => resolveDisplayLiveBase('not a url'), /not a URL/);
    assert.throws(() => resolveDisplayLiveBase('ftp://127.0.0.1:4298'), /protocol/);
  });
});
