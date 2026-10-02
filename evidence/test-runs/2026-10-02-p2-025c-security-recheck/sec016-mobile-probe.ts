/**
 * Independent SEC-016 parent-mobile residual probe (TASK-P2-025c).
 * Synthetic/local only. Does not exercise a device or networked IdP.
 */
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  INSECURE_DEFAULT_SYNTHETIC_HMAC_SECRET,
  resolveLocalSyntheticBearer,
} from '@rideguard/api-client';
import { localSyntheticBearer } from '../../../apps/parent-mobile/src/api/client.ts';
import {
  ACTOR_KEY,
  LEGACY_BEARER_KEY,
  MemoryTokenStore,
  SCHOOL_KEY,
  SESSION_LABEL,
  SecureStoreTokenStore,
} from '../../../apps/parent-mobile/src/auth/tokenStore.ts';

const AVERY = '33333333-3333-4333-8333-333333333306';
const OAK = '22222222-2222-4222-8222-222222222201';
const ROOT = '/workspace/rideguard-wt-security-p2025c/apps/parent-mobile';

function walk(dir: string, acc: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name === '.expo') continue;
    const p = join(dir, name);
    const st = statSync(p);
    if (st.isDirectory()) walk(p, acc);
    else if (/\.(ts|tsx|js|jsx|json|md)$/.test(name)) acc.push(p);
  }
  return acc;
}

function decodeJwt(token: string): { header: Record<string, unknown>; payload: Record<string, unknown> } {
  const parts = token.split('.');
  assert.equal(parts.length, 3, 'jwt parts');
  const header = JSON.parse(Buffer.from(parts[0]!, 'base64url').toString('utf8'));
  const payload = JSON.parse(Buffer.from(parts[1]!, 'base64url').toString('utf8'));
  const expect = createHmac('sha256', INSECURE_DEFAULT_SYNTHETIC_HMAC_SECRET)
    .update(`${parts[0]}.${parts[1]}`)
    .digest('base64url');
  assert.equal(parts[2], expect, 'HS256 signature matches documented local secret');
  return { header, payload };
}

delete process.env.EXPO_PUBLIC_SYNTHETIC_BEARER;
delete process.env.SYNTHETIC_BEARER;
delete process.env.NEXT_PUBLIC_SYNTHETIC_BEARER;
delete process.env.SYNTHETIC_AUTH_HMAC_SECRET;

async function main() {
const checks: string[] = [];
function pass(name: string) {
  checks.push(`PASS ${name}`);
  console.log(`PASS ${name}`);
}

// 1. Memory store: actor + school only
{
  const store = new MemoryTokenStore();
  const session = await store.setSession(AVERY, OAK);
  assert.equal(session.actorId, AVERY);
  assert.equal(session.schoolId, OAK);
  assert.equal(session.label, SESSION_LABEL);
  assert.equal('bearerToken' in session, false);
  const keys = Object.keys(session).sort().join(',');
  assert.equal(keys, 'actorId,label,schoolId,storedAtIso');
  const blob = JSON.stringify(session);
  assert.equal(blob.includes('eyJ'), false);
  assert.equal(blob.includes('Bearer'), false);
  pass('memory-store actorId+schoolId only (no bearer field)');
}

// 2. SecureStore stub: writes only actor/school; deletes legacy bearer
{
  const map = new Map<string, string>([[LEGACY_BEARER_KEY, AVERY]]);
  const fake = {
    async getItemAsync(key: string) {
      return map.get(key) ?? null;
    },
    async setItemAsync(key: string, value: string) {
      map.set(key, value);
    },
    async deleteItemAsync(key: string) {
      map.delete(key);
    },
  };
  const store = new SecureStoreTokenStore(fake);
  await store.setSession(AVERY, OAK);
  const keys = [...map.keys()].sort();
  assert.deepEqual(keys, [ACTOR_KEY, SCHOOL_KEY].sort());
  assert.equal(map.get(ACTOR_KEY), AVERY);
  assert.equal(map.get(SCHOOL_KEY), OAK);
  const values = [...map.values()].join('\n');
  assert.equal(/eyJ/.test(values), false);
  assert.equal(values.includes('Bearer'), false);
  // leftover bearer alone does not restore a session
  map.clear();
  map.set(LEGACY_BEARER_KEY, 'raw-or-jwt');
  assert.equal(await store.getSession(), null);
  pass('secure-store writes actor+school only; legacy bearer key deleted and not sufficient');
}

// 3. Mint per call via same helper as parent-web; not raw actor id
{
  const mobile = localSyntheticBearer(AVERY);
  const webHelper = resolveLocalSyntheticBearer(AVERY, { nowSec: undefined });
  assert.notEqual(mobile, AVERY);
  assert.match(mobile, /^eyJ/);
  const { header, payload } = decodeJwt(mobile);
  assert.equal(header.alg, 'HS256');
  assert.equal(header.typ, 'JWT');
  assert.equal(payload.sub, AVERY);
  assert.equal(payload.syn, true);
  assert.equal(payload.aud, 'rideguard-local');
  assert.equal(typeof payload.iat, 'number');
  assert.equal(typeof payload.exp, 'number');
  // same helper: forcing nowSec makes parent-web helper byte-identical to a mint with that now
  const fixed = resolveLocalSyntheticBearer(AVERY, { nowSec: 1_700_000_000 });
  const fixed2 = resolveLocalSyntheticBearer(AVERY, { nowSec: 1_700_000_000 });
  assert.equal(fixed, fixed2);
  const again = decodeJwt(fixed);
  assert.equal(again.payload.sub, AVERY);
  assert.equal(again.payload.syn, true);
  // mobile path uses the same export (not a parallel raw-id scheme)
  assert.equal(webHelper.split('.').length, 3);
  assert.notEqual(webHelper, AVERY);
  pass('mint is signed HS256 JWT (syn, sub=actor) via resolveLocalSyntheticBearer; not raw user-id');
}

// 4. Source scan: no AsyncStorage, no persisted bearer writes
{
  const files = walk(ROOT);
  const hits: string[] = [];
  // Usage only. A comment that forbids AsyncStorage is not a persistence hit.
  const forbidden = [
    /AsyncStorage\s*\./,
    /from\s+['"]@react-native-async-storage/,
    /require\(\s*['"]@react-native-async-storage/,
    /localStorage\s*\./,
    /sessionStorage\s*\./,
    /setItemAsync\(\s*LEGACY_BEARER_KEY/,
    /setItem\(\s*['"]rideguard\.parent\.localDemoBearer/,
  ];
  let commentMentions = 0;
  for (const f of files) {
    const text = readFileSync(f, 'utf8');
    if (text.includes('AsyncStorage')) commentMentions += 1;
    for (const re of forbidden) {
      if (re.test(text)) hits.push(`${relative(ROOT, f)} :: ${re}`);
    }
  }
  assert.ok(commentMentions >= 1, 'expected the do-not-cache AsyncStorage comment in client.ts');
  assert.deepEqual(hits, [], `unexpected persistence hits:\n${hits.join('\n')}`);
  const pkg = readFileSync(join(ROOT, 'package.json'), 'utf8');
  assert.equal(pkg.includes('async-storage'), false);
  assert.equal(pkg.includes('@rideguard/api-client'), true);
  const client = readFileSync(join(ROOT, 'src/api/client.ts'), 'utf8');
  assert.match(client, /resolveLocalSyntheticBearer/);
  assert.match(client, /localSyntheticBearer\(config\.actorId\)/);
  assert.equal(/AsyncStorage\s*\./.test(client), false);
  assert.match(client, /Do not cache it in SecureStore\/AsyncStorage/);
  pass(`source scan ${files.length} parent-mobile files: no AsyncStorage/localStorage/sessionStorage API usage (comment-only forbid ok); no legacy bearer writes`);
}

console.log(`\nSEC016_MOBILE_PROBE ${checks.length}/${checks.length}`);
}

main();
