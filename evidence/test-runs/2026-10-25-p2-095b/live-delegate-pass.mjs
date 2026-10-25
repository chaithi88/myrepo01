// P2-095b delegate-web live check @ base 51f7956. Usage: node live-delegate-pass.mjs <apiPort> [deviceTz]
// delegate-web must be on :3196 pointed at the throwaway API. Browser device zone != school zone.
import { chromium } from '/workspace/rideguard/node_modules/playwright/index.mjs';
const [apiPort, tz] = [process.argv[2], process.argv[3] ?? 'Asia/Tokyo'];
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox'] });
const ctx = await browser.newContext({ timezoneId: tz });
const out = { apiPort, deviceZone: tz, cases: {} };
for (const token of ['synth-claim-p2095b-valid', 'synth-claim-p2095b-denied', 'definitely-not-a-claim']) {
  const page = await ctx.newPage();
  const errors = []; let snap = null;
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('response', async (r) => {
    const u = new URL(r.url());
    if (u.port === apiPort && r.request().method() === 'GET' && u.pathname.startsWith('/v1/claims/')) snap = await r.json().catch(() => null);
  });
  await page.goto(`http://127.0.0.1:3196/d/${token}`, { waitUntil: 'load', timeout: 180000 });
  await page.getByTestId('pass-loading').waitFor({ state: 'detached', timeout: 60000 }).catch(() => {});
  await page.waitForTimeout(2500);
  const c = { browserNow: await page.evaluate(() => new Date().toString()) };
  c.server = snap && Object.fromEntries(['outcome', 'timezone', 'schoolDate', 'windowStart', 'windowEnd'].map((k) => [k, k in snap ? snap[k] : '(absent)']));
  const t = async (id) => ((await page.getByTestId(id).count()) ? (await page.getByTestId(id).first().innerText()).trim() : null);
  if (token.endsWith('valid') && !token.includes('denied')) {
    const approve = page.getByTestId('approve-access');
    if (await approve.count()) { await approve.first().click(); await page.waitForTimeout(1500); }
    await page.getByTestId('qr-display').waitFor({ timeout: 30000 }).catch(() => {});
    await page.waitForTimeout(1500);
    c.qrHint = (await page.locator('.pass__qr .hint').first().innerText().catch(() => null))?.trim() ?? null;
  }
  c.passWindow = await t('pass-window');
  c.tzUnavailableShown = (await page.getByTestId('pass-tz-unavailable').count()) > 0;
  c.outcomePanel = await t('outcome-panel');
  c.bodyHasTzUnavailable = (await page.locator('body').innerText()).includes('Time zone unavailable');
  c.pageErrors = errors;
  out.cases[token] = c;
  await page.close();
}
console.log(JSON.stringify(out, null, 2));
await browser.close();
