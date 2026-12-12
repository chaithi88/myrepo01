// P2-131 follow-up 4: live recheck on main d9ec4c6e (incl. Backend c4), throwaway TCP pg :55498, cloud-api :4201,
// parent-web :3204 (actor Avery Synthetic ...3309: Alice, Bob) and :3205 (actor Avery Quinn ...3306: Jordan, Riley).
// Real routes with synthetic tokens (files /tmp/p131p5/t-*, never printed). Env: none needed.
import { chromium } from 'playwright';
import fs from 'node:fs';
const API = 'http://127.0.0.1:4201', SCHOOL = '22222222-2222-4222-8222-222222222201', SESSION = 'bbbb2222-2222-4222-8222-222222222201';
const tok = Object.fromEntries(['TE', 'AD', 'RCC', 'AQ', 'AS'].map((k) => [k, fs.readFileSync(`/tmp/p131p5/t-${k}`, 'utf8').trim()]));
const ID = { alice: '44444444-4444-4444-8444-444444444401', bob: '44444444-4444-4444-8444-444444444402', jordan: '44444444-4444-4444-8444-444444444404', riley: '44444444-4444-4444-8444-444444444405' };
const OUT = new URL('.', import.meta.url).pathname;
let n = 0;
async function call(method, path, token, body) {
  const headers = { authorization: `Bearer ${token}`, 'x-school-id': SCHOOL, 'content-type': 'application/json' };
  if (method !== 'GET') headers['idempotency-key'] = `p131p5-${Date.now()}-${n++}`;
  const r = await fetch(`${API}${path}`, { method, headers, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, body: await r.json().catch(() => null) };
}
const brief = (r) => ({ status: r.status, code: r.body?.code ?? null, message: r.body?.message ?? null, state: r.body?.state, otherMethod: r.body?.otherMethod, version: r.body?.version });
const out = { steps: [], parentToday: {} };
const log = (name, v) => { out.steps.push({ name, ...v }); };
const today = async (k) => (await call('GET', '/v1/parent/today', tok[k])).body;
const snap = async () => (await call('GET', `/v1/sessions/${SESSION}/snapshot`, tok.TE)).body;
const row = (s, sid) => s.dismissals.find((d) => d.studentId === sid);

const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox'] });
async function ui(label, port) {
  const ctx = await browser.newContext({ timezoneId: 'America/Chicago', viewport: { width: 480, height: 1100 } }); const page = await ctx.newPage();
  const errs = [], writes = [], gets = [];
  page.on('pageerror', (e) => errs.push(String(e)));
  page.on('request', (r) => { if (r.url().includes(':4201')) { if (['GET', 'OPTIONS'].includes(r.method())) gets.push(r.method()); else writes.push(`${r.method()} ${new URL(r.url()).pathname.replace(/[0-9a-f-]{36}/g, ':id')}`); } });
  await page.goto(`http://127.0.0.1:${port}/`, { waitUntil: 'load', timeout: 180000 });
  const si = page.getByTestId('sign-in-button'); if (await si.count()) await si.click();
  await page.getByTestId('parent-tabs').waitFor({ timeout: 90000 });
  await page.getByTestId('child-card').first().waitFor({ timeout: 60000 });
  await page.waitForTimeout(2500);
  const cards = await page.getByTestId('child-card').evaluateAll((els) => els.map((el) => ({
    name: el.querySelector('.card__title')?.textContent,
    badges: [...el.querySelectorAll('.badge')].map((b) => b.textContent.trim()),
    dispositionBadge: el.querySelector('[data-testid="disposition-status"]')?.getAttribute('data-disposition') ?? null,
    dispositionText: el.querySelector('[data-testid="disposition-status"]')?.textContent.trim() ?? null,
    methodRow: [...el.querySelectorAll('*')].map((e) => e.children.length === 0 ? e.textContent.trim() : '').find((t) => t.startsWith('Method:')) ?? null,
    selfReport: !!el.querySelector('[data-testid="self-report-arrival"]'),
    requestPlanChange: !!el.querySelector('[data-testid="request-plan-change"]'),
    buttons: [...el.querySelectorAll('button')].map((b) => b.textContent.trim()),
    text: el.innerText.replace(/\s+/g, ' ').trim() })));
  const body = (await page.locator('body').innerText()).replace(/\s+/g, ' ');
  const leakRe = /Teacher|Ms\.|Mr\.|school_record|recorded_in_error|plan_changed|classroom_report|reasonCode|revert|actor|marked_absent|33333333-3333-4333-8333-333333333304|33333333-3333-4333-8333-333333333302/i;
  const leak = body.match(leakRe)?.[0] ?? null;
  await page.screenshot({ path: `${OUT}shot-${label}.png` });
  await ctx.close();
  return { label, cards, leakInDom: leak, nonGetRequestsOnLoad: writes, apiGetsOnLoad: gets.length, pageErrors: errs };
}
async function phase(name) {
  const a = await ui(`${name}-synthetic`, 3204), q = await ui(`${name}-quinn`, 3205);
  out.parentToday[name] = { synthetic: await today('AS'), quinn: await today('AQ') };
  const json = JSON.stringify(out.parentToday[name]);
  out.parentToday[name].leakInJson = /33333333-3333-4333-8333-3333333333(02|04|01)|reasonCode|school_record|recorded_in_error|plan_changed|revertedBy|actorUserId|reason/i.test(json);
  out.ui = out.ui ?? {}; out.ui[name] = { synthetic: a, quinn: q };
  return out.ui[name];
}
const summarize = (p) => [...p.synthetic.cards, ...p.quinn.cards].map((c) => `${c.name}: badge=${c.dispositionBadge} status=[${c.badges.join('|')}] ${c.methodRow} selfReport=${c.selfReport} planChange=${c.requestPlanChange}`);

// ---- Phase 0 baseline
await phase('0-baseline'); log('UI baseline', { cards: summarize(out.ui['0-baseline']) });

// ---- record real dispositions
let s = await snap();
log('staff snapshot dismissals (before)', { rows: s.dismissals.map((d) => ({ s: d.studentId.slice(-2), state: d.state, version: d.version, otherMethod: d.otherMethod })) });
let d = row(s, ID.alice);
log('record Alice ABSENT (Teacher, classroom_staff)', { http: brief(await call('POST', `/v1/dismissals/${d.dismissalId}/mark-absent`, tok.TE, { expectedVersion: d.version })) });
d = row(s, ID.bob);
log('record Bob BUS (Teacher)', { http: brief(await call('POST', `/v1/dismissals/${d.dismissalId}/dismiss-other-method`, tok.TE, { expectedVersion: d.version, method: 'bus' })) });
d = row(s, ID.riley);
log('record Riley WALKER (school_admin, reasonCode school_record)', { http: brief(await call('POST', `/v1/dismissals/${d.dismissalId}/dismiss-other-method`, tok.AD, { expectedVersion: d.version, method: 'walker', reasonCode: 'school_record' })) });
log('school_admin record WITHOUT reasonCode refused (Jordan)', { http: brief(await call('POST', `/v1/dismissals/${row(s, ID.jordan).dismissalId}/mark-absent`, tok.AD, { expectedVersion: row(s, ID.jordan).version })) });
log('Jordan (ready_for_pickup) absent by Teacher refused', { http: brief(await call('POST', `/v1/dismissals/${row(s, ID.jordan).dismissalId}/mark-absent`, tok.TE, { expectedVersion: row(s, ID.jordan).version })) });
s = await snap();
const rec = Object.fromEntries(['alice', 'bob', 'riley', 'jordan'].map((k) => [k, row(s, ID[k])]));
log('staff snapshot dismissals (after record)', { rows: Object.entries(rec).map(([k, r]) => ({ k, state: r.state, version: r.version, otherMethod: r.otherMethod })) });

// ---- parent-token authorization
for (const [who, k] of [['Avery Synthetic', 'AS'], ['Avery Quinn', 'AQ']]) {
  const kid = k === 'AS' ? rec.alice : rec.riley;
  log(`parent token (${who}) cannot record`, { http: brief(await call('POST', `/v1/dismissals/${kid.dismissalId}/mark-absent`, tok[k], { expectedVersion: kid.version })) });
  log(`parent token (${who}) cannot dismiss-other-method`, { http: brief(await call('POST', `/v1/dismissals/${kid.dismissalId}/dismiss-other-method`, tok[k], { expectedVersion: kid.version, method: 'bus' })) });
  log(`parent token (${who}) cannot REVERT`, { http: brief(await call('POST', `/v1/dismissals/${kid.dismissalId}/revert`, tok[k], { expectedVersion: kid.version, reasonCode: 'recorded_in_error' })) });
}
log('Teacher (classroom_staff) cannot revert', { http: brief(await call('POST', `/v1/dismissals/${rec.alice.dismissalId}/revert`, tok.TE, { expectedVersion: rec.alice.version, reasonCode: 'recorded_in_error' })) });
log('RCC cannot revert', { http: brief(await call('POST', `/v1/dismissals/${rec.alice.dismissalId}/revert`, tok.RCC, { expectedVersion: rec.alice.version, reasonCode: 'recorded_in_error' })) });
log('school_admin revert without reasonCode refused', { http: brief(await call('POST', `/v1/dismissals/${rec.alice.dismissalId}/revert`, tok.AD, { expectedVersion: rec.alice.version })) });
log('school_admin revert Jordan (ready_for_pickup, not a disposition) refused', { http: brief(await call('POST', `/v1/dismissals/${rec.jordan.dismissalId}/revert`, tok.AD, { expectedVersion: rec.jordan.version, reasonCode: 'recorded_in_error' })) });
const afterDenied = await snap();
log('staff snapshot unchanged after denied attempts', { rows: ['alice', 'bob', 'riley'].map((k) => ({ k, state: row(afterDenied, ID[k]).state, version: row(afterDenied, ID[k]).version })) });

// ---- Phase 1: after record
await phase('1-recorded'); log('UI after record', { cards: summarize(out.ui['1-recorded']) });
// car visit probe while dispositions active (what Self-report would call)
for (const k of ['alice', 'bob', 'riley']) log(`car visit for ${k} (disposition active)`, { http: brief(await call('POST', '/v1/visits', tok.RCC, { sessionId: SESSION, laneId: 'L1', vehicleId: '66666666-6666-4666-8666-666666666601', studentIds: [ID[k]], queueImmediately: true })) });

// ---- school_admin Q2 revert
const rv = {};
for (const [k, code] of [['alice', 'recorded_in_error'], ['bob', 'recorded_in_error'], ['riley', 'plan_changed']]) {
  const cur = row(await snap(), ID[k]);
  const r = await call('POST', `/v1/dismissals/${cur.dismissalId}/revert`, tok.AD, { expectedVersion: cur.version, reasonCode: code });
  rv[k] = r; log(`school_admin REVERT ${k} (${code})`, { http: brief(r), responseKeys: r.body ? Object.keys(r.body).sort() : null });
}
log('double revert Bob refused', { http: brief(await call('POST', `/v1/dismissals/${rec.bob.dismissalId}/revert`, tok.AD, { expectedVersion: rv.bob.body?.version ?? 99, reasonCode: 'recorded_in_error' })) });
s = await snap();
log('staff snapshot dismissals (after revert)', { rows: ['alice', 'bob', 'riley', 'jordan'].map((k) => ({ k, state: row(s, ID[k]).state, version: row(s, ID[k]).version, otherMethod: row(s, ID[k]).otherMethod })) });

// ---- Phase 2: after revert
await phase('2-reverted'); log('UI after revert', { cards: summarize(out.ui['2-reverted']) });
for (const k of ['alice', 'bob', 'riley']) log(`car visit for ${k} after revert`, { http: brief(await call('POST', '/v1/visits', tok.RCC, { sessionId: SESSION, laneId: 'L1', vehicleId: '66666666-6666-4666-8666-666666666601', studentIds: [ID[k]], queueImmediately: true })) });

// ---- c4 terminal-visit observation (read/real routes only; Backend untouched). Jordan: seeded car visit ...2211 queued, ready_for_pickup.
{
  const jvisit = async () => (await snap()).visits.map((v) => ({ id: v.visitId.slice(-4), state: v.state, students: (v.studentIds ?? []).map((x) => x.slice(-2)) }));
  log('visits (after revert, before Jordan probes)', { rows: await jvisit() });
  let j = row(await snap(), ID.jordan);
  log('Jordan dismissal before', { rows: [{ state: j.state, version: j.version }] });
  const h = await call('POST', `/v1/dismissals/${j.dismissalId}/handoff`, tok.RCC, { expectedVersion: j.version, visitId: 'bbbb2222-2222-4222-8222-222222222211' });
  log('Jordan handoff on seeded queued visit (RCC)', { http: brief(h), keys: h.body ? Object.keys(h.body).sort() : null, releaseCommitId: h.body?.releaseCommitId ?? h.body?.commitId ?? null });
  j = row(await snap(), ID.jordan);
  log('Jordan dismissal after handoff', { rows: [{ state: j.state, version: j.version }] });
  const cv = await call('POST', '/v1/visits/bbbb2222-2222-4222-8222-222222222211/cancel', tok.RCC, { expectedVersion: (await snap()).visits.find((v) => v.visitId.endsWith('2211'))?.version, reasonCode: 'other' });
  log('cancel Jordan visit', { http: brief(cv) });
  log('visits (after cancel attempt)', { rows: await jvisit() });
}
fs.writeFileSync(`${OUT}c4-rerun.json`, JSON.stringify(out, null, 1));
await browser.close();
for (const st of out.steps) console.log(st.name, JSON.stringify(st.http ?? st.cards ?? st.rows));
