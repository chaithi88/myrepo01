# TASK-P2-093e: the guardian pickup panel must check the party (from QA P2-091 O-5)

- **Branch:** `task/P2-093e-teacher-guardian-panel-party`, base main `8a0ee9e`, worktree `/workspace/rideguard-wt-teacher-p2093e`.
- **Commits:** code `b4e697e`. The evidence commit is the one that adds this file.
- **Scope:** teacher-web and evidence only. Nothing was pushed or merged. `services/cloud-api` is unedited (it was only read). The demo was never touched.

## Bug and root cause

QA's P2-091 finding O-5: after a **delegate** (QR) consumption, the `/pickup` panel "Guardian pickup (no delegation)" showed steps 2–5 as done, with "Recovered from server: release is authorized".

Root cause is in `apps/teacher-web/src/lib/guardianPickup.ts`. Two functions inferred completion from the **dismissal state alone**, with no party check:
- **`guardianStepDone`:**
  - reserve/commit were done when `serverPastCommit(d)` (release_authorized + releaseCommitId, or handed_over);
  - authorize was done when release_authorized/handed_over;
  - physical was done when handed_over.
- **`recoverGuardianStep` (N2 reload recovery):** returned `physical`/`done` from the same states.

A delegate handoff reaches the same `release_authorized` and `handed_over` states, so the guardian panel marked itself complete and showed the recovered banner.

## Is the deciding field available? Yes

The server already returns it, and the panel already fetches it.

`GET /v1/visits/{visitId}/students/{studentId}/guardians` (`listVisitStudentGuardians`) returns `partyRecorded: 'none'|'guardian'|'delegate'`:
- 'delegate' when the `visit_party` row has a `delegation_id`;
- 'guardian' otherwise;
- 'none' when there is no row.

This comes from `services/cloud-api/src/services/guardianArrivalService.ts`, which I read only. QR validate writes the delegate `visit_party` row. Reserve/commit always use the recorded `visit_party`, so the `partyType` they return also comes from the server.

## Fix (display only)

**In `guardianPickup.ts`:**
- **`guardianPanelParty(progress)`:** returns 'delegate' if the server's `partyRecorded`, or the server-returned `partyType` on a reserve/commit, is a delegate (a delegate on either side wins). Otherwise it returns `partyRecorded`.
- **`guardianStepDone`:** every step is done only when that party is a **guardian**:
  - reserve/commit: a local `partyType:'guardian'` result, or the server being past commit;
  - authorize/physical: as before.
- **`recoverGuardianStep(d, visitId, localCommit, party)`:** the new `party` argument must be `'guardian'`, and a held local commit must also have `partyType:'guardian'`. Otherwise it returns null (fail closed).
- **`guardianPanelView(...)`:** a pure model. A delegate party gives `{kind:'delegate', note:'Pickup handled via delegation; guardian steps not used.'}`. Otherwise it gives the five steps, with done/enabled exactly as from `guardianStepDone`/`guardianStepEnabled`, plus `recovered`.

**In `GuardianPickupPanel.tsx`:** the panel renders from `guardianPanelView`. With a delegate party it shows the neutral note in place of the step list: no steps, no ✓, and no step buttons. The student picker, the Recheck button (the same GET), and the blocked/error banners stay. The recovered banner only shows on the guardian path.

**Other parties:**
- **No party (`'none'`):** stays as before (steps shown, same enabling). In theory a past-commit dismissal with no party would now show no ✓, but authorize requires a commit, and a commit requires a recorded party.
- **`'unknown'`:** this covers the first paint before the GET returns, and a failed GET. It is the safest neutral display: steps shown, no server-derived ✓, and no recovered banner.

**Requests:** the same five API functions, one call site each, and the same GET on mount (pinned by a test). No server calls, request bodies or authorization were changed.

**Enabled state, stated plainly:** `guardianStepEnabled('physical')` goes through `recoverGuardianStep`, which the task requires to check that the party is a guardian. So **the panel's physical button is now enabled only when the server-recorded party is a guardian.** Previously, with a delegate or an unknown party during release_authorized, it was enabled from state alone. No other step's enabled logic changed.
- For a delegate, the panel shows no buttons at all. The delegate's physical handoff stays on the Enhanced ready card (`enhancedReadyCardStep`), which is unchanged.
- For 'unknown', a failed GET now also leaves physical disabled in this panel until Recheck succeeds. The ready card still offers it.

## Tests and counts

- **Typecheck:** exit 0.
- **Unit tests:** 270/270 pass (baseline 255/255).
  - **New:** `test/guardian-panel-party.test.tsx`, 15 tests in 5 suites, added to the `test` script.
    - delegate + handed_over → neutral note, no done steps;
    - delegate + release_authorized → the same, and physical is not enabled;
    - a delegate partyType from reserve/commit also counts;
    - reload recovery with a delegate party → null; with unknown/none → no ✓ and no banner;
    - guardian release_authorized reload → recovered, steps 1–4 done, physical next;
    - guardian handed_over → all done;
    - in-session guardian local reserve/commit;
    - the view equals `guardianStepDone`/`guardianStepEnabled`;
    - the display helpers make no requests (fetch mock: 0 calls);
    - panel source pin: the same API imports, one call site each, the same mount GET;
    - SSR render of the first paint with release_authorized/handed_over shows no ✓ and no `data-done="true"` banner.
  - **Updated:** 3 N2 tests in `ready-card-split.test.ts` now pass the party 'guardian' and use the new source pin.
- **Build:** Next build exit 0.
- **Live, on throwaway TCP PG** (fresh DBs `p2093e_live` and `p2093e_guardian` on 127.0.0.1:55293; APIs on 4495 and 4496; signed `mintDemoToken` JWTs):
  - `test:integration`: 15/15 pass. The new test feeds the server data after the delegate handoff through the helper: `handed_over`, `partyRecorded:"delegate"`, view `delegate`, no done steps, recovery null. The old state-only logic would have marked the steps done.
  - `test:integration:guardian`: 21/21 pass. N2 now uses the server `partyRecorded` ('guardian') → recovered. After handed_over, all 5 steps are done.
- **Teardown:** APIs killed, PG stopped, `/tmp/p2093e-pg` removed. Demo ports 3002/4000/5432 have the same PIDs (36212/36168/34180) before and after.

Evidence is in `evidence/test-runs/2026-10-25-p2-093e-guardian-panel-party/`. Logs are saved as .txt and were secret-scanned; 8 seed Bearer JWTs were redacted.

## Gaps

1. **The dismissal DTO has no party field.** The panel relies on the separate `partyRecorded` GET. While that GET is pending or failed ('unknown'), the panel shows the neutral display (no ✓). It does not guess.
2. **No commit-level party link.** `partyRecorded` is the visit+student's *current* `visit_party` row. The server doesn't say which party a given `releaseCommitId` belongs to. Reserve/commit always use that row, so they agree today. If the server ever re-pointed `visit_party` after a commit (`UPDATE visit_party` exists in authorizationProtocolService), the display would follow the current row. This is a server-side question, not fixed here.
3. **Live delegate `release_authorized` was not observed separately.** The existing live flow goes from authorize straight to physical, so only `handed_over` was checked live. `release_authorized` for a delegate is covered by the unit tests only.
4. **The heading still reads "Guardian pickup (no delegation)" in delegate mode.** The note underneath explains it. The copy was not changed beyond what the task asked.
