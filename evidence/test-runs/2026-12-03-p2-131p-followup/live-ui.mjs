// P2-131p follow-up live UI: parent-web :3200 (branch task/P2-131p2-parent-flag4) -> cloud-api :4199 (Backend tip 1902b424, throwaway TCP pg :55496).
// Dispositions were recorded by server-probe.mjs through the real Teacher routes. Part A = real server. Part B = labelled mock for a
// server refusal that the live server never returns for plan-change (STUDENT_UNAVAILABLE rendering only).
import { chromium } from 'playwright';
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox'] });
const out = {};
async function open(label, setup) {
  const ctx = await browser.newContext({ timezoneId: 'Asia/Tokyo' }); const page = await ctx.newPage();
  const errs = []; const writes = []; const planResp = [];
  page.on('pageerror', (e) => errs.push(String(e)));
  page.on('request', (r) => { if (r.url().includes(':4199') && !['GET', 'OPTIONS'].includes(r.method())) writes.push(`${r.method()} ${new URL(r.url()).pathname.replace(/[0-9a-f-]{36}/g, ':id')}`); });
  page.on('response', async (r) => { if (r.url().includes('/change-requests') && r.request().method() === 'POST') planResp.push({ status: r.status(), body: await r.json().catch(() => null) }); });
  if (setup) await setup(page);
  await page.goto('http://127.0.0.1:3200/', { waitUntil: 'load', timeout: 180000 });
  const si = page.getByTestId('sign-in-button'); if (await si.count()) await si.click();
  await page.getByTestId('parent-tabs').waitFor({ timeout: 90000 });
  await page.getByTestId('child-card').first().waitFor({ timeout: 60000 });
  await page.waitForTimeout(2500);
  return { ctx, page, errs, writes, planResp };
}
const cards = (page) => page.getByTestId('child-card').evaluateAll((els) => els.map((el) => ({
  name: el.querySelector('.card__title')?.textContent, badges: [...el.querySelectorAll('.card__row .badge')].map((b) => b.textContent.trim()),
  disposition: el.querySelector('[data-testid="disposition-status"]')?.getAttribute('data-disposition') ?? null,
  buttons: [...el.querySelectorAll('button')].map((b) => b.textContent.trim()) })));
// Part A
{
  const { ctx, page, errs, writes, planResp } = await open('A');
  const a = { cards: await cards(page) };
  const body = await page.locator('body').innerText();
  a.leakInDom = /Teacher|REASON|marked_absent|Ms\. /.test(body.replace(/Pickup/g, ''));
  a.writesAfterLoad = [...writes];
  // plan change for each disposition child via the real UI → real server
  a.planChange = {};
  for (const name of ['Alice Synthetic', 'Bob Synthetic', 'Riley Quinn']) {
    await page.getByTestId('tab-today').click();
    await page.locator(`[data-testid="child-card"]:has-text("${name}") [data-testid="request-plan-change"]`).click();
    await page.getByTestId('pickup-plan-panel').waitFor({ timeout: 30000 });
    await page.waitForTimeout(1500);
    const sel = await page.getByTestId('plan-student').inputValue();
    await page.getByTestId('plan-to-method').selectOption('car').catch(() => {});
    const n0 = planResp.length;
    await page.getByTestId('plan-change-submit').click();
    await page.waitForTimeout(2500);
    const banner = await page.locator('.banner[role="status"],.banner[role="alert"]').allInnerTexts();
    a.planChange[name] = { selectedStudentSuffix: sel.slice(-2), serverResponse: planResp.slice(n0).map((p) => ({ status: p.status, code: p.body?.code ?? null, disposition: p.body?.changeRequest?.disposition ?? null })), banners: banner };
  }
  a.writesTotal = [...writes]; a.pageErrors = errs;
  out.partA_real_server = a; await ctx.close();
}
// Part B: mock refusal
{
  const { ctx, page, errs } = await open('B', async (p) => {
    await p.route('http://127.0.0.1:4199/v1/pickup-plans/*/change-requests', async (route) => {
      if (route.request().method() !== 'POST') return route.continue();
      await route.fulfill({ status: 409, contentType: 'application/json', body: JSON.stringify({ code: 'STUDENT_UNAVAILABLE', message: 'Student is not available for car pickup', requestId: 'mock' }) });
    });
  });
  await page.locator('[data-testid="child-card"]:has-text("Bob Synthetic") [data-testid="request-plan-change"]').click();
  await page.getByTestId('pickup-plan-panel').waitFor({ timeout: 30000 });
  await page.waitForTimeout(1500);
  await page.getByTestId('plan-change-submit').click();
  await page.waitForTimeout(2000);
  out.partB_mock_refusal = { banners: await page.locator('.banner[role="alert"]').allInnerTexts(), pageErrors: errs, note: 'MOCK server response; the live server accepted plan-change (201) in part A' };
  await ctx.close();
}
console.log(JSON.stringify(out, null, 1));
await browser.close();
