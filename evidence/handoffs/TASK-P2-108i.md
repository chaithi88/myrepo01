# TASK-P2-108i handoff (QA): independent recheck of RCC P2-118r2 (7ba4bf7d) on local main 25eea934

- Branch: task/P2-108i-rcc, created from 25eea934. Local commits only.
- Evidence: evidence/test-runs/2026-10-30-p2-108i/SUMMARY.md
- Verdict: **PASS.** F1 (ruled a DEFECT) is fixed, and F2, F3 and F4 are fixed. No failures. The negative control fails exactly on the new oracles.

## Git
- 48adb790 is an ancestor of 25eea934.
- The product delta 48adb790..25eea934 is apps/rcc only (6 files: BatchCard.tsx, useLiveWorkspace.ts, serverCodes.ts, oakridge.ts, p2118r2Followup.test.tsx, realapi/p2118r2.realapi.test.ts).

## Items
1. Browser recheck on 25eea934, pg: **43 passed / 0 failed / 0 skipped / 0 not-run.** This is the 36 original ids plus 7 added.
   - P4: Advance disabled after the confirm-physical 409. A forced click sent 0 POST. Hold is enabled and works (200 `held`).
2. F2: a network abort on handoff and on confirm-physical both leave Last action at `→ failed (Network error (Failed to fetch): …)`. **passed**
3. F3: the disabled Advance tooltip is the refusal reason. **passed** (fix claimed)
   F4: `Riley Synthetic · v4`. **passed** (fix claimed)
4. No collateral: the role/action dumps (4 roles × 3 workspaces) are identical to d30e6713. Other rows, other dates, reload and date switch are all unaffected. **passed**
5. RCC suites:
   - unit 305 (= 285 + 16 + 4), typecheck rc=0
   - realapi sql.js 67 and TCP pg 67 (= 63 + 4)
   - **passed**
6. Canonical acceptance pg: 121/0. NF-18 journey pg: 8/0. **passed**
7. Negative control, RCC 48adb790 against the same API: 36/7. The failures are exactly P4-adv-disabled, P4-no-further-post, I-P1-adv-tooltip, I-P4-adv-tooltip, I-P1-riley-label, I-F2-handoff-abort and I-F2-confirm-abort (the last two show `→ pending`). **As expected.**

## Test changes
- P4-retry-same-409 is replaced by P4-no-further-post: the old id accepted the enabled state, and the ruling makes disabled the oracle.
- Added I-* assertions and phase P6, which covers the confirm-physical abort.
- Copied the 108h scripts to tests/acceptance/p2-108i.

## Observations (non-blocking, owner RCC)
- The refusal copy repeats the server message.
- The Last action label for a confirm-physical abort reads "student handoff path".
- Offline after an abort disables all high-impact buttons until Refresh. This is pre-existing.

## Hygiene
- Demo PIDs are unchanged before and after: 5432=38233, 4000=376548, 5173=376690, 3002=376762, 3003=376774.
- Churn was reverted.
- The PG-password scan was CLEAN, and its positive control returned HITS=1.
- Throwaway PG and the temporary worktrees were removed, and the QA ports are free.
