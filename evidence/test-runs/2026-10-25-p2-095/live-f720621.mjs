// P2-095 live re-check @ base f720621. Usage: node live-f720621.mjs <apiPort> <deviceTz>
import { chromium } from '/workspace/rideguard/node_modules/playwright/index.mjs';
const [apiPort, tz] = [process.argv[2], process.argv[3] ?? 'Asia/Tokyo'];
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox'] });
const page = await (await browser.newContext({ timezoneId: tz })).newPage();
const hits = {}; const todayUrls = []; let meBody = null;
page.on('request', (r) => {
  const u = new URL(r.url());
  if (u.port !== apiPort || r.method() === 'OPTIONS') return;
  const k = `${r.method()} ${u.pathname.replace(/[0-9a-f-]{36}/g, ':id')}`;
  hits[k] = (hits[k] ?? 0) + 1;
  if (u.pathname === '/v1/parent/today') todayUrls.push(u.pathname + u.search);
});
page.on('response', async (r) => { if (r.url().endsWith('/v1/me') && r.request().method() === 'GET') meBody = await r.json().catch(() => null); });
await page.goto('http://127.0.0.1:3195/', { waitUntil: 'load', timeout: 180000 });
const signIn = page.getByTestId('sign-in-button');
if (await signIn.count()) await signIn.click();
await page.getByTestId('parent-tabs').waitFor({ timeout: 90000 });
await page.waitForTimeout(3000);
const header = await page.getByTestId('parent-header').innerText();
const dateInput = await page.getByTestId('school-date').inputValue();
const unavailable = await page.getByTestId('school-date-unavailable').count();
const before = { ...hits };
await page.getByTestId('tab-pickup-plan').click();
await page.getByTestId('pickup-plan-panel').waitFor({ timeout: 60000 });
await page.waitForTimeout(10000);
const plan = Object.fromEntries(Object.entries(hits).filter(([k]) => /pickup-plan/.test(k)).map(([k, v]) => [k, v - (before[k] ?? 0)]));
console.log(JSON.stringify({
  apiPort, deviceZone: tz, browserNow: await page.evaluate(() => new Date().toString()),
  meMembershipTimezone: meBody?.memberships?.map((m) => m.timezone),
  todayRequests: todayUrls, header, dateInput, schoolDateUnavailableHint: unavailable,
  headerHasTimeZoneUnavailable: /Time zone unavailable/.test(header),
  pickupPlanGetsAfterTabOpen10s: plan, allApiHits: hits,
}, null, 2));
await browser.close();
