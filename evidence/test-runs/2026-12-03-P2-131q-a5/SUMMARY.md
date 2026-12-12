# P2-131q a5 follow-up — fold P2-131a5 held-batch contract into the plan and scaffolds

Task opened 2026-12-03 20:24 America/Chicago (CST, UTC-6). Fold contract update P2-131a5 (local main `09e297d4`) into the P2-131q plan and scaffold cases. Phase 2 execution still waits on Backend's merge. Q-A1 / Q-VC2 stay OPEN (`Q131q-BLK-QA1` remains BLOCKED-ON-CONTRACT). Oracles are the contract (file:line), never implementation.

**Worktree:** `/workspace/rideguard-wt-qa-p2131q`. **Branch:** `task/P2-131q-qa-a5` from `09e297d40eec9b9140b3e53d14c89e98e6d4e639` (contains Phase 1 merge `52874dce`).

## §12 summary

Authority: `evidence/handoffs/TASK-P2-131a-architect.md` §12 (Thu 2026-12-03, 8:19 PM CST), design `P2-131a_DISPOSITIONS_VISIT_EXIT_BATCH_CLOSE.md` §14 :415-423, `P2-131a3_RECONCILIATION_GAPS.md` §8 :72-78, ADR-014 `DECISIONS.md`:298.

- Discard of a `held` batch is 409 `INVALID_TRANSITION`; `held` is removed from discard source states (`forming|locked|staging|loading|release_ready` remain). Nothing is written; the hold is unchanged. Discard has no `INVALID_STATE` / blockers pattern. Even when every member visit is already `cancelled`.
- Cancel of a visit in a `held` batch is 409 `INVALID_STATE` / `batch_held` (no `studentId`); whole cancel refused; no partial unbind. A held student remains `student_held`. When both apply, blockers are listed in enum order then `studentId` (`student_held` then `batch_held`). Unbatched / non-held-batch cancels are unchanged.
- RCC `NOT_OFFERED` for discard of a held batch and for cancel/exit of a visit inside a held batch is **correct**. Do not treat a 409 on those actions as an RCC defect.
- Session close with a held batch stays unclosable (`RECONCILIATION_INCOMPLETE`). Details use `hold_resolution_required` for the held batch and for visits in it (not `discard_or_complete_required`). No force-close. Q-A1 / Q-VC2 stay OPEN.
- Access-matrix S1: grants unchanged (`rcc_operator` only); notes on the two yes rows record the held refusals. Security plan S4-BATCH-HOLD text that still allows discard from `held` is stale; the oracle is the a5 contract.

## Case changes

Added (all not-run, awaiting Backend unless noted):

| id | oracle (file:line) | expected |
|---|---|---|
| `Q131q-12.2.1a` | handoff §12.2.1 :330; Ruling :312; P2-131a_…md:419-421 §14.1; P2-131a3_…md:40,76-78; OpenAPI discardBatch :5949-5964; fixture `batch-discard-held.invalid-transition.error.json` | `POST /v1/batches/{batchId}/discard` on a held batch → 409 `INVALID_TRANSITION` (no blockers body), even if every member is cancelled; 0 writes; hold unchanged |
| `Q131q-12.2.1b` | handoff §12.2.1 :330; §12.1 :321-326; OpenAPI :5959-5961 | happy-path discard from remaining sources still 200 |
| `Q131q-12.2.2a` | handoff §12.2.2 :331; Ruling :313; P2-131a_…md:422 §14.2; P2-131a3_…md:28,36,77; OpenAPI cancelVisit :5808, :5835-5859; fixture `visit-cancel-blocked.batch-held.error.json` | cancel of an `assigned_to_batch`/`loading` visit in a held batch (all students absent/bus/walker, none held) → 409 `INVALID_STATE` / `batch_held`; 0 writes; no partial unbind |
| `Q131q-12.2.2b` | handoff §12.1 :322,326; OpenAPI VisitCancelBlockerCode :7844-7856; fixture `visit-cancel-blocked.batch-held-and-student-held.error.json` | both blockers: `student_held` then `batch_held`; 0 writes |
| `Q131q-12.2.2c` | handoff §12.2.2 :331; §12.1 :322; P2-131a3_…md:28,36 | unbatched and non-held-batch cancels unchanged, including existing `student_held` |
| `Q131q-12.2.3` | handoff §12.2.3 :332; Ruling :315; P2-131a_…md:417,423; DECISIONS.md:298 | RCC `NOT_OFFERED` is correct (awaiting RCC follow-up / P2-131b/c) |
| `Q131q-12.2.4` | handoff §12.2.4 :333; Ruling :316; §12.1 item 4 :323; P2-131a_…md:423; P2-131a3_…md:49,78; OpenAPI :7887-7904; fixture `reconciliation-incomplete.held-batch.error.json` | session close → 409 `RECONCILIATION_INCOMPLETE` with `hold_resolution_required` on the held batch and on member visits; no force-close; reopen does not discard or cancel |
| `Q131q-12.2.5` | handoff §12.2.5 :334; §12.3 :338 | S1 grants unchanged; notes record the held refusals (awaiting P2-131s notes flip) |

Updated (citation tighten, never weakened):

- `Q131q-10.5.12a` — superseded in part by §12; details now require `hold_resolution_required`; points at 12.2.1a / 12.2.2a; Q-A1 stays OPEN.
- `Q131q-C-HOLD-01` — cites a5: held batch cannot be discarded or have member visits cancelled.
- `Q131q-C-SESS-01` — held-batch close details are `hold_resolution_required` (Q131q-12.2.4).
- `Q131q-10.5.7` — still the in-tx membership re-check, scoped to remaining *non-held* sources; held discard is 12.2.1a.
- `Q131q-BLK-QA1` — stays BLOCKED-ON-CONTRACT; oracle and verbatim question refreshed to the current a5-tightened default in P2-131a_…md:349 / §14. Does not invent a terminal path.

## Catalog totals

**79** cases: **7** runnable on current main, **58** not-run awaiting a merge, **14** BLOCKED-ON-CONTRACT skips. (Was 71 / 7 / 50 / 14.) New routes (discard, cancel, session-close details) are **not** implemented on `09e297d4` (`services/cloud-api` has no `discardBatch` / `batch_held` / `hold_resolution_required`).

## Runs

| suite | SHA | driver / port | ceiling | window (CST, UTC-6) | counts | exit |
|---|---|---|---|---|---|---|
| contracts (`npm test -w @rideguard/contracts`) | 09e297d4 | n/a | n/a | 20:27:28–20:27:29 | **303/0** (verified) | **0** |
| tsc `-p tests/acceptance/p2-131q/tsconfig.json` | worktree | n/a | n/a | 20:27:29 | 0 errors in `p2-131q/*`; 21 pre-existing typings in helpers.ts / sql.js / tcp-pg-harness (unchanged, not QA-owned) | n/a (isolated p2-131q clean) |
| p2-131q scaffold | 09e297d4 + uncommitted catalog | TCP pg 18.4 `:55490` | 0019 | 20:28:01–20:28:01 | **3/0/14/62** (total 79) | **0** |
| official3 (rerun; runtime changed) | 09e297d4 | TCP pg 18.4 `:55480` (script) | 0019 | 20:28:34–20:29:20 wrapper; journeys 20:28:54–20:29:17 | **138/0/5/0** (143) | **0** headless (`display` null, `headless` true) |
| canonical 121 (rerun; runtime changed) | 09e297d4 | TCP pg 18.4 `:55980` | 0019 | 20:29:49–20:30:02 | **121/0/0/0** | **0** |

Scaffold passed: `Q131q-H-01`, `Q131q-H-02` (PostgreSQL 18.4), `Q131q-REG-01`. 14 skipped = BLOCKED-ON-CONTRACT (including Q-A1). 62 not-run = 58 awaiting merge + 4 external baseline suites (H-03 / official3 / canonical / RF5O2). Closed-port control was not rerun (not required). Ceiling still **0019**; no 0020 on main.

## Runtime-diff verdict

`git diff --stat d3c97391..09e297d4 -- apps packages services infra database` **did change runtime**: `apps/parent-web` src (`mapParentToday.ts`, `dispositionStatus.ts`) plus tests, and `packages/contracts` (OpenAPI, four new fixtures, validator, audit catalog). No `services/`, `infra/`, or `database/` changes in the range. Because the required path set changed, official3 and canonical were both rerun (results above). They match the Phase 1 baselines.

Historical p2-045 / p2-054 jsonl churn from the canonical run was copied into `historical-churn/` and the tracked trees were restored with `git checkout --`.

## Hygiene

Demo PIDs unchanged before (20:25:01 CST) and after (20:30:16 CST): 5432/58104, 4000/59218, 3002/59271, 3003/59270, 5173/59170, 4100/59217, 3004/59272. Throwaway clusters on 55490 / 55480 / 55980 were stopped and removed. Never touched 5432 or `rideguard_cloud`.

## Secret scan

Canary (live-password URL planted under `secret-scan/_canary_scratch`, then deleted): **HITS=1** (`conn-with-password`). Evidence scan of this directory after deletion: **CLEAN** (20:31:02 CST). Password value redacted from the recorded canary log.
