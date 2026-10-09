# Handoff — TASK-P2-045 QA closure verification

## FINAL — 4606f78fd2e166751f892e1154ba7a4ab8731056 (final product commit, named by Coordinator)
- Detached worktree `/workspace/rideguard-wt-qa-p2045-final`; 14 rev-parse proofs, all 4606f78 (`rev-parse-final-4606f78.txt`).
- All passed, 0 failed, 0 skipped. sql.js / pglite: cloud-api 294/294 / 294/294; closure-matrix 31/31 / 31/31;
  bypass 7/7 / 7/7; new pg-path-cases 3/3 / 3/3; RCC realapi 12/12 / 12/12; cancel 8/8 / 8/8; classroom 5/5 / 5/5;
  p2-031b 8/8 / 8/8; p2-036 3/3 / 3/3. sql.js only: RCC vitest 145/145, RCC UI Playwright 4/4 (stack default sql.js),
  P2-035 journey 3/3 (run 1, no flake), parent-enhanced 24/24 (harness hard-wires sql.js), teacher filter 16/16.
- Security bypass (P2-042f) closed on the final tip on both drivers.
- New QA test `tests/acceptance/p2-045/pg-path-cases.test.ts` (hold with named staff persists; close with named held staff
  200 with held count in report; unnamed control 409 HELD_STAFF_REQUIRED). The closure report is counts-only by contract,
  so the named staff is asserted on the dismissal row, not in the report.
- Harness: test-only `CLOUD_DB_DRIVER` switch (sqljs default / pglite in-memory / others refused); no assertion changed.
- Table 2 items re-checked on 4606f78: all still unfinished, same owners. Details: `evidence/test-runs/2026-10-09-p2-045/final-4606f78.md`.

## Earlier runs (not final)

- Branch `task/P2-045-qa-closure-verify`, worktree `/workspace/rideguard-wt-qa-p2045`, local only (no push/merge).
- Ran on `f3b249e02e98180fd23f3e99a9920dfc3bfe7168`. **Not the final product commit** (P2-042e `e6a53ec` and Security fix P2-042f follow). Re-run set in `evidence/test-runs/2026-10-09-p2-045/COMMANDS.md`.
- Items 1–7 passed on f3b249e (QA API 31/31, RCC UI 4/4, cloud-api 248/248, RCC 145 + realapi 12). Item 8 regression passed (P2-035 3/3 on attempt 2; attempt-1 parent sign-in flake recorded).
- Bypass test: **passed 7/7 on 6b4716f** (P2-042f; not final, see bypass-6b4716f.md). On f3b249e it **failed** 2/7 — a 409-rejected visit resolve re-links a disassociated visit; batch create 201, stage 200, authorize-exit 200, 1 signal_command. Security bypass, owner RG Backend, fix P2-042f. Expected to pass after the fix; do not weaken.
- Not-run (not a pass): owner assignment, staff picker, SECONDARY_APPROVAL_STALE, RESOLVER_IS_APPROVER, NO_ELIGIBLE_REVIEWER, resolve-gate codes, API path to exited/closed rows, VISIT_DISASSOCIATED on handoff (uncontracted).
- G1 not expanded. RG-016 and SEC-004 open. userOakRcc not elevated. Demo untouched. Product code untouched.
- New QA files: `tests/acceptance/p2-045/{harness.ts,closure-matrix.test.ts,disassociation-bypass.test.ts,pg-path-cases.test.ts}`, `tests/e2e/helpers/p2045-stack.mts`, `tests/e2e/specs/p2-045-rcc-closure.spec.ts`; `tests/e2e/playwright.config.ts` output retargeted.
