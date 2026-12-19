# TASK-P2-131r (RCC) — absent / bus / walker dispositions, visit exit, batch clearing + close

**Status: INTERIM. Backend P2-131b/c and the cancel/discard/revert routes are now on main `d07af09b` and every real-API test asserts hard (Round 4 below). RCC tip `6c424d40` was merged to main as `1a7d91ac`. See the c4 addendum below (branch `task/P2-131r-rcc-c4-terminal-handoff`, base `d9ec4c6e`). Q-A15 and Q-LBL1 remain open.** UI built against the P2-131a contract and fixtures. The
real-API tests for the new routes are capability-probed: on a server without the routes they report PENDING (it.todo);
on a server with them they are hard assertions. **Verified live against Backend `task/P2-131bc-dispositions-exit-close`
tip `1902b4247ce4c7ad98c9efe7ab112408e5cf3a1e`** (see "Live verification against 1902b424"; not merged, not pushed). Stays
INTERIM until Backend merges and the suite is rerun on main.
Readiness: *implemented + simulated* (fixtures/mocks, real cloud-api for existing routes). Not production ready.

| Field | Value |
|---|---|
| Owner | RG RCC (apps/rcc) |
| Assigned by | RG Coordinator, Thu 2026-12-03 7:13 PM CST; authority Chandra t529u (6:49 PM CST) as reported by Coordinator |
| Branch / worktree | `task/P2-131r-rcc-dispositions` · `/workspace/rideguard-wt-rcc-p2131r` |
| Base (input revision) | main `d15d9b75` (P2-131a contract merge) |
| Requirement IDs | RG-016 (stays OPEN), PRD-009.1 (stays Not met / OPEN, R4), PRD-009.2, PRD-009.3, decision 15, item 10, item 9 |
| Contract | ADR-014 (`docs/architecture/DECISIONS.md`), `docs/architecture/P2-131a_DISPOSITIONS_VISIT_EXIT_BATCH_CLOSE.md`, `packages/contracts/openapi/openapi.yaml`, `packages/contracts/fixtures/responses/*` |
| Push / main merge | None. Coordinator merges. |

## Addendum — c4 follow-up (Coordinator ask-jl5ppi, Dec 18, 2026) — INTERIM

**Status: INTERIM.** Base main `ca80a480` (contains RCC c4 tip `033f608b` via `1613d011`). Worktree
`/workspace/rideguard-wt-rcc-c4-followup`, branch `task/P2-131r-rcc-c4-followup`. No push.

- **Architect ruling (Dec 12, as reported by RG Coordinator):** the global `INVALID_TRANSITION` refusal classification
  is contract-correct; no delta needed. `VERSION_CONFLICT` and `STALE_VERSION` stay retryable conflicts.
- **Stale comment fixed:** `apps/rcc/src/lib/reconciliation.ts:332-335` said `INVALID_TRANSITION` was "Kept out of the
  global set". It now says it is in the global `NON_CONFLICT_409` refusal set (c4 round, Architect ruling), that the recon
  entry is redundant and kept for clarity, and that `VERSION_CONFLICT` / `STALE_VERSION` stay retryable conflicts.
- **Refetch after a 409 refusal — finding:** before this change the UI did **not** re-read server state after an answered
  409 refusal in the flows below (Live re-reads only on success and via SSE snapshot events; ops/recon/close only on
  success). Fixed in `apps/rcc`:
  - Live handoff / confirm-physical-handoff (`hooks/useLiveWorkspace.ts`, `advanceDismissalToHandover` catch): after an
    answered 409 refusal, `reloadSessionLists` (snapshot read only; it does not clear the error banner).
  - Ops recon routes (`hooks/useOpsWorkspace.ts` `runRecon` catch: visit exit, begin clearing, batch close, visit cancel,
    batch discard, record absent / bus / walker, revert) and session close (`closeSession` catch): after an answered
    409 refusal, `await refresh()` (reads only; `reconResult` / `sessionResult` are not cleared by `refresh`).
  - Helper `isAnswered409Refusal` in `lib/serverCodes.ts` (status 409 and code in `NON_CONFLICT_409`). Version conflicts
    are not refetched by this path and keep their stale/refresh behaviour. Nothing is resent: the reads are GETs and no
    mutation is repeated.
  - Not changed: session reopen and the exception actions (resolve, proposal, secondary approval, owner assign) are
    outside the flows named in the task.
- **Tests:** `apps/rcc/src/lib/p2131rc4FollowupRefetch.test.tsx` (13, mounted `App` over a mocked synthetic server):
  Live handoff (`INVALID_TRANSITION`, `ALREADY_CONSUMED`) and confirm-physical-handoff (`INVALID_TRANSITION`); ops visit
  cancel (`INVALID_STATE`), batch discard (`RECONCILIATION_INCOMPLETE`), school_admin record (`INVALID_TRANSITION`),
  revert (`INVALID_STATE`), session close (`DISPOSITION_INCOMPLETE`). Each asserts exactly one POST, a snapshot re-read,
  the server's current state on screen, and the refusal text still shown. `STALE_VERSION` / `VERSION_CONFLICT` controls
  on Live handoff and on visit cancel stay conflicts with one POST. With the hook changes reverted, 8 of the 13 fail.
- **Backlog (logged, not fixed here):** pre-existing `VERSION_CONFLICT` screen-level gap from QA
  `evidence/test-runs/2026-12-12-P2-131q-a9/a10/rcc-review/RCC-C4-REVIEW.md` §(1): no mounted-screen test drives
  `VERSION_CONFLICT` to the stale banner (classification-level only; predates c4). This round adds mounted
  `VERSION_CONFLICT` controls for Live handoff and ops visit cancel only; other screens remain uncovered.

### Verification (CST, Fri 2026-12-18; logs `evidence/test-runs/2026-12-18-p2-131r-rcc-c4-followup/`)

| Run | Passed | Failed | Skipped | Pending | Time |
|---|---|---|---|---|---|
| tsc `--noEmit` | rc 0 | – | – | – | 21:07:17–21:07:21 |
| Unit `vitest run src` | **333** (30 files) | 0 | 0 | 0 | 21:07:21–21:07:26 |
| Full suite, sql.js (`RUN_ALL_REALAPI=1 RCC_EXPECT_P2094=1 RCC_EXPECT_P2094B=1`) | **437** (45 files) | 0 | 0 | 0 | 21:07:26–21:07:32 |
| Real-API, sql.js | **104** (15 files) | 0 | 0 | 0 | 21:07:32–21:07:36 |
| Real-API, TCP pg (`rcc-realapi-pg.sh`, throwaway embedded pg 18.4, 127.0.0.1:**35259** OS-assigned, fresh DB per file, dropped, torn down) | **104** (15 files) | 0 | 0 | 0 | 21:07:36–21:08:18, rc 0 |

Still open: Q-A15 and Q-LBL1 (Chandra); RG-016 and SEC-004 stay open.

## Addendum — c4 terminal-visit handoff refusal (base main `d9ec4c6e`) — INTERIM

**Status: INTERIM** (Q-A15 and Q-LBL1 stay open with Chandra; fail-closed defaults kept). Worktree
`/workspace/rideguard-wt-rcc-c4`, branch `task/P2-131r-rcc-c4-terminal-handoff`, created from main `d9ec4c6e`
(includes RCC tip `6c424d40` via Coordinator merge `1a7d91ac`, and Backend c4 / Architect a8). Sat 2026-12-12, CST. No push.

- **Status updates (as reported by RG Coordinator):** Backend `211b90bc` is in main and Security accepted it. **Q-C10 is
  closed as skipped.** Q-A15 and Q-LBL1 stay open with Chandra.
- **Does the RCC call the two routes? Yes.** `apps/rcc/src/api/client.ts` `handoff()` → `POST /v1/dismissals/{id}/handoff`
  (authorizeHandoff) and `confirmPhysicalHandoff()` → `POST /v1/dismissals/{id}/confirm-physical-handoff`. Both are used
  by `useLiveWorkspace.advanceDismissalToHandover` (handoff through `handoffOrBlock`). Contract at `d9ec4c6e` (P2-131a8):
  both refuse a terminal visit (`cancelled`, `exited`, `pickup_resolved`) in every mode with 409 `INVALID_TRANSITION`,
  message `Visit is <state>`; fixtures `authorize-handoff.terminal-visit.standard-*.error.json` and
  `confirm-physical-handoff.terminal-visit.standard-*.error.json`.
- **Gap found and fixed:** `INVALID_TRANSITION` was not in the global `NON_CONFLICT_409` (only in the recon-route set), so
  Live classified the 409 as a version conflict ("Conflict INVALID_TRANSITION … Refresh before retrying"). Change:
  `apps/rcc/src/lib/serverCodes.ts` adds `INVALID_TRANSITION` to `NON_CONFLICT_409`. Live (`classifyLiveError`) and the ops
  hooks now treat it as a refusal shown as `INVALID_TRANSITION: <existing copy> (Visit is <state>)`; nothing is retried
  (409 is not retryable). No new strings: the existing `INVALID_TRANSITION` copy is reused and the server detail is the
  server's own message. Split kept: `STALE_VERSION` / `VERSION_CONFLICT` stay conflicts. One existing RCC unit assertion
  updated (`p2131rDispositionsRecon.test.tsx`: `isRefusalNotConflict(409,'INVALID_TRANSITION')` false → true).
- **Tests added:** `apps/rcc/src/lib/p2131rc4TerminalHandoff.test.tsx` (11: six contract fixtures mapped and classified,
  `handoffOrBlock` one call, Live screen for both routes shows the refusal banner and screen state `error`, STALE_VERSION
  control stays stale). `apps/rcc/realapi/p2131rc4terminal.realapi.test.ts` (3: capability probe on a cancelled visit;
  handoff of a `ready_for_pickup` row and confirm-physical of a `release_authorized` row on cancelled / exited /
  pickup_resolved visits → 409 `INVALID_TRANSITION` `Visit is <state>`, zero writes, RCC refusal, exact text; setup writes
  rows directly; no guardian-only route called). Probe reports `c4TerminalGuard=present`, so the block asserts hard.

### Verification (CST, Sat 2026-12-12; logs `evidence/test-runs/2026-12-12-p2-131r-rcc-c4/`)

| Run | Passed | Failed | Skipped | Pending | Time |
|---|---|---|---|---|---|
| tsc `--noEmit` | rc 0 | – | – | – | 01:19:18–01:19:21 |
| Unit `vitest run src` | **320** (29 files) | 0 | 0 | 0 | 01:19:21–01:19:26 |
| Full suite, sql.js (`RUN_ALL_REALAPI=1 RCC_EXPECT_P2094=1 RCC_EXPECT_P2094B=1`) | **424** (44 files) | 0 | 0 | 0 | 01:19:26–01:19:33 |
| Real-API, sql.js | **104** (15 files) | 0 | 0 | 0 | 01:19:33–01:19:37 |
| Real-API, TCP pg (`rcc-realapi-pg.sh`, throwaway embedded pg 18.4, 127.0.0.1:**46635** OS-assigned, fresh DB per file, dropped, torn down) | **104** (15 files) | 0 | 0 | 0 | 01:19:41–01:20:19, rc 0 |
| `run-pending-p2131r-realapi.sh d9ec4c6e HEAD` (forced; RCC HEAD `b0c4555c`) | **13** | 0 | 0 | 0 | 01:21:27–01:21:43 |
| `run-pending-p2131rq12-realapi.sh d9ec4c6e HEAD` (forced; RCC HEAD `b0c4555c`) | **9** | 0 | 0 | 0 | 01:21:45–01:22:01 |

The tsc / unit / full / real-API runs above were made on the same working tree before it was committed as `b0c4555c`. The first
pending-script runs (01:20:19–01:20:52) merged RCC `HEAD` while it still pointed at `d9ec4c6e`, so they did not include this
change; they are kept as `*-prechange-*` logs and were rerun against `b0c4555c` (rows above).

Ports 4000 / 5173 / 5432 never used.

### Still open

- **Q-A15** and **Q-LBL1** open with Chandra (fail-closed defaults kept). RG-016 and SEC-004 stay open.
- Coordinator merges this branch to main.

## Round 4 — merge of main `d07af09b` (P2-131a5/a6/a7 contract, Backend c3) — INTERIM

**Status: INTERIM (not FINAL).** All previously pending real-API tests now assert hard and pass; what keeps it INTERIM is
listed at the end. Assigned by RG Coordinator, Sat 2026-12-12 (12:37 AM CST).

- **Merge:** `git merge --no-ff d07af09b` into `ebeb001f` → **`77f6ed22`**, clean, no conflicts (the merge touches no
  `apps/rcc` file). Follow-up commit `84362601` (RCC-only) is the tip under test. No push.
- **Probes (live, in-process cloud-api at `d07af09b`):** `visitExit=present batchRoutes=present dispositions=present
  provisioning=present` and `adminRecord=present revert=present visitCancel=present batchDiscard=present`. Nothing is PENDING.

### Contract deltas at `d07af09b` that the RCC now follows (no codes invented; enums are test-bound to `openapi.yaml`)

1. **P2-131a5 held batch.** `held` is no longer a discard source: 409 `INVALID_TRANSITION`. Cancel of a visit in a held
   batch is 409 `INVALID_STATE` with the batch-level blocker `batch_held` (no `studentId`). RECONCILIATION_INCOMPLETE
   details gain blockingCode `hold_resolution_required` (visits and batches). RCC: no discard button for a held batch (shows
   `hold_resolution_required`), `batch_held` pre-listed on cancel; the earlier ambiguity 1 (held discard) is **resolved by
   the contract** and the RCC-only `NOT_OFFERED` label is gone.
2. **P2-131a6 / NF-33.** Revert blocker `visit_party_on_cancelled_visit` (enum order after `qr_presentation_validated`) in
   plain words; terminal-visit authorization writes are `INVALID_TRANSITION` (not an RCC call).
3. **P2-131a7 close precedence (pinned).** After role/body validation and session lookup
   (`SESSION_NOT_FOUND`, `STALE_VERSION`, `ALREADY_CLOSED`, `INVALID_STATE`): `DISPOSITION_INCOMPLETE` → `HELD_STAFF_REQUIRED` →
   `RECONCILIATION_INCOMPLETE` → `ACKNOWLEDGEMENT_INCOMPLETE` (last).

### Close-error order in the RCC

- `lib/reconciliation.ts`: `CLOSE_PRECEDENCE`, `orderedCloseBlockers`, `firstCloseBlocker`.
- `SessionClosePanel` / `ReconciliationSection`: "What stops close, in the server's order" list (the four steps, marked from
  the loaded snapshot; server decides). The local acknowledgement guard in `planSessionClose` no longer pre-empts: with an
  incomplete acknowledgement form and an earlier step visible in the snapshot, the block names that earlier step
  ("… before ACKNOWLEDGEMENT_INCOMPLETE, which is checked last"). Server refusals are shown with the server's own code.
  Still one close button; close/reopen school_admin only. No new code strings: the four codes and their copy already existed
  in `serverCodes.ts` / contract; `reconBlockers.ts` gained the new blocker/blocking codes above.
- **Verified by:** (a) unit: order constant equals the contract text (regex over `openapi.yaml`), planner and panel tests;
  (b) **real-API** `realapi/p2131rcloseorder.realapi.test.ts` (hard): one session with an unowned unresolved case throughout;
  the real server returns `DISPOSITION_INCOMPLETE`, then (after settling) `HELD_STAFF_REQUIRED`, then
  `RECONCILIATION_INCOMPLETE` (details parsed), then `ACKNOWLEDGEMENT_INCOMPLETE` last; at each step the RCC planner fed
  from the live snapshot names the same step. Passes on sql.js and TCP pg. Read of `sessionService.ts` confirms the order
  (disposition check, held-staff loop, `collectReconciliationDetails`, then case owner / acknowledgements).
- Test-only change to an existing real-API test: `p2131rpending` (C) used to assert school_admin → 403 `ROLE_DENIED` on
  record (pre-Q1). Under the approved contract school_admin may record with a `reasonCode`, so it now asserts rcc_operator
  403 and school_admin **without** `reasonCode` 422 `VALIDATION`. Refusal checks otherwise unchanged.

### Verification (CST, Sat 2026-12-12; logs `evidence/test-runs/2026-12-03-p2-131r-rcc/merged-77f6ed22/`)

| Run | Passed | Failed | Skipped | Pending | Time |
|---|---|---|---|---|---|
| tsc `--noEmit` | rc 0 | – | – | – | 00:41:57–00:42:00 |
| Unit `vitest run src` | **309** (28 files) | 0 | 0 | 0 | 00:42:00–00:42:04 |
| Full suite, sql.js (`RUN_ALL_REALAPI=1 RCC_EXPECT_P2094=1 RCC_EXPECT_P2094B=1`) | **410** (42 files) | 0 | 0 | 0 | 00:42:04–00:42:11 |
| Real-API, sql.js | **101** (14 files) | 0 | 0 | 0 | 00:42:11–00:42:14 |
| Real-API, TCP pg (`rcc-realapi-pg.sh`, throwaway embedded pg 18.4, 127.0.0.1:**49215** OS-assigned, fresh DB per file, dropped, torn down) | **101** (14 files) | 0 | 0 | 0 | 00:42:19–00:42:58, rc 0 |
| `run-pending-p2131r-realapi.sh d07af09b HEAD` (forced; logs `pending-p2131r-*`; first run 00:43:05–00:43:24 had its logs overwritten, rerun kept) | **13** | 0 | 0 | 0 | 00:44:21–00:44:40 |
| `run-pending-p2131rq12-realapi.sh d07af09b HEAD` (forced; logs `pending-q12-*`) | **9** | 0 | 0 | 0 | 00:43:26–00:43:43 |

Ports 4000 / 5173 / 5432 never used.

### Still open (why not FINAL)

- **Q-A15** (revert release-history scope) stays OPEN for Chandra; the fail-closed default is built. **Q-C10** pending
  (no extra revert safeguards). **Q-LBL1** OPEN (RCC keeps its synthetic student label). Q-A1 / Q-VC1 / Q-VC2 are fail-closed
  by contract, no terminal path for a held batch (the session stays unclosable; no force-close).
- **RG-016 and SEC-004 stay open** (hard rule). Backend `211b90bc` Security ruling not seen by RCC; not used.
- Not live-asserted (unit/fixture only): revert blockers `release_reservation_exists`, `qr_presentation_validated`,
  `visit_party_on_cancelled_visit`, cancel blocker `release_reservation_live` (need reservation / party rows the RCC does
  not create).
- Coordinator merges to main; main has not merged this branch.

## Round 3 — Q1 record, Q2 revert, visit cancel, batch discard (contract main `d3c97391`) — INTERIM

**Status: INTERIM.** Built against the P2-131a3 / P2-131a4 / P2-131a4b contract and fixtures only. Not tested live: the Backend
tip `211b90bc` is held on a Security ruling (not used), and the cancel/discard + Q1/Q2 follow-up branch has not arrived.
Real-API probes for the new routes report PENDING on this base and become hard assertions when the routes are served.

- **Authority:** Chandra approved Q1–Q3 at 7:47 PM CST Thu 2026-12-03, **as reported by RG Coordinator** (not seen first-hand
  by RCC). Assigned by RG Coordinator 8:04 PM CST.
- **Base:** RCC tip `64dda4b8` + local main `d3c97391` brought in by **merge** (`git merge --no-ff d3c97391` → `a379d3e1`,
  clean, no conflicts; merge-base `9d47b32c`). `d3c97391` touches no `apps/rcc` file.
- **Path check:** `git diff --name-only d3c97391 HEAD` lists only `apps/rcc/**` and `evidence/**` (RCC-owned). No
  `services/`, `packages/` or `tests/acceptance/` change.

### What was built (bound to contract names; nothing invented)

1. **Q1 record from RCC, school_admin only.** `lib/dispositions.ts`: `DISPOSITION_RECORD_ROLES = ['classroom_staff',
   'school_admin']` (contract), `RCC_DISPOSITION_RECORD_ROLES = ['school_admin']`, `RCC_RENDERS_DISPOSITION_RECORDING = true`,
   `canRecordDispositionInRcc(roles)` = holds `school_admin`. rcc_operator stays denied (contract: 403 `ROLE_DENIED`; it
   does not say otherwise). `lib/dispositionActions.ts` `planRecordDisposition` → `POST /v1/dismissals/{dismissalId}/mark-absent`
   `{ expectedVersion, reasonCode }` or `/dismiss-other-method` `{ expectedVersion, method: bus|walker, reasonCode }`, with a
   required `DispositionReasonCode` picker (`parent_contacted_school`, `school_record`, `classroom_report`, `other_documented`;
   no free text) and an Idempotency-Key per attempt. Client-side refusals: `ROLE_DENIED`, `OFFLINE`, `SESSION_CLOSED`,
   `SESSION_NOT_ACTIVE`, `INVALID_TRANSITION` (held: retain is the only exit; other non-source states), `METHOD_MISMATCH`
   (bus/walker on a visit-bound row), `VALIDATION` (no/unknown reason). The live pickup plan is not loaded by the RCC, so a
   plan mismatch is left to the server (`METHOD_MISMATCH`). Copy: recording is a disposition, not a vehicle pickup release,
   does not clear a hold and gives nobody pickup authority.
2. **Q2 revert, school_admin only.** `planRevertDisposition` / `revertControlVisible` → `POST /v1/dismissals/{dismissalId}/revert`
   `{ expectedVersion, reasonCode }` (`recorded_in_error` | `plan_changed`, required). The control renders only on absent /
   bus / walker rows while the session is active or reopened and no client-visible blocker holds (row bound to a visit that
   is not cancelled/exited or is missing from the snapshot → `visit_binding_live`; non-null `releaseCommitId` →
   `release_committed`); on such rows it shows the reason instead, with no override. Nothing on held / retained /
   handed_over / expected rows. Release history on the school date (reservations, QR, other sessions) is server-only;
   server `INVALID_STATE` `details.blockers` are rendered in plain words.
3. **Visit cancel and batch discard, rcc_operator only** (`lib/visitCancel.ts`, in the existing SessionClosePanel
   reconciliation section; addresses gap 4). Cancel `POST /v1/visits/{visitId}/cancel` `{ expectedVersion, reasonCode }`
   (`all_students_non_car` | `false_detection`), sources detected/needs_resolution/queued/assigned_to_batch/loading;
   pickup_resolved → "exit it instead". Bound students = union of `Visit.studentIds` and dismissals with that `visitId`;
   snapshot-visible blockers pre-listed in contract order (`student_held`, `physical_handoff_recorded`, `release_committed`,
   `staging_in_progress`, `student_not_non_car`, `student_not_expected`, `not_disassociated`); `release_reservation_live` is
   server-only. A suggested reason is pre-selected only when the snapshot shows no blocker (Q-VC1 fail closed: none for a
   resolved visit whose students are all still expected). Discard `POST /v1/batches/{batchId}/discard` `{ expectedVersion }`
   only when every member visit is cancelled (else `RECONCILIATION_INCOMPLETE`); exit_authorized / clearing / closed →
   `INVALID_TRANSITION`. Per §10.3.4 the RCC does **not** offer cancel for a visit in a held batch or discard of a held batch
   (client label `NOT_OFFERED`, no request).
4. **RECONCILIATION_INCOMPLETE details** (`lib/reconBlockers.ts`): parsed from `details` only on session close, batch close
   and batch discard; strict closed schema (unknown key, state, or blockingCode, or count mismatch → ignored; legacy body
   without details still valid). SessionClosePanel lists each remaining visit/batch with `blockingCode: plain words`. One
   close button; close/reopen unchanged (school_admin only).
5. **Error text** `CODE: plain words (server detail)` for every new code, with route-specific `INVALID_STATE` words for
   cancel/revert and `Blocked by: code: words (student …)` from `details.blockers` (closed codes only; off-schema bodies
   such as `displayName` or unknown codes are ignored, never echoed).
6. **Classification:** split kept — only `STALE_VERSION` / `VERSION_CONFLICT` are conflicts. No new top-level class. The
   existing recon refusal set (`NON_CONFLICT_409` + `INVALID_TRANSITION`) now also covers the record, revert, cancel and
   discard routes (`ReconRoute` union extended); `INVALID_STATE`, `RECONCILIATION_INCOMPLETE`, `METHOD_MISMATCH`,
   `SESSION_CLOSED`, `SESSION_NOT_ACTIVE`, `IDEMPOTENCY_KEY_REUSE` → refusal; 403 → denied; 422 `VALIDATION` → refusal.

### Files changed this round (vs `a379d3e1`)

`apps/rcc/src/api/{client,types}.ts`; `apps/rcc/src/lib/{dispositions,reconciliation}.ts`; new
`apps/rcc/src/lib/{dispositionActions,visitCancel,reconBlockers}.ts`; `apps/rcc/src/components/{ReconciliationSection,
SessionClosePanel,AdminWorkspace}.tsx`; `apps/rcc/src/hooks/useOpsWorkspace.ts`; tests: new
`apps/rcc/src/lib/p2131rQ1Q2Cancel.test.tsx` (21), `apps/rcc/realapi/p2131rq12pending.realapi.test.ts` (1 always-on + 4
probe-gated blocks, 7 hard tests), and one updated RCC unit test in `p2131rDispositionsRecon.test.tsx` (the "no recording
control" gate assertion now asserts the Q1 school_admin-only gate; superseded by the approved contract). New
`apps/rcc/scripts/run-pending-p2131rq12-realapi.sh <backend-sha>` (forced run, sibling of the earlier script).

### Verification (CST, Thu 2026-12-03; logs `evidence/test-runs/2026-12-03-p2-131r-rcc/q1q2-d3c97391/`)

| Run | Passed | Failed | Skipped | Pending (todo) | Time |
|---|---|---|---|---|---|
| tsc `--noEmit` | rc 0 | – | – | – | 20:16:33–20:16:36 |
| Unit `vitest run src` | **301** (28 files) | 0 | 0 | 0 | 20:16:37–20:16:40 |
| Full suite, sql.js (`RUN_ALL_REALAPI=1 RCC_EXPECT_P2094=1 RCC_EXPECT_P2094B=1 vitest run`) | **381** (41 files) | 0 | 0 | **8** | 20:16:40–20:16:45 |
| Real-API, sql.js (same flags, `vitest run realapi`) | **80** (13 files) | 0 | 0 | **8** | 20:16:45–20:16:48 |
| Real-API, TCP pg (`rcc-realapi-pg.sh`, throwaway embedded pg 18.4, 127.0.0.1:47403 OS-assigned, fresh DB per file, dropped, torn down) | **80** (13 files) | 0 | 0 | **8** | 20:17:03–20:17:34, overall rc 0 |
| Forced `RCC_EXPECT_P2131Q12=1` q12 file (expected failure on this base) | 1 | 7 (`404 UNKNOWN` route absent; no provisioned rows) | 0 | 0 | 20:16:48–20:16:49 |

Pending (8): 4 from `p2131rpending` (P2-131b/c exit / batch / provisioning / lifecycle not on main `d3c97391`) + 4 from
`p2131rq12pending` (Q1 admin record, Q2 revert, visit cancel, batch discard). Ports 4000 / 5173 / 5432 never used.

### Done vs pending live

- Done (fixtures/mocks): everything above, incl. contract-enum binding test against `openapi.yaml`, all new valid/invalid
  fixtures, UI per role (school_admin record/revert; userOakRcc cancel/discard; no record/revert for rcc_operator).
- Pending live: all four route groups. When the Backend follow-up lands: `apps/rcc/scripts/run-pending-p2131rq12-realapi.sh
  <backend-sha>` (forced; hard pass/fail). The hard tests assume roster provisioning (P2-131b/c) is on that branch.

### Contract ambiguities (flagged, not guessed)

1. **Held batch discard:** the contract lists `held` as a discard source; Architect §10.3.4 says do not offer cancel or
   discard as a way out of a held batch. RCC follows §10.3.4 (not offered). Likewise cancel of a visit in a held batch is
   not blocked by the server contract but not offered in the RCC. Needs an Architect line on whether a held batch whose
   visits were all cancelled may be discarded from the RCC.
2. **Revert release blockers** (`release_reservation_exists`, `qr_presentation_validated`, `already_released_on_date`) are
   not visible in the RCC snapshot, so the control can show and then be refused; server is authoritative. Q-A15 (OPEN,
   default) and Q-C10 (pending; no extra safeguards) unchanged.
3. **Pickup plan not in RCC:** bus/walker mismatch decided by the server (`METHOD_MISMATCH`, Q3).
4. **`release_reservation_live`** for cancel is server-only (reservations not in the snapshot).
5. **Client-only labels** `NOT_OFFERED`, `OFFLINE`, `VERSION_REQUIRED`, `SESSION_NOT_FOUND` are RCC refusal labels, never sent
   or expected from the server.
6. `dismissal-row.reverted-expected-bound.response.json` (visitId set) is only a DismissalRow shape fixture
   (validate-schemas.mjs: "not a revert 200"); the RCC expects `visitId: null` after a successful revert (a4b).
7. Q-A1, Q-VC1, Q-VC2, Q-LBL1 still OPEN; RG-016 and SEC-004 stay open.

## P2-128r fold-in (IMPORTANT)

`task/P2-128r-rcc-date-collision` / `baa4cc6f` **does not exist anywhere on this box** (not in `/workspace/rideguard`
refs, reflogs, unreachable objects, or any other `/workspace/rideguard*` clone; no `TASK-P2-128r-rcc.md`, no
`unusedSchoolDate`). `git merge-base --is-ancestor baa4cc6f d15d9b75` → `fatal: Not a valid object name`. So no merge was
possible. The fix was **re-implemented** test-only as commit `5afcb115` (diff touches only `apps/rcc/realapi/*`):
`apps/rcc/realapi/unusedSchoolDate.ts` (unique dates ≥ 400 days after `SEED_SCHOOL_DATE`) wired into all 11 RCC realapi
files that create sessions. Baseline proof on clean `d15d9b75`: **337 passed / 1 failed** (P2-070b
`SESSION_DATE_ACTIVE`, it used `2026-12-NN` and today is 2026-12-03) — log `00-baseline-d15d9b75-full-suite.log`. After
`5afcb115`: 338/338.

## Files changed (vs d15d9b75)

- `apps/rcc/realapi/unusedSchoolDate.ts` (new) + date edits in 11 `apps/rcc/realapi/*.realapi.test.ts` (commit 5afcb115)
- `apps/rcc/src/lib/dispositions.ts` (new) — kinds/labels for absent/bus/walker/retained; recording gate (closed)
- `apps/rcc/src/lib/reconciliation.ts` (new) — plans for visit exit / begin-clearing / batch close; reconciliation
  summary; error classification; per-attempt Idempotency-Key
- `apps/rcc/src/components/ReconciliationSection.tsx` (new), `RosterDispositions.tsx` (new)
- `apps/rcc/src/components/SessionClosePanel.tsx`, `AdminWorkspace.tsx`, `App.tsx`, `hooks/useOpsWorkspace.ts`
- `apps/rcc/src/api/client.ts` (exitVisit, beginBatchClearing, closeBatch, markDismissalAbsent, dismissOtherMethod),
  `api/types.ts` (DismissalDto.otherMethod, request/response types)
- `apps/rcc/src/lib/dismissalOutcome.ts`, `releaseAccounting.ts` (otherMethod-aware labels), `serverCodes.ts` (copy + 409 set)
- Tests: `apps/rcc/src/lib/p2131rDispositionsRecon.test.tsx` (19), `apps/rcc/realapi/p2131rpending.realapi.test.ts`
  (2 always-on + 3 probe-gated blocks), `apps/rcc/scripts/run-pending-p2131r-realapi.sh`
- No server / cloud-api / packages / tests/acceptance / migration changes. No interface or migration introduced.

## Implementation summary

1. **Dispositions shown, not released.** `DismissalRow.otherMethod` `bus|walker` on `dismissed_other_method` → "Bus /
   Walker (disposition; not a vehicle pickup release; not collected)"; `absent` → "Absent (disposition; not a vehicle
   pickup release)"; retained (otherMethod null) keeps the P2-124 label; unknown method shown raw. Used by VisitCard /
   BatchCard (via `dismissalOutcomeView`), a new Live list `RosterDispositions` (rows with no car visit, e.g. roster rows
   provisioned at start, plus every absent/bus/walker row), and the reconciliation student list. All have
   `data-car-pickup="unavailable"`, `data-counts-as-release="no"`; Advance is never offered. A unit test greps rendered
   wording for anything implying release / cleared holds / authority.
2. **Visit exit, begin clearing, close batch — rcc_operator only** (contract: every other role 403 `ROLE_DENIED`; it
   does not allow other roles, so nothing extra to report). Exact routes/bodies: `POST /v1/visits/{id}/exit
   {expectedVersion, physicalExitConfirmed:true}`, `POST /v1/batches/{id}/begin-clearing {expectedVersion}`, `POST
   /v1/batches/{id}/close {expectedVersion, physicalExitConfirmed:true}`; X-School-Id + Idempotency-Key (one key per
   attempt; reused only to retry the same target+body after no answer / 5xx). Physical confirmation is an explicit
   checkbox; the plan never sends `false`. Disabled controls explain the prerequisite with the contract code
   (`SESSION_CLOSED`, `SESSION_NOT_ACTIVE`, `INVALID_TRANSITION`, `INVALID_STATE`, `BATCH_UNRESOLVED`,
   `VISIT_DISASSOCIATED`, `RECONCILIATION_INCOMPLETE`, `EXIT_NOT_CONFIRMED`, `ROLE_DENIED`, `OFFLINE`).
3. **Reconciliation inside the EXISTING SessionClosePanel** (Admin workspace). New optional `recon` prop shows: counts
   (vehicle pickup releases vs absent/bus/walker/retained/held), every student row, what would block close
   (`DISPOSITION_INCOMPLETE`, `HELD_STAFF_REQUIRED`, open visits, open batches), and the rcc_operator controls above.
   Labelled "computed from the loaded snapshot; the server recomputes at close and decides". Close / reopen buttons,
   roles (school_admin only), body and copy unchanged; still exactly one close button.
4. **No recording control.** `canRecordDispositionInRcc()` = `RCC_RENDERS_DISPOSITION_RECORDING (false) &&
   classroom_staff` — the single gate a later control must use after Q1. Client methods for mark-absent /
   dismiss-other-method exist only for that and for test-only setup; no screen calls them.
5. **Errors.** "CODE: plain words (server detail)" for every code the five routes return. Conflicts = `STALE_VERSION`
   / `VERSION_CONFLICT` only (refresh, no auto-retry). Added to global `NON_CONFLICT_409`: `BATCH_UNRESOLVED`,
   `METHOD_MISMATCH`, `SESSION_CLOSED`, `SESSION_NOT_ACTIVE`, `IDEMPOTENCY_KEY_REUSE` (new codes, no prior RCC use).
   `INVALID_TRANSITION` is a refusal **on the new routes only** (`RECON_NON_CONFLICT_409`); existing routes keep their
   classification — QA/Security please check.
6. Security N-1 unchanged (raw server message appended in parentheses).

## Verification (all times CST, America/Chicago, Thu 2026-12-03; tip under test `3281359a`)

Logs: `evidence/test-runs/2026-12-03-p2-131r-rcc/`.

| Run | Command | Passed | Failed | Skipped | Todo (PENDING) | Time |
|---|---|---|---|---|---|---|
| Prebuild | `npm ci`; `npm run build -w @rideguard/{domain,api-client,device-adapters,ui}` | ok | — | — | — | 19:17 |
| Baseline d15d9b75 | full suite (flags below) | 337 | **1** (P2-070b date collision) | 0 | 0 | 19:18:15 |
| tsc | `npx tsc -p tsconfig.json --noEmit` (apps/rcc) | clean (rc 0) | | | | 19:29:20 |
| Unit | `npx vitest run src` | **280** (27 files) | 0 | 0 | 0 | 19:29:20–19:29:23 |
| Full suite, sql.js | `RUN_ALL_REALAPI=1 RCC_EXPECT_P2094=1 RCC_EXPECT_P2094B=1 npx vitest run` | **359** (39 files) | 0 | 0 | **3** | 19:29:23–19:29:28 |
| Real-API, sql.js | same flags, `vitest run realapi` | **79** (12 files) | 0 | 0 | **3** | 19:29:28–19:29:30 |
| Real-API, TCP pg | `RG_QA_PG_ADMIN_URL=postgresql://rg_rcc_p2131r:***@127.0.0.1:60711/postgres bash tests/acceptance/p2-108h/rcc-realapi-pg.sh <ev>/realapi-tcp-pg` (fresh migrated DB per file) | **79** (12 files) | 0 | 0 | **3** | 19:29:40–19:30:05, overall rc 0 |
| Forced pending | `RCC_EXPECT_P2131BC=1 vitest run realapi/p2131rpending.realapi.test.ts` | 2 | 5 (expected: `Route POST:/v1/visits/…/exit not found`) | 0 | 0 | 19:29:38–19:29:40 |

338 baseline tests → 359 = 338 + 19 new unit + 2 new always-on real-API. PENDING (todo) = (A) visit exit, (B) batch
begin-clearing/close, (C) provisioning + mark-absent/bus shown by RCC + STUDENT_UNAVAILABLE. The forced run shows the
fixtures work and the only failures are the missing routes.

TCP pg: throwaway embedded PostgreSQL 18.4 copied to `/tmp/pg-p2131r-*`, `initdb` scram, 127.0.0.1 OS-assigned port
60711 (never 5432), stopped and deleted 19:30; no password in evidence (checked). Demo ports 4000/5173/5432 not touched.
userOakRcc roles asserted unchanged (`pickup_staff`, `rcc_operator`).

## Live verification against Backend 1902b424 (Thu 2026-12-03, CST) — INTERIM, server not merged

- Server tested: Backend `task/P2-131bc-dispositions-exit-close` tip `1902b4247ce4c7ad98c9efe7ab112408e5cf3a1e`
  (read-only worktree `/workspace/rideguard-wt-backend-P2-131`, not touched).
- RCC code tip tested: branch `task/P2-131r-rcc-dispositions` test/code commit `73d1372c` (fast-forwarded to main
  `9d47b32c` first; this handoff + evidence are the next commit on top). RCC `src/` is unchanged by this wave; only
  `apps/rcc/realapi/*` changed (RCC-only paths).
- Combined trees (disposable, local, never pushed): `/workspace/rideguard-wt-rcc-p2131r-live` = main `9d47b32c` +
  `git merge --no-ff 1902b424` (clean merge, detached HEAD); and the script's own `/tmp/rcc-pending-p2131r-*` worktree
  (`1902b424` + RCC branch tip). Both removed/emptied at the end.
- `apps/rcc/scripts/run-pending-p2131r-realapi.sh 1902b424` ran exactly as designed: forced, **13 passed / 0 failed**
  (19:44:18–19:44:34). The first run, on the first revision of the tests (7 probe tests) was also green (19:35:29).
- Throwaway DBs only: sql.js in-memory; TCP pg = embedded PostgreSQL 18.4 copy, `initdb` scram, OS-assigned port
  (40707 on the final run; never 5432/4000/5173), stopped and deleted afterwards; no password in evidence.

| Run (tree = main 9d47b32c + 1902b424) | Passed | Failed | Skipped | Todo / PENDING | CST |
|---|---|---|---|---|---|
| tsc (`apps/rcc`, rc 0) | clean | | | | 19:44:35–19:44:37 |
| Unit `vitest run src` | 280 (27 files) | 0 | 0 | 0 | 19:44:37–19:44:41 |
| Full suite sql.js (`RUN_ALL_REALAPI=1 RCC_EXPECT_P2094=1 RCC_EXPECT_P2094B=1`, no P2131 flag needed) | **370** (39 files) | 0 | 0 | **0** | 19:44:41–19:44:45 |
| Real-API sql.js | 90 (12 files) | 0 | 0 | 0 | 19:44:45–19:44:48 |
| Real-API TCP pg (`rcc-realapi-pg.sh`, fresh migrated DB per file, 12 files) | **90** | 0 | 0 | 0 | 19:44:48–19:45:14, rc 0 |
| `run-pending-p2131r-realapi.sh 1902b424` (forced) | 13 | 0 | 0 | 0 | 19:44:18–19:44:34 |

Previously (interim on main without 131b/c): 359 passed + 3 todo. Now 370 passed + 0 todo (= 359 + 11 net new live
assertions; the three `it.todo` blocks became 11 hard tests).

Probe results (all hard assertions, all PASS on sql.js and TCP pg): HAS_VISIT_EXIT present; HAS_BATCH_ROUTES present;
HAS_DISPOSITIONS present; HAS_PROVISIONING present.

| Behaviour | Result |
|---|---|
| Visit exit success (RCC plan -> 200, `state exited`, `version+1`), replay same key = stored response, student row + version unchanged, no `signal_command` written | PASS |
| Exit refusals: school_admin / classroom_staff 403 `ROLE_DENIED`; missing / non-boolean `physicalExitConfirmed` and extra key (`plate`) 422 `VALIDATION`; `false` 400 `EXIT_NOT_CONFIRMED`; stale 409 `VERSION_CONFLICT` (conflict); same key + different body 409 `IDEMPOTENCY_KEY_REUSE` (refusal); second exit 409 `INVALID_TRANSITION`/`VERSION_CONFLICT`; unknown 404 `VISIT_NOT_FOUND`; non-terminal bound student 409 `BATCH_UNRESOLVED`; batch not exit_authorized/clearing 409 `INVALID_STATE`; nothing written on refusals | PASS |
| Begin-clearing success + replay; close refused 409 `RECONCILIATION_INCOMPLETE` while a visit is open; exit then close 200 `closed` with `visitIds`; replay; session stays `active`; RCC cannot close the session; no signals | PASS |
| Batch refusals: `ROLE_DENIED`, 422 `VALIDATION`, `EXIT_NOT_CONFIRMED`, `VERSION_CONFLICT`, `IDEMPOTENCY_KEY_REUSE`, `INVALID_TRANSITION` (close before clearing, re-clear/re-close a closed batch), 404 `BATCH_NOT_FOUND` | PASS |
| Session-start provisioning: one `expected` row per active Oak student (4), version 1, visit null, `otherMethod` null; second start refused | PASS |
| `otherMethod` rows: Bob `bus`, Riley `walker` (contract routes, classroom_staff), plus Alice `absent`; RCC `dispositionKind`/`dispositionLabel` read them as dispositions; `vehiclePickupReleases` 0; car pickup of each is 409 `STUDENT_UNAVAILABLE` (refusal) | PASS |
| rcc_operator and school_admin recording absent/bus/walker: 403 `ROLE_DENIED` (Q1 fail-closed; RCC still renders no recording control) | PASS |
| `METHOD_MISMATCH` (no plan / wrong plan / car plan / visit-bound row); `INVALID_TRANSITION` (already recorded, held; message "retain is the only exit from held"; hold stays); `VERSION_CONFLICT`; 400 `IDEMPOTENCY_KEY_MISSING` | PASS |
| Seeded plans on the seeded school date (Alice none, Bob bus, Jordan car, Riley walker) | PASS (see mismatch note 3) |
| Full lifecycle via product routes: absent/bus/walker/car -> exit -> clear -> batch close -> admin session close (server agrees with the RCC summary at each step: `RECONCILIATION_INCOMPLETE` before, 200 after) -> late writes 409 `SESSION_CLOSED` -> reopen leaves rows | PASS |
| Existing `DISPOSITION_INCOMPLETE` close refusal now sees provisioned roster rows (RCC summary agrees) | PASS |

Server vs contract mismatches: **none found that require a UI change.** Observations (flag, not guessed):
1. Contract says missing `physicalExitConfirmed` is 422 `VALIDATION` and `false` is 400 `EXIT_NOT_CONFIRMED`; the server
   does exactly that (the Backend test file in the same tip has the same expectation).
2. The server checks the source state before the plan (contract item 11 before 12): Jordan's seeded row
   (`ready_for_pickup`, bound to the seeded visit) gets 409 `INVALID_TRANSITION` for `dismiss-other-method`, not
   `METHOD_MISMATCH`. `METHOD_MISMATCH` for a visit-bound row appears when that row is still `expected`.
3. `mark-absent` on an `expected` row already bound to a queued car visit succeeds (200, state `absent`, `visitId` stays
   bound). The contract says absent is unaffected by the plan check, so this follows it, but a bound absent row exists
   in the snapshot with a visit. The RCC reads it as an absent disposition (not a release); the visit then needs its
   normal exit/cancel. Architect/Backend may want to confirm this is intended.
4. The seed session (`IDS.sessionOakEnhanced`, SEED_SCHOOL_DATE) is ENHANCED and has Jordan bound to a visit; the
   plans only exist for SEED_SCHOOL_DATE, so tests on other dates insert their own plan rows (as Backend's tests do).

Riley is now a WALKER (was car) and provisioning now adds `expected` rows. Earlier RCC real-API fixtures that broke were
**test-setup only**; no oracle was weakened or changed:

| File | What broke on 1902b424 | Setup change |
|---|---|---|
| p2096pending (module probe + (B)) | `UNIQUE (session_id, student_id)` on the fixture's own INSERT; extra non-terminal Jordan row made the list 6 not 5 | replace the provisioned row before inserting; settle the rest of the roster (Jordan) first |
| p2124, p2124pending (A/B/C) | same UNIQUE; closes stopped by `DISPOSITION_INCOMPLETE` | replace-then-insert; settle provisioned roster before the close |
| p2044 (close/reopen, reconciliation) | UNIQUE; `DISPOSITION_INCOMPLETE` came before `RECONCILIATION_INCOMPLETE` | replace-then-insert; settle all but the student under test |
| p2048c (3 tests) | UNIQUE on inline INSERT | replace the provisioned row first |
| p2070b (7), p2096 area 2 (2) | closes refused `DISPOSITION_INCOMPLETE` for provisioned students the test never meant to exercise | settle provisioned roster after session start (the DISPOSITION_INCOMPLETE test leaves exactly Alice open) |
| p2118r, p2118r2, p2096f, p2048h | no break. p2118r2 and p2096f use Riley as a SQL-inserted car visit row; the server's plan is not consulted for those direct inserts, so Riley's new walker plan does not affect them. Not changed | — |

Helpers: `apps/rcc/realapi/rosterSetup.ts` (`replaceDismissalRow`, `settleProvisionedRoster`; direct DB writes on the
throwaway DB, setup only). Logs: `evidence/test-runs/2026-12-03-p2-131r-rcc/live-1902b424/` (script, prebuild, tsc,
unit, full suite, real-API sql.js, TCP pg per file + lifecycle).

When Backend merges: rerun the full suite on main (probes then pass automatically; no flag needed), then mark FINAL.

## Done vs pending on P2-131b/c (as of the interim build; superseded by the live section above for 1902b424)

- Done now: labels/visibility from contract fixtures; reconciliation section; rcc_operator controls and plans; client
  bindings; error copy/classification; probe-gated real-API tests; forced-run script.
- Pending P2-131b/c: real 200s for exit / begin-clearing / close; roster provisioning; real `otherMethod` rows; replay
  and refusal codes from the server. When the tip lands: `apps/rcc/scripts/run-pending-p2131r-realapi.sh <backend-sha>`
  (forces `RCC_EXPECT_P2131BC=1`), then the full sql.js + TCP pg runs, then mark FINAL.

## Contract gaps / ambiguities (flagged, not guessed)

1. **P2-128r tip missing** (above). Coordinator: confirm the re-implementation replaces baa4cc6f.
2. **No server-authored reconciliation detail.** `RECONCILIATION_INCOMPLETE` has no `details` (unlike
   `DismissalIncompleteError`), so the RCC lists open visits/batches from the snapshot as advisory only. If a
   server-authored list is wanted, Architect needs a contract change.
3. **Snapshot `visits`/`batches` items are not frozen** (OpenAPI SessionSnapshot note); the RCC relies on
   `state`/`version`/`visitIds`/`disassociated` as today.
4. **Visits with no batch / never resolved** cannot reach `exited` (exit needs `pickup_resolved` in an exit_authorized
   or clearing batch) and there is no cancel route in the contract, so such a session cannot close via product APIs.
5. **Names for provisioned rows.** DismissalRow has no display name; RCC uses its synthetic label map, else an id prefix.
6. `INVALID_TRANSITION` classified as refusal on new routes only (item 5 above).
7. Q1 / Q2 / Q3 OPEN; PRD-009.1 stays Not met; access-matrix commit 384e3249 pending Security review (per merge message).
   RG-016 and SEC-004 stay OPEN.

## Failure-path evidence

Unit: every refusal code for each plan; role matrix (all non-rcc_operator roles refused); fixture error bodies formatted
with server detail; conflict vs refusal split; idempotency attempt reuse; no recording button rendered for any role.
Real-API (always-on): real session close refused 409 for an open visit/batch, consistent with the RCC summary;
rcc_operator gets no close. Pending (forced) blocks cover ROLE_DENIED, EXIT_NOT_CONFIRMED, VERSION_CONFLICT/STALE_VERSION,
BATCH_UNRESOLVED, RECONCILIATION_INCOMPLETE, replay, STUDENT_UNAVAILABLE.

## Rollback

Revert `3281359a` (feature) and optionally `5afcb115` (test dates). No data, migration or server change.

## Next owner

RG Coordinator (review / main merge with --no-ff after path check); QA P2-131q and Security P2-131s; RG RCC reruns the
forced pending suite and TCP pg against the P2-131b/c tip and finalises this handoff.
