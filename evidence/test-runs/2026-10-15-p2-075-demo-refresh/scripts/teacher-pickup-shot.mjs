// P2-075: read-only Teacher /pickup Hold visibility check (loopback :3002). Clicks nothing that mutates.
import { chromium } from 'playwright';
const out = process.argv[2];
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', headless: true });
const p = await b.newPage({ viewport: { width: 1280, height: 1400 } }); const log = [];
await p.goto('http://127.0.0.1:3002/', { waitUntil: 'networkidle' });
await p.getByRole('button', { name: /Oak RCC Operator \/ Pickup Staff/ }).click();
await p.waitForTimeout(3000);
const s = p.locator('select.session-select'); if (await s.count()) { const opts = await s.locator('option').allInnerTexts(); log.push('sessions: ' + opts.join(' | ')); await s.selectOption({ value: 'bbbb2222-2222-4222-8222-222222222201' }).catch(e => log.push('sel ' + e.message.split('\n')[0])); }
if (!p.url().includes('/pickup')) { await p.getByRole('button', { name: /pickup/i }).first().click().catch(e => log.push('nav ' + e.message.split('\n')[0])); }
await p.waitForTimeout(5000);
const vis = p.locator('[data-testid="pickup-hold-visibility"]');
const r = { url: p.url(), holdPanelPresent: await vis.count(), holdPanelText: (await vis.count()) ? await vis.innerText() : null, holdRows: await p.locator('[data-testid="pickup-hold-row"]').count(), emptyState: await p.locator('[data-testid="pickup-hold-empty"]').count(), log };
await p.screenshot({ path: `${out}/teacher-pickup-hold-visibility.png`, fullPage: true });
console.log(JSON.stringify(r, null, 2)); await b.close();
