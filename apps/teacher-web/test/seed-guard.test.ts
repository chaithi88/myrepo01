import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createServer } from 'node:net';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import {
  ApiTargetGuardError,
  ApiUnreachableError,
  assertApiReachable,
  resolveSeedTarget,
} from '../src/lib/apiTargetGuard';

const here = path.dirname(fileURLToPath(import.meta.url));
const appDir = path.resolve(here, '..');
const refused = (env: Record<string, string | undefined>, argv: string[], re: RegExp) =>
  assert.throws(() => resolveSeedTarget(env, argv), (e: unknown) => e instanceof ApiTargetGuardError && re.test((e as Error).message));

async function unusedPort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const s = createServer();
    s.once('error', reject);
    s.listen(0, '127.0.0.1', () => {
      const p = (s.address() as { port: number }).port;
      s.close(() => resolve(p));
    });
  });
}

describe('P2-085v seed guard (logic only — never contacts the demo)', () => {
  it('no URL fails (unset, empty, empty --base-url)', () => {
    refused({}, [], /unset or empty/);
    refused({ NEXT_PUBLIC_API_BASE_URL: '' }, [], /unset or empty/);
    refused({ NEXT_PUBLIC_API_BASE_URL: '   ' }, [], /unset or empty/);
    refused({}, ['--base-url='], /unset or empty/);
    refused({}, ['--base-url'], /unset or empty/);
  });
  for (const host of ['localhost', '127.0.0.1', '0.0.0.0', '[::1]']) {
    for (const port of [4000, 3002]) {
      it(`demo ${host}:${port} without opt-in fails`, () => {
        refused({ NEXT_PUBLIC_API_BASE_URL: `http://${host}:${port}` }, [], new RegExp(`demo port ${port}.*Refusing to seed`));
        refused({}, [`--base-url=http://${host}:${port}`], /Refusing to seed/);
      });
    }
  }
  it('opt-in other than exactly "1" does not allow', () => {
    refused({ NEXT_PUBLIC_API_BASE_URL: 'http://127.0.0.1:4000', RIDEGUARD_ALLOW_DEMO_SEED: 'true' }, [], /Refusing/);
    refused({ NEXT_PUBLIC_API_BASE_URL: 'http://127.0.0.1:4000', RIDEGUARD_ALLOW_DEMO_SEED: '0' }, [], /Refusing/);
  });
  it('explicit opt-in (env=1 or --allow-demo-seed) allows the demo target (logic only)', () => {
    const a = resolveSeedTarget({ NEXT_PUBLIC_API_BASE_URL: 'http://127.0.0.1:4000/', RIDEGUARD_ALLOW_DEMO_SEED: '1' }, []);
    assert.deepEqual(a, { base: 'http://127.0.0.1:4000', allowDemo: true, source: 'env' });
    const b = resolveSeedTarget({}, ['--base-url', 'http://localhost:4000', '--allow-demo-seed']);
    assert.deepEqual(b, { base: 'http://localhost:4000', allowDemo: true, source: 'flag' });
  });
  it('temp port passes; --base-url wins over env', () => {
    assert.deepEqual(resolveSeedTarget({ NEXT_PUBLIC_API_BASE_URL: 'http://127.0.0.1:4287' }, []), {
      base: 'http://127.0.0.1:4287', allowDemo: false, source: 'env',
    });
    assert.equal(
      resolveSeedTarget({ NEXT_PUBLIC_API_BASE_URL: 'http://127.0.0.1:4000' }, ['--base-url=http://127.0.0.1:4288']).base,
      'http://127.0.0.1:4288',
    );
  });
  it('invalid URL fails', () => refused({}, ['--base-url=127.0.0.1:4287'], /http|valid/));
});

describe('P2-085v live test reachability (fail, never skip)', () => {
  it('assertApiReachable rejects connection refused on an unused port', async () => {
    const p = await unusedPort();
    await assert.rejects(assertApiReachable(`http://127.0.0.1:${p}`, { timeoutMs: 2000 }), (e: unknown) =>
      e instanceof ApiUnreachableError && /unreachable \(ECONNREFUSED/.test((e as Error).message));
  });
  it('rejects timeout, non-2xx and ok!=true health (stub fetch)', async () => {
    const hang: typeof fetch = (_u, init) =>
      new Promise((_r, rej) => {
        const keepAlive = setTimeout(() => {}, 10_000); // AbortSignal.timeout is unref'd
        init?.signal?.addEventListener('abort', () => {
          clearTimeout(keepAlive);
          rej(init.signal!.reason);
        });
      });
    await assert.rejects(assertApiReachable('http://x', { timeoutMs: 50, fetchImpl: hang }), /timed out after 50ms/);
    const s500: typeof fetch = async () => new Response(JSON.stringify({ ok: true }), { status: 500 });
    await assert.rejects(assertApiReachable('http://x', { fetchImpl: s500 }), /status 500/);
    const notOk: typeof fetch = async () => new Response(JSON.stringify({ ok: false }), { status: 200 });
    await assert.rejects(assertApiReachable('http://x', { fetchImpl: notOk }), /health failed/);
    const html: typeof fetch = async () => new Response('<html>', { status: 200 });
    await assert.rejects(assertApiReachable('http://x', { fetchImpl: html }), ApiUnreachableError);
    const good: typeof fetch = async () => new Response(JSON.stringify({ ok: true }), { status: 200 });
    await assertApiReachable('http://x', { fetchImpl: good });
  });
  it('integration-live.test.ts exits non-zero (no SKIP) against an unused port', async () => {
    const p = await unusedPort();
    const r = spawnSync(process.execPath, ['--import', 'tsx', '--test', 'test/integration-live.test.ts'], {
      cwd: appDir,
      // strip NODE_TEST_CONTEXT so the child runs as a top-level node --test
      env: { ...Object.fromEntries(Object.entries(process.env).filter(([k]) => k !== 'NODE_TEST_CONTEXT')), NEXT_PUBLIC_API_BASE_URL: `http://127.0.0.1:${p}` },
      encoding: 'utf8',
      timeout: 60_000,
    });
    const out = `${r.stdout}\n${r.stderr}`;
    assert.notEqual(r.status, 0, out);
    assert.match(out, /ApiUnreachableError|unreachable \(ECONNREFUSED/);
    assert.doesNotMatch(out, /SKIP live integration/);
    // Node >= 23 defaults to the spec reporter ('ℹ pass 0') even when piped; older Node used TAP ('# pass 0').
    assert.match(out, /(?:#|ℹ) pass 0\b/);
  });
});
