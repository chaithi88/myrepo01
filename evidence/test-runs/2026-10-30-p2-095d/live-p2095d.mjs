// P2-095d live check @ main 1db6e61. Throwaway only: cloud-api :4197 on throwaway TCP pg :55495,
// parent-web :3197, delegate-web :3198. Browser device zone Asia/Tokyo (school = America/Chicago).
// Claim tokens are synthetic but still redacted in output (SEC-015): only presence/length/sha256 prefix.
// (b) replay: the 2nd UI create is routed with the 1st request's Idempotency-Key + identical body,
// so the UI receives a REAL server replay (no response is faked; nothing bypasses auth).
// Usage: node live-p2095d.mjs <label>
import { createHash } from 'node:crypto';
import { chromium } from '/workspace/rideguard/node_modules/playwright/index.mjs';
const label = process.argv[2] ?? 'run';
const API = '4197';
const h = (t) => (t ? `sha256:${createHash('sha256').update(t).digest('hex').slice(0, 12)} len=${t.length}` : null);
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox'] });
const ctx = await browser.newContext({ timezoneId: 'Asia/Tokyo' });
const out = { label, deviceZone: 'Asia/Tokyo', a: {}, b: {}, c: {} };
const page = await ctx.newPage();
const errors = []; page.on('pageerror', (e) => errors.push(String(e)));
const creates = [];
let firstReq = null; let replayMode = false;
await page.route(`http://127.0.0.1:${API}/v1/delegations`, async (route) => {
  const req = route.request();
  if (req.method() !== 'POST') return route.continue();
  if (!firstReq) { firstReq = { key: req.headers()['idempotency-key'], body: req.postData() }; return route.continue(); }
  if (replayMode) return route.continue({ headers: { ...req.headers(), 'idempotency-key': firstReq.key }, postData: firstReq.body });
  return route.continue();
});
page.on('response', async (r) => {
  if (r.url() === `http://127.0.0.1:${API}/v1/delegations` && r.request().method() === 'POST') {
    const j = await r.json().catch(() => null);
    creates.push({ status: r.status(), key: r.request().headers()['idempotency-key'], delegationId: j?.delegationId, hasClaimToken: Boolean(j && 'claimToken' in j && j.claimToken), claimToken: j?.claimToken ?? null, keys: j ? Object.keys(j).sort() : null });
  }
});
await page.goto('http://127.0.0.1:3197/', { waitUntil: 'load', timeout: 180000 });
const signIn = page.getByTestId('sign-in-button'); if (await signIn.count()) await signIn.click();
await page.getByTestId('parent-tabs').waitFor({ timeout: 90000 });
await page.getByTestId('tab-delegations').click();
await page.getByTestId('delegation-panel').waitFor({ timeout: 60000 });
await page.waitForTimeout(2000);
const listCount = async () => page.locator('[data-testid="deleg-list"] > li').count();
const panelState = async () => ({
  claimLink: (await page.getByTestId('deleg-claim-link').count()) ? (await page.getByTestId('deleg-claim-link').innerText()).trim().replace(/\/d\/\S+/, '/d/[redacted]') : null,
  claimLinkHasEmptyPath: (await page.getByTestId('deleg-claim-link').count()) ? /\/d\/\s*$/.test(await page.getByTestId('deleg-claim-link').innerText()) : false,
  claimUnavailable: (await page.getByTestId('deleg-claim-unavailable').count()) ? (await page.getByTestId('deleg-claim-unavailable').innerText()).trim() : null,
  statusBanner: (await page.locator('[data-testid="delegation-panel"] .banner[role="status"]').count()) ? (await page.locator('[data-testid="delegation-panel"] .banner[role="status"]').first().innerText()).trim() : null,
  errorBanner: (await page.locator('[data-testid="delegation-panel"] .banner[role="alert"]').count()) ? (await page.locator('[data-testid="delegation-panel"] .banner[role="alert"]').first().innerText()).trim() : null,
  listCount: await listCount(),
});
out.a.listBefore = await listCount();
await page.getByTestId('deleg-name').fill('P2095d Delegate (synthetic)');
await page.getByTestId('deleg-create').click();
await page.getByTestId('deleg-claim-link').waitFor({ timeout: 30000 }).catch(() => {});
await page.waitForTimeout(2500);
const first = creates[0];
const token = first?.claimToken;
const shownPath = (await page.getByTestId('deleg-claim-link').count()) ? (await page.getByTestId('deleg-claim-link').innerText()) : '';
out.a = { ...out.a, response: first && { status: first.status, delegationId: first.delegationId, hasClaimToken: first.hasClaimToken, claimToken: h(token) },
  linkMatchesFirst201Token: Boolean(token) && shownPath.includes(`/d/${encodeURIComponent(token)}`), ui: await panelState() };
// (b) replay through the UI (same key + same body → server replay)
replayMode = true;
await page.getByTestId('deleg-create').click();
await page.waitForTimeout(4000);
const second = creates[1];
out.b = { response: second && { status: second.status, sameKeyAsFirst: second.key === first?.key, sameDelegationId: second.delegationId === first?.delegationId, hasClaimToken: second.hasClaimToken, keys: second.keys },
  ui: await panelState(), noNewDelegationRow: (await listCount()) === out.a.ui.listCount, pageErrors: [...errors] };
await page.close();
// (c) delegate-web with the token from the FIRST 201
const dp = await ctx.newPage(); const dErr = []; const calls = [];
dp.on('pageerror', (e) => dErr.push(String(e)));
dp.on('response', async (r) => { const u = new URL(r.url()); if (u.port === API && u.pathname.startsWith('/v1/claims/')) calls.push(`${r.request().method()} ${u.pathname.replace(/\/v1\/claims\/[^/]+/, '/v1/claims/:t')} ${r.status()}`); });
await dp.goto(`http://127.0.0.1:3198/d/${encodeURIComponent(token)}`, { waitUntil: 'load', timeout: 180000 });
await dp.getByTestId('pass-window').waitFor({ timeout: 60000 });
await dp.waitForTimeout(1500);
const resolved = { passWindow: (await dp.getByTestId('pass-window').innerText()).trim(), outcome: (await dp.getByTestId('outcome-panel').innerText()).split('\n')[0] };
await dp.getByTestId('approve-access').first().click();
await dp.getByTestId('qr-display').waitFor({ timeout: 30000 });
await dp.waitForTimeout(1500);
const hint = async () => (await dp.locator('.pass__qr .hint').first().innerText()).trim();
const afterMint = await hint();
const t0 = Date.now(); let afterRenew = afterMint;
while (Date.now() - t0 < 90000 && !calls.some((c) => c.includes('/presentations/renew'))) await dp.waitForTimeout(2000);
await dp.waitForTimeout(2000); afterRenew = await hint();
out.c = { ...resolved, qrShown: (await dp.getByTestId('qr-display').count()) > 0, childLabel: (await dp.getByTestId('child-label').count()) ? 'shown' : null,
  hintAfterMint: afterMint, hintAfterRenew: afterRenew, tzUnavailable: (await dp.getByTestId('pass-tz-unavailable').count()) > 0,
  claimCalls: calls, browserNow: await dp.evaluate(() => new Date().toString()), pageErrors: dErr };
console.log(JSON.stringify(out, null, 2));
await browser.close();
