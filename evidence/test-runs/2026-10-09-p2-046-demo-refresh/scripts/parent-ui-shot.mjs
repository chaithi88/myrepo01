// P2-046: capture Parent UI (loopback :3003) showing the persisted cancelled change request.
// Uses repo node_modules playwright + existing /usr/bin/google-chrome (no browser install).
import { chromium } from 'playwright';
const out = process.argv[2]; const CR = process.argv[3];
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', headless: true });
const page = await browser.newPage({ viewport: { width: 1280, height: 1400 } });
const log = [];
page.on('console', m => log.push(`console.${m.type()}: ${m.text()}`));
let apiCount = {}; page.on('response', r => { const k = r.url().replace(/\?.*/, ''); apiCount[k] = (apiCount[k]||0)+1; if (apiCount[k] > 5) return; if (r.url().includes(':4000/')) log.push(`api ${r.request().method()} ${r.url().replace('http://127.0.0.1:4000', '')} -> ${r.status()}`); });
await page.goto('http://127.0.0.1:3003/', { waitUntil: 'networkidle' });
log.push('actor-select default: ' + await page.locator('[data-testid="actor-select"]').inputValue());
await page.selectOption('[data-testid="api-mode-select"]', 'cloud').catch(e => log.push('api-mode-select: ' + e.message));
await page.click('[data-testid="sign-in-button"]');
await page.waitForSelector('[data-testid="parent-tabs"]', { timeout: 30000 });
await page.fill('[data-testid="school-date"]', '2026-10-09');
await page.getByRole('button', { name: 'Apply date' }).click();
await page.waitForTimeout(2500);
await page.screenshot({ path: `${out}/parent-ui-today.png`, fullPage: true });
await page.click('[data-testid="tab-pickup-plan"]');
const sel = page.locator('[data-testid="plan-student"]');
if (await sel.count()) await sel.selectOption('44444444-4444-4444-8444-444444444404').catch(e => log.push('plan-student: ' + e.message));
try { await page.waitForSelector('[data-testid="plan-change-item"]', { timeout: 20000 }); } catch (e) { log.push('plan-change-item wait: ' + e.message.split('\n')[0]); await page.screenshot({ path: `${out}/parent-ui-pickup-plan-debug.png`, fullPage: true }); log.push('body: ' + (await page.locator('body').innerText()).slice(0, 3000)); }
await page.waitForTimeout(1000);
const items = await page.locator('[data-testid="plan-change-item"]').allInnerTexts();
const cancelButtons = await page.locator('[data-testid="plan-change-cancel"]').count();
await page.screenshot({ path: `${out}/parent-ui-pickup-plan-cancelled.png`, fullPage: true });
const res = { at: new Date().toISOString(), url: page.url(), changeRequestId: CR, items, cancelButtonsVisible: cancelButtons, apiCount, log };
console.log(JSON.stringify(res, null, 2));
await browser.close();
