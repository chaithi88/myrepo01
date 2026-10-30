# P2-108h: independent QA of RCC P2-118r (ALREADY_CONSUMED refusal UI) on local main 10fd8210

- Branch `task/P2-108h-rcc` from **10fd8210** in `/workspace/rideguard-wt-qa-p2108q`. Local commits only: no push or merge.
- Window: 17:28–17:46 CT, 2026-10-30. Synthetic data only, AUTH_MODE=signed-synthetic, no product files changed.
- DB: throwaway TCP PostgreSQL 18.4 on 127.0.0.1:55591 (root /tmp/rg-qa-p2108h-pg-main, user rg_qa_p2108h), with fresh migrated DBs via infra/tcp-postgres/migrate.mjs. Each DB was dropped and PG was stopped and removed at teardown.
- QA ports: API 4185 and RCC (vite) 5185. Demo ports untouched.
- Git: d30e6713 and 51ceca76 are ancestors of 10fd8210. d30e6713..10fd8210 changes only apps/rcc in product code: serverCodes.ts, useLiveWorkspace.ts and 2 test files (`setup/git-verify.txt`).

## Oracles (spec / contract / handoff, not RCC code)
| # | Oracle | Source |
|---|---|---|
| O1 | 2nd same-date handoff gets 409 ALREADY_CONSUMED "This student already has a release on this school date". Nothing is written and a retry gets the same 409. Confirm-physical does the same when the student is handed_over in another same-date session. | contract 51ceca76 (P2-097s), spec 13 INV-01 (amended) |
| O2 | Copy `ALREADY_CONSUMED: Already released today. This student already has a release on this school date. (This student already has a release on this school date)` appears on the affected row and in the banner, and is identical for both actions. | TASK-P2-118r handoff |
| O3 | Refusal shows as the error banner plus "Last action … → failed". It is never stale/conflict ("Refresh before retrying") and never denied. | handoff P2-118r; spec 07 states |
| O4 | Affected row: Advance disabled and Hold enabled and working. Unaffected rows, other dates, and rows after a reload or date switch: nothing hidden or disabled. | brief; handoff (per-row, in-memory) |
| O5 | One POST, no auto-retry. Reload or refresh never repeats a mutation. | spec 07; handoff |
| O6 | Other codes (DRIVER_VERIFICATION_REQUIRED, VISIT_DISASSOCIATED, 5xx, network) keep their copy. | brief item 1 |
| O7 | No role, override or action change; Hold unchanged. | brief item 3 |

## Per-item results
Counts are passed / failed / skipped / not-run.

| Item | Status | Counts | Evidence |
|---|---|---|---|
| 0 inodes | done | before 1744146/2031616 used (86%); **removed nothing** (only p2108q, in use, had node_modules); after teardown 65% | step0-inodes/inodes.txt |
| 1 mapping + copy | **passed** | P1-row-copy, P1-banner-error, P1-last-action, P4-row-copy-consistent, P4-banner-error, P5 ×4 all passed | item4-browser/results-main-10fd8210.json, p5-copy-compare.txt |
| 2 button state | **passed with 1 failed assertion** | handoff case all passed; P4-adv-disabled **failed** (finding F1) | same |
| 3 role/action set | **passed** | code diff: rccRoles/components/App/api unchanged. Browser dumps for 4 roles × 3 workspaces are identical d30 vs 10fd. | item3-roles/ |
| 4 real-API browser | 10fd: **35 / 1 / 0 / 0**. NC d30e6713: 26 / 10 / 0 / 0 (expected) | Chrome 156 headed on DISPLAY=:12; 10 masked screenshots per build plus role screenshots | item4-browser/ |
| 5 RCC suites | **passed** | unit 32 files, 285/0/0/0; typecheck rc=0; realapi sql.js 8 files, 63/0/0/0; **realapi TCP pg 8 files, 63/0/0/0** (×2 runs) | item5-rcc-suites/ |
| 6 sanity | **passed** | canonical acceptance pg 121/0/0/0; NF-18 journey pg 8/0/0/0 | item6-sanity/ |

Baselines:
- RCC unit 219 at P2-085b, then 266 at P2-096v, then 285 now. The rise comes from tests added since; the P2-118r handoff states 285.
- realapi 63 matches the handoff, which was sql.js only. QA also ran all 63 on TCP pg.

## Exact copy observed (10fd8210, real API)
- Row (handoff **and** confirm-physical, identical): `ALREADY_CONSUMED: Already released today. This student already has a release on this school date. (This student already has a release on this school date)`
- Banner `data-screen-state=error`: "Error / A command failed. Retry uses a fresh idempotency key; last known committed data stays visible." plus the same line.
- Last action: `ALREADY_CONSUMED → failed (ALREADY_CONSUMED: Already released today. This student already has a release on this school date.)`
- NC d30e6713 (old behaviour):
  - Banner: `Conflict ALREADY_CONSUMED: This student already has a release on this school date. Refresh before retrying.`
  - Last action: `version conflict → failed (…)`
  - No row text, and Advance stays enabled.
- The other codes are identical in both builds (p5-copy-compare.txt): DVR (real 403), VISIT_DISASSOCIATED (**mocked** 409 via page.route), INTERNAL_ERROR 500 (**mocked**), network abort (**mocked**; offline banner).

## Negative control: assertions that fail on d30e6713 RCC (same API 10fd8210)
P1-row-copy, P1-banner-error, P1-last-action, P1-adv-disabled, P1-disabled-explains, P1-alice-refused, P2-retry-same-409, P4-row-copy-consistent, P4-banner-error, P4-adv-disabled. These are all the ALREADY_CONSUMED UI assertions, so the check does detect the change.

## Findings
- **F1 (medium; owner RCC, or Coordinator to settle the oracle).** Confirm-physical ALREADY_CONSUMED does not disable Advance on the affected row (row state release_authorized). The copy and banner are correct.
  - Each retry click sends one more POST confirm-physical, which gets the same 409 and writes nothing (P4-retry-same-409 passed).
  - The brief says "Advance disabled on an affected row". The P2-118r handoff scopes disabling to ready_for_pickup rows only.
  - Repro: `tests/acceptance/p2-108h/rcc-already-consumed.browser.ts` phase P4. Screenshot: `item4-browser/screenshots/main-10fd8210-P4-confirm-refused.png`.
- **F2 (low; RCC; pre-existing, same in d30e6713).** After a network abort, "Last action: student handoff path → pending" stays pending. It is not shown as failed (spec 07 pending/committed/failed).
- **F3 (low; RCC; pre-existing).** The title of the disabled Advance still reads "Ack → ready → handoff → physical …" rather than giving the reason. The adjacent role=status row text does explain it, so spec 07 is met via that text.
- **F4 (info; pre-existing).** STUDENT_LABELS has no Riley entry: the row shows "44444444 · v4".
- QA-script issues found and fixed during the run (not product):
  - DB name guard.
  - handoff body needs visitId.
  - tsx `__name` in page.evaluate.
  - The P4 HTTP proof first omitted the fixture releaseCommitId and got RELEASE_COMMIT_MISMATCH, which is correct per contract order.
  - The realapi drop step failed in run 1; those DBs were dropped manually and run 2 was clean.

## Fixture notes
- NF-18 state is real HTTP: S1 releases Riley and Alice, then S2's same-date handoff gets 409.
- P4 uses the documented P2-108g case-E fixture UPDATE, setting the S5 row to release_authorized before S4 confirms.
- "Date switch" means a new later-date session plus the RCC in-app Refresh. RCC shows the newest session and has no date picker.

## Rules
- Demo PIDs were identical before (17:29) and after (17:45): 5432=38233, 4000=376548, 5173=376690, 3002=376762, 3003=376774.
- Churn reverted (2026-10-09 p2-045/p2-054 jsonl). AGENTS.md and CLAUDE.md left untouched.
- PG-password scan: positive control HITS=1; evidence and tests CLEAN (teardown/pg-password-scan.txt).
- Teardown: PG stopped and removed, NC worktree removed, ports 55591/4185/5185 free (teardown/teardown.txt).
