import { chromium } from '/workspace/rideguard/node_modules/playwright/index.mjs';
const out = {};
for (const tz of ['Asia/Tokyo', 'Pacific/Honolulu']) {
  const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox'] });
  const ctx = await browser.newContext({ timezoneId: tz });
  const page = await ctx.newPage();
  const todayUrls = [];
  page.on('request', (r) => { const u = new URL(r.url()); if (u.port === '4195' && u.pathname === '/v1/parent/today' && r.method() === 'GET') todayUrls.push(u.pathname + u.search); });
  await page.goto('http://127.0.0.1:3195/', { waitUntil: 'load', timeout: 180000 });
  const signIn = page.getByTestId('sign-in-button');
  if (await signIn.count()) await signIn.click();
  await page.getByTestId('parent-tabs').waitFor({ timeout: 90000 }); console.error('tabs ok', tz);
  await page.waitForTimeout(3000);
  out[tz] = {
    deviceZone: tz,
    browserNow: await page.evaluate(() => new Date().toString()),
    todayRequests: todayUrls,
    dateInput: await page.getByTestId('school-date').inputValue(),
    unavailableHint: await page.getByTestId('school-date-unavailable').count(),
    header: await page.getByTestId('parent-header').innerText(),
  };
  await browser.close();
}
out.boxNowChicago = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago', dateStyle: 'short', timeStyle: 'short' }).format(new Date());
console.log(JSON.stringify(out, null, 2));
