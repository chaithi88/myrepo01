/**
 * J2B — delegate Enhanced path through the REAL Teacher UI (Playwright/Chrome), fresh DB.
 * Token handling as an operator would do it (P2-093c, no seed prefill, NEXT_PUBLIC_RIDEGUARD_DEMO_HELPERS never set):
 * the delegate's presentation token is the one minted for the delegate pass by the API (POST /v1/claims/{t}/presentations,
 * the call delegate-web makes), TYPED into the verifier field; the field must start empty and hold exactly that token
 * before every Validate. Then reserve/commit consumption in the verifier panel, and the P2-093b split ready-card.
 * Oracles: specs/05 (validate is read-only; consume != physical), specs/09, OpenAPI validateQrPresentation /
 * reserve / commit, authorizeHandoff P2-086a R-1 + P2-097b, confirmPhysicalHandoff; P2-097 (e); TASK-P2-093c handoff.
 * P2-101 (NF-10): the seeded verification predates the party, so the contracted order is commit -> record a driver
 * verification for this visit/party (the verifier panel's "Record driver verification", product UI) -> authorize.
 * J2B.05 proves Authorize is refused (403 DRIVER_VERIFICATION_REQUIRED) with only the stale seeded verification.
 */
import fs from 'node:fs';
import path from 'node:path';
import { ACT, IDS, delegateQr, get, parentChild, rccDismissal, rccDismissalRow, teacherDismissal } from '../lib/common.ts';
import { check, type StepDef } from '../lib/runner.ts';
import { pickup, readyCard as RC, signIn, signInVerifier, verifierPanel as VP } from '../lib/teacher-ui-selectors.ts';
import type { JourneyModule } from './types.ts';

const S = IDS.sessionOakEnhanced, D = IDS.dismissalJordanEnhanced, ST = IDS.studentJordan, V = IDS.visitOakEnhanced;

export const J2B: JourneyModule = {
  id: 'J2B', browser: true, title: 'Teacher UI (Playwright/Chrome): delegate token typed by operator -> validate -> reserve/commit consumption -> split ready-card authorize -> physical',
  steps: (ctx) => {
    const st: Record<string, any> = {};
    const shot = async (pg: any, name: string) => { if (!ctx.outDir || !pg) return; const dir = path.join(ctx.outDir, 'screens'); fs.mkdirSync(dir, { recursive: true }); await pg.screenshot({ path: path.join(dir, `J2B-${name}.png`), fullPage: true }); };
    const page = () => { check(ctx.page, 'no Playwright page (browser setup failed)'); return ctx.page!; };
    const openPickup = async (pg: any, actorBtn: (p: any) => any) => {
      await pg.goto(`${ctx.teacherBase}/`, { waitUntil: 'domcontentloaded' }); await actorBtn(pg).click();
      await pg.waitForURL(/\/pickup/, { timeout: 30000 }).catch(async () => { await pg.goto(`${ctx.teacherBase}/pickup`, { waitUntil: 'domcontentloaded' }); });
      await pickup.sessionSelect(pg).waitFor({ timeout: 20000 });
      await pg.waitForFunction((sid: string) => !!document.querySelector(`select#sess-p option[value="${sid}"]`), S, { timeout: 20000 });
      await pickup.sessionSelect(pg).selectOption(S);
      await VP.visitLine(pg).first().waitFor({ timeout: 30000 }); };
    const typeToken = async (pg: any) => {
      const f = VP.token(pg); await f.waitFor({ timeout: 15000 });
      const pre = await f.inputValue(); check(pre === '', `verifier field pre-filled (${pre.length} chars) - seed prefill must be gone (P2-093c)`);
      await f.pressSequentially(st.opaqueToken, { delay: 2 }); const v = await f.inputValue();
      check(v === st.opaqueToken, `field holds ${v.length} chars, not exactly the delegate token`); };
    const validate = async (pg: any) => { check(await VP.token(pg).inputValue() === st.opaqueToken, 'token replaced before Validate'); await VP.validate(pg).click();
      await pg.waitForFunction(() => /valid:\s*(true|false)/i.test(document.querySelector('[aria-label="Enhanced verifier panel"]')?.textContent ?? ''), null, { timeout: 15000 }).catch(() => undefined); };
    const net: Array<{ status: number; code: string | null }> = []; let listening = false;
    const listen = (pg: any) => { if (listening) return; listening = true;
      pg.on('response', async (r: any) => { if (r.request().method() === 'POST' && /\/v1\/dismissals\/[^/]+\/handoff$/.test(new URL(r.url()).pathname)) {
        let code: string | null = null; try { code = (await r.json())?.code ?? null; } catch { /* no body */ }
        net.push({ status: r.status(), code }); if (ctx.outDir) fs.appendFileSync(path.join(ctx.outDir, 'http-bodies.jsonl'), JSON.stringify({ journey: 'J2B', source: 'browser', method: 'POST', path: new URL(r.url()).pathname, status: r.status(), code }) + '\n'); } }); };
    const deleg = async () => (await get(`/v1/delegations/${st.delegationId}`, ACT.avery, undefined, 'J2B delegation state')).body;
    const steps: StepDef[] = [
      { id: 'J2B.00', title: 'API: Avery creates a delegation for Jordan; delegate claim approve-access + mint presentation (the delegate pass token); Jordan ready_for_pickup', oracle: 'specs/09 delegation + delegate pass; OpenAPI createDelegation / approveClaimAccess / mintPresentation',
        fn: async (c) => { const q = await delegateQr(ST); c.note('create delegation', q.create); Object.assign(st, q);
          const d = await rccDismissalRow(S, D); st.d0 = d; check(d.state === 'ready_for_pickup', `state ${d.state}`); } },
      { id: 'J2B.01', title: 'UI verifier (enhanced_verifier): /pickup Enhanced session; field EMPTY (no seed prefill); operator types the delegate token; field holds exactly that token', oracle: 'TASK-P2-093c handoff (no seed-token prefill; typed token survives remount); specs/05 operator-assisted token entry',
        fn: async () => { const p = page(); await openPickup(p, signInVerifier); await typeToken(p); await shot(p, '01-verifier-token-typed');
          check(await p.locator('[data-shared-outcome="jordan-enhanced"]').count() === 0, 'demo banner shown (demo helpers must be off)'); } },
      { id: 'J2B.02', title: 'UI Validate -> valid: true, consumed: false, delegationId shown; API: delegation still active, not consumed (validate is read-only)', oracle: 'specs/05 (validate != consume); OpenAPI validateQrPresentation',
        fn: async () => { const p = page(); await validate(p); await shot(p, '02-verifier-validated'); const t = await VP.text(p);
          check(/valid:\s*true/i.test(t) && /consumed:\s*false/i.test(t), `panel: ${t.slice(0, 300)}`); check(t.includes(st.delegationId), 'delegationId not shown');
          const d = await deleg(); check(d.state === 'active', `delegation ${d.state} after validate`); } },
      { id: 'J2B.03', title: 'UI pickup staff (new browser context): type token, Validate, Reserve release, Commit consumption -> API delegation consumed with releaseCommitId; dismissal NOT handed_over', oracle: 'specs/05 (consume != physical); OpenAPI reserve/commit; specs/09',
        fn: async () => { const br = page().context().browser(); st.ctx2 = await br.newContext({ viewport: { width: 1280, height: 1000 } }); const p = await st.ctx2.newPage(); st.staff = p;
          await openPickup(p, signIn.pickupActor); await typeToken(p); await validate(p);
          check(/valid:\s*true/i.test(await VP.text(p)), `staff validate: ${(await VP.text(p)).slice(0, 200)}`);
          await VP.reserve(p).click(); await p.waitForFunction(() => /Reservation /.test(document.querySelector('[aria-label="Enhanced verifier panel"]')?.textContent ?? ''), null, { timeout: 15000 });
          const respP = p.waitForResponse((r: any) => /\/commit-consumption$/.test(new URL(r.url()).pathname) && r.request().method() === 'POST', { timeout: 15000 });
          await VP.commit(p).click(); const resp = await respP; const cb = await resp.json().catch(() => ({}));
          check(resp.status() === 200 && cb.delegationState === 'consumed' && cb.releaseCommitId, `commit-consumption ${resp.status()} ${cb.delegationState}`); st.releaseCommitId = cb.releaseCommitId;
          await p.waitForFunction(() => /Consumed releaseCommitId=/.test(document.querySelector('[aria-label="Enhanced verifier panel"]')?.textContent ?? ''), null, { timeout: 15000 });
          await shot(p, '03-staff-consumed');
          const d = await deleg(); check(d.state === 'consumed', `delegation ${d.state}`);
          check((await VP.text(p)).includes(st.releaseCommitId), 'UI commit line does not show the server releaseCommitId');
          const r = await rccDismissalRow(S, D); check(r.state !== 'handed_over', 'consume collapsed into physical'); } },
      { id: 'J2B.04', title: 'UI split ready-card (Continue to physical): Authorize enabled, Physical DISABLED before authorize', oracle: 'P2-097 (e); specs/05 l.24/ADR-008; TASK-P2-093b',
        fn: async () => { const p = st.staff; check(p, 'no staff page'); listen(p); await VP.continuePhysical(p).click(); await RC.root(p).waitFor({ timeout: 15000 });
          await shot(p, '04-ready-card'); check(await RC.authorize(p).isEnabled() && !(await RC.physical(p).isEnabled()), `authorize=${await RC.authorize(p).isEnabled()} physical=${await RC.physical(p).isEnabled()}`); } },
      { id: 'J2B.05', title: 'UI NEGATIVE: Authorize with only the seeded (pre-party) verification -> refused (browser saw 403 DRIVER_VERIFICATION_REQUIRED); Physical STAYS disabled; dismissal unchanged', oracle: 'TASK-P2-101 NF-10 (only a verification recorded at/after the committed party, naming it, counts; else 403 DRIVER_VERIFICATION_REQUIRED); OpenAPI authorizeHandoff P2-097b; TASK-P2-093b',
        fn: async () => { const p = st.staff; const before = await rccDismissalRow(S, D); await RC.authorize(p).click();
          await RC.error(p).waitFor({ timeout: 20000 }).catch(() => undefined); await p.waitForTimeout(300);
          await p.waitForFunction(() => !(document.querySelector('[data-testid="enhanced-ready-authorize"]') as HTMLButtonElement | null)?.disabled, null, { timeout: 10000 }).catch(() => undefined);
          await shot(p, '05-refused-stale-verification'); const last = net[net.length - 1];
          check(last && last.status === 403 && last.code === 'DRIVER_VERIFICATION_REQUIRED', `browser handoff response ${JSON.stringify(last)}`);
          check(!(await RC.physical(p).isEnabled()), 'PHYSICAL enabled after a refused authorize');
          const d = await rccDismissalRow(S, D); check(d.state === before.state && d.version === before.version && !d.releaseCommitId, `dismissal changed ${d.state} v${d.version}`); } },
      { id: 'J2B.06', title: 'UI verifier (enhanced_verifier page from J2B.01/02): "Record driver verification" AFTER the commit -> "Driver verified"; a new verification row exists on the visit', oracle: 'TASK-P2-101 NF-10 order + open item 4 (EnhancedVerifierPanel records one after QR validate); OpenAPI recordDriverVerification (enhanced_verifier only)',
        fn: async () => { const p = page(); const n0 = (await ctx.db.all(`SELECT id FROM driver_verification WHERE visit_id = ?`, [V])).length;
          const btn = VP.root(p).getByRole('button', { name: /Record driver verification/ }); check(await btn.isEnabled(), 'Record driver verification disabled'); await btn.click();
          await VP.root(p).getByRole('button', { name: /^Driver verified$/ }).waitFor({ timeout: 15000 }); await shot(p, '06-driver-verified');
          const n1 = (await ctx.db.all(`SELECT id FROM driver_verification WHERE visit_id = ?`, [V])).length; check(n1 === n0 + 1, `verification rows ${n0} -> ${n1}`); } },
      { id: 'J2B.07', title: 'UI Authorize (retry in the same ready-card) -> API release_authorized with releaseCommitId = delegate consumption commit; Physical enabled', oracle: 'OpenAPI authorizeHandoff P2-086a R-1 + P2-097b; TASK-P2-101 NF-10; specs/03',
        fn: async () => { const p = st.staff; check(await RC.authorize(p).isEnabled(), 'authorize not re-enabled after refusal'); await RC.authorize(p).click();
          await p.waitForFunction(() => !(document.querySelector('[data-testid="enhanced-ready-physical"]') as HTMLButtonElement | null)?.disabled, null, { timeout: 20000 }).catch(() => undefined);
          await shot(p, '07-authorized'); const d = await rccDismissalRow(S, D);
          check(d.state === 'release_authorized' && d.releaseCommitId === st.releaseCommitId, `dismissal ${d.state} rc=${d.releaseCommitId} want ${st.releaseCommitId}; last browser handoff ${JSON.stringify(net[net.length - 1])}`);
          check(await RC.physical(p).isEnabled(), 'physical not enabled after authorize'); } },
      { id: 'J2B.08', title: 'UI Confirm physical handoff -> API handed_over; delegation stays consumed', oracle: 'OpenAPI confirmPhysicalHandoff; specs/03/05',
        fn: async () => { const p = st.staff; await RC.physical(p).click();
          await p.waitForFunction(() => document.querySelector('[data-testid="enhanced-ready-card"]')?.getAttribute('data-step') === 'done' || !document.querySelector('[data-testid="enhanced-ready-card"]'), null, { timeout: 20000 }).catch(() => undefined);
          await shot(p, '08-physical'); const d = await rccDismissalRow(S, D); check(d.state === 'handed_over', `state ${d.state}`);
          const g = await deleg(); check(g.state === 'consumed', `delegation ${g.state}`); } },
      { id: 'J2B.09', title: 'Cross-surface: Parent Today handed_over/completed; Teacher list = snapshot = RCC (state, version, releaseCommitId)', oracle: 'specs/13 cross-surface consistency; specs/07/08/09',
        fn: async (c) => { try { const { child, r } = await parentChild(ACT.avery, ST); c.note('parent', r); check(child?.dismissalState === 'handed_over' && child?.broadStatus === 'completed', `parent ${child?.dismissalState}/${child?.broadStatus}`);
          const t = await teacherDismissal(S, ST); const rc = await rccDismissal(S, ST); c.note('teacher', t.r1); c.note('rcc', rc.r);
          const pick = (d: any) => JSON.stringify({ state: d?.state, version: d?.version, releaseCommitId: d?.releaseCommitId ?? null });
          check(pick(t.list) === pick(t.snap) && pick(t.snap) === pick(rc.snap) && rc.snap?.releaseCommitId === st.releaseCommitId, `teacherList=${pick(t.list)} teacherSnap=${pick(t.snap)} rcc=${pick(rc.snap)}`); }
          finally { await st.ctx2?.close().catch(() => undefined); } } },
    ];
    return steps;
  },
};
