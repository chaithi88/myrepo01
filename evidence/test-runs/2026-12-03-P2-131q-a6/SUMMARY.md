# P2-131q a6 follow-up — fold P2-131a6 / NF-33 into the plan and cases

Task opened 2026-12-03 21:35 America/Chicago (CST, UTC-6). Folded contract update P2-131a6 (local main `b759c2ba`, Architect tip `fef6992d`) into the P2-131q plan and cases. Oracles are the contract (file:line), never implementation. Product routes only.

**Worktree:** `/workspace/rideguard-wt-qa-p2131q`. **Branch:** `task/P2-131q-qa-a6` from `b759c2ba3c85e0a010dc93f0fcde4fde8fa82532` (contains `19f80dd8` and `3f1c8781`).

## §13.2 / §15 summary and discrepancy

Authority: `evidence/handoffs/TASK-P2-131a-architect.md` §13 (9:28 PM CST) and design `P2-131a_DISPOSITIONS_VISIT_EXIT_BATCH_CLOSE.md` §15 (INV-TERMINAL-VISIT-NO-AUTH) :427-461.

A visit in `cancelled`, `exited` or `pickup_resolved` cannot receive an Enhanced authorization write. Code is 409 `INVALID_TRANSITION` on every listed route. Check order: after not-found and scope, before student-level checks. Zero writes (no reservation, commit, verification, `visit_party`, audit, or idempotency record). The check uses the visit row's state, not a stale `visit_student` / `visit_party` or `student_dismissal.visit_id`. QR validate is 409, not 200 `WRONG_SCOPE`. Revert with any `visit_party` (including `checkpoint_confirm`) on a cancelled visit is 409 `INVALID_STATE` / `visit_party_on_cancelled_visit`. Revert after cancel with no party is still 200 (test S). C2W-STALE-PARTY (Security test V) must PASS. Q-A15 stays OPEN; the new blocker is additive. C-VC1 checks were not edited.

**Discrepancy vs the Architect's QA message:** item 1 listed reserve (visit + delegation), commit (both), driver-verifications, guardian-takeover, handoff, confirm-physical-handoff, and QR validate, and omitted `confirmGuardianArrival`. Design §15's table includes it (already contracted). QA followed the contract and included guardian-arrival (one cell per terminal state). Those three cells **passed**.

## Case changes

Added 36 cases in area `§13/§15 P2-131a6 NF-33` (26 runnable, 10 not-run):

- Matrix `Q131q-13.2.1-<operationId>-<cancelled|exited|pickup_resolved>` (10×3 = 30), oracles: handoff §13.2.1 :375; design §15 :437-461; OpenAPI reserveVisitRelease :4069/:4101-4171, commitReservation :4193/:4234-4308, reserveDelegationRelease :3727/:3811-3866, commitDelegationConsumption :3885/:4013-4015, recordDriverVerification :1660/:1759-1815, validateQrPresentation :1845/:1858-2078, confirmGuardianArrival :2137/:2190-2191, guardianTakeover :2387/:2402-2460, authorizeHandoff :1242/:1436/:1527-1528, confirmPhysicalHandoff :1552/:1639-1640.
- `Q131q-13.2.2-stale-link` — handoff :354, :362; design :439.
- `Q131q-13.2.3a-revert-party-cancelled` — handoff :377; OpenAPI revert :5646, :5706-5724; DismissalRevertBlockerCode :9458-9474.
- `Q131q-13.2.3b-revert-no-party` — test S; design :461; OpenAPI :5725-5735. **Passed.**
- `Q131q-13.2.3c-revert-both-blockers` — not-run (no date-aligned QR mint).
- `Q131q-13.2.4-C2W-STALE-PARTY` — mirrors Security `tests/security/p2-131bc/p2-131bc-c2-writers.test.mts:250-267` (read-only). **Failed** (real NF-33).
- `Q131q-13.2.5-matrix-notes` — awaiting P2-131s notes flip.

Not-run (product-route fixture limits, not oracle weakening): all six delegation cells (seed `delegationJordanActive` is seed-date-bound); `commitReservation-cancelled` and `confirmPhysicalHandoff-cancelled` (a live reservation/commit blocks cancel). Existing cases were not weakened. Prior `awaiting P2-131b/c merge` rows were left for Phase 2 execution (those routes are now on main via `03b6c904`).

## NF-33 run results on current main (honest; pre-Backend-fix)

Implemented and run via product routes on throwaway TCP pg. Failures are **real NF-33 findings** unless noted. Visit-state guard is not implemented on the Enhanced authorization path (as Security reported).

**Passed (7):**
- `confirmGuardianArrival` × cancelled / exited / pickup_resolved — 409 `INVALID_TRANSITION`, zero writes (already contracted).
- `guardianTakeover` × all three states — same.
- `Q131q-13.2.3b-revert-no-party` — revert 200, `visit_id` cleared.

**Failed (19) — NF-33 / check-order:**
- `reserveVisitRelease-cancelled`, `recordDriverVerification-cancelled`, `authorizeHandoff-cancelled`: 409 `STUDENT_UNAVAILABLE` (student-level before visit-state). Zero writes on these three.
- `reserveVisitRelease` and `commitReservation` on exited and pickup_resolved: 409 `ALREADY_CONSUMED` (not `INVALID_TRANSITION`).
- `recordDriverVerification` on exited and pickup_resolved: **201** — a verification row was written on a terminal visit.
- `validateQrPresentation` × all three: **200** `QR_UNKNOWN` (not 409; also not 200 `WRONG_SCOPE`) and an idempotency record was written on cancelled.
- `authorizeHandoff` on exited / pickup_resolved: 403 `NOT_READY`.
- `confirmPhysicalHandoff` on exited / pickup_resolved: 403 `NOT_AUTHORIZED`.
- `Q131q-13.2.2-stale-link` and `Q131q-13.2.4-C2W-STALE-PARTY`: after arrival → mark-absent → cancel → revert 200, **reserve on the cancelled visit returned 200 and wrote** `release_reservation` + audit + idempotency. This is the original NF-33 finding.
- `Q131q-13.2.3a-revert-party-cancelled`: revert with a `checkpoint_confirm` party returned **200** (no `visit_party_on_cancelled_visit` blocker) and wrote dismissal/audit/outbox.

## Catalog and scaffold totals

Catalog **115** = **33** runnable-marked / **68** awaiting / **14** BLOCKED-ON-CONTRACT.
Scaffold (TCP pg 18.4 `:55491`, 21:44:05–21:44:06 CST, ceiling **0020**): **10/19/14/72**, exit **1**. Passed 10 = 3 Phase-1 runnable (H-01, H-02, REG-01) + 7 NF-33. Failed 19 = NF-33 findings above. 72 not-run = prior awaiting + external suites + NF-33 fixture limits.

## Other suites

| suite | SHA | window (CST) | counts | exit |
|---|---|---|---|---|
| contracts | b759c2ba | 21:38:20–21:38:22 | **307/0** (verified) | **0** |
| tsc p2-131q/* | worktree | — | 0 errors in p2-131q/* (pre-existing helpers.ts / sql.js typings remain) | — |
| official3 (rerun; runtime changed) | b759c2ba | 21:38:20–21:39:04 wrapper; journeys 21:38:39–21:39:02 | **133/1/5/4** (143) headless | **1** |
| canonical 121 (rerun) | b759c2ba | 21:44:21–21:44:32 `:55980` | **109/12/0/0** (tests 121) | **1** |

official3 J4.11 expected 409 `ACKNOWLEDGEMENT_INCOMPLETE` on close without ack, got 409 `DISPOSITION_INCOMPLETE` (Alice/Bob/… still `expected` after start-time roster provisioning). J4.12–J4.15 not-run as dependents. Canonical failures are the same class (close blocked by undisposed expected rows) plus T01 `VERSION_CONFLICT` (expectedVersion 2, aggregate 3) and p2048b "additional properties". **Oracles were not weakened.** Ceiling is **0020**.

## Runtime-diff verdict

`git diff --stat 09e297d4..b759c2ba -- apps packages services infra database` **changed** (cloud-api, domain, 0020, contracts, parent-web already in range). official3 and canonical were rerun; both failed relative to the prior baselines (see above).

## Backend QA-owned test review (`3f1c8781` is on main)

Read-only review of the one-time exception (edits landed in `1c4cf3c2`, included by `3f1c8781`):

- `tests/state-machine/batch.test.ts`: adds discard from `forming|locked|staging|loading|release_ready` → `closed` with `allMemberVisitsCancelled`, and `INVALID_TRANSITION` from `held|exit_authorized|clearing|closed` even with the guard. Matches P2-131a5. No existing cases weakened.
- `tests/state-machine/studentDismissal.test.ts`: adds `revert_disposition` from `absent` and `dismissed_other_method` (bus/walker) → `expected`, and `INVALID_TRANSITION` from non-revertible states / missing `otherMethod`. Domain-only; does not (and should not) encode `visit_party_on_cancelled_visit` (API blocker).

No edit made. No blocking concern. Phase 2 can add HTTP-level coverage separately.

## Hygiene

Demo PIDs unchanged 21:37:10 and 21:45:02 CST: 5432/58104, 4000/59218, 3002/59271, 3003/59270, 5173/59170, 4100/59217, 3004/59272. Throwaway PGs stopped. Secret scan with canary; evidence parity documented below.

## Secret scan

Canary (live-password URL planted under `secret-scan/_canary_scratch`, then deleted): **HITS=1** (`conn-with-password`). Evidence scan after deletion is recorded in `secret-scan/evidence-scan.txt`.
