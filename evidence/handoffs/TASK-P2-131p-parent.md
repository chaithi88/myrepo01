# TASK-P2-131p-parent — read-only disposition status in parent-web (Parent)

- Authority: Chandra t529u (Thu 2026-12-03 6:49 PM CT), as reported by Coordinator. Contract: ADR-014, P2-131a design doc §7, TASK-P2-131a-architect.md §2.
- Branch `task/P2-131p-parent-dispositions`, fresh worktree `/workspace/rideguard-wt-parent-p131p`, base main `d15d9b75`. Local only, not pushed.
- Scope: `apps/parent-web` only (+ this handoff and `evidence/test-runs/2026-12-03-p2-131p/`). No parent-mobile, delegate-web, packages/ or services/ change.

## What parent-web shows (ChildCard badge `disposition-status`, linked/active children only)
| Server child (`/v1/parent/today`) | Added badge | Existing UI (unchanged) |
|---|---|---|
| `dismissalState: absent`, `otherMethod: null` | `Absent (recorded by school)` | broadStatus `other` → "Other method"; dismissalLabel "Absent" |
| `dismissed_other_method` + `otherMethod: bus` | `Bus (recorded by school; not a vehicle pickup)` | "Other method" + "Other method" |
| `dismissed_other_method` + `otherMethod: walker` | `Walker (recorded by school; not a vehicle pickup)` | same |
| retained (`dismissed_other_method`, `otherMethod` null) | none | unchanged |
| `otherMethod` absent (P2-131b not live), unknown/wrong-type value, `otherMethod` on any other state, or pending-school-approval link | none (fail closed, no crash) | unchanged |
Wording never says collected/released/handed over (INV-DISP-1/5). Labels are suggestions from the contract; wording is Parent's.

## Design / guarantees
- Additive only: new `TodayChildCard.disposition` (from `src/lib/dispositionStatus.ts`) and optional `ParentTodayChildDto.otherMethod`.
  `mapBroad`, `parentViewDismissalLabel`, `statusLabel`, `emptyDay` and `suggestsEnhancedMode` are untouched (t461u item 7).
- No staff names / reason text: the mapper builds the card only from `dismissalState` + `otherMethod` + existing fields, so extra payload keys are never copied.
  Tests inject recordedByName/staffName/actorName/reason/note/nested objects and prove they appear in neither the mapped card nor the rendered markup.
- No actions: no button, form, input, select or link is added (tested by markup counts vs a plain child; live: 0 inputs, 0 non-GET requests).
  Parents record nothing and no mutation is wired.
- Built against main's fixtures `parent-today-child.{bus,absent}.response.json`. No walker ParentTodayChild fixture exists on main,
  so walker is derived from the bus fixture in the test.

## Tests
- New `apps/parent-web/test/dispositionStatus.test.ts` (14; 10 fail when the mapper/card change is removed). Existing tests unchanged and passing.
- Final suite counts: see the report and `evidence/test-runs/2026-12-03-p2-131p/final-*.log`.

## Live
- Backend P2-131b is NOT on main (no 131b commit; a Backend worktree exists but is unmerged), so the real field cannot be verified live yet.
  Part 1 (real server, field absent): tolerant, no badge, no errors. Part 2 uses a labelled browser-level mock only to prove DOM rendering. Re-verify live once P2-131b merges.

## Contract gaps / outside Parent paths (flagged, not changed)
1. No `parent-today-child.walker.response.json` fixture (`packages/contracts/fixtures/responses/`); validator list at `packages/contracts/scripts/validate-schemas.mjs:2973` covers only bus + absent.
2. OpenAPI `ParentTodayChild.otherMethod` (`openapi.yaml:6692`) is declared on a schema that is `additionalProperties: false`, so anything other than the listed fields would be a contract violation; the live server today also sends `accessGranted`, which is not in the OpenAPI schema (observed in the live payload keys). Architect/Backend to reconcile.
3. The contract table says Parent shows `absent` with `otherMethod: null`; absent is distinguishable only by `dismissalState: absent`. Parent relies on that.
4. Pre-existing, unchanged: ChildCard has "Request plan change" / "Self-report arrival" buttons for every child, including ones with a recorded disposition. Not dispositions, but Coordinator may want them disabled for absent/bus/walker.
5. Q1–Q3 (ADR-014) remain open; PRD-009.1 stays Not met / OPEN. No G1 / Enhanced-complete / production-ready claim.

---
# Follow-up (Thu 2026-12-03, ~7:35–8:00 PM CT): live re-check vs Backend P2-131b/c + flag-4

Evidence: `evidence/test-runs/2026-12-03-p2-131p-followup/`. Backend tip `1902b424` (branch task/P2-131bc-dispositions-exit-close, NOT merged) was run
read-only from a detached checkout on a throwaway TCP pg (:55496) with cloud-api :4199 and parent-web :3200. The real Teacher routes recorded the dispositions.

## 1. Live results per child (guardian Avery sees four children)
| Child (plan) | Real route used | Server result | parent-web (real server) |
|---|---|---|---|
| Alice (no plan) | Teacher `POST /dismissals/:id/mark-absent` | 200 `absent`, `otherMethod` null | `Absent (recorded by school)` |
| Bob (bus) | Teacher `dismiss-other-method` `bus` | 200 `dismissed_other_method`, `otherMethod: bus` | `Bus (recorded by school; not a vehicle pickup)` |
| Riley (walker) | Teacher `dismiss-other-method` `walker` | 200 `otherMethod: walker` | `Walker (recorded by school; not a vehicle pickup)` |
| Jordan (car, ready_for_pickup) | absent attempted | 409 `INVALID_TRANSITION` | no badge; Self-report + Plan change buttons as before |
- Parent token calling mark-absent: 403 `ROLE_DENIED` (no parent-side mutation path). Parent-web issued 0 non-GET requests on load; the only writes
  in the UI run were the plan-change POSTs I triggered through the existing Pickup plan UI.
- `GET /v1/parent/today` child keys: broadStatus, dismissalState, displayName, familyId, otherMethod, permissions, pickupMethod, relationshipStatus, studentId (`accessGranted` gone).
  No staff id/name or reason text in the payload or DOM.

## 2. Flag-4 (server behaviour observed, then followed)
| Disposition | Car visit (what a self-report would lead to) | Plan-change `POST /v1/pickup-plans/:id/change-requests` (toMethod car) |
|---|---|---|
| absent (Alice, no plan) | 409 `STUDENT_UNAVAILABLE` "Student is not available for car pickup" | 201 `pending_school_review`, plan stays null |
| bus (Bob) | 409 `STUDENT_UNAVAILABLE` | 201 `pending_school_review`, live plan stays bus |
| walker (Riley) | 409 `STUDENT_UNAVAILABLE` | 201 `pending_school_review`, live plan stays walker |
| undecided (Jordan, car → walker) | n/a | 201 `pending_school_review` (baseline) |
- No eligibility signal exists in `GET /v1/pickup-plans*` (plans, cutoffHhmm, cutoffClass only).
- **a. Self-report arrival**: the button was a UI stub with no handler or server route (cloud-api has no guardian self-report route). It is now hidden for absent/bus/walker (`child.disposition`);
  unchanged for undecided, held, retained, field-absent, unknown-value and pending-link children.
- **b. Request plan change**: NOT gated, because the server accepts plan-change for these children (201, school review) and exposes no signal. The button only opens the Pickup plan tab.
  New `refusalNotice()` renders any server refusal as `message (CODE)` in the Pickup plan and Delegation panels; `STUDENT_UNAVAILABLE` also gets an explanatory line.
  Part B (labelled mock, since the live server never refuses) confirmed the rendering.
- Tolerance: with Backend 131b absent, `otherMethod` is missing → no badge, buttons unchanged (tests: field-absent case).
- Tests: `test/flag4SelfReportAndRefusal.test.ts` (15; 4 fail without the change). The disposition markup test now expects exactly one fewer button (self-report) and nothing added.

## Gaps outside Parent paths (flagged, not changed)
1. Server accepts plan-change requests for a child with a final disposition (201 pending_school_review). Backend/Architect may want a refusal or a documented rule; parent-web follows whatever the server does.
2. No guardian self-report route exists server-side, while the UI shows a "Self-report arrival" button (now hidden after dispositions only).
3. The seed links Alice/Bob to no guardian; I added synthetic relationship rows in the throwaway DB to see them in Parent Today (reset-and-link.sh). A seed-level guardian link for Alice/Bob would let QA see all three dispositions in Parent.
4. The Backend worktree `/workspace/rideguard-wt-backend-P2-131` has uncommitted modifications (test files); I used only the committed tip `1902b424`.
5. Still no walker `ParentTodayChild` contract fixture (carried over).

---
# Follow-up 3 (Thu 2026-12-03, ~8:04 PM CT): P2-131a4 / a4b fixtures — Q2 revert + official walker

Authority: Architect contract on local main `d3c97391`. Parent deltas in `evidence/handoffs/TASK-P2-131a-architect.md` §10.4 and §11.4.
Branch `task/P2-131p3-revert-fixtures`. Evidence: `evidence/test-runs/2026-12-03-p2-131a4-parent/`. Fixture-level only; no live run (Backend Avery Synthetic `211b90bc` unmerged).

## What the UI shows
| Official fixture / row | Badge (`disposition-status`) | Existing labels (unchanged, t461u item 7) | Actions |
|---|---|---|---|
| `parent-today-child.absent.response.json` | `Absent (recorded by school)` | broadStatus `other` → "Other method"; dismissalLabel "Absent" | Plan change; Self-report hidden |
| `…bus.response.json` | `Bus (recorded by school; not a vehicle pickup)` | "Other method" + "Other method" | Plan change; Self-report hidden |
| `…walker.response.json` (3fb49100) | `Walker (recorded by school; not a vehicle pickup)` | "Other method" + "Other method" | Plan change; Self-report hidden |
| retained (`dismissed_other_method`, `otherMethod` null) | none | unchanged | Self-report stays (not a recorded bus/walker) |
| **Q2 revert** `…reverted-expected.response.json` | **none** (badge gone) | `broadStatus: expected` → "Expected"; dismissalLabel "Expected"; method "No method" (fixture `pickupMethod` is null) | **Self-report and Request plan change return**, same chrome as a never-dispositioned expected child. No "reverted-from" mark (Q-C10 pending; Q2 approved with none). |
| unknown / missing `otherMethod`, leftover `otherMethod` on an `expected` row, pending link | none (fail closed) | unchanged | Self-report stays |

Staff names, reason text, `reasonCode` / `staffReasonCode`, `actorRole`, and revert-actor keys (`revertedBy`, `revertedFrom`, `fromState`, `toState`) are not copied off the DTO (`pickDispositionSource` allowlists only `relationshipStatus`, `dismissalState`, `otherMethod`) and do not render even when injected. No parent record or revert action.

## Code
- `src/lib/dispositionStatus.ts`: `pickDispositionSource`, `isOrdinaryExpectedChild`, early return in `childDisposition` for an ordinary expected / reverted row. Comments cite §10.4 / §11.4.
- `src/api/mapParentToday.ts` maps disposition through `pickDispositionSource` only.
- Tests: `test/dispositionRevertFixtures.test.ts` (official walker + revert fixtures, leftover leaks, helpers). `test/dispositionStatus.test.ts` now uses the official walker fixture (no longer derived from bus). 4 helper/allowlist tests fail if the production change is removed. Existing suites unchanged.

## Contract gaps outside Parent paths (flagged, not changed)
1. Official reverted fixture has `pickupMethod: null` (Alice-shaped, no plan). A child who had a bus/walker plan and is then reverted would keep that plan on the server; there is no official "reverted, plan still bus/walker" ParentTodayChild fixture.
2. ~~Q-C10 is still pending~~ — Q-C10 closed as skipped (Coordinator, follow-up 5, 2026-12-12); Q2 stays as approved. Parent shows no "reverted-from" mark.
3. Backend Avery Synthetic guardian (`211b90bc`) is not merged; live recheck of revert is deferred until Coordinator pings.
4. Still no parent-mobile work this wave (contract does not require it).

---

## Addendum — follow-up 4: live revert recheck on main d07af09b (Sat 2026-12-12, 12:38–12:43 AM CT)
Branch `task/P2-131p4-live-revert`, local only, NOT merged, NOT pushed. Evidence: `evidence/test-runs/2026-12-12-p2-131p-live-revert/`.

**Avery Synthetic (`211b90bc`) is on main** (seed.ts; id `33333333-3333-4333-8333-333333333309`, linked to Alice and Bob). Live stack: throwaway pg :55497, cloud-api :4200, parent-web :3202 (Avery Synthetic) and :3203 (Avery Quinn, for Riley/Jordan). Synthetic tokens, real staff / admin / RCC / parent routes. Demo ports untouched.

Live results (all children, per step; times CT):
| Step | Alice (no plan) | Bob (bus plan) | Riley (walker plan) | Jordan (car, ready_for_pickup) |
|---|---|---|---|---|
| Baseline UI | Expected, no badge, Self-report + Plan change | same, "Method: Bus" | same, "Method: Walker" | Ready for pickup, both buttons |
| Record | Teacher mark-absent 200 | Teacher dismiss-other-method bus 200 | school_admin dismiss-other-method walker + reasonCode school_record 200 | Teacher absent 409 INVALID_TRANSITION; admin without reasonCode 422 VALIDATION |
| UI after record | badge `absent` "Absent (recorded by school)", Self-report hidden, Plan change kept | badge `bus` "Bus (recorded by school; not a vehicle pickup)", Self-report hidden | badge `walker` likewise, Self-report hidden | unchanged |
| Car visit while recorded | 409 STUDENT_UNAVAILABLE | 409 | 409 | n/a |
| school_admin Q2 revert | 200 -> expected v3 (recorded_in_error) | 200 (recorded_in_error) | 200 (plan_changed) | 409 INVALID_TRANSITION |
| UI after revert | no badge, Expected, Self-report + Plan change back, "Method: No method" | no badge, Expected, "Method: Bus", both back | no badge, Expected, "Method: Walker", both back | unchanged |
| Car visit after revert | 201 queued | 201 | 201 | n/a |

Authorization (real server): both guardian tokens get 403 ROLE_DENIED on mark-absent, dismiss-other-method and revert; Teacher (classroom_staff) and RCC get 403 on revert; revert without reasonCode 422; double revert 409 INVALID_TRANSITION; staff snapshot unchanged after every denied attempt.
Leaks: parent/today JSON (all phases, both guardians) contains no staff ids, reason codes or revert/actor fields; parent DOM contains no staff names, reasons, revert or actor text. The revert-then-baseline payloads for Bob and Riley are byte-identical to before any disposition was recorded.
Page loads: 0 non-GET requests on load for all 6 loads (2 GETs each); 0 page errors.
NF-33 refusals hit: none. The revert and record paths used no terminal visit. (Car visit creation after a revert is allowed; that is plain visit creation, not a release, and is unchanged by Parent.)

Fixtures (Parent-owned, `apps/parent-web/test/fixtures/`, shaped from the real live output above; README there): for bus and walker, `*-never-dispositioned.live.json`, `*-recorded.live.json`, `*-reverted-keeps-plan.live.json` (reverted: `pickupMethod` bus|walker, `broadStatus` expected, `dismissalState` expected, `otherMethod` null).
Test `apps/parent-web/test/revertKeepsPlanFixture.test.ts` (+14 tests): validates all six against OpenAPI `components.schemas.ParentTodayChild` (ajv 8 + js-yaml, loaded from the hoisted monorepo deps like `validate-schemas.mjs`; negative controls prove the validator is live), checks only broadStatus/dismissalState/otherMethod differ from recorded, and asserts no badge, "Expected", "Method: Bus|Walker", both buttons restored, no staff/reason/actor text, markup identical to the never-dispositioned card.

Parent code is unchanged by this follow-up: the existing mapping and ChildCard already did the right thing against the live server.

Suites on code commit f4f035b9 (12:42 AM CT): parent-web 135/135, parent-mobile 20/20, delegate-web 53/53, tsc 0 errors for all three.

Gaps outside Parent paths (flagged, not changed):
1. Architect: promote the two `*-reverted-keeps-plan.live.json` fixtures into `packages/contracts/fixtures/responses/` (the official `reverted-expected` fixture has `pickupMethod: null` and `permissions: ["view"]`, unlike live `view_today`, `request_plan_change`, `create_delegation`).
2. ~~Q-C10 is still pending~~ — Q-C10 closed as skipped (Coordinator, follow-up 5, 2026-12-12); Q2 stays as approved. Parent shows no "reverted-from" mark.
3. `ajv` and `js-yaml` are not declared in parent-web package.json; the test uses the hoisted root copies (same as the contracts validator). Coordinator may want an explicit devDependency.

---

## Addendum — follow-up 5: c4 rerun on main d9ec4c6e (Sat 2026-12-12, 1:17–1:20 AM CT)
Branch `task/P2-131p5-c4-rerun`, local only, NOT merged, NOT pushed. Evidence: `evidence/test-runs/2026-12-12-p2-131p-c4-rerun/`.
**Q-C10 is closed as skipped** (Coordinator, follow-up 5); Q2 stays as approved. Earlier "Q-C10 still pending" lines above are struck through.

**Dependencies:** `apps/parent-web/package.json` devDependencies now declare `ajv: ^8.20.0` and `js-yaml: ^4.3.2` (the versions hoisted at the root; no workspace package declared either before).
Root `package-lock.json`: +2 lines, 0 removed, only inside the `apps/parent-web` devDependencies entry. No package versions, `node_modules/ajv` / `node_modules/js-yaml` entries or other workspaces changed. `npm ci` passes; `ajv` and `js-yaml` resolve from `apps/parent-web`.

**Live rerun** (throwaway pg :55498, cloud-api :4201, parent-web :3204 Avery Synthetic and :3205 Avery Quinn). Same outcome as follow-up 4:

| Step | Alice (no plan) | Bob (bus plan) | Riley (walker plan) | Jordan (car, ready_for_pickup) |
|---|---|---|---|---|
| Baseline Today | Expected, no badge, Self-report + Plan change | same, "Method: Bus" | same, "Method: Walker" | "Pickup in progress / Ready for pickup", both buttons |
| Record | Teacher absent 200 | Teacher bus 200 | school_admin walker + reasonCode 200 | Teacher absent 409 INVALID_TRANSITION (state ready_for_pickup) |
| UI after record | Absent badge, Self-report hidden | Bus badge, Self-report hidden | Walker badge, Self-report hidden | unchanged |
| Car visit while recorded | 409 STUDENT_UNAVAILABLE | 409 | 409 | n/a |
| school_admin Q2 revert | 200 -> expected | 200 | 200 | revert 409 INVALID_TRANSITION (not a disposition) |
| UI after revert | no badge, Expected, both buttons back, "Method: No method" | no badge, Expected, "Method: Bus", both back | no badge, Expected, "Method: Walker", both back | unchanged |
| Car visit after revert | 201 queued | 201 | 201 | n/a |

- Both guardian tokens: 403 ROLE_DENIED on mark-absent, dismiss-other-method and revert. Teacher and RCC: 403 on revert. Denied attempts wrote nothing.
- Leaks: none in parent/today JSON or the DOM (staff ids, reason codes, revert/actor text).
- Page load: 0 non-GET requests on all 6 loads; 0 page errors.
- The six live-shaped fixture payloads from follow-up 4 are identical to this rerun's live output.
- No Parent defect found; no Parent code change.

**c4 409 INVALID_TRANSITION observed** (observation only, Backend untouched; `c4-terminal-probe.*`):
- On today's Enhanced session, Jordan's seeded visit is `queued`, so handoff by RCC stopped at 403 DRIVER_VERIFICATION_REQUIRED (Jordan stayed ready_for_pickup) and no terminal-visit case arose there.
- Standard session (future date 2026-12-14), Jordan car visit: mark-absent, cancel visit (`all_students_non_car`), Q2 revert to expected, mark-absent again, then RCC handoff on the cancelled visit -> **409 INVALID_TRANSITION "Visit is cancelled"** (c4). Jordan stayed `absent`, visit stayed `cancelled`.
- Same sequence in an Enhanced session (2026-12-15) -> same 409 INVALID_TRANSITION "Visit is cancelled".
- confirm-physical-handoff with a non-matching random releaseCommitId -> 409 STUDENT_UNAVAILABLE (commit mismatch is checked first; the terminal guard applies only when the commit matches). Not exercised with a real commit.
- Other 409 INVALID_TRANSITION seen: Teacher absent on Jordan (ready_for_pickup), admin revert on Jordan, double revert on Bob. These are state-machine refusals, not c4.

Suites on code commit cc9b5463 (1:19 AM CT): parent-web 135/135, parent-mobile 20/20, delegate-web 53/53; tsc 0 errors for all three.

Gaps outside Parent paths:
1. Architect: promote the Parent-owned `*-reverted-keeps-plan.live.json` fixtures into `packages/contracts` (still open from follow-up 4).
2. Terminal-visit confirm-physical-handoff refusal with a matching commit was not exercised live (Backend/QA c4 evidence covers it).
