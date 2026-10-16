// P2-075: Parent UI (loopback :3003): default date, /v1/pickup-plans GET counter, persisted cancelled screenshot.
import { chromium } from 'playwright';
const out = process.argv[2]; const CR = process.argv[3]; const D = process.argv[4];
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', headless: true });
const page = await browser.newPage({ viewport: { width: 1280, height: 1400 } });
const log = []; const reqs = [];
page.on('request', r => { if (r.url().includes(':4000/v1/pickup-plans')) reqs.push({ t: Date.now(), m: r.method(), u: r.url().replace('http://127.0.0.1:4000', '') }); });
await page.goto('http://127.0.0.1:3003/', { waitUntil: 'networkidle' });
await page.selectOption('[data-testid="api-mode-select"]', 'cloud').catch(e => log.push('api-mode-select: ' + e.message));
await page.click('[data-testid="sign-in-button"]');
await page.waitForSelector('[data-testid="parent-tabs"]', { timeout: 30000 });
const defaultDate = await page.locator('[data-testid="school-date"]').inputValue().catch(e => 'ERR ' + e.message);
await page.screenshot({ path: `${out}/parent-ui-default-date.png`, fullPage: true });
await page.fill('[data-testid="school-date"]', D);
await page.getByRole('button', { name: 'Apply date' }).click();
await page.waitForTimeout(2000);
const mark = reqs.length; const t0 = Date.now();
await page.click('[data-testid="tab-pickup-plan"]');
const sel = page.locator('[data-testid="plan-student"]');
if (await sel.count()) await sel.selectOption('44444444-4444-4444-8444-444444444404').catch(e => log.push('plan-student: ' + e.message));
try { await page.waitForSelector('[data-testid="plan-change-item"]', { timeout: 20000 }); } catch (e) { log.push('wait: ' + e.message.split('\n')[0]); log.push('body: ' + (await page.locator('body').innerText()).slice(0, 2000)); }
await page.waitForTimeout(5000);
const panelReqs = reqs.slice(mark); const getsAfter = panelReqs.filter(r => r.m === 'GET');
const items = await page.locator('[data-testid="plan-change-item"]').allInnerTexts();
const cancelButtons = await page.locator('[data-testid="plan-change-cancel"]').count();
const bodyText = (await page.locator('body').innerText()).slice(0, 1500);
await page.screenshot({ path: `${out}/parent-ui-pickup-plan-cancelled.png`, fullPage: true });
console.log(JSON.stringify({ at: new Date().toISOString(), changeRequestId: CR, defaultDate, totalPickupPlansReqsWholeSession: reqs.length, panelLoadWindowMs: Date.now() - t0, panelPickupPlansGETs: getsAfter.length, panelReqs: panelReqs.map(r => r.m + ' ' + r.u), items, cancelButtonsVisible: cancelButtons, bodyText, log }, null, 2));
await browser.close();
