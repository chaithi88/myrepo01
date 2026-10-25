// P2-095b: seed synth-claim-jordan has a multi-day window (Oct 25 CDT → Nov 1 CST, spans US DST end).
// Usage: node live-seed-multiday.mjs <apiPort> [deviceTz]; delegate-web on :3196.
import { chromium } from '/workspace/rideguard/node_modules/playwright/index.mjs';
const [apiPort, tz] = [process.argv[2], process.argv[3] ?? 'Asia/Tokyo'];
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox'] });
const page = await (await browser.newContext({ timezoneId: tz })).newPage();
let snap = null; const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
page.on('response', async (r) => { if (new URL(r.url()).port === apiPort && r.url().includes('/v1/claims/') && r.request().method() === 'GET') snap = await r.json().catch(() => null); });
await page.goto('http://127.0.0.1:3196/d/synth-claim-jordan', { waitUntil: 'load', timeout: 180000 });
await page.getByTestId('pass-window').waitFor({ timeout: 60000 });
await page.waitForTimeout(1500);
console.log(JSON.stringify({ apiPort, deviceZone: tz, server: snap && { timezone: snap.timezone, schoolDate: snap.schoolDate, windowStart: snap.windowStart, windowEnd: snap.windowEnd },
  passWindow: (await page.getByTestId('pass-window').innerText()).trim(), pageErrors: errors }, null, 2));
await browser.close();
