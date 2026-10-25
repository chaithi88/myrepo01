/**
 * J1B — J1 guardian Enhanced path driven through the REAL Teacher web UI (apps/teacher-web /pickup, Teacher P2-093 +
 * P2-093b at 0b03ebd) with Playwright + Chrome; API/DB state asserted after every UI step; a screenshot per step
 * (screens/J1B-*.png). This is the ONLY click-through coverage of the Teacher guardian panels and the split
 * ready-card (Teacher has node:test only). Surfaces: GuardianArrivalPanel (list guardians, confirm arrival),
 * GuardianPickupPanel (reserve, commit), EnhancedReadyCardDialog ("1. Authorize release", "2. Confirm physical
 * handoff"; two refused-authorize negatives where physical must stay disabled). UI structure: lib/teacher-ui-selectors.ts.
 * UI oracles (contract/design, not the implementation):
 *  - specs/08 TeacherView: "The screen clearly distinguishes QR validated, driver verified, release commit pending,
 *    and physical handoff completed"; "a short confirmation step for actual handoff"; "release decisions stay
 *    individual"; "Display pending only until the server outcome is known".
 *  - evidence/handoffs/TASK-P2-093.md (Architect PASS, P2-097 Part 2): pickup_staff only; four separate buttons;
 *    each step enabled only by the server-confirmed result of the previous one; partyType only (D7, no guardian id).
 *  - OpenAPI authorizeHandoff P2-086a R-1 + P2-097b preconditions (driver verification; active authorized_driver).
 *  - P2-097 Part 2 (e), specs/05 l.24, ADR-008: Enhanced authorize and physical handoff are separate actions;
 *    TASK-P2-093b handoff: physical enabled only when the server row is release_authorized with a releaseCommitId.
 *  - OpenAPI listVisitStudentGuardians (names only, confirmable) / confirmGuardianArrival.
 */
import fs from 'node:fs';
import path from 'node:path';
import { ACT, IDS, activeAuthorizedDrivers, ensureAuthorizedDriver, setAuthorizedDriverStatus, get, parentChild, rccDismissal, rccDismissalRow, teacherDismissal, verify } from '../lib/common.ts';
import { check, expectStatus, type StepDef } from '../lib/runner.ts';
import { arrivalPanel as A, guardianPanel as G, pickup, readyCard as RC, signIn, type GuardianStep } from '../lib/teacher-ui-selectors.ts';
import type { JourneyModule } from './types.ts';

const S = IDS.sessionOakEnhanced, V = IDS.visitOakEnhanced, D = IDS.dismissalJordanEnhanced, ST = IDS.studentJordan;
const STEPS: GuardianStep[] = ['reserve', 'commit', 'authorize', 'physical'];
const JORDAN = /Jordan/;

export const J1B: JourneyModule = {
  id: 'J1B', browser: true, title: 'Teacher UI (Playwright/Chrome): guardian list + arrival -> reserve -> commit -> split ready-card (physical gated; 2 refused-authorize negatives) -> authorize -> physical',
  steps: (ctx) => {
    const st: Record<string, any> = {};
    const page = () => { check(ctx.page, 'no Playwright page (browser setup failed)'); return ctx.page!; };
    const shot = async (name: string) => { if (!ctx.outDir || !ctx.page) return; const dir = path.join(ctx.outDir, 'screens'); fs.mkdirSync(dir, { recursive: true }); await ctx.page.screenshot({ path: path.join(dir, `J1B-${name}.png`), fullPage: true }); };
    const enabled = async () => Object.fromEntries(await Promise.all(STEPS.map(async (s) => [s, await G.step(page(), s).isEnabled()]))) as Record<GuardianStep, boolean>;
    const done = async (s: GuardianStep) => (await G.stepItem(page(), s).getAttribute('data-done')) === 'true';
    const waitDone = async (s: GuardianStep) => { await G.stepItem(page(), s).and(page().locator('[data-done="true"]')).waitFor({ timeout: 20000 }).catch(() => undefined); };
    const uiError = async () => (await G.error(page()).count()) ? await G.error(page()).innerText() : '';
    const reservation = async () => ctx.db.get<{ id: string; release_commit_id: string | null; guardian_user_id: string | null; delegation_id: string | null }>(
      `SELECT id, release_commit_id, guardian_user_id, delegation_id FROM release_reservation WHERE visit_id = ? AND student_id = ? ORDER BY created_at DESC LIMIT 1`, [V, ST]);
    const click = async (s: GuardianStep) => { check(await G.step(page(), s).isEnabled(), `${s} button disabled before click (enabled=${JSON.stringify(await enabled())})`); await G.step(page(), s).click(); await waitDone(s); };
    /** Browser-observed responses to POST /v1/dismissals/{id}/handoff (the authorize call the UI made). */
    const net: Array<{ status: number; code: string | null }> = [];
    let listening = false;
    const listen = () => { if (listening || !ctx.page) return; listening = true;
      ctx.page.on('response', async (r: any) => { if (r.request().method() === 'POST' && /\/v1\/dismissals\/[^/]+\/handoff$/.test(new URL(r.url()).pathname)) {
        let code: string | null = null; try { code = (await r.json())?.code ?? null; } catch { /* no body */ }
        net.push({ status: r.status(), code }); if (ctx.outDir) fs.appendFileSync(path.join(ctx.outDir, 'http-bodies.jsonl'), JSON.stringify({ journey: 'J1B', source: 'browser', method: 'POST', path: new URL(r.url()).pathname, status: r.status(), code }) + '\n'); } }); };
    const lastHandoff = async () => { await page().waitForTimeout(300); return net[net.length - 1]; };
    const rcEnabled = async () => ({ authorize: await RC.authorize(page()).isEnabled(), physical: await RC.physical(page()).isEnabled() });
    const rcError = async () => (await RC.error(page()).count()) ? (await RC.error(page()).innerText()).trim() : '';
    const unchanged = async (label: string) => { const d = await rccDismissalRow(S, D); check(d.state === 'ready_for_pickup' && d.version === st.d0.version && !d.releaseCommitId, `${label}: dismissal changed -> ${d.state} v${d.version} rc=${d.releaseCommitId}`); };
    const refusedAuthorize = async (label: string) => {
      const p = page(); const before = await rcEnabled();
      check(before.authorize && !before.physical, `${label}: before click enabled=${JSON.stringify(before)}`);
      await RC.authorize(p).click();
      await RC.error(p).waitFor({ timeout: 20000 }).catch(() => undefined);
      await p.waitForFunction(() => !(document.querySelector('[data-testid="enhanced-ready-authorize"]') as HTMLButtonElement | null)?.disabled, null, { timeout: 10000 }).catch(() => undefined);
      const err = await rcError(); const after = await rcEnabled(); const stepAttr = await RC.stepAttr(p);
      check(err.length > 0, `${label}: no refusal shown in the ready-card`);
      check(!after.physical, `${label}: PHYSICAL ENABLED after a refused authorize (enabled=${JSON.stringify(after)})`);
      check(stepAttr !== 'physical' && stepAttr !== 'done', `${label}: dialog step=${stepAttr}`);
      await unchanged(label); return err;
    };
    const steps: StepDef[] = [
      { id: 'J1B.00', title: 'Fixtures: Jordan ready_for_pickup; ACTIVE authorized_driver row; seeded driver verification KEPT (recorded before any party -> not current under P2-101; a current one is recorded via the API after commit in J1B.08)', oracle: 'OpenAPI authorizeHandoff P2-097b preconditions; TASK-P2-101 NF-10 + open item 4',
        fn: async () => { const d = await rccDismissalRow(S, D); st.d0 = d; check(d.state === 'ready_for_pickup', `state ${d.state}`);
          await ensureAuthorizedDriver(ctx.db, ST, 'p2091-j1b-authorized-driver'); check(await activeAuthorizedDrivers(ctx.db, ST) >= 1, 'no active authorized_driver');
          st.seeded = (await ctx.db.all<{ id: string }>(`SELECT id FROM driver_verification WHERE visit_id = ?`, [V])).length; // read-only
          check(st.seeded >= 1, 'seed no longer records a driver verification on the visit'); } },
      { id: 'J1B.01', title: 'UI: sign in as seeded Oak pickup_staff actor -> /pickup, select the Enhanced session; guardian arrival + guardian pickup panels shown, no denial banners', oracle: 'TASK-P2-093 handoff (panels on /pickup in ENHANCED_SECURITY for pickup_staff; others see a denial banner); specs/08',
        fn: async () => { const p = page(); listen(); await p.goto(`${ctx.teacherBase}/`, { waitUntil: 'domcontentloaded' });
          await signIn.pickupActor(p).click(); await p.waitForURL(/\/pickup/, { timeout: 30000 });
          await pickup.sessionSelect(p).waitFor({ timeout: 20000 });
          await p.waitForFunction((sid) => !!document.querySelector(`select#sess-p option[value="${sid}"]`), S, { timeout: 20000 });
          await pickup.sessionSelect(p).selectOption(S);
          await G.root(p).waitFor({ timeout: 30000 }); await A.root(p).waitFor({ timeout: 30000 });
          check(await G.denied(p).count() === 0 && await p.getByTestId('guardian-arrival-denied').count() === 0, 'denial banner shown to pickup_staff');
          await shot('01-signed-in'); } },
      { id: 'J1B.02', title: 'UI guardian LIST: linked active guardian Avery listed by NAME (no guardian id in visible text), confirmable; pickup panel arrival not yet recorded, Reserve disabled', oracle: 'OpenAPI listVisitStudentGuardians (names only, confirmable); TASK-P2-093 (each step enabled only by the server-confirmed previous result); P2-097 D7',
        fn: async () => { const p = page(); await A.list(p).waitFor({ timeout: 20000 });
          const o = p.locator(`[data-testid="guardian-arrival-option"][data-guardian-id="${ACT.avery}"]`);
          check(await o.count() === 1, `Avery not listed (options=${await A.options(p).count()})`);
          const name = (await o.getByTestId('guardian-arrival-name').innerText()).trim(); check(/Avery/.test(name), `name ${name}`);
          check(!(await A.root(p).innerText()).includes(ACT.avery), 'guardian user id visible in arrival panel text');
          check(await o.getAttribute('data-confirmable') === 'true' && await A.confirm(o).isEnabled(), 'Avery not confirmable');
          await shot('02-guardian-list');
          const txt = await G.arrivalStatus(p).innerText(); check(!/guardian recorded/i.test(txt), `arrival already recorded: ${txt}`);
          check(!(await G.step(p, 'reserve').isEnabled()), 'Reserve enabled before arrival'); st.guardianName = name; } },
      { id: 'J1B.03', title: 'UI CONFIRM ARRIVAL -> confirmed banner; API: visit party guardian recorded; pickup panel arrival "guardian recorded", ONLY Reserve enabled; dismissal unchanged (arrival grants nothing)', oracle: 'OpenAPI confirmGuardianArrival; Proposal §2 (arrival grants no authority); TASK-P2-093 step gating; specs/08',
        fn: async (c) => { const p = page(); const o = p.locator(`[data-testid="guardian-arrival-option"][data-guardian-id="${ACT.avery}"]`);
          await A.confirm(o).click(); await A.confirmed(o).waitFor({ timeout: 20000 }).catch(() => undefined);
          check(await A.confirmed(o).count() === 1, `no confirmed banner; error: ${(await A.error(p).count()) ? await A.error(p).innerText() : ''}`);
          const g = c.note('guardians after', await get(`/v1/visits/${V}/students/${ST}/guardians`, ACT.pickup));
          check(g.status === 200 && g.body.partyRecorded === 'guardian', `partyRecorded=${g.body?.partyRecorded} (${g.status})`);
          await p.waitForFunction(() => /guardian recorded/.test(document.querySelector('[data-testid="guardian-pickup-step-arrival"]')?.textContent ?? ''), null, { timeout: 15000 }).catch(() => undefined);
          if (!/guardian recorded/i.test(await G.arrivalStatus(p).innerText())) { await G.recheckArrival(p).click(); await p.waitForTimeout(1500); }
          const txt = await G.arrivalStatus(p).innerText(); check(/guardian recorded/i.test(txt), `arrival status: ${txt}`);
          await p.waitForFunction(() => !(document.querySelector('[data-testid="guardian-pickup-step-reserve"]') as HTMLButtonElement | null)?.disabled, null, { timeout: 15000 }).catch(() => undefined);
          const e = await enabled(); await shot('03-arrival-confirmed');
          check(e.reserve && !e.commit && !e.authorize && !e.physical, `enabled=${JSON.stringify(e)} blocked=${(await G.blocked(p).count()) ? await G.blocked(p).innerText() : ''}`);
          await unchanged('arrival'); } },
      { id: 'J1B.04', title: 'UI RESERVE -> reserve done; Commit enabled, Authorize/Physical disabled; partyType guardian only (no guardian id); API: reservation uncommitted, guardian party; dismissal unchanged', oracle: 'Proposal §5; TASK-P2-088c; TASK-P2-093/P2-097 D7 (partyType only); specs/08',
        fn: async () => { const p = page(); await click('reserve'); await shot('04-reserved');
          check(await done('reserve'), `reserve not done; ui error: ${await uiError()}`);
          const e = await enabled(); check(e.commit && !e.authorize && !e.physical, `enabled=${JSON.stringify(e)}`);
          const party = await G.party(p).innerText(); check(/guardian/i.test(party), `party display: ${party}`);
          check(!(await G.root(p).innerText()).includes(ACT.avery), 'guardian user id leaked in panel');
          const r = await reservation(); check(r && !r.release_commit_id && r.guardian_user_id === ACT.avery && !r.delegation_id, `reservation row ${JSON.stringify(r)}`); st.reservationId = r!.id;
          await unchanged('reserve'); } },
      { id: 'J1B.05', title: 'UI COMMIT -> commit done; API: reservation committed (releaseCommitId); dismissal STILL ready_for_pickup (commit != authorize)', oracle: 'Proposal §6; specs/08 ("release commit pending" distinct); TASK-P2-093 step model',
        fn: async () => { await click('commit'); await shot('05-committed');
          check(await done('commit'), `commit not done; ui error: ${await uiError()}`);
          const r = await reservation(); check(r?.id === st.reservationId && r?.release_commit_id, `reservation not committed ${JSON.stringify(r)}`); st.releaseCommitId = r!.release_commit_id;
          await unchanged('commit'); } },
      { id: 'J1B.06', title: 'UI READY-CARD opened from Jordan\'s ready card: split dialog; "Authorize release" enabled, "Confirm physical handoff" DISABLED before authorize', oracle: 'P2-097 Part 2 (e) + specs/05 l.24/ADR-008 (separate authorize and physical actions); TASK-P2-093b handoff (physical enabled only on server release_authorized with releaseCommitId)',
        fn: async () => { const p = page(); const card = RC.card(p, JORDAN); await card.first().waitFor({ timeout: 20000 });
          await RC.open(card.first()).click(); await RC.root(p).waitFor({ timeout: 15000 });
          const e = await rcEnabled(); await shot('06-ready-card-before-authorize');
          check(e.authorize && !e.physical, `ready-card enabled=${JSON.stringify(e)} blocked=${(await RC.blocked(p).count()) ? await RC.blocked(p).innerText() : ''}`); } },
      { id: 'J1B.07', title: 'UI NEGATIVE: Authorize with NO CURRENT driver verification (only the seeded pre-party one) -> refused in the ready-card; Physical STAYS disabled; API: dismissal unchanged (server 403 DRIVER_VERIFICATION_REQUIRED, nothing written)', oracle: 'OpenAPI authorizeHandoff P2-097b "Driver verification (Enhanced, both party types)"; TASK-P2-101 NF-10; TASK-P2-093b (refusals show copy; physical gated on server state)',
        fn: async () => { st.err1 = await refusedAuthorize('no driver verification'); await shot('07-refused-no-verification');
          const http = await lastHandoff(); check(http?.status === 403 && http?.code === 'DRIVER_VERIFICATION_REQUIRED', `server response ${JSON.stringify(http)}`); } },
      { id: 'J1B.08', title: 'UI NEGATIVE: driver verification recorded (API) but authorized_driver row INACTIVE -> Authorize refused; Physical STAYS disabled; dismissal unchanged (403 AUTHORIZATION_INVALID); row restored', oracle: 'OpenAPI authorizeHandoff P2-097b "Authorized-driver row (Enhanced, as built)"; recordDriverVerification',
        fn: async (c) => { const v = c.note('verify', await verify(V, S, 'p2091-j1b-driver')); expectStatus(v, 201, undefined, 'driver-verifications');
          await setAuthorizedDriverStatus(ctx.db, ST, 'inactive');
          try { check(await activeAuthorizedDrivers(ctx.db, ST) === 0, 'authorized_driver still active');
            st.err2 = await refusedAuthorize('no active authorized_driver'); await shot('08-refused-no-authorized-driver');
            const http = await lastHandoff(); check(http?.status === 403 && http?.code === 'AUTHORIZATION_INVALID', `server response ${JSON.stringify(http)}`);
          } finally { await setAuthorizedDriverStatus(ctx.db, ST, 'active'); } } },
      { id: 'J1B.09', title: 'UI AUTHORIZE (separate action) -> API release_authorized with releaseCommitId = committed id (available via board API); NOT handed_over; Physical now ENABLED', oracle: 'OpenAPI authorizeHandoff P2-086a R-1 + P2-097b; specs/03 release_authorized != handed_over; P2-097 (e); TASK-P2-093b gate',
        fn: async () => { const p = page(); check(await activeAuthorizedDrivers(ctx.db, ST) >= 1, 'authorized_driver not restored');
          check(await RC.authorize(p).isEnabled(), 'authorize disabled'); await RC.authorize(p).click();
          await p.waitForFunction(() => !(document.querySelector('[data-testid="enhanced-ready-physical"]') as HTMLButtonElement | null)?.disabled, null, { timeout: 20000 }).catch(() => undefined);
          await shot('09-authorized');
          const d = await rccDismissalRow(S, D); check(d.state === 'release_authorized', `state ${d.state}; ui error: ${await rcError()}`);
          check(d.releaseCommitId && d.releaseCommitId === st.releaseCommitId, `releaseCommitId ${d.releaseCommitId} != committed ${st.releaseCommitId}`);
          const e = await rcEnabled(); check(e.physical, `physical not enabled after authorize (enabled=${JSON.stringify(e)})`);
          st.dialogText = (await RC.root(p).innerText()).replace(/\s+/g, ' ').slice(0, 300);
          check(/release_authorized/.test(st.dialogText), `dialog does not show server state release_authorized: ${st.dialogText}`); } },
      { id: 'J1B.10', title: 'UI CONFIRM PHYSICAL HANDOFF (separate action) -> API handed_over', oracle: 'OpenAPI confirmPhysicalHandoff; specs/03 handed_over; specs/08 ("confirms the actual handoff")',
        fn: async () => { const p = page(); await RC.physical(p).click();
          await p.waitForFunction(() => document.querySelector('[data-testid="enhanced-ready-card"]')?.getAttribute('data-step') === 'done' || !document.querySelector('[data-testid="enhanced-ready-card"]'), null, { timeout: 20000 }).catch(() => undefined);
          await shot('10-physical');
          const d = await rccDismissalRow(S, D); check(d.state === 'handed_over', `state ${d.state}; ui error: ${await rcError()}`); } },
      { id: 'J1B.11', title: 'Cross-surface after UI flow: Parent Today handed_over/completed; Teacher list = snapshot = RCC (state, version, releaseCommitId)', oracle: 'specs/13 cross-surface consistency; specs/07/08/09',
        fn: async (c) => { const { child, r } = await parentChild(ACT.avery, ST); c.note('parent', r); check(child?.dismissalState === 'handed_over' && child?.broadStatus === 'completed', `parent ${child?.dismissalState}/${child?.broadStatus}`);
          const t = await teacherDismissal(S, ST); const rc = await rccDismissal(S, ST); c.note('teacher', t.r1); c.note('rcc', rc.r);
          const pick = (d: any) => JSON.stringify({ state: d?.state, version: d?.version, releaseCommitId: d?.releaseCommitId ?? null });
          check(pick(t.list) === pick(t.snap) && pick(t.snap) === pick(rc.snap), `teacherList=${pick(t.list)} teacherSnap=${pick(t.snap)} rcc=${pick(rc.snap)}`);
          check(rc.snap?.state === 'handed_over' && rc.snap?.releaseCommitId === st.releaseCommitId, `rcc ${pick(rc.snap)}`);
          if (ctx.page) { await RC.close(ctx.page).click().catch(() => undefined); await ctx.page.waitForTimeout(800); await shot('11-board-after'); } } },
    ];
    return steps;
  },
};
