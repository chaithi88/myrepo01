import { chromium } from '/workspace/rideguard/node_modules/playwright/index.mjs';
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox'] });
const ctx = await browser.newContext({ timezoneId: 'Asia/Tokyo' }); // device zone deliberately not the school zone
const page = await ctx.newPage();
const hits = {};
page.on('request', (r) => {
  const u = new URL(r.url());
  if (u.port !== '4195' || r.method() === 'OPTIONS') return;
  const k = `${r.method()} ${u.pathname.replace(/[0-9a-f-]{36}/g, ':id')}`;
  hits[k] = (hits[k] ?? 0) + 1;
});
await page.goto('http://127.0.0.1:3195/', { waitUntil: 'networkidle', timeout: 120000 });
const signIn = page.getByTestId('sign-in-button');
if (await signIn.count()) { await signIn.click(); }
await page.getByTestId('parent-tabs').waitFor({ timeout: 60000 });
const before = { ...hits };
await page.getByTestId('tab-pickup-plan').click();
await page.getByTestId('pickup-plan-panel').waitFor({ timeout: 60000 });
await page.waitForTimeout(3000); await page.getByRole('button', { name: 'Submit change request' }).click(); await page.waitForTimeout(6000);
const plan = Object.fromEntries(Object.entries(hits).filter(([k]) => /pickup-plan/.test(k)).map(([k, v]) => [k, v - (before[k] ?? 0)]));
const header = await page.getByTestId('parent-header').innerText();
const panel = await page.getByTestId('pickup-plan-panel').innerText();
console.log(JSON.stringify({ deviceZone: 'Asia/Tokyo', pickupPlanGetsAfterTabOpenAndOneSubmit: plan, allApiHits: hits, header, panelExcerpt: panel.slice(panel.indexOf('Change request history')) }, null, 2));
await browser.close();
