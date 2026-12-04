# TASK-P2-131 — RG Security review of access-matrix.csv in 1be85651, dc8a3371, and 6f2feaf2

Local synthetic only. No production claims. SEC-004 and RG-016 stay OPEN. Production stays NO-GO. This is not a demo GO.
America/Chicago (CT, UTC-6), Thu 2026-12-03, ~8:46–8:55 PM CT.
Worktree `/workspace/rideguard-wt-security-p2131-matrix-q1q2-a5`, branch `task/P2-131-security-matrix-q1q2-a5-review`, created with `git worktree add` from `/workspace/rideguard` at local main `323c3fd6` (Merge P2-131a5b; already contains prep-2 `4ecb11fa` via `e7cd2fe4`).
No product code changed. No push, no merge to main. Ports 5432 / demo ports / other agents' worktrees untouched. Did not edit `tests/security/p2-125s5`, `p2-125s6`, or `p2-125s7`, and did not touch `task/P2-131bc-security-probe-ruling` or Backend tips `211b90bc` / `7c1920f9`. Commit identity via env vars only; no `git config`. No pg executed (review only).

Reviewed (Author on all three matrix commits: RG Coordinator):
- `1be85651` (merged in `2d316873`): Q1/Q2 grants + Q-A8 explicit denials.
- `dc8a3371` (merged in `d3c97391`): revert notes for Q-A13..Q-A15 and INV-REVERT-1.
- `6f2feaf2` (merged in `09e297d4`; a5 contract commit `422e3ee7`): cancel/discard notes for held-batch refusals.

Contracts/docs read: `docs/architecture/P2-131a_DISPOSITIONS_VISIT_EXIT_BATCH_CLOSE.md` §§9–14, `services/cloud-api/src/auth/roles.ts` (`SESSION_CLOSE_ROLES` school_admin only; `RCC_OPS_ROLES` = `[rcc_operator]`). Q1–Q3 at 7:47 PM CT treated as **reported by Coordinator**, not independently verified.

Prior rulings remain: `384e3249` ACCEPT (`8060a729`); `296ffa27` ACCEPT with conditions C-VC1..3 (`e09a2b36`, merged as **`6638d10b`**). `6638d10b` is the merge of that Security review note, **not** an Architect matrix commit. Architect folded those conditions into the contract in §11 (and said no rewrite of the four accepted cancel/discard *grant* rows was required).

## Verdict

| Commit | Merge | Verdict |
|---|---|---|
| `1be85651` | `2d316873` | **ACCEPT** the grants and Q-A8 denials. Least-privilege, school-scoped admin record with a closed reason, revert is school_admin only, all other catalogued roles denied, no existing grant weakened. |
| `dc8a3371` | `d3c97391` | **ACCEPT** the grants (none changed) and INV-REVERT-1 / Q-C10-pending stance. **AMEND notes** on `school_admin,revert_disposition` so they faithfully capture session `active`\|`reopened` only, the exact Q-A15 "any release" list, and "never revives a cancelled visit" (dropped from the a4b note). |
| `6f2feaf2` | `09e297d4` | **ACCEPT** the grants (none changed) and the a5 notes on cancel/discard (`batch_held`, held is not a discard source / 409 `INVALID_TRANSITION`). **AMEND notes** to complete C-VC1..3 and to record `hold_resolution_required` on `school_admin,close_reopen_session`. |

Allowed, scope, and enforcement columns are **unchanged** by this amend. Enforcement labels stay `specified-not-built` / `API-required` until the P2-131s run. Q-C10 is still **OPEN** (options (a)–(f) in the plan); the matrix does not pretend it is resolved.

This is a matrix/docs + plan update only. It is not a demo GO, not a production GO, and not the P2-131s implementation recheck.

## 1. `1be85651` — Q1/Q2 rows and Q-A8 denials — ACCEPT (grants)

Header unchanged: `role,action,school_tenant_scope,allowed,enforcement,notes_spec_refs`.
After this commit the file had 169 lines (168 data + header), trailing newline, no CR. Every row has exactly 6 columns under both naive `split(',')` (what the validator uses) and `csv.reader`. New notes used semicolons, not commas.

**What changed in grants (vs `1be85651^`, which already contained the accepted `296ffa27` cancel/discard rows):**
- Removed the fail-closed denial `school_admin,record_student_disposition,school,no` (Q1 OPEN).
- Added `school_admin,record_absent_disposition,school,yes` and `school_admin,record_bus_walker_disposition,school,yes` (Q1, reported).
- Added `school_admin,revert_disposition,school,yes` (Q2, reported).
- Left `classroom_staff` record rows `assigned_students,yes` (reasonCode optional, matching as-built / later Q-A12).
- Left `rcc_operator` / `pickup_staff` record denials as `no`.
- Left `any_authenticated,correct_recorded_disposition,no`.
- Appended explicit `no` rows for every other catalogued role × the seven P2-131 actions plus revert (Q-A8).

No pre-existing `(role, action)` had its scope, `allowed`, or enforcement changed. Pre-existing duplicate keys (`guardian,create_revoke_delegation`, `guardian,cross_family_read`, `temporary_delegate,staff_operational_commands`) are unchanged and out of scope. Lines 1–47 (including the accepted line-4 create/start vs close/reopen split) are grant-identical.

### Row-by-row (current lines after later note amends; grants as landed in `1be85651`)

| Line | role | action | scope | allowed | Ruling |
|---|---|---|---|---|---|
| 48 | `classroom_staff` | `record_absent_disposition` | `assigned_students` | yes | Still assigned-classroom only (403 `CLASSROOM_DENIED`). Never a release; blocks car pickup (`STUDENT_UNAVAILABLE`). `reasonCode` optional — matches Q1 and Q-A12 (same schema; service requires it only for school_admin). |
| 49 | `classroom_staff` | `record_bus_walker_disposition` | `assigned_students` | yes | Same scope. Q3 approved: plan mismatch / no plan / bound visit is 409 `METHOD_MISMATCH`. No vehicle fields. |
| 50 | `school_admin` | `record_absent_disposition` | `school` | yes | Q1 as reported: school-scoped, **closed `reasonCode` required** (`parent_contacted_school`\|`school_record`\|`classroom_report`\|`other_documented`). Never a release. Not classroom-scoped. |
| 51 | `school_admin` | `record_bus_walker_disposition` | `school` | yes | Same Q1 constraints; Q3 `METHOD_MISMATCH` applies. |
| 52 | `school_admin` | `revert_disposition` | `school` | yes | Q2 as reported: school_admin only. Notes were later refined in `dc8a3371` and amended in this review (below). The grant itself is least-privilege. |
| 53–55 | `rcc_operator` / `pickup_staff` / `any_authenticated` | record / correct | session or school | no | RCC and pickup stay 403 `ROLE_DENIED`. Catch-all correction row still denies everyone except via the school_admin revert grant. |
| 64–65 | `school_admin` | `confirm_visit_exit`, `cancel_visit` | session | no | Q-A8: admin closes the *session*, not visits/batches. |
| 66–70 | `classroom_staff` | revert, exit, cancel, batch, discard | school/session | no | Teachers cannot revert or run RCC routes. |
| 71–73 | `rcc_operator` | record_absent, record_bus_walker, revert | school | no | Q1 approved school_admin only for the extra record grant; revert is not an RCC op (`RCC_OPS_ROLES` is rcc_operator only for visit/batch). |
| 74–169 | every other catalogued role (pickup_staff remaining cells, enhanced_verifier, exception_operator, guardian, temporary_delegate, district_admin, display_account, edge_service, device_adapter, cloud_authorization_service, parent_web_session, parent_mobile_session, support, any_authenticated) × remaining actions | — | no | Explicit default-deny. `district_admin` does not inherit school_admin powers. Cross-school remains denied by the existing `any_authenticated,cross_school_resource_access,other_school,no` row (line 32). |

Visit/batch yes-rows stay `rcc_operator` / `assigned_session` / `specified-not-built`. `school_admin,batch_begin_clearing_close` and `school_admin,discard_batch` stay `no`. `rcc_operator,close_reopen_session` stays `no` (`SESSION_CLOSE_ROLES` = school_admin only, `roles.ts:24-28`).

**6638d10b conditions:** present in the contract (§11 / Q-A10–A11), not in the `1be85651` matrix notes (Architect correctly left the four grant rows alone). They are now folded into the cancel/discard notes by this amend (see §3).

## 2. `dc8a3371` — revert notes, Q-A13–15, INV-REVERT-1 — ACCEPT grants; AMEND notes

No new grants or denials. Enforcement unchanged. The revert note was updated for the adopted `/v1` route, live-binding refusal, held/retained/handed_over refusal, a compressed "any release" phrase, INV-REVERT-1, and **Q-C10 pending (no extra safeguards)**.

**INV-REVERT-1 is sound.** A revert that cannot clear a hold, release a student, re-bind a visit, grant pickup authority, write `hold_*` / `retain_*` / `held_responsible_staff_id` / `invalidated_*` / `release_commit_id`, set `visit_id` to a visit, or write a signal cannot be used as a silent unhold, a release, or an authority grant. Combined with Q-A13 (refuse while a live visit is bound; successful revert always leaves `visit_id` NULL) and Q-A14 (held/retained/handed_over are `INVALID_TRANSITION`), the invariant is tight enough for the implementation recheck. It does **not** close Q-C10 (insider revert that makes a student releasable again).

**Notes gaps found (amended in this commit, line 52):**
1. The landed Q2 rule "only while the session is `active` or `reopened`" was missing from the matrix note.
2. Q-A15 was paraphrased as "any reservation commit handover or QR-validate row … including expired or invalidated" and omitted **consumed**, the authorize-release / `release_authorized` artefact, `already_released_on_date`, and `student_held`, and did not say "whatever its status" / any session of that school date. The amend now lists the contract §13 list with closed blocker names. Breadth stays **OPEN for Chandra**; the shipping fail-closed default is what is recorded.
3. "Never revives a cancelled visit" (present in `1be85651`, dropped in `dc8a3371`) is restored.
4. Q-C10 remains explicitly pending in the note.

## 3. `6f2feaf2` — P2-131a5 held-batch notes — ACCEPT grants; AMEND notes

No new grants or denials. Enforcement unchanged. The two yes-row notes correctly record:
- `discardBatch`: sources `forming|locked|staging|loading|release_ready` only; `held` is 409 `INVALID_TRANSITION`; Q-A1 stays OPEN; RCC `NOT_OFFERED` is correct; no physical exit claimed.
- `cancelVisit`: new blocker `batch_held`; whole cancel refused, no partial unbind; existing student_held/commit/live reservation/handoff/staging refusals kept; never releases or clears.

**Notes gaps found (amended in this commit):**
- C-VC1 (leftover `visit_student` / `Visit.studentIds` must not hide or reconcile; roster/close/unresolved read `student_dismissal` only) and C-VC2 (`student_not_expected`; whole `false_detection` cancel refused) are now in the `cancel_visit` note. C-VC3 (in-transaction `allMemberVisitsCancelled` re-check before CAS) is now in the `discard_batch` note.
- The third a5 change — session-close `RECONCILIATION_INCOMPLETE.details` uses **`hold_resolution_required`** for a held batch and visits in it, not `discard_or_complete_required` — was not in the matrix. It is now a note on line 6 `school_admin,close_reopen_session` (grant and `API-enforced` / `SESSION_CLOSE_ROLES` unchanged; Q-A1 stays OPEN).

## 4. CSV well-formedness and weakening

After this amend: 169 lines, trailing newline, no CR, every row naive- and csv-parser 6 columns, `allowed` only `yes` / `no` / `conditional` (35 / 131 / 2). No new duplicate `(role, action)` keys. No `yes` added or `no` removed by this amend. Validator pins for Q1/Q2/revert/cancel/discard all still match.

## 5. Validator

`packages/contracts` `node ./scripts/validate-schemas.mjs` at this worktree, after the notes amend: **passed=303 failed=0**.
Deps (`ajv`, `ajv-formats`, `js-yaml`) were symlinked from `/workspace/rideguard-wt-architect-p131a5/node_modules`. Symlinks (and the worktree `node_modules` directory) were removed afterwards. No `npm install`.

## 6. P2-131s plan update (prep-2 already on main)

`docs/security/P2-131s-recheck-plan.md` and `tests/security/p2-131s/*` (skeleton + README only) updated on this branch:
- Replaced the revert placeholder with the landed route **`POST /v1/dismissals/{dismissalId}/revert`**.
- S4-BATCH-HOLD and new **S12-HELD-A5**: discard of a held batch is 409 `INVALID_TRANSITION`; cancel of a member visit is 409 `INVALID_STATE` / `batch_held`; session close uses `hold_resolution_required`. Mutants MX12 / MD8 added.
- Q-A13 / Q-A14 / Q-A15 shipping list and **INV-REVERT-1** are now oracles (S13-BOUND, S13-HOLD, S13-RELEASE (a)–(j), MQ2/MQ8/MQ12/MQ14). Q-A15 breadth and Q-C10 stay OPEN.
- Q-A8 and Q-A10–A14 recorded as answered in the contract; Q-A1 still OPEN.
- QA P2-131q baseline (main `d3c97391`, TCP pg 18.4, migrations through 0019) recorded as the comparison baseline: closed-port `:55981` exit 1 / `ECONNREFUSED`; official3 **138/0/5/0**; canonical TCP pg **121/0/0/0**; p2-131q scaffold **3/0/14/54**; plan `docs/acceptance/P2-131q-PLAN.md` (71 cases, merged `52874dce`); evidence `evidence/test-runs/2026-12-03-P2-131q-baseline/`.
- Backend merge targets noted as `211b90bc` and `7c1920f9`; another worker is ruling; this branch does not touch them.

## 7. Demo / production

SEC-004 stays OPEN. RG-016 stays OPEN. Production remains NO-GO. This review does not change the local synthetic demo GO/NO-GO. P2-131s will issue a new demo GO/NO-GO after Backend 131b/c and the apps land.

## Coordinator integration

Branch `task/P2-131-security-matrix-q1q2-a5-review`, tip is this review commit. Not merged to main, not pushed. Please integrate locally with `--no-ff` when ready. No Architect rewrite of grants or of the validator pins is required. The notes amend is Security's, as matrix owner.
