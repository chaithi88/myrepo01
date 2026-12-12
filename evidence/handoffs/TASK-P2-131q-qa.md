# TASK-P2-131q — QA Phase 1 + P2-131a5 + P2-131a6 NF-33

**Opened:** 2026-12-03 20:04 America/Chicago (CST, UTC-6). **Phase 1 only** — wave execution waits for the Coordinator's merged Backend SHA (`211b90bc` is held).

**Worktree:** `/workspace/rideguard-wt-qa-p2131q`. **Branch:** `task/P2-131q-qa`. **Base / product SHA:** `d3c97391c4d7667830ad3955c95dbc757e0d46b0`.

## Deliverables

1. Plan: `docs/acceptance/P2-131q-PLAN.md` (71 cases; matrix from §10.5 / §11.2 / t529u; BLOCKED-ON-CONTRACT questions verbatim).
2. Scaffolds: `tests/acceptance/p2-131q/*` (pg-only harness, seed-relative fixtures, no-write helpers, runner with count-derived exit). Awaiting routes are not-run (`awaiting P2-131b/c merge` or similar), never silent passes. Scaffold run **3/0/14/54** exit 0 on TCP pg `:55480`.
3. Baseline on `d3c97391`, driver pg, ceiling **0019**: closed-port 55981 exit 1 ECONNREFUSED no fallback; official3 **138/0/5/0** exit 0 headless (20:12:06–20:12:48 CST); canonical **121/0/0/0** exit 0 (20:13:47–20:13:58 CST, `:55980`). No 0020. No runtime diff vs `12fe2808` / `a826b8c1` in database or cloud-api. No 12fe2808 isolation rerun needed.

## Constraints

QA paths only (`tests/acceptance/p2-131q/`, `docs/acceptance/P2-131q-PLAN.md`, `evidence/test-runs/2026-12-03-P2-131q-baseline/`, `evidence/handoffs/TASK-P2-131q-qa.md`). Local commits, no push, no remotes, no product/oracle weakening. Demo PIDs unchanged (5432/58104, 4000/59218, 3002/59271, 3003/59270, 5173/59170, 4100/59217, 3004/59272). Secret scan with live-password positive control. Disk vs `git ls-files` MATCH. `--no-ff` merge into main only if the tree is clean and the three-dot diff vs merge-base is QA paths only.

## P2-131a5 follow-up (Coordinator, 2026-12-03 8:24 PM CT)

**Opened:** 2026-12-03 20:24 America/Chicago (CST, UTC-6). Folded `09e297d4` (Merge P2-131a5 contracts) into the plan and scaffolds. Wave execution still waits on Backend's merge. Q-A1 / Q-VC2 stay OPEN.

**Worktree:** `/workspace/rideguard-wt-qa-p2131q`. **Branch:** `task/P2-131q-qa-a5` from `09e297d40eec9b9140b3e53d14c89e98e6d4e639` (ancestor check: at 09e297d4; contains `52874dce`).

**§12 (8:19 PM CST):** discard of a `held` batch is 409 `INVALID_TRANSITION` (no writes; hold unchanged; `held` is not a source). Cancel of a visit in a `held` batch is 409 `INVALID_STATE` / `batch_held` (whole cancel refused; no partial unbind). Combined with a held student lists `student_held` then `batch_held`. Session-close details use `hold_resolution_required` (not `discard_or_complete_required`). RCC `NOT_OFFERED` is correct. S1 grants unchanged; Security S4-BATCH-HOLD "discard from held is allowed" is stale.

**Cases:** added `Q131q-12.2.1a`/`1b`, `12.2.2a`/`2b`/`2c`, `12.2.3`, `12.2.4`, `12.2.5` (oracles: OpenAPI discardBatch :5949-5964, cancelVisit :5808 / :5835-5859, VisitCancelBlockerCode :7844-7856, Reconciliation*BlockerCode :7887-7904; design §14 :415-423; gaps §8 :72-78; ADR-014 :298; handoff §12). Updated, never weakened: `Q131q-10.5.12a`, `Q131q-C-HOLD-01`, `Q131q-C-SESS-01`, `Q131q-10.5.7`, `Q131q-BLK-QA1` (still BLOCKED-ON-CONTRACT; verbatim question refreshed to the a5-tightened default). Catalog **79** = **7** runnable / **58** awaiting / **14** blocked.

**Counts:** contracts **303/0** exit 0 (20:27:28–20:27:29 CST, verified). Scaffold **3/0/14/62** exit 0 on TCP pg `:55490` (20:28:01 CST). tsc clean for `p2-131q/*`. Runtime diff `d3c97391..09e297d4` over `apps packages services infra database` **changed** (`apps/parent-web` + `packages/contracts`); official3 and canonical were rerun: official3 **138/0/5/0** exit 0 headless 20:28:34–20:29:20 CST (`:55480`); canonical **121/0/0/0** exit 0 20:29:49–20:30:02 CST (`:55980`). Ceiling still 0019. Evidence: `evidence/test-runs/2026-12-03-P2-131q-a5/`.

**Constraints (unchanged):** QA paths only. Local `--no-ff` merge; never push. Demo PIDs unchanged (5432/58104 and the usual app PIDs, 20:25:01 and 20:30:16 CST). Secret scan with live-password canary. Disk vs `git ls-files` MATCH.

## P2-131a6 / NF-33 follow-up (Coordinator, 2026-12-03 9:35 PM CT)

**Opened:** 2026-12-03 21:35 America/Chicago (CST, UTC-6). Folded `b759c2ba` (P2-131a6 contracts; Architect tip `fef6992d`) into the plan and cases. Branch `task/P2-131q-qa-a6` from `b759c2ba` (contains `19f80dd8` and `3f1c8781`).

**§13.2 / §15:** INV-TERMINAL-VISIT-NO-AUTH — cancelled/exited/pickup_resolved refuse Enhanced auth writes with 409 `INVALID_TRANSITION` and zero writes; check order after not-found/scope, before student-level; QR validate is 409 not 200 `WRONG_SCOPE`; revert with any `visit_party` on a cancelled visit is 409 `INVALID_STATE` / `visit_party_on_cancelled_visit`; revert with no party still 200; C2W-STALE-PARTY must PASS. **Discrepancy:** the Architect's QA message omitted `confirmGuardianArrival`, which is in design §15; QA followed the contract (those three cells passed).

**Cases:** 36 added (`Q131q-13.2.1-*` matrix, stale-link, 3a/3b/3c, C2W-STALE-PARTY mirroring `tests/security/p2-131bc/p2-131bc-c2-writers.test.mts:250-267`, matrix notes). C-VC1 Security checks were not edited. Catalog **115** = 33 run-marked / 68 awaiting / 14 blocked.

**Runnable NF-33 on main (honest):** passed 7 (guardian-arrival and guardian-takeover × 3 states; revert-no-party). Failed 19, including C2W-STALE-PARTY and stale-link (reserve 200 on a cancelled visit after revert, writes a reservation), revert-with-party 200 (blocker not implemented), driver-verifications **201** on exited/pickup_resolved, QR validate 200 `QR_UNKNOWN`, and other routes returning student-level codes (`STUDENT_UNAVAILABLE`, `ALREADY_CONSUMED`, `NOT_READY`, `NOT_AUTHORIZED`) instead of `INVALID_TRANSITION`. These are real NF-33 findings pre-Backend-fix. Delegation and some cancelled+commit/physical cells were not-run (product-route fixture limits).

**Counts:** contracts **307/0** exit 0. Scaffold **10/19/14/72** exit 1 on `:55491`, ceiling **0020**. tsc clean for p2-131q/*. Runtime diff `09e297d4..b759c2ba` changed; official3 **133/1/5/4** exit 1 headless (J4.11 `DISPOSITION_INCOMPLETE` vs `ACKNOWLEDGEMENT_INCOMPLETE`); canonical **109/12/0/0** exit 1 (same close-oracle class + T01 `VERSION_CONFLICT` + p2048b additional properties). Oracles not weakened.

**Phase 2 note:** Coordinator granted Backend a one-time exception to edit QA-owned `tests/state-machine/batch.test.ts` and `tests/state-machine/studentDismissal.test.ts` in the `3f1c8781` merge (edits actually in `1c4cf3c2`). `3f1c8781` is on main; reviewed read-only. Additions match P2-131a5 discard sources / held `INVALID_TRANSITION` and Q2 revert_disposition. No existing cases weakened. No edit made. Prior 10.5/11.2/a5 cases still marked awaiting merge were not executed here; Phase 2 should flip them now that `03b6c904` is on main.

**Evidence:** `evidence/test-runs/2026-12-03-P2-131q-a6/`. Demo PIDs unchanged (5432/58104 and the usual app PIDs). Local `--no-ff` merge; never pushed.

## Phase 2 sweep — 2026-12-12 (CST), target main `5a892535`

Branch `task/P2-131q-qa-p2-1212`, test commit `7af092b3`. Evidence: `evidence/test-runs/2026-12-12-P2-131q-p2/SUMMARY.md`.
Scaffold **63/19/14/19** exit 1 (all 19 failures = expected-fail: NF-33 awaiting Backend c3). Closed-port control failed loud (exit 1). official3 **138/0/5/0** exit 0. canonical **123/0/0/0** exit 0. contracts **313/0** exit 0.
Architect a7 §14.6: items 1, 2, 3, 5 applied; item 4 differs from the Coordinator summary — handoff :447 says p2048b e1 no change, and e1 passed unchanged.

## Backend c3 verification — 2026-12-12 (CST), target `d07af09b`

Branch `task/P2-131q-qa-c3`, QA test commit `f2cd85a3`. Evidence: `evidence/test-runs/2026-12-12-P2-131q-c3/SUMMARY.md`.
`d07af09b` contains `b1c87b50`; non-evidence diff vs `b1c87b50` is services/cloud-api only (plus Backend evidence).
Baseline on unmodified `d07af09b`: **82/0/14/19** exit 0 — Backend figure confirmed. With QA gap additions: **88/0/14/13** exit 0. Closed-port control failed loud (exit 1). official3 **138/0/5/0** exit 0. canonical **123/0/0/0** exit 0. contracts **313/0** exit 0.
All 19 previously failing NF-33 cells pass with zero writes. 10.5.8b now covers QR validate/mint/renew; 10.5.2b now covers confirm-physical (commit not coverable via product routes). Delegation NF-33 cells run except commitDelegationConsumption-cancelled (not-run, reservationId addressing + live reservation blocks cancel). 13.2.3c passes.

## Architect a8 §15.5 QA delta — 2026-12-12 (CST)

Branch `task/P2-131q-qa-a8` from `c8c45b92`, QA test commit `c5d6d576`. Evidence: `evidence/test-runs/2026-12-12-P2-131q-a8/SUMMARY.md`.
P2-131q **89/12/14/22** exit 1 (12 failures = expected-fail: awaiting Backend c4; none outside that class). Closed-port failed loud. contracts **317/0**. canonical **123/0/0/0**. official3 **138/0/5/0**. PGlite NF-30 cells not-run (harness pg-only).

## Backend c4 verification — 2026-12-12 (CST), target `7908990b`

Branch `task/P2-131q-qa-c4`, QA test commit `ab4134f7`. Evidence: `evidence/test-runs/2026-12-12-P2-131q-c4/SUMMARY.md`.
`7908990b` contains `0eadea62`; non-evidence diff is services/cloud-api only.
Before fix: **99/2/14/22** exit 1 — Backend figure confirmed. The 2 failures (NF-30 revert upper/mixed, pg) are a QA fixture defect: stale expectedVersion after setup mark-absent. Confirmed independently; fixture fixed, assertions unchanged.
After fix: **101/0/14/25** exit 0 (3 sql.js NF-30 rows added not-run, ruling-pending: Architect §15.5.4 vs §15.4.2). Closed-port failed loud. canonical **123/0/0/0**. contracts **317/0**. official3 **138/0/5/0**.

## Architect a9 follow-up — 2026-12-12 (CST), target `1a69e114`

Branch `task/P2-131q-qa-a9`, QA commit `88709778`. Evidence: `evidence/test-runs/2026-12-12-P2-131q-a9/SUMMARY.md`.
`1a69e114` contains `d9ec4c6e`. contracts **320/0** confirmed.
sql.js NF-30 cells encoded with a9 parity oracle; run in a separate explicit sql.js pass (`CLOUD_DB_DRIVER=sqljs`, refuses unset/pg): **3/0/0/0**. pg pass **101/0/14/25** exit 0. Closed-port failed loud. canonical **123/0/0/0**. official3 **138/0/5/0**. No failures.
Q1 labels relabelled (labels only) in docs/acceptance/P2-131q-PLAN.md and cases.ts.

## a10 fold-in — 2026-12-12 (CST), target main `8aecbb9c` (contains `1a69e114` and `72a78f52`)

Branch `task/P2-131q-qa-a9`, QA tip `e206d661`. Evidence: `evidence/test-runs/2026-12-12-P2-131q-a9/a10/SUMMARY-a10.md`.
Standard and Enhanced confirmPhysicalHandoff-cancelled made runnable per §17.5 (:617-619); old not-run reasons kept as history, marked superseded by a10 §17. Window confirm-physical stays not-run (:621). Delegation cancelled cell not added (no reservation exists on a cancelled visit).
pg pass **101/2/14/23** exit 1: both failures are the a10 cells, 409 STUDENT_UNAVAILABLE with zero writes — expected-fail: awaiting Backend c5. Closed-port failed loud. sql.js pass **3/0/0/0**. contracts **321/0**. canonical **123/0/0/0**. official3 **138/0/5/0**.
RCC c4 review (read-only): `a10/rcc-review/RCC-C4-REVIEW.md`.

## Backend c5 final verification — 2026-12-12 (CST), target `95074a29`

Branch `task/P2-131q-qa-c5` (evidence-only). Evidence: `evidence/test-runs/2026-12-12-P2-131q-c5/SUMMARY.md`.
`95074a29` parents `47d4f4e0`, `c046bee9`; only services/cloud-api and evidence changed.
pg pass **103/0/14/23** exit 0; closed-port failed loud; sql.js pass **3/0/0/0**; contracts **321/0**; canonical **123/0/0/0**; official3 **138/0/5/0**.
c5 cells Q131q-15.5.1-std-confirmPhysicalHandoff-cancelled and Q131q-13.2.1-confirmPhysicalHandoff-cancelled: passed — 409 INVALID_TRANSITION, message "Visit is cancelled", zero writes (each assertion checked independently). No failures.

### Final P2-131q status
- Catalog: 140 = 103 passed / 0 failed / 14 skipped (BLOCKED-ON-CONTRACT) / 23 not-run; separate sql.js pass 3/0.
- Not-run: 4 separate baseline suites (H-03, C-REG-OFFICIAL3, C-REG-CANON121, C-REG-RF5O2); C-TV-01 browser pass; 8 not reachable via product routes (10.5.3d, 10.5.7, 10.5.12b, 11.2.5, 13.2.1-commitReservation-cancelled, 13.2.1-commitDelegationConsumption-cancelled, 15.5.1-std-window-confirmPhysicalHandoff, 15.5.1-std-window-exit); 13.2.5-matrix-notes awaiting P2-131s; 6 PGlite NF-30 cells (harness pg-only); 3 sql.js NF-30 cells (run in separate pass, 3/0).
- BLOCKED-ON-CONTRACT (14): Q4/PRD-009.1, Q-VC1, Q-A1/Q-VC2, Q-LBL1, Q-A2/Q-C4, Q-A3, Q-A15, Q-C10, audit retention, custody, offline policy, old P2-076-Q1/Q2/Q4, QR bypass, delegate-without-QR.
- Open: (1) Architect confirmation of RCC UI classification of 409 INVALID_TRANSITION as a non-conflict refusal; (2) no screen-level test for VERSION_CONFLICT → stale banner.
