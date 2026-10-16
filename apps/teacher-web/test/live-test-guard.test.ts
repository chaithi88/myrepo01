import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { LiveTestGuardError, resolveLiveApiBase } from './liveTestGuard';

const throwsGuard = (v: string | undefined, re?: RegExp) =>
  assert.throws(() => resolveLiveApiBase(v), (e: unknown) => e instanceof LiveTestGuardError && (!re || re.test((e as Error).message)));

describe('P2-085u live-test guard', () => {
  it('unset / undefined / null throw', () => {
    throwsGuard(undefined, /unset or empty/);
    assert.throws(() => resolveLiveApiBase(null), LiveTestGuardError);
  });
  it('empty and whitespace throw', () => {
    throwsGuard('', /unset or empty/);
    throwsGuard('   ', /unset or empty/);
  });
  for (const host of ['localhost', '127.0.0.1', '0.0.0.0', '[::1]', 'LOCALHOST']) {
    it(`:4000 on ${host} throws`, () => {
      throwsGuard(`http://${host}:4000`, /demo port 4000/);
      throwsGuard(`http://${host}:4000/`, /demo port 4000/);
    });
    it(`:3002 on ${host} throws`, () => throwsGuard(`http://${host}:3002`, /demo port 3002/));
  }
  it('https and path variants of :4000 still throw', () => {
    throwsGuard('https://127.0.0.1:4000/v1');
  });
  it('invalid URL and non-http throw', () => {
    throwsGuard('127.0.0.1:4285', /http|valid/);
    throwsGuard('not a url', /valid URL/);
    throwsGuard('ftp://127.0.0.1:4285', /http/);
  });
  it('parsed, not substring: allowed temp ports with 4000/3002 in other parts pass', () => {
    assert.equal(resolveLiveApiBase('http://127.0.0.1:4285/'), 'http://127.0.0.1:4285');
    assert.equal(resolveLiveApiBase('http://localhost:40001'), 'http://localhost:40001');
    assert.equal(resolveLiveApiBase('http://127.0.0.1:14000'), 'http://127.0.0.1:14000');
    assert.equal(resolveLiveApiBase('http://[::1]:4286/p3002'), 'http://[::1]:4286/p3002');
    assert.equal(resolveLiveApiBase(' http://127.0.0.1:4285 '), 'http://127.0.0.1:4285');
  });
});
