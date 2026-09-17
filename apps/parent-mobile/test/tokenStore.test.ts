import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  MemoryTokenStore,
  SecureStoreTokenStore,
  createTokenStore,
  redactBearer,
  type TokenSession,
} from '../src/auth/tokenStore';

describe('MemoryTokenStore', () => {
  it('stores labeled local-demo synthetic bearer', async () => {
    const store = new MemoryTokenStore();
    assert.equal(store.backend, 'memory');
    assert.equal(await store.getSession(), null);

    const session = await store.setSession(
      '33333333-3333-4333-8333-333333333306',
      '22222222-2222-4222-8222-222222222201',
    );
    assert.equal(session.label, 'local-demo-synthetic-bearer');
    assert.equal(session.bearerToken, '33333333-3333-4333-8333-333333333306');

    const again = await store.getSession();
    assert.deepEqual(again?.bearerToken, session.bearerToken);

    await store.clearSession();
    assert.equal(await store.getSession(), null);
  });

  it('rejects empty token/school', async () => {
    const store = new MemoryTokenStore();
    await assert.rejects(() => store.setSession('', 'school'), /required/);
    await assert.rejects(() => store.setSession('tok', '  '), /required/);
  });
});

describe('SecureStoreTokenStore (stub SecureStore)', () => {
  it('round-trips via fake SecureStore API', async () => {
    const map = new Map<string, string>();
    const fake = {
      async getItemAsync(key: string) {
        return map.has(key) ? map.get(key)! : null;
      },
      async setItemAsync(key: string, value: string) {
        map.set(key, value);
      },
      async deleteItemAsync(key: string) {
        map.delete(key);
      },
    };
    const store = new SecureStoreTokenStore(fake);
    assert.equal(store.backend, 'secure-store');
    const session: TokenSession = await store.setSession('actor-1', 'school-1');
    assert.equal(session.label, 'local-demo-synthetic-bearer');
    const got = await store.getSession();
    assert.equal(got?.bearerToken, 'actor-1');
    assert.equal(got?.schoolId, 'school-1');
    await store.clearSession();
    assert.equal(await store.getSession(), null);
  });
});

describe('createTokenStore', () => {
  it('falls back to memory in Node (no native SecureStore)', async () => {
    const store = await createTokenStore();
    assert.equal(store.backend, 'memory');
  });
});

describe('redactBearer', () => {
  it('redacts Bearer tokens in messages (SEC-015)', () => {
    const msg = redactBearer('Today API 401: Bearer 33333333-3333-4333-8333-333333333306 denied');
    assert.match(msg, /Bearer \[REDACTED\]/);
    assert.equal(msg.includes('33333333'), false);
  });
});
