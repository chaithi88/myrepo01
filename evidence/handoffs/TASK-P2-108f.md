# TASK-P2-108f — QA delta run on e87e7be9 (+ P2-097r contract on 44cab34b)

**Owner:** QA. **Branch:** `task/P2-108f-delta` (from e87e7be9), local commits only: no push, no merge to main.
**Evidence:** `evidence/test-runs/2026-10-30-p2-108f/SUMMARY.md` (per-item table with commands, DBs, CT times and paths).

## Result
| Item | Result |
|---|---|
| 1 Delegate journey on pg | 10/0/0/0 |
| 2 QR validate journey cases, HTTP 4185 on pg: (a) wrong day, (b) disassociated, (c) bound elsewhere, (d) upper/mixed → 422 | 10/0/0/0; with the e87e7be9 contract as oracle also 10/0. Negative control on a 424f39e API: 2 passed / 8 failed (discriminates) |
| 2 Backend P2-112b/c, P2-111 and P2-086 tests on 3 drivers | 219/0 |
| 2 Security NF-17 (P2-111s probe, post) | sqljs, PGlite and pg each 13/0; fails=[] |
| 3 J2/J2S/J3/J4 on pg (RG_QA_PG_* unset) | 58 passed / 0 failed / 1 skipped (J4.19) / 0 not-run |
| 4 Canonical acceptance | As-is: pg 118/3, sqljs 125/3 (stale QA fixtures). After QA fixture fix b78051c0: pg 121/0, sqljs 128/0 |
| 5 P2-014 / p2-088q / handoff-r1-r2 on sqljs, PGlite and pg | 15/0, 11/0 and 7/0 on each driver |
| 6 teacher-web unit | 285/0 (baseline 283 before P2-112t2, 285 after) |
| 7 Contracts at e87e7be9 | 225/0 |
| 8 parent-replay-browser on pg | 14/0, 0 findings |
| 9 Contracts at 44cab34b | 228/0; `diff --name-only` recorded (10 files, 0 product code) |
| 10 Upper/mixed/lower oracle vs 44cab34b | e87e7be9 API agrees on status, code, message, shape, no writes and no idempotency record; no finding |

## Failures / findings
- **Item 4 (owner QA):** AB-PD-07, AB-PD-06 and T19 validated a Riley pass on the Jordan-only seeded visit. Under the contract's P2-097q "binding before expiry and grant state" rule (P2-112b), that returns neutral WRONG_SCOPE, so the test fixtures were stale. The product behaves correctly.
  - Repro: the as-is commands at d67d273c.
  - Fixed in b78051c0 with assertions unchanged. The fixed files also pass on 424f39e (15/15).
- **Observation c3 (report-only; owner Architect/Security):** a pass reserved but not committed on visit VR, presented at Riley visit VS in a second same-date active session, gives 200 valid:true. 424f39e behaves the same, and the contract does not pin this case.
- **Stale contract sentence at e87e7be9:** "upper-case is not a 422". P2-097r (44cab34b) supersedes it. The oracle follows 44cab34b, and the API already matches.

## Hygiene
- Demo PIDs were unchanged before and after: 5432=38233, 4000=215599, 5173=215725, 3002=215799, 3003=215800.
  - This baseline comes from the DevOps P2-109b restart at 15:06 CT, before this task.
- No product code was changed. AGENTS.md and CLAUDE.md were left untouched, and churn was reverted.
- The PG-password scan was CLEAN under all 3 roots, and each positive control was HITS=1.
- Teardown is clean: PGs, scratch worktrees and QA ports are all gone. `git ls-files` matches disk, and the final secret scan is in the evidence directory.
