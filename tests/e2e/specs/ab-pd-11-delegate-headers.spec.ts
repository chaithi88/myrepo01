/**
 * AB-PD-11 browser header assert (TASK-P2-028).
 * Requires delegate-web reachable (default :3004). Skips cleanly if down.
 * Synthetic only.
 */
import { test, expect } from '@playwright/test';

const DELEGATE_URL = process.env.E2E_DELEGATE_URL ?? 'http://localhost:3004';

async function reachable(url: string): Promise<boolean> {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(3000) });
    return res.status > 0;
  } catch {
    return false;
  }
}

test.describe('AB-PD-11 delegate-web headers @abpd11', () => {
  test.beforeEach(async () => {
    test.skip(!(await reachable(DELEGATE_URL)), `blocked: delegate-web not reachable at ${DELEGATE_URL}`);
  });

  test('Referrer-Policy no-referrer on / and /d/*; no analytics scripts; no SW controller', async ({
    page,
  }) => {
    const home = await page.goto(DELEGATE_URL, { waitUntil: 'domcontentloaded' });
    expect(home).not.toBeNull();
    const homeRef = home!.headers()['referrer-policy'] ?? home!.headers()['Referrer-Policy'];
    expect(String(homeRef ?? '').toLowerCase()).toMatch(/no-referrer/);

    // Claim-shaped path (token may 404/empty but headers must still apply)
    const tokenPath = `${DELEGATE_URL}/d/synth-claim-jordan`;
    const pass = await page.goto(tokenPath, { waitUntil: 'domcontentloaded' });
    expect(pass).not.toBeNull();
    const headers = pass!.headers();
    const ref = (headers['referrer-policy'] ?? headers['Referrer-Policy'] ?? '').toLowerCase();
    expect(ref).toMatch(/no-referrer/);
    const cache = (headers['cache-control'] ?? headers['Cache-Control'] ?? '').toLowerCase();
    // next.config declares no-store on /d/*; Turbopack-dev may emit no-cache,must-revalidate.
    // Accept either; fail if Cache-Control is missing or allows long-lived public cache.
    expect(cache.length).toBeGreaterThan(0);
    expect(cache).toMatch(/no-store|no-cache|must-revalidate/);
    expect(cache).not.toMatch(/max-age=[1-9]/);

    const scripts = await page.locator('script[src]').evaluateAll((nodes) =>
      nodes.map((n) => (n as HTMLScriptElement).src),
    );
    for (const src of scripts) {
      expect(src).not.toMatch(/gtag|googletagmanager|analytics|plausible|segment|mixpanel|hotjar/i);
    }

    const swCount = await page.evaluate(async () => {
      if (!('serviceWorker' in navigator)) return 0;
      const regs = await navigator.serviceWorker.getRegistrations();
      return regs.length;
    });
    expect(swCount).toBe(0);
  });
});
