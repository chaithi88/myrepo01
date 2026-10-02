import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  ACTOR_KEY,
  LEGACY_BEARER_KEY,
  MemoryTokenStore,
  SCHOOL_KEY,
  SecureStoreTokenStore,
  SESSION_LABEL,
  createTokenStore,
  redactBearer,
  type TokenSession,
} from '../src/auth/tokenStore';

const AVERY = '33333333-3333-4333-8333-333333333306';
const OAK = '22222222-2222-4222-8222-222222222201';

describe('MemoryTokenStore', () => {
  it('stores actor and school only — no bearer field (SEC-016)', async () => {
    const store = new MemoryTokenStore();
    assert.equal(store.backend, 'memory');
    assert.equal(await store.getSession(), null);

    const session = await store.setSession(AVERY, OAK);
    assert.equal(session.label, SESSION_LABEL);
    assert.equal(session.actorId, AVERY);
    assert.equal(session.schoolId, OAK);
    assert.equal('bearerToken' in session, false);

    const again = await store.getSession();
    assert.equal(again?.actorId, AVERY);
    assert.equal(again?.schoolId, OAK);
    assert.equal(again && 'bearerToken' in again, false);

    await store.clearSession();
    assert.equal(await store.getSession(), null);
  });

  it('rejects empty actor/school', async () => {
    const store = new MemoryTokenStore();
    await assert.rejects(() => store.setSession('', 'school'), /required/);
    await assert.rejects(() => store.setSession('actor', '  '), /required/);
  });
});

describe('SecureStoreTokenStore (stub SecureStore)', () => {
  function fakeStore(seed?: Record<string, string>) {
    const map = new Map<string, string>(Object.entries(seed ?? {}));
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
    return { map, fake };
  }

  it('persists actor and school, never the bearer key', async () => {
    const { map, fake } = fakeStore({
      [LEGACY_BEARER_KEY]: 'raw-user-id-or-jwt-must-be-dropped',
    });
    const store = new SecureStoreTokenStore(fake);
    assert.equal(store.backend, 'secure-store');
    const session: TokenSession = await store.setSession('actor-1', 'school-1');
    assert.equal(session.label, SESSION_LABEL);
    assert.equal(session.actorId, 'actor-1');
    const got = await store.getSession();
    assert.equal(got?.actorId, 'actor-1');
    assert.equal(got?.schoolId, 'school-1');
    assert.equal(map.has(LEGACY_BEARER_KEY), false);
    assert.equal(map.get(ACTOR_KEY), 'actor-1');
    assert.equal(map.get(SCHOOL_KEY), 'school-1');
    const serialized = [...map.values()].join(' ');
    assert.equal(serialized.includes('raw-user-id-or-jwt'), false);
    assert.equal(/eyJ/.test(serialized), false);
    await store.clearSession();
    assert.equal(await store.getSession(), null);
    assert.equal(map.size, 0);
  });

  it('ignores a leftover bearer key when actor id is absent', async () => {
    const { fake } = fakeStore({ [LEGACY_BEARER_KEY]: AVERY });
    const store = new SecureStoreTokenStore(fake);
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
    const msg = redactBearer('Today API 401: Bearer eyJhbGciOiJIUzI1NiJ9.payload.sig denied');
    assert.match(msg, /Bearer \[REDACTED\]/);
    assert.equal(msg.includes('eyJ'), false);
  });
});
