// P2-131p live check, parent-web :3199 -> throwaway cloud-api :4198 (sql.js memory, d15d9b75, no P2-131b).
// Part 1: REAL server response (field absent) -> no disposition badge, existing UI intact.
// Part 2: browser-level MOCK (clearly labelled): /v1/parent/today fulfilled with contract-shaped children (+ leak keys)
//         to prove DOM rendering. The mock is a test double, NOT evidence that Backend P2-131b is live.
import { chromium } from 'playwright';
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox'] });
const out = {};
async function run(label, mock) {
  const ctx = await browser.newContext({ timezoneId: 'Asia/Tokyo' });
  const page = await ctx.newPage(); const errors = []; let real = null; const mutations = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('request', (r) => { if (r.url().includes(':4198') && !['GET', 'OPTIONS'].includes(r.method())) mutations.push(`${r.method()} ${new URL(r.url()).pathname}`); });
  if (mock) await page.route('http://127.0.0.1:4198/v1/parent/today*', async (route) => {
    const res = await route.fetch(); const j = await res.json();
    const mk = (i, over) => ({ ...j.children[0], studentId: `44444444-4444-4444-8444-44444444443${i}`, ...over });
    j.children = [
      mk(1, { displayName: 'Absent Kid', pickupMethod: 'car', broadStatus: 'other', dismissalState: 'absent', otherMethod: null, recordedByName: 'Ms. Teacher-Leak', reason: 'REASON-TEXT-LEAK' }),
      mk(2, { displayName: 'Bus Kid', pickupMethod: 'bus', broadStatus: 'other', dismissalState: 'dismissed_other_method', otherMethod: 'bus', staffName: 'Ms. Teacher-Leak' }),
      mk(3, { displayName: 'Walker Kid', pickupMethod: 'walker', broadStatus: 'other', dismissalState: 'dismissed_other_method', otherMethod: 'walker', note: 'REASON-TEXT-LEAK' }),
      mk(4, { displayName: 'Retained Kid', pickupMethod: 'car', broadStatus: 'other', dismissalState: 'dismissed_other_method', otherMethod: null }),
      mk(5, { displayName: 'Expected Kid', pickupMethod: 'car', broadStatus: 'expected', dismissalState: 'expected', otherMethod: null }),
    ];
    await route.fulfill({ response: res, json: j });
  });
  else page.on('response', async (r) => { if (r.url().includes('/v1/parent/today') && r.request().method() === 'GET') real = await r.json().catch(() => null); });
  await page.goto('http://127.0.0.1:3199/', { waitUntil: 'load', timeout: 180000 });
  const si = page.getByTestId('sign-in-button'); if (await si.count()) await si.click();
  await page.getByTestId('parent-tabs').waitFor({ timeout: 90000 });
  await page.getByTestId('child-card').first().waitFor({ timeout: 60000 });
  await page.waitForTimeout(2500);
  const cards = await page.getByTestId('child-card').evaluateAll((els) => els.map((el) => ({
    name: el.querySelector('.card__title')?.textContent,
    badges: [...el.querySelectorAll('.card__row .badge')].map((b) => b.textContent.trim()),
    disposition: el.querySelector('[data-testid="disposition-status"]')?.textContent ?? null,
    kind: el.querySelector('[data-testid="disposition-status"]')?.getAttribute('data-disposition') ?? null,
    buttons: [...el.querySelectorAll('button')].map((b) => b.textContent.trim()),
    inputs: el.querySelectorAll('input,select,textarea,form').length })));
  const body = await page.locator('body').innerText();
  out[label] = { serverChildFields: real && real.children.map((c) => Object.keys(c).sort()), cards,
    leakInDom: /Teacher-Leak|REASON-TEXT-LEAK/.test(body), nonGetRequestsToApi: mutations, pageErrors: errors };
  await ctx.close();
}
await run('part1-real-server-field-absent', false);
await run('part2-mock-contract-shaped', true);
console.log(JSON.stringify(out, null, 2));
await browser.close();
