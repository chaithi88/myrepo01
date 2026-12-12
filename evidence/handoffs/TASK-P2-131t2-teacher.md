# TASK-P2-131t2 — TeacherView live switch against Backend P2-131b/c (separate handoff; P2-131t handoff unchanged)

| Field | Value |
|---|---|
| Owner | RG Teacher (apps/teacher-web) |
| Main used | **`9d47b32c`** (current local main; contains the requested `65e27509` P2-131t merge — main had advanced past it with P2-131r) |
| Backend SHA tested | **`1902b4247ce4c7ad98c9efe7ab112408e5cf3a1e`** exactly (read-only detached worktree `/workspace/rideguard-wt-teacher-p2131t2-api`; the Backend worktree and branch were not touched; branch tip is now `a500f917`, a merge of main into `1902b424`, not tested) |
| Branch | `task/P2-131t2-teacher-live` (worktree `/workspace/rideguard-wt-teacher-p2131t2`) — not merged, no push |
| Code commit | `b2124054` |
| Written | Thu 2026-12-03, 7:35–7:45 PM CST (America/Chicago) |
| Stage | **Simulated against the real Backend P2-131b/c API on throwaway TCP pg** (not merged, not production) |

## Result

The P2-131t live disposition suite is now **run and green: 20/20** against the Backend tip. **No product/server defect found. No contract/response-shape mismatch.** One teacher-web product-code touch (type only, see below).

## Fixture / code changes

| File | Change |
|---|---|
| `test/integration-dispositions-p2131t.test.ts` | +7 tests (13 → 20). Plan-dependent cases run on the **seeded Enhanced session** (school date = SEED_SCHOOL_DATE, where the plans exist; tests start sessions on later dates, which have no plan): Alice (no plan) bus+walker → 409 `METHOD_MISMATCH`; Bob bus as walker and Riley walker as bus → `METHOD_MISMATCH`; **Bob bus success** and **Riley walker success** (200, `state dismissed_other_method`, `otherMethod` set, version+1, `visitId`/`releaseCommitId` null, not retained, same-key replay writes nothing, list row carries `otherMethod`); after success a car visit is refused 409 `STUDENT_UNAVAILABLE` and a new-key absent / same-method retry is 409 `INVALID_TRANSITION` (nothing recorded). The earlier "no matching plan" test is renamed (new session, later date, no plan). Evidence-log floor raised to 16. All earlier refusal + read-back checks kept unchanged. |
| `test/integration-live.test.ts` L455 | `authorizationRevision: 1` removed from the legacy `reserveRelease` denial test (still asserts 422 `VISIT_REQUIRED`). |
| `src/lib/api.ts` | `reserveRelease` body type: `authorizationRevision` made optional (it was required by the type, so the fixture could not omit it). Type-only, no behaviour change; contract/P2-120f say optional. `EnhancedVerifierPanel` still passes its observed value. |

Revision scan test (`revision-fallback-p2120g`) stays green. No change to cloud-api, `database/`, `infra/`, contracts, QA harness, roles/auth.

**Existing Std+Enh and guardian suites:** the P2-127u Standard tests (Riley + guardian Avery car pickup) are **not broken** by Riley's walker plan — 15/15 and 22/22 on the Backend tip with no fixture change. The server does not check the pickup plan on car visit/handoff flows, so Riley still works as a car student there; I left them as is (switching to Jordan would need a different Enhanced fixture and no assertion depends on it). Noted for Coordinator: those Standard tests treat a walker-planned student as a car pickup; harmless to safety, but a stale assumption if the server ever checks plans on car visits. No release-safety assertion was changed.

## Commands and counts (CST, Thu 2026-12-03; evidence `evidence/test-runs/2026-12-03-p2-131t2-teacher/`)

passed / failed / skipped / not-run

| Suite | Command | Result | Time |
|---|---|---|---|
| Typecheck | `npm run typecheck` | exit 0 | 7:37:23 PM |
| Lint (= tsc) | `npm run lint` | exit 0 | 7:37:24 PM |
| Unit | `npm test` | **426 / 0 / 0 / 0** (same as merged main; the new files are live-only) | 7:37:24 PM |
| **Backend 1902b424** live dispositions | `test:integration:dispositions` :4543 | **20 / 0 / 0 / 0**, exit 0; routes probe 401 (exist) | 7:37:36–7:37:38 PM |
| **Backend 1902b424** live Std+Enh | `test:integration` :4541 | **15 / 0 / 0 / 0**, exit 0 | 7:37:35–7:37:36 PM |
| **Backend 1902b424** live guardian | `test:integration:guardian` :4542 | **22 / 0 / 0 / 0**, exit 0 | 7:37 PM |
| **Main API baseline** (no 131b/c, `b2124054` tree) live Std+Enh | same | 15 / 0 / 0 / 0 | 7:37:44 PM (baseline run 7:37:39–7:37:45) |
| Main API baseline guardian | same | 22 / 0 / 0 / 0 | 7:37:44 PM (baseline run 7:37:39–7:37:45) |
| Main API baseline dispositions | same | **0 / 20 / 0 / 0** — routes 404, fails loud, no skips (shows the new tests really need 131b/c) | 7:37:44 PM (baseline run 7:37:39–7:37:45) |
| Fail-loud guards | `guard-failloud.txt` (3 live suites × unset / :4000 / localhost:3002 / unused port) | 12/12 exit 1, 0 pass, 0 skip | 7:37:57–7:38:01 PM |
| QA `run-p2091.sh 1902b424 J1B,J2B,J6` (`P2091_HEADLESS=1`) | | **30 / 0 / 0 / 0**, exit 0; self-tests exit 0; demo PIDs unchanged | 7:39:15–7:39:54 PM |
| QA `run-p2091.sh b2124054 J1B,J2B,J6` (`P2091_HEADLESS=1`) | | **30 / 0 / 0 / 0**, exit 0 | 7:39:54–7:40:29 PM |

(START/END lines are in each `be-*.txt` / `main-*.txt`.)

Setup: QA `throwaway-pg.sh` (run only) with the API worktree's `infra/tcp-postgres` PostgreSQL 18.4 on `127.0.0.1:55541`; fresh DB per suite, migrations through **0020** (`0020_p2_131_dismissal_other_method.sql` applied, `be-api-sha.txt`), cloud-api seed; temp APIs on 4541/4542/4543, `AUTH_MODE=signed-synthetic`, signed mint JWTs; servers killed and cluster removed after. QA harness used its own throwaway PG (`/tmp/p2131t2-qa-pg`, port 55480). Demo ports 5432/4000/3002/3003/5173 PIDs unchanged before/after (`*-ports-*.txt`), never contacted. Logs `.txt`; secret scan clean (no JWT / Bearer / userinfo URL / HMAC secret).

## Findings

1. **QA harness (not mine to edit):** the first QA runs (7:38 PM) hit `P2-091 BROWSER SETUP FAILED: Playwright Chrome launch failed (DISPLAY=:12)` — the harness hardcodes DISPLAY `:12`, which no longer exists on the box. J1B/J2B (22 checks) were **not-run** yet the run printed `exit 0` (8 passed / 22 not-run). Evidence kept as `qa-be-display-failure-*.txt`. Re-run with the documented `P2091_HEADLESS=1` gave 30/0/0/0. For QA: a browser-setup failure should make the run exit non-zero ("must fail loud").
2. **Harness vs Riley:** J6 uses Riley on a second visit and passes with Riley's walker plan (the server does not check the plan on car visits). No Riley-car assumption broke.
3. **Contract/server match:** `mark-absent` and `dismiss-other-method` responses match `DismissalRow` (incl. `otherMethod`), list rows carry `otherMethod`, error codes match §3 (`METHOD_MISMATCH`, `INVALID_TRANSITION`, `SESSION_CLOSED`, `CLASSROOM_DENIED`, `ROLE_DENIED`, `CROSS_SCHOOL_DENIED`, `DISMISSAL_NOT_FOUND`, `VERSION_CONFLICT`, `VALIDATION`, `STUDENT_UNAVAILABLE`). No teacher UI code change was needed.
4. The bus/walker success tests depend on the seeded session being on SEED_SCHOOL_DATE (Chicago "today" at seed time) with provisioned rows (seed R2). A seed run on a different day than the test run could differ; both run within seconds here.

## Rollback / next

Do not merge, or revert `b2124054`. Next: Coordinator merges `task/P2-131t2-teacher-live` (paths `apps/teacher-web`, `evidence/`) after or with Backend P2-131b/c. Still pending with Chandra: Q1, Q2, Q3, R4.

---

# a4 / a4b follow-up (Thu 2026-12-03, CST) — Teacher deltas vs Architect §10.2 / §11.4

**Base:** local main `d3c97391` (Architect P2-131a4/a4b contracts; includes QA harness fix P2-126k `12fe2808`) **merged** (not rebased) into `task/P2-131t2-teacher-live` as `f9b2771c` (the branch had unmerged commits; history preserved). Code commit `3e92bd1c`; live-suite/script commit `250c5244`; this handoff + evidence is the tip commit (see final report).
Approved (as relayed by Coordinator): Q1 school_admin may record from RCC with a reason code; Q2 school_admin revert at `POST /v1/dismissals/{dismissalId}/revert`; Q3 plan mismatch is refused.
Not built (not assigned to teacher-web): RCC recording, admin revert UI. Teachers still get no undo.

## Item-by-item

| # | Contract item | Teacher-web change | Test (unit: `test/classroom-disposition-p2131t2-a4.test.tsx`, 17) |
|---|---|---|---|
| §10.2.1a | Optionally send `reasonCode`; do not require it | Optional closed-enum picker "Reason (optional)" in the confirm step (default **No reason code**; four codes; no free text); `buildMarkAbsentBody` / `buildDismissOtherMethodBody` / `markDismissalAbsent` / `dismissOtherMethod` / `attemptDisposition` take `reasonCode?`; omitted (never null/guessed) when unchosen; unknown code throws client-side | enum equals openapi `DispositionReasonCode`; no-reason bodies == existing fixtures; chosen-reason bodies == `*.reason-code.valid.json`; unknown-reason fixture refused; no `reason` text field; mock-fetch bodies both routes; attemptDisposition forwarding; panel render |
| §10.2.1b | `METHOD_MISMATCH` as today, point to plan-change flow, not an override (Q3) | New copy: "…doesn't match the student's pickup plan for today (or there is no plan). Use the plan-change process, then try again; there is no override. Nothing recorded." | copy test (plan-change, no override, no release/authorise words) |
| §10.2.2 | No teacher revert control; 403 ROLE_DENIED on /revert expected | Nothing added. Source scan asserts no `/revert` call, no `recorded_in_error`/`plan_changed`, no Undo/Revert/Correct button; school_admin gets no panel in teacher-web | source-scan + render tests (3) |
| §10.2.3 / §11.4 | Reverted row renders as any `expected` row; `otherMethod` null; `visitId` null | Existing state-first rendering already did this; **added fail-closed**: an open (`expected`/`staging_requested`) row carrying a leftover `otherMethod` shows no tag and **no actions** ("Unexpected method tag on an open row — refresh the roster") | reverted fixtures (`dismissal-row.reverted-expected*.json`): no tag, `supervisionView` none, actions offered again; leftover-tag fail-closed |
| §11.4 | Drop "visitId still set after revert → in-flow state" rendering | Not present (never built; asserted absent in holdDisplay/classroomDisposition source and on the `reverted-expected-bound` fixture, which renders as a plain expected row) | 1 test |
| §11.4 | Still-bound absent keeps the absent tag | Unchanged: `absent` + `visitId` → "Recorded: absent", no actions | 1 test |
| new codes | Handle new error codes, fail closed | `INVALID_STATE` (revert blocker; teacher never triggers) has refusal copy; unknown codes keep the generic "Not recorded — the server refused (CODE). Nothing recorded."; `ROLE_DENIED` copy unchanged | 1 test |

Red evidence: `red-against-old-a4.txt` — new file vs pre-a4 `src`: 17 tests, 8 pass / **9 fail** (the 8 passes are preservation guards: no-revert scans, reverted-fixture render, absent-bound tag — behaviour that was already correct and must stay so).

## Ambiguities / fail-closed defaults / server pieces not built
- **reasonCode is a teacher choice, not a default.** §10.2 says "optionally send". A mandatory/auto-filled code would be inventing an audit reason. Coordinator may prefer "never send" (then remove the picker) — one-line change.
- The server `classroom_staff` + `reasonCode` acceptance and `/revert` do **not exist on any Backend build I could see** (Backend branch `task/P2-131bc-dispositions-exit-close` tip `211b90bc`, and `1902b424`: no revert route, no reasonCode; neither contains `d3c97391`). Main `d3c97391` has the contract only: `mark-absent`/`dismiss-other-method` routes are also 404 on main (P2-131b/c unmerged).
- Q-A15 / Q-C10 open: no teacher impact.

## Commands and counts (CST; evidence `evidence/test-runs/2026-12-03-p2-131t2-a4-teacher/`; DB driver `pg` (embedded PG 18.4, TCP 127.0.0.1:55541/55480), fresh DB per suite)

| Run | passed | failed | skipped | not-run | CT |
|---|---|---|---|---|---|
| typecheck / lint | exit 0 / exit 0 | | | | 20:07 |
| `npm test` (incl. 17 new) | 443 | 0 | 0 | 0 | 20:07:45–20:07:49 |
| Live Std+Enh (`test:integration`) vs **main `d3c97391`** API | 15 | 0 | 0 | 0 | 20:07:33–20:07:40 |
| Live guardian vs main `d3c97391` | 22 | 0 | 0 | 0 | same |
| Live dispositions (20) vs main `d3c97391` | 0 | 20 | 0 | 0 | routes 404 on main (expected: Backend P2-131b/c not merged) — **NOT a regression; reported as not-run for the real result** |
| Live a4 suite (`test:integration:dispositions:a4`, 6) vs main | 0 | 6 | 0 | 0 | needs Backend a4 — **not-run** until Backend merges a4 |
| Fail-loud (unused port, all 4 live scripts) | exit 1 ×4, 0 pass / 0 skip | | | | 20:08:35 |
| QA `run-p2091.sh` J1B,J2B,J6, `env -u DISPLAY`, tip `250c5244`, harness incl. P2-126k | 30 | 0 | 0 | 0 | 20:07:55–20:08:30; exit 0 |

- Disposition live results vs Backend `1902b424` (20/20, earlier today) are in `evidence/test-runs/2026-12-03-p2-131t2-teacher/`; the a4 request changes are additive (no reasonCode sent unless the teacher picks one), so those remain valid for a4-free servers.
- QA harness: DISPLAY unset ⇒ headless by default (P2-126k). A browser-setup failure would now leave not-run > 0 ⇒ derived exit 1 (per harness header: "1 failed / not-run / unexpected skip") — not provoked here.
- **The 7:38 PM display-:12 run (`qa-be-display-failure-*.txt` in the earlier evidence dir) is NOT evidence** — it was the pre-P2-126k hardcoded `DISPLAY=:12` failure (8/0/0/22 not-run, exit 0); kept only as the defect record.
- Demo ports 5432/4000/3002/3003/5173 unchanged (before/after files in evidence). APIs on temp ports 4541–4544; API checkout `/workspace/rideguard-wt-teacher-p2131t2-main` (detached `d3c97391`, read-only use).

## What remains for the live run
When Backend merges P2-131b/c **and** a4/a4b: run `/tmp/p2131t2/live-a4.sh <label> <api-checkout>` copy (saved as `live-a4.sh.txt` in the evidence dir): expect dispositions 20/20 and a4 suite 6/6 (Q3 mismatch copy, reasonCode closed/optional, teacher+rcc `/revert` → 403 ROLE_DENIED, admin revert → teacher sees plain expected row, admin record requires reasonCode). The a4 suite's school_admin user id (`…3304`) is assumed to be the seeded Oak admin — verify against the seed on first run.

---

# FINAL (Sat 2026-12-12, CST) — merge of main `d07af09b` + P2-131a6 / NF-33 deltas

**Merge:** local main `d07af09b` (Backend P2-131b/c + a4/a4b + c3 NF-33/30/31 + Architect a7 close-precedence pin) **merged** (not rebased) into `task/P2-131t2-teacher-live` (prior tip `369b2598`) at 12:37 AM CST → merge commit **`01ae7caa`** (clean, no conflicts; teacher-web src untouched by main). Local only, no push, not merged to main.
Code commits after the merge: `3af996e7` (a6 copy, live a6 suite, test updates), `25b8b36e` (keeps the pinned Standard-handoff error template). **Final tip = the commit containing this section** (see report). QA ran on `25b8b36e`.
Coordinator-confirmed: optional teacher `reasonCode` picker stays (no default, closed codes only; §a4b Q-A12). Oak school_admin = `33333333-3333-4333-8333-333333333304` (a4 suite assumption confirmed; a4 suite 6/6).
DB driver for every live run: **`pg`** (embedded PG 18.4 over TCP 127.0.0.1:55541; QA harness PG on :55480), fresh DB per suite. API from a read-only detached checkout of `d07af09b` (`/workspace/rideguard-wt-teacher-p2131t2-main2`) on temp ports 4541–4545. Demo ports 5432/4000/3002/3003/5173 unchanged (before/after files). Headless via `env -u DISPLAY`. Synthetic data only.

## a6 / NF-33 deltas (contract: Architect handoff §13, §14.4/14.7; Backend c3 handoff)
On a `cancelled` / `exited` / `pickup_resolved` visit the server returns **409 INVALID_TRANSITION** (zero writes) for QR validate (was 200 `WRONG_SCOPE`), reserve, commit, driver verification, guardian arrival, authorize-handoff and confirm-physical-handoff.

| Teacher-web surface | Before | Now |
|---|---|---|
| QR validate (EnhancedVerifierPanel catch → `formatEnhancedDenial`) | threw → generic `INVALID_TRANSITION: Visit is cancelled` (failed closed, but raw code + server text) | fixed copy: "Not verified — this visit is no longer active (cancelled, exited or already resolved)… Nothing was recorded."; `validateResult` stays null; no chip advances. Legacy 200 `WRONG_SCOPE` copy kept for pre-a6 servers / unknown visits |
| Reserve / commit / driver verification (same panel + `runDriverVerificationStep`) | raw code | same fixed copy via `formatEnhancedDenial`; driver step: `setDriverVerified(false)`, outcome `refused` |
| Guardian pickup panel steps + Enhanced ready-card authorize/physical (`formatGuardianPickupRefusal`) | "Not allowed from the current state — refresh." (no "not verified") | `VISIT_NOT_ACTIVE_COPY` + "Nothing was recorded."; 4xx = definite answer (key released) |
| Guardian arrival (`formatGuardianArrivalError`) | raw code | same fixed copy |
| Standard single-confirm on /pickup (`commitHandoff`) | `INVALID_TRANSITION: Visit is …` | fixed copy only for 409 INVALID_TRANSITION (`isTerminalVisitRefusal`); every other error keeps `CODE: message` (the `ready-card-split` source pin is unchanged and passes) |
| STUDENT_UNAVAILABLE (found live: cancelled visit + absent student → physical handoff 409 STUDENT_UNAVAILABLE, not INVALID_TRANSITION) | "Refused (STUDENT_UNAVAILABLE)." | "Student unavailable — recorded absent, bus or walker today, so no car pickup can be recorded. Nothing was recorded." |

Server message ("Visit is cancelled") is never echoed; none of the copy contains authorized / released / handed over / valid wording. No success state exists on any of these paths (asserted).
**c3 / NF-30 / NF-31:** no teacher-web impact (teacher-web sends canonical ids; has no exit/cancel/closeBatch UI; reads no batch.closed events).
**a7 close precedence (`DISPOSITION_INCOMPLETE` before `ACKNOWLEDGEMENT_INCOMPLETE`):** teacher-web has no session-close call or close-error handling (asserted by a source scan); only the live dispositions fixture closes a session as admin on the success path (200). No change needed.
**Also fixed (test, not product):** the live dispositions "wrong role" test expected school_admin → 403; since Q1/Q-A12 school_admin may record with a required `reasonCode`, it now expects **422 VALIDATION** without one (rcc_operator stays 403 ROLE_DENIED).

## Tests added
- `test/terminal-visit-p2131a6.test.tsx` — 49 unit tests (copy × 3 states, 6 route calls × 3 states throw 409, Enhanced/Standard/driver flows fail closed, a7 scan). Red vs prior src (`369b2598`): 49 tests, 8 pass / **41 fail** (`red-against-old-a6.txt`); the 8 passes are the "route throws" cases the old code already satisfied.
- `test/integration-terminal-visit-p2131a6.test.ts` (live, `npm run test:integration:terminal-visit`) — product routes only, fresh Enhanced session per state (cancelled: mark-absent + cancel; pickup_resolved: full lock/stage/ack/ready/arrival/reserve/commit/verify/handoff/physical/authorize-exit; exited: + rcc exit). 22 cells asserted: validateQr, reserve, commit (pickup_resolved, exited), driver verification, guardian arrival, authorize handoff, confirm physical (pickup_resolved, exited), ready-card helpers — ×3 states, 409 INVALID_TRANSITION, plain copy, zero writes on the dismissal.
- **NOT reached live (reported as not-run):** `commitReservation` on `cancelled` (the cancel path leaves no reservation); `confirmPhysicalHandoff` terminal guard on `cancelled` (no release commit on a cancelled visit, body has no visitId; server answers 409 STUDENT_UNAVAILABLE, still fail-closed — asserted); `reserveDelegationRelease` / `commitDelegationConsumption` ×3 (seed delegation is date-bound to the seed school date; unit-covered only via the shared copy); `guardianTakeover` (no teacher-web client).

## Final counts (CST, 2026-12-12; evidence `evidence/test-runs/2026-12-12-p2-131t2-final-teacher/`)

| Run | passed | failed | skipped | not-run | CT start–end |
|---|---|---|---|---|---|
| typecheck / lint | exit 0 / exit 0 | | | | 00:44:04–00:44:07 |
| `npm test` (unit, incl. 49 new a6 + 17 a4) | 492 | 0 | 0 | 0 | 00:44:04–00:44:07 |
| Live Std+Enh vs main API | 15 | 0 | 0 | 0 | 00:44:15–00:44:16 |
| Live guardian | 22 | 0 | 0 | 0 | 00:44:16–00:44:17 |
| Live dispositions | 20 | 0 | 0 | 0 | 00:44:17–00:44:17 |
| Live a4 (reasonCode / revert / Q3) | 6 | 0 | 0 | 0 | 00:44:17–00:44:18 |
| Live a6 terminal-visit | 4 (22 asserted cells) | 0 | 0 | 5 cells/groups listed above | 00:44:18–00:44:19 |
| Fail-loud (unused port, 5 live scripts) | exit 1 ×5, 0 pass / 0 skip | | | | 00:44 |
| QA `run-p2091.sh` J1B,J2B,J6 (`env -u DISPLAY`, tip `25b8b36e`) | 30 | 0 | 0 | 0 | 00:44:27–00:45:05, exit 0 |

First live pass at 00:40:59–00:41:10 (before the a6 live suite existed / wrong-role test updated) showed dispositions 19/20 (stale 403 expectation for school_admin) and the a6 draft failing on fixture assumptions (seeded visit cannot be cancelled: blockers `release_reservation_live`, `staging_in_progress`, `student_not_expected`, `not_disassociated`); both were test-side and are fixed; no server defect found. Not-run would exit 1 on the QA harness (header contract), not provoked.

---

# P2-131t3 — c4 rerun of the terminal-visit cells (Sat 2026-12-12, CST)

Branch `task/P2-131t3-teacher-c4-rerun` from local main `d9ec4c6e` (contains Coordinator merge `2468e935` of `4d8fd566`, Backend c4 / Architect a8 `b6749e9c`), worktree `/workspace/rideguard-wt-teacher-p2131t3`. API from read-only detached checkout `/workspace/rideguard-wt-teacher-p2131t3-api` @ `d9ec4c6e`, temp ports 4541–4546, DB driver `pg` (embedded PG 18.4, TCP 127.0.0.1:55541), fresh DB per suite. Demo ports 5432/4000/3002/3003/5173 unchanged. No push. Evidence: `evidence/test-runs/2026-12-12-p2-131t3-teacher-c4-rerun/`.

## Result: the expected c4 change did NOT show on the reachable cancelled-visit cell — server gap reported, assertion NOT weakened
- Confirm-physical-handoff on a **cancelled** visit still returns **409 STUDENT_UNAVAILABLE** ("Student is not available for car pickup"), in the Enhanced suite and in a separate **Standard** probe (`c4-standard-probe.txt`, 01:18:42 CST: handoff → 409 INVALID_TRANSITION "Visit is cancelled"; confirm-physical → 409 STUDENT_UNAVAILABLE).
- Cause (read-only look at `dismissalService.confirmPhysicalHandoff`): the terminal-visit guard runs only when `row.release_commit_id === body.releaseCommitId && row.visit_id`. A cancelled visit never has a release commit (cancel is refused while a commit/reservation is live), so the guard is skipped and `assertStudentAvailable` answers first (student is absent). Backend's c4 handoff itself says the confirm-physical-on-cancelled-visit case needs "a fixture commit … not reachable through product routes".
- The refusal is still fail-closed and zero-write (row state/version unchanged), and teacher-web shows the plain "Student unavailable — recorded absent, bus or walker today… Nothing was recorded." copy. It is **not** the fixed "no longer active" copy.
- Handoff (authorize) on the cancelled visit **does** return 409 INVALID_TRANSITION (c4 precedence works there) — asserted by the a6 suite.

## Changes
- `apps/teacher-web/test/integration-terminal-visit-p2131a6.test.ts`: the cancelled-visit confirm-physical cell now asserts 409 INVALID_TRANSITION + fixed "Not verified… no longer active… Nothing was recorded." copy (was: expected STUDENT_UNAVAILABLE) and logs the observed code. **Currently FAILS** (server returns STUDENT_UNAVAILABLE) — left failing on purpose.
- `apps/teacher-web/test/integration-terminal-visit-c4-standard-probe.test.ts` (new): Standard-mode probe above; asserts INVALID_TRANSITION and **fails** for the same reason.
- No teacher-web source change.

## Counts (CST)

| Run | passed | failed | skipped | not-run | CT |
|---|---|---|---|---|---|
| Unit `npm test` (typecheck / lint exit 0) | 492 | 0 | 0 | 0 | 01:18:49–01:18:54 |
| Live a6 baseline (old assertion) | 4 | 0 | 0 | 0 | 01:17:41–01:17:42 |
| Live a6 with updated assertion | 3 | 1 | 0 | 0 | 01:18:12–01:18:13 |
| Standard cancelled probe | 0 | 1 | 0 | 0 | 01:18:42–01:18:43 |
| Live dispositions | 20 | 0 | 0 | 0 | 01:18 |
| Live a4 | 6 | 0 | 0 | 0 | 01:18 |
| Live Std+Enh / guardian (bonus) | 15 / 22 | 0 / 0 | 0 | 0 | 01:18 |

## Remaining unreached cells
- `cancelled: commitReservation` — cancel is refused while a reservation is live, so no reservation exists on a cancelled visit.
- `cancelled: confirmPhysicalHandoff` terminal guard — reachable only with a fixture commit (Backend says not reachable via product routes); the product-route call returns STUDENT_UNAVAILABLE.
- `reserveDelegationRelease` / `commitDelegationConsumption` ×3 — seed delegation is date-bound to the seed school date; c4 does not change that.
- `guardianTakeover` — no teacher-web client.

---

# P2-131t3 — c5 rerun (Sat 2026-12-12, CST)

**Merge:** local main `95074a29` (Backend c5, Architect ruling (b): confirm-physical terminal check keys on the row's bound `visit_id`) **merged** into `task/P2-131t3-teacher-c4-rerun` (tip `5bcbb253`) → merge commit **`26c718b2`** (clean). Local only, no push, not merged to main. API from read-only detached checkout `/workspace/rideguard-wt-teacher-p2131t3-api5` @ `95074a29`, temp ports 4541–4545, DB driver `pg` (embedded PG 18.4, TCP 127.0.0.1:55541), fresh DB per suite. Demo ports unchanged. Evidence: `evidence/test-runs/2026-12-12-p2-131t3-teacher-c5-rerun/`.
No teacher-web source or test change was needed: the INVALID_TRANSITION assertion from the c4 rerun was kept as-is and now passes.

## Actual returned codes — confirm-physical on a cancelled visit
- Enhanced suite (row absent, `releaseCommitId` null, `visitId` still bound): **409 INVALID_TRANSITION** "Visit is cancelled" (was 409 STUDENT_UNAVAILABLE).
- Standard probe (same shape): handoff **409 INVALID_TRANSITION**; confirm-physical **409 INVALID_TRANSITION** "Visit is cancelled" (was 409 STUDENT_UNAVAILABLE).
- Teacher-web copy for both: "Not verified — this visit is no longer active (cancelled, exited or already resolved)… Nothing was recorded." Zero writes (row state/version unchanged, asserted).

## Counts (CST)

| Run | passed | failed | skipped | not-run | CT |
|---|---|---|---|---|---|
| Unit `npm test` (typecheck / lint exit 0) | 492 | 0 | 0 | 0 | 01:40:01–01:40:05 |
| Live a6 | 4 | 0 | 0 | 0 | 01:39:47–01:39:48 |
| Standard cancelled probe | 1 | 0 | 0 | 0 | 01:39:48 |
| Live dispositions | 20 | 0 | 0 | 0 | 01:39:46–01:39:47 |
| Live a4 | 6 | 0 | 0 | 0 | 01:39:47 |
| Live Std+Enh | 15 | 0 | 0 | 0 | 01:39:44–01:39:45 |
| Live guardian | 22 | 0 | 0 | 0 | 01:39:45–01:39:46 |

a6 asserts 23 cells now (22 before + cancelled confirm-physical).

## Still unreached (unchanged by c5)
- `cancelled: commitReservation` — cancel is refused while a reservation is live.
- `reserveDelegationRelease` / `commitDelegationConsumption` ×3 — seed delegation is date-bound to the seed school date.
- `guardianTakeover` — no teacher-web client.
