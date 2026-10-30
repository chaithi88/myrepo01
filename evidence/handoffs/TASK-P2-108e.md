# TASK-P2-108e handoff — RG QA

## Run details

- **Scope:** targeted delta on main `efce4fd` (66775d3 + Backend P2-111 / NF-17).
- **Branch:** `task/P2-108e-delta`, created from efce4fd. Local commits only; no push, no merge.
- **Evidence:** `evidence/test-runs/2026-10-30-p2-108e/` (see SUMMARY.md).
- **New QA test:** `tests/acceptance/p2-108e/qr-validate-wrong-visit.test.ts` (plus `run-inproc.sh`).

## Results on efce4fd

All passing. Statuses are passed / failed / skipped / not-run.

- **Item 1:** delegate journey 10/0/0/0 (pg).
- **Item 2:** NF-17 black box 6/0/0/0 (pg).
  - Wrong visit gives 200 `valid:false WRONG_SCOPE`, with no visit_party / audit / reservation / outbox write and the visit unchanged.
  - The pass is not burned: it is `valid:true` on the correct visit afterwards.
  - The negative control against the 66775d3 API fails 4/6, as expected.
- **Item 3:** J2, J2S, J3, J4 58/0/1/0. J4.19 skip is unchanged.
- **Item 4:** acceptance pg 121/121 and sqljs 128/128, after a QA fixture fix. Attempt 1 was 120/1 and 127/1.
- **Item 5:** P2-014 15, p2-088q 11, handoff-r1-r2 7 on each of sqljs, PGlite and pg.
- **Item 6:** p2-035 browser 3/3 on each of the three drivers.
- **Item 7:** parent-replay-browser 14/0, with F1-ruling assertions.

## Findings and changes

- **QA-1 (owner RG QA, fixed in tests/):** acceptance AB-PD-10 (`parent-enhanced/priority-negatives.test.ts`) validated a Riley pass on the Jordan-only seeded visit. That is now correctly WRONG_SCOPE.
  - The fixture now uses a Riley visit; assertions are unchanged.
  - It is the same class of change Backend made to P2-004.
- **F1 (closed per the Coordinator's ruling):** browser assertions now match the actual copy.
- **F3:** in the backlog. **F4:** with Security. The old handoffs were not touched.

## Info for the Coordinator

- **Demo restart:** demo processes 4000, 5173, 3002 and 3003 were restarted at 14:48:02–03 CT by DevOps P2-109 cutover (`rideguard-wt-devops-p2109`), not by QA. 5432 is unchanged.
- **Main has moved:** main has advanced to b1dd2a6 (Architect P2-097p and Teacher P2-112t). Neither was in scope for this run.
- **Harness note:** `run-p2091.sh` honours an inherited `RG_QA_PG_ROOT`. Run it with `RG_QA_PG_*` unset; see `item3-journeys/NOTE-pg-root-collision.txt`.
