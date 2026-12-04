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
