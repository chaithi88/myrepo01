/**
 * AB-PD-11 — Referer / service-worker / analytics token leakage (TASK-P2-028).
 * Static + unit asserts always run. Browser header assert: see tests/e2e/specs/ab-pd-11-delegate-headers.spec.ts
 * Synthetic only. Does not claim production CSP/OIDC.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { readFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  SERVICE_WORKER_FORBIDDEN,
  assertServiceWorkerRegistrationForbidden,
  ensureNoServiceWorker,
} from '../../apps/delegate-web/src/lib/noServiceWorker.ts';

const root = join(dirname(fileURLToPath(import.meta.url)), '../..');

function read(rel: string): string {
  return readFileSync(join(root, rel), 'utf8');
}

describe('AB-PD-11 Referer / SW / analytics (code checklist)', () => {
  it('delegate-web next.config sets Referrer-Policy no-referrer + Cache-Control no-store on /d/*', () => {
    const cfg = read('apps/delegate-web/next.config.mjs');
    assert.match(cfg, /Referrer-Policy/);
    assert.match(cfg, /no-referrer/);
    assert.match(cfg, /\/d\/:path\*/);
    assert.match(cfg, /no-store/);
  });

  it('root + token layouts declare referrer no-referrer; titles omit claim token / student name', () => {
    const rootLayout = read('apps/delegate-web/src/app/layout.tsx');
    assert.match(rootLayout, /no-referrer/);
    assert.doesNotMatch(rootLayout, /synth-claim|Jordan|Avery/i);

    const tokenLayout = read('apps/delegate-web/src/app/d/[token]/layout.tsx');
    assert.match(tokenLayout, /no-referrer/);
    assert.match(tokenLayout, /Pickup Pass/i);
    assert.doesNotMatch(tokenLayout, /synth-claim/);
  });

  it('SERVICE_WORKER_FORBIDDEN; ensureNoServiceWorker never registers', async () => {
    assert.equal(SERVICE_WORKER_FORBIDDEN, true);
    assert.doesNotThrow(() => assertServiceWorkerRegistrationForbidden());
    const result = await ensureNoServiceWorker();
    assert.equal(result.registeredNew, false);
  });

  it('no analytics / ads / third-party trackers in delegate-web src', () => {
    const files = [
      'apps/delegate-web/src/app/layout.tsx',
      'apps/delegate-web/src/app/page.tsx',
      'apps/delegate-web/src/app/d/[token]/layout.tsx',
      'apps/delegate-web/src/app/d/[token]/page.tsx',
    ];
    const banned = /gtag\(|googletagmanager|google-analytics|plausible|segment\.com|mixpanel|hotjar|facebook\.net|doubleclick/i;
    for (const f of files) {
      if (!existsSync(join(root, f))) continue;
      const body = read(f);
      assert.doesNotMatch(body, banned, f);
      // no third-party script tags in layouts
      assert.doesNotMatch(body, /<script[^>]+src=["']https?:\/\//i, f);
    }
    const readme = read('apps/delegate-web/README.md');
    assert.match(readme, /No ads|analytics/i);
  });

  it('cloud claim client uses cache: no-store for mint/validate paths', () => {
    const client = read('apps/delegate-web/src/api/cloudClaimClient.ts');
    assert.match(client, /cache:\s*['"]no-store['"]/);
  });
});
