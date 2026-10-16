// P2-080: Teacher live guardian-arrival on isolated :3180 -> cloud-api :4180 (fresh sql.js, migration 0017 via additive path). Never demo ports.
import { chromium } from 'playwright';
const out = process.argv[2];
const b = await chromium.launch({ channel: 'chrome', headless: false });
const p = await b.newPage({ viewport: { width: 1280, height: 1600 } }); const log = [];
p.on('request', r => { if (/guardian/.test(r.url())) log.push(`${r.method()} ${r.url().replace('http://127.0.0.1:4180', '')}`); });
p.on('response', r => { if (/guardian/.test(r.url())) log.push(`-> ${r.status()}`); });
await p.goto('http://127.0.0.1:3180/', { waitUntil: 'networkidle' });
await p.getByRole('button', { name: /Oak Enhanced Verifier/ }).click();
await p.waitForTimeout(3000);
const s = p.locator('select.session-select');
if (await s.count()) await s.selectOption({ value: 'bbbb2222-2222-4222-8222-222222222201' }).catch(e => log.push('sel ' + e.message.split('\n')[0]));
if (!p.url().includes('/pickup')) await p.goto('http://127.0.0.1:3180/pickup', { waitUntil: 'networkidle' });
await p.waitForTimeout(6000);
const panel = p.locator('[data-testid="guardian-arrival-panel"]');
const snap = async () => ({ panels: await panel.count(), names: await p.locator('[data-testid="guardian-arrival-name"]').allInnerTexts(), seeOffice: await p.locator('[data-testid="guardian-arrival-see-office"]').allInnerTexts(), confirmBtns: await p.locator('[data-testid="guardian-arrival-confirm"]').count(), confirmed: await p.locator('[data-testid="guardian-arrival-confirmed"]').allInnerTexts(), unavailable: await p.locator('[data-testid="guardian-arrival-unavailable"]').count(), error: await p.locator('[data-testid="guardian-arrival-error"]').allInnerTexts() });
const before = await snap();
await p.screenshot({ path: `${out}/01-before-confirm.png`, fullPage: true });
let after = null;
if (before.confirmBtns) { await p.locator('[data-testid="guardian-arrival-confirm"]').first().click(); await p.waitForTimeout(4000); after = await snap(); await p.screenshot({ path: `${out}/02-after-confirm.png`, fullPage: true }); }
console.log(JSON.stringify({ url: p.url(), before, after, log, bodyHasRestrictionRef: (await p.content()).includes('synthetic-restricted-visibility') }, null, 2)); await b.close();
