# TASK-P2-108 handoff — QA final integrated regression on main 1db6e61

- **Branch:** `task/P2-108q-rerun`, starting from 1db6e61. All commits are local; nothing was pushed or merged and no history was rewritten.
- **Evidence:** `evidence/test-runs/2026-10-30-p2-108/`. Full detail is in its `SUMMARY.md`.
- **Run window:** 2026-10-30 13:51–14:05 CDT.
- **No product code was changed.** Writes went only to `tests/acceptance/p2-108/`, `evidence/test-runs/2026-10-30-p2-108/` and this file.

## Verdict
**All items passed, with no failures.** Every count equals its baseline except the explained deltas below.

| item | result |
|---|---|
| 1 | P2-014 15/15 on sqljs, pglite and pg. P2-107 X1–X4, L1, C1–C4: 33/33 (3 drivers). p2-088q 11 and handoff-r1-r2 7 on each driver. |
| 2 | P2-105 9, P2-105b 9 and cleanup 3+3, all on 3 drivers. The new QA black box `tests/acceptance/p2-108/invitation-delegation-blackbox.test.ts` passed 17/17 in each of 4 runs on TCP pg. It covers the full invitation lifecycle, the NF-16 HTTP races, replay omission of acceptToken/claimToken, the first-201 claimToken still working after replay, 409 IDEMPOTENCY_KEY_REUSE, and no token at rest. |
| 3 | Acceptance: sqljs 128, pg 121 (baselines 128/121). |
| 4 | Journeys 138/0/5/0 (baseline; the 5 expected skips kept). p2-035 3/3 on each of the 3 drivers. The six steering flows are mapped to step IDs in SUMMARY.md; none is not-run. |
| 5 | parent-web 73, parent-mobile 20, delegate-web 53. parent-web is +5 from P2-095c `multiDayWindow`, and the dateDisplay copies are in sync. |
| 6 | RCC smoke on TCP pg: rcc and cloud-api built; `smoke-live.mjs` 30 PASS; RCC UI 8/8 checks with 18 RCC→API calls, all 200 and none to demo ports. |

## Open items / owners
1. **Architect (doc-only):**
   - OpenAPI `Delegation.claimToken` and `createDelegation` should state that a same-key replay omits `claimToken`. P2-105b has the proposed wording.
   - The P2-107 proposal 2 wording also needs applying.
2. **QA:**
   - `tests/e2e-journeys/p2-091/lib/http.ts` logs `/v1/claims/<token>` paths unredacted, and `evidence-check.sh` does not catch it.
   - In this run's evidence the paths were redacted in later commits. 96d1052 still contains the synthetic values (from dropped throwaway DBs).
   - Follow-up: redact path tokens in the harness.
3. **Chandra (still open, unchanged):** Q-C (J1.15, J5.10), OPEN-RETAIN-HELD (J4.19), OPEN-A (J5.11), Q3 (J8.09).

## Environment notes
- **Demo untouched.** PIDs before = after: 5432=38233, 4000=40516, 5173=40465, 3002=40548, 3003=40558. These differ from the brief's expected values because of today's box restart.
- **TCP pg.** Ports 55480 (journeys) and alt 55580 (everything else) were both torn down. Closed port 55499 fails loudly with ECONNREFUSED and exit 1, with no fallback.
