# TASK-P2-057 — RG QA final verification of f19e4a7 (main)

- **Tested product commit:** `f19e4a7d3cb33b72720b0c6680a3ffd7e9bb7e51` (P2-050e merge on main at task start).
- **Worktree / branch:** `/workspace/rideguard-wt-qa-p2057`, `task/P2-057-qa-final` (created at f19e4a7). Local commit only; no push, no merge.
- **Rev-parse proof:** 118 timestamped proof lines in `logs/rev-parse.txt`, one before every suite and attempt. All 118 say `HEAD=f19e4a7d3cb33b72720b0c6680a3ffd7e9bb7e51`. 116 say `productDiffOutsideTestsEvidence=none`. The other 2 are the guard's own STOP lines, written when Next dev rewrote `apps/*/next-env.d.ts`. Those files are dev-generated, so the guard was changed to list them in a separate `devGenerated` column, the run was resumed, and the files were reverted to f19e4a7 at the end. Final check `git diff --name-only f19e4a7 -- . ':!tests' ':!evidence'` is empty.
- **Drivers:** `sqljs`; `pglite` (in-process); `pg` = guarded throwaway TCP PostgreSQL 18.4 at 127.0.0.1:55449 (`/tmp/p2057-pg`, user `rg_qa_p2057`), with a fresh DB per open/file. `pg-browser` = the real cloud-api (`tests/e2e/helpers/p2045-stack.mts`) on that pg with a fresh DB per spec, API 127.0.0.1:4290 and fixture 4294. The stack's console line says "sqljs …qa-rcc-ui.sqlite", but that text is hardcoded in the helper. The `GUARD OK` line in each `logs/browser-stack-*.txt` (`storeClass: PgStore`, port 55449) shows what actually ran.
- **Browser driver:** Playwright `@playwright/test`, `channel: 'chrome'` (Google Chrome), headed on `DISPLAY=:12`, workers 1, config `tests/e2e/playwright.p2057.config.ts`. Front-ends started from this worktree: RCC vite 5281–5285, teacher-web `http://localhost:3265`, parent 3266, delegate 3267.
- **Oracles:** RG016 (`docs/architecture/RG016_SESSION_CLOSE_AND_RESOLUTIONS.md` §P2-048a/e/g, P2-050c/d/e) and `packages/contracts/openapi/openapi.yaml`, not the implementation.

## Headline

**No product failures on f19e4a7.** Every counted suite passes on every driver it was run on. One browser test (T3) is **not-run** because the UI does not offer the action; owner RG Teacher. Five observations and doc-drift items are listed below; none is asserted as a failure. QA-side problems (a stale stack, spec navigation bugs) are documented as superseded attempts and are not counted.

| layer | counted suites | result |
|---|---|---|
| API sqljs | p2048b-api-ext 40, closure-matrix 31, disassociation-bypass 7, pg-path-cases 3, parent-enhanced 24, 11 cloud-api files, **full cloud-api 446/446** | all PASS |
| API pglite | same minus parent-enhanced, + **full cloud-api 446/446** | all PASS |
| API pg (TCP) | p2048b-api-ext 40, closure-matrix 31, bypass 7, pg-path 3, parent-enhanced 24, cancel-029a 8, classroom-030a 5, 031b 8, 036 3; per-file exploratory: 21/36 cloud-api files really on pg, 15 not countable as pg (they hardcode their drivers) | all PASS |
| browser (pg) | P2-035 journey 3/3, p2-045-rcc-closure 4/4, **p2-057 owner picker 3/3**, **p2-057 teacher hold reason 2 pass + 1 not-run** | PASS (1 not-run) |
| unit | RCC vitest 200/200 (21 files incl. realapi on sqljs); RCC realapi p2044 12, p2048c 9, p2048h 11 on pglite and pg; teacher-web 62, parent-web 23, delegate-web 25, contracts 102 | all PASS |
| guard | G1 harness guard self-test 11/11, G2 TCP-pg guard self-test 10/10 | PASS |

## Full matrix (generated from `logs/results.tsv` + `logs/rev-parse.txt`)

| # | suite | driver | layer | result | counts | rev-parse proof time (HEAD=f19e4a7d3cb3…, CT) | log |
|---|---|---|---|---|---|---|---|
| 1 | G1-harness-guard-selftest | pg | API | PASS | 11/11 PASS | 2026-10-09T15:22:43-0500 | logs/G1-harness-guard-selftest-pg.txt |
| 2 | G2-p2049-guard-selftest | pg | API | PASS | 10/10 PASS | 2026-10-09T15:22:48-0500 | logs/G2-p2049-guard-selftest-pg.txt |
| 3 | A-p2048b-api-ext | sqljs | API | PASS | tests=40 pass=40 fail=0 skipped=0 | 2026-10-09T15:22:49-0500 | logs/A-p2048b-api-ext-sqljs.txt |
| 4 | A-p2048b-api-ext | pglite | API | PASS | tests=40 pass=40 fail=0 skipped=0 | 2026-10-09T15:22:55-0500 | logs/A-p2048b-api-ext-pglite.txt |
| 5 | A-p2048b-api-ext | pg | API | PASS | tests=40 pass=40 fail=0 skipped=0 | 2026-10-09T15:23:04-0500 | logs/A-p2048b-api-ext-pg.txt |
| 6 | R-closure-matrix | sqljs | API | PASS | tests=31 pass=31 fail=0 skipped=0 | 2026-10-09T15:23:11-0500 | logs/R-closure-matrix-sqljs.txt |
| 7 | R-closure-matrix | pglite | API | PASS | tests=31 pass=31 fail=0 skipped=0 | 2026-10-09T15:23:13-0500 | logs/R-closure-matrix-pglite.txt |
| 8 | R-closure-matrix | pg | API | PASS | tests=31 pass=31 fail=0 skipped=0 | 2026-10-09T15:23:19-0500 | logs/R-closure-matrix-pg.txt |
| 9 | R-disassociation-bypass | sqljs | API | PASS | tests=7 pass=7 fail=0 skipped=0 | 2026-10-09T15:23:21-0500 | logs/R-disassociation-bypass-sqljs.txt |
| 10 | R-disassociation-bypass | pglite | API | PASS | tests=7 pass=7 fail=0 skipped=0 | 2026-10-09T15:23:22-0500 | logs/R-disassociation-bypass-pglite.txt |
| 11 | R-disassociation-bypass | pg | API | PASS | tests=7 pass=7 fail=0 skipped=0 | 2026-10-09T15:23:26-0500 | logs/R-disassociation-bypass-pg.txt |
| 12 | R-pg-path-cases | sqljs | API | PASS | tests=3 pass=3 fail=0 skipped=0 | 2026-10-09T15:23:28-0500 | logs/R-pg-path-cases-sqljs.txt |
| 13 | R-pg-path-cases | pglite | API | PASS | tests=3 pass=3 fail=0 skipped=0 | 2026-10-09T15:23:29-0500 | logs/R-pg-path-cases-pglite.txt |
| 14 | R-pg-path-cases | pg | API | PASS | tests=3 pass=3 fail=0 skipped=0 | 2026-10-09T15:23:33-0500 | logs/R-pg-path-cases-pg.txt |
| 15 | R-parent-enhanced | sqljs | API | PASS | tests=24 pass=24 fail=0 skipped=0 | 2026-10-09T15:23:34-0500 | logs/R-parent-enhanced-sqljs.txt |
| 16 | R-parent-enhanced | pg | API | PASS | tests=24 pass=24 fail=0 skipped=0 | 2026-10-09T15:23:36-0500 | logs/R-parent-enhanced-pg.txt |
| 17 | R-pickup-plan-cancel-p2-029a | sqljs | API | PASS | tests=8 pass=8 fail=0 skipped=0 | 2026-10-09T15:23:37-0500 | logs/R-pickup-plan-cancel-p2-029a-sqljs.txt |
| 18 | R-pickup-plan-cancel-p2-029a | pglite | API | PASS | tests=8 pass=8 fail=0 skipped=0 | 2026-10-09T15:23:39-0500 | logs/R-pickup-plan-cancel-p2-029a-pglite.txt |
| 19 | R-pickup-plan-cancel-p2-029a | pg | API | PASS | tests=8 pass=8 fail=0 skipped=0 | 2026-10-09T15:23:42-0500 | logs/R-pickup-plan-cancel-p2-029a-pg.txt |
| 20 | R-classroom-assignment-p2-030a | sqljs | API | PASS | tests=5 pass=5 fail=0 skipped=0 | 2026-10-09T15:23:48-0500 | logs/R-classroom-assignment-p2-030a-sqljs.txt |
| 21 | R-classroom-assignment-p2-030a | pglite | API | PASS | tests=5 pass=5 fail=0 skipped=0 | 2026-10-09T15:23:51-0500 | logs/R-classroom-assignment-p2-030a-pglite.txt |
| 22 | R-classroom-assignment-p2-030a | pg | API | PASS | tests=5 pass=5 fail=0 skipped=0 | 2026-10-09T15:24:01-0500 | logs/R-classroom-assignment-p2-030a-pg.txt |
| 23 | R-exceptions-api-p2-031b | sqljs | API | PASS | tests=8 pass=8 fail=0 skipped=0 | 2026-10-09T15:24:04-0500 | logs/R-exceptions-api-p2-031b-sqljs.txt |
| 24 | R-exceptions-api-p2-031b | pglite | API | PASS | tests=8 pass=8 fail=0 skipped=0 | 2026-10-09T15:24:05-0500 | logs/R-exceptions-api-p2-031b-pglite.txt |
| 25 | R-exceptions-api-p2-031b | pg | API | PASS | tests=8 pass=8 fail=0 skipped=0 | 2026-10-09T15:24:09-0500 | logs/R-exceptions-api-p2-031b-pg.txt |
| 26 | R-exceptions-api-p2-036 | sqljs | API | PASS | tests=3 pass=3 fail=0 skipped=0 | 2026-10-09T15:24:12-0500 | logs/R-exceptions-api-p2-036-sqljs.txt |
| 27 | R-exceptions-api-p2-036 | pglite | API | PASS | tests=3 pass=3 fail=0 skipped=0 | 2026-10-09T15:24:13-0500 | logs/R-exceptions-api-p2-036-pglite.txt |
| 28 | R-exceptions-api-p2-036 | pg | API | PASS | tests=3 pass=3 fail=0 skipped=0 | 2026-10-09T15:24:17-0500 | logs/R-exceptions-api-p2-036-pg.txt |
| 29 | R-disassoc-owner-p2-048b | sqljs | API | PASS | tests=40 pass=40 fail=0 skipped=0 | 2026-10-09T15:24:19-0500 | logs/R-disassoc-owner-p2-048b-sqljs.txt |
| 30 | R-disassoc-owner-p2-048b | pglite | API | PASS | tests=40 pass=40 fail=0 skipped=0 | 2026-10-09T15:24:25-0500 | logs/R-disassoc-owner-p2-048b-pglite.txt |
| 31 | R-disassoc-owner-p2-048b | pg | API | pass on own driver; NOT COUNTED as pg (file hardcodes drivers; verify exit 3) | tests=40 pass=40 fail=0 skipped=0 | 2026-10-09T15:24:32-0500 | logs/R-disassoc-owner-p2-048b-pg.txt |
| 32 | R-past-owner-approval-p2-048d | sqljs | API | PASS | tests=16 pass=16 fail=0 skipped=0 | 2026-10-09T15:24:38-0500 | logs/R-past-owner-approval-p2-048d-sqljs.txt |
| 33 | R-past-owner-approval-p2-048d | pglite | API | PASS | tests=16 pass=16 fail=0 skipped=0 | 2026-10-09T15:25:03-0500 | logs/R-past-owner-approval-p2-048d-pglite.txt |
| 34 | R-past-owner-approval-p2-048d | pg | API | pass on own driver; NOT COUNTED as pg (file hardcodes drivers; verify exit 3) | tests=16 pass=16 fail=0 skipped=0 | 2026-10-09T15:25:08-0500 | logs/R-past-owner-approval-p2-048d-pg.txt |
| 35 | R-eligible-owners-p2-048f | sqljs | API | PASS | tests=18 pass=18 fail=0 skipped=0 | 2026-10-09T15:25:24-0500 | logs/R-eligible-owners-p2-048f-sqljs.txt |
| 36 | R-eligible-owners-p2-048f | pglite | API | PASS | tests=18 pass=18 fail=0 skipped=0 | 2026-10-09T15:25:29-0500 | logs/R-eligible-owners-p2-048f-pglite.txt |
| 37 | R-eligible-owners-p2-048f | pg | API | pass on own driver; NOT COUNTED as pg (file hardcodes drivers; verify exit 3) | tests=18 pass=18 fail=0 skipped=0 | 2026-10-09T15:25:34-0500 | logs/R-eligible-owners-p2-048f-pg.txt |
| 38 | R-dismissal-hold-detail-p2-050b | sqljs | API | PASS | tests=23 pass=23 fail=0 skipped=0 | 2026-10-09T15:25:43-0500 | logs/R-dismissal-hold-detail-p2-050b-sqljs.txt |
| 39 | R-dismissal-hold-detail-p2-050b | pglite | API | PASS | tests=23 pass=23 fail=0 skipped=0 | 2026-10-09T15:25:52-0500 | logs/R-dismissal-hold-detail-p2-050b-pglite.txt |
| 40 | B-p2035-journey | pg-browser | browser | PASS | playwright pass=3 fail=0 skipped=0 | 2026-10-09T15:25:32-0500 | logs/B-p2035-journey-pg-browser.txt |
| 41 | R-dismissal-hold-detail-p2-050b | pg | API | pass on own driver; NOT COUNTED as pg (file hardcodes drivers; verify exit 3) | tests=23 pass=23 fail=0 skipped=0 | 2026-10-09T15:26:01-0500 | logs/R-dismissal-hold-detail-p2-050b-pg.txt |
| 42 | R-retain-staff-audit-txn-p2-050d | sqljs | API | PASS | tests=16 pass=16 fail=0 skipped=0 | 2026-10-09T15:26:11-0500 | logs/R-retain-staff-audit-txn-p2-050d-sqljs.txt |
| 43 | R-retain-staff-audit-txn-p2-050d | pglite | API | PASS | tests=16 pass=16 fail=0 skipped=0 | 2026-10-09T15:26:16-0500 | logs/R-retain-staff-audit-txn-p2-050d-pglite.txt |
| 44 | R-retain-staff-audit-txn-p2-050d | pg | API | pass on own driver; NOT COUNTED as pg (file hardcodes drivers; verify exit 3) | tests=16 pass=16 fail=0 skipped=0 | 2026-10-09T15:26:20-0500 | logs/R-retain-staff-audit-txn-p2-050d-pg.txt |
| 45 | R-deactivated-owner-reviewer-p2-050e | sqljs | API | PASS | tests=16 pass=16 fail=0 skipped=0 | 2026-10-09T15:26:26-0500 | logs/R-deactivated-owner-reviewer-p2-050e-sqljs.txt |
| 46 | R-deactivated-owner-reviewer-p2-050e | pglite | API | PASS | tests=16 pass=16 fail=0 skipped=0 | 2026-10-09T15:26:30-0500 | logs/R-deactivated-owner-reviewer-p2-050e-pglite.txt |
| 47 | R-deactivated-owner-reviewer-p2-050e | pg | API | pass on own driver; NOT COUNTED as pg (file hardcodes drivers; verify exit 3) | tests=16 pass=16 fail=0 skipped=0 | 2026-10-09T15:26:34-0500 | logs/R-deactivated-owner-reviewer-p2-050e-pg.txt |
| 48 | R-security-fixes-p2-056 | sqljs | API | PASS | tests=23 pass=23 fail=0 skipped=0 | 2026-10-09T15:26:40-0500 | logs/R-security-fixes-p2-056-sqljs.txt |
| 49 | R-security-fixes-p2-056 | pglite | API | PASS | tests=23 pass=23 fail=0 skipped=0 | 2026-10-09T15:26:46-0500 | logs/R-security-fixes-p2-056-pglite.txt |
| 50 | R-security-fixes-p2-056 | pg | API | pass on own driver; NOT COUNTED as pg (file hardcodes drivers; verify exit 3) | tests=23 pass=23 fail=0 skipped=0 | 2026-10-09T15:26:53-0500 | logs/R-security-fixes-p2-056-pg.txt |
| 51 | R-teacher-classroom-filter | none | API | PASS | tests=16 pass=16 fail=0 skipped=0 | 2026-10-09T15:27:01-0500 | logs/R-teacher-classroom-filter-none.txt |
| 52 | B-p2045-rcc-closure | pg-browser | browser | SUPERSEDED — invalid: non-fresh DB | playwright pass=3 fail=1 skipped=0 | 2026-10-09T15:26:40-0500 | logs/INVALID-nonfresh-B-p2045-rcc-closure-pg-browser.txt |
| 53 | R-cloud-api-full | sqljs | API | PASS | 446/446 pass (node:test, all 36 files) | 2026-10-09T15:27:01-0500 | logs/R-cloud-api-full-sqljs.txt |
| 54 | B-p2045-rcc-closure | pg-browser | browser | PASS | playwright pass=4 fail=0 skipped=0 | 2026-10-09T15:27:56-0500 | logs/B-p2045-rcc-closure-pg-browser.txt |
| 55 | R-cloud-api-full | pglite | API | PASS | 446/446 pass (node:test, all 36 files) | 2026-10-09T15:27:28-0500 | logs/R-cloud-api-full-pglite.txt |
| 56 | X-cloudapi-perfile-api | pg | API | PASS | tests=11 pass=11 fail=0 skipped=0 | 2026-10-09T15:29:54-0500 | logs/X-cloudapi-perfile-api-pg.txt |
| 57 | X-cloudapi-perfile-authorization-protocol-p2-004 | pg | API | PASS | tests=10 pass=10 fail=0 skipped=0 | 2026-10-09T15:29:57-0500 | logs/X-cloudapi-perfile-authorization-protocol-p2-004-pg.txt |
| 58 | X-cloudapi-perfile-b1-a2-fixes-p2-042d | pg | API | pass on own driver; NOT COUNTED as pg (file hardcodes drivers; verify exit 3) | tests=52 pass=52 fail=0 skipped=0 | 2026-10-09T15:30:00-0500 | logs/X-cloudapi-perfile-b1-a2-fixes-p2-042d-pg.txt |
| 59 | X-cloudapi-perfile-claim-presentation-p2-010 | pg | API | PASS | tests=10 pass=10 fail=0 skipped=0 | 2026-10-09T15:30:07-0500 | logs/X-cloudapi-perfile-claim-presentation-p2-010-pg.txt |
| 60 | B-p2057-owner-picker | pg-browser | browser | PASS | playwright pass=3 fail=0 skipped=0 | 2026-10-09T15:30:03-0500 | logs/B-p2057-owner-picker-pg-browser.txt |
| 61 | X-cloudapi-perfile-claims-rate-limit-p2-012 | pg | API | PASS | tests=3 pass=3 fail=0 skipped=0 | 2026-10-09T15:30:09-0500 | logs/X-cloudapi-perfile-claims-rate-limit-p2-012-pg.txt |
| 62 | X-cloudapi-perfile-classroom-assignment-p2-030a | pg | API | PASS | tests=5 pass=5 fail=0 skipped=0 | 2026-10-09T15:30:12-0500 | logs/X-cloudapi-perfile-classroom-assignment-p2-030a-pg.txt |
| 63 | X-cloudapi-perfile-deactivated-owner-reviewer-p2-050e | pg | API | pass on own driver; NOT COUNTED as pg (file hardcodes drivers; verify exit 3) | tests=16 pass=16 fail=0 skipped=0 | 2026-10-09T15:30:15-0500 | logs/X-cloudapi-perfile-deactivated-owner-reviewer-p2-050e-pg.txt |
| 64 | X-cloudapi-perfile-disassoc-owner-p2-048b | pg | API | pass on own driver; NOT COUNTED as pg (file hardcodes drivers; verify exit 3) | tests=40 pass=40 fail=0 skipped=0 | 2026-10-09T15:30:22-0500 | logs/X-cloudapi-perfile-disassoc-owner-p2-048b-pg.txt |
| 65 | X-cloudapi-perfile-dismissal-hold-detail-p2-050b | pg | API | pass on own driver; NOT COUNTED as pg (file hardcodes drivers; verify exit 3) | tests=23 pass=23 fail=0 skipped=0 | 2026-10-09T15:30:28-0500 | logs/X-cloudapi-perfile-dismissal-hold-detail-p2-050b-pg.txt |
| 66 | X-cloudapi-perfile-eligible-owners-p2-048f | pg | API | pass on own driver; NOT COUNTED as pg (file hardcodes drivers; verify exit 3) | tests=18 pass=18 fail=0 skipped=0 | 2026-10-09T15:30:39-0500 | logs/X-cloudapi-perfile-eligible-owners-p2-048f-pg.txt |
| 67 | X-cloudapi-perfile-enhanced-seed-p2-015 | pg | API | PASS | tests=2 pass=2 fail=0 skipped=0 | 2026-10-09T15:30:45-0500 | logs/X-cloudapi-perfile-enhanced-seed-p2-015-pg.txt |
| 68 | X-cloudapi-perfile-event-payloads-p2-042b | pg | API | pass on own driver; NOT COUNTED as pg (file hardcodes drivers; verify exit 3) | tests=12 pass=12 fail=0 skipped=0 | 2026-10-09T15:30:48-0500 | logs/X-cloudapi-perfile-event-payloads-p2-042b-pg.txt |
| 69 | X-cloudapi-perfile-exceptions-api-p2-031b | pg | API | PASS | tests=8 pass=8 fail=0 skipped=0 | 2026-10-09T15:30:53-0500 | logs/X-cloudapi-perfile-exceptions-api-p2-031b-pg.txt |
| 70 | X-cloudapi-perfile-exceptions-api-p2-036 | pg | API | PASS | tests=3 pass=3 fail=0 skipped=0 | 2026-10-09T15:30:56-0500 | logs/X-cloudapi-perfile-exceptions-api-p2-036-pg.txt |
| 71 | X-cloudapi-perfile-guardian-apis-p2-002 | pg | API | PASS | tests=13 pass=13 fail=0 skipped=0 | 2026-10-09T15:30:59-0500 | logs/X-cloudapi-perfile-guardian-apis-p2-002-pg.txt |
| 72 | X-cloudapi-perfile-guardian-isolation-p2-014 | pg | API | PASS | tests=15 pass=15 fail=0 skipped=0 | 2026-10-09T15:31:02-0500 | logs/X-cloudapi-perfile-guardian-isolation-p2-014-pg.txt |
| 73 | B-p2057-teacher-hold | pg-browser | browser | SUPERSEDED — spec attempt (QA spec bug), rerun below | playwright pass=0 fail=1 skipped=0 | 2026-10-09T15:30:30-0500 | logs/ATTEMPT1-B-p2057-teacher-hold-pg-browser.txt |
| 74 | X-cloudapi-perfile-live-freshness-w1-017 | pg | API | PASS | tests=4 pass=4 fail=0 skipped=0 | 2026-10-09T15:31:04-0500 | logs/X-cloudapi-perfile-live-freshness-w1-017-pg.txt |
| 75 | X-cloudapi-perfile-media-url-sec010-p2-027 | pg | API | PASS | tests=5 pass=5 fail=0 skipped=0 | 2026-10-09T15:31:08-0500 | logs/X-cloudapi-perfile-media-url-sec010-p2-027-pg.txt |
| 76 | X-cloudapi-perfile-observations-w1-006 | pg | API | PASS | tests=8 pass=8 fail=0 skipped=0 | 2026-10-09T15:31:11-0500 | logs/X-cloudapi-perfile-observations-w1-006-pg.txt |
| 77 | X-cloudapi-perfile-p2-039-pg-schema-backfill | pg | API | pass on own driver; NOT COUNTED as pg (file hardcodes drivers; verify exit 3) | tests=2 pass=2 fail=0 skipped=0 | 2026-10-09T15:31:14-0500 | logs/X-cloudapi-perfile-p2-039-pg-schema-backfill-pg.txt |
| 78 | X-cloudapi-perfile-p2-042-pg-cancel-and-migration | pg | API | pass on own driver; NOT COUNTED as pg (file hardcodes drivers; verify exit 3) | tests=5 pass=5 fail=0 skipped=0 | 2026-10-09T15:31:19-0500 | logs/X-cloudapi-perfile-p2-042-pg-cancel-and-migration-pg.txt |
| 79 | X-cloudapi-perfile-parent-apis-p2-020a | pg | API | PASS | tests=15 pass=15 fail=0 skipped=0 | 2026-10-09T15:31:24-0500 | logs/X-cloudapi-perfile-parent-apis-p2-020a-pg.txt |
| 80 | X-cloudapi-perfile-past-owner-approval-p2-048d | pg | API | pass on own driver; NOT COUNTED as pg (file hardcodes drivers; verify exit 3) | tests=16 pass=16 fail=0 skipped=0 | 2026-10-09T15:31:27-0500 | logs/X-cloudapi-perfile-past-owner-approval-p2-048d-pg.txt |
| 81 | X-cloudapi-perfile-pg-path-fixes-p2-042g | pg | API | pass on own driver; NOT COUNTED as pg (file hardcodes drivers; verify exit 3) | tests=12 pass=12 fail=0 skipped=0 | 2026-10-09T15:31:34-0500 | logs/X-cloudapi-perfile-pg-path-fixes-p2-042g-pg.txt |
| 82 | B-p2057-teacher-hold | pg-browser | browser | SUPERSEDED — spec attempt (QA spec bug), rerun below | playwright pass=0 fail=1 skipped=0 | 2026-10-09T15:31:23-0500 | logs/ATTEMPT2-B-p2057-teacher-hold-pg-browser.txt |
| 83 | X-cloudapi-perfile-pglite-store-w1-022 | pg | API | pass on own driver; NOT COUNTED as pg (file hardcodes drivers; verify exit 3) | tests=6 pass=6 fail=0 skipped=0 | 2026-10-09T15:31:39-0500 | logs/X-cloudapi-perfile-pglite-store-w1-022-pg.txt |
| 84 | X-cloudapi-perfile-pickup-plan-cancel-p2-029a | pg | API | PASS | tests=8 pass=8 fail=0 skipped=0 | 2026-10-09T15:32:04-0500 | logs/X-cloudapi-perfile-pickup-plan-cancel-p2-029a-pg.txt |
| 85 | X-cloudapi-perfile-rcc-gaps-w1-012 | pg | API | PASS | tests=5 pass=5 fail=0 skipped=0 | 2026-10-09T15:32:16-0500 | logs/X-cloudapi-perfile-rcc-gaps-w1-012-pg.txt |
| 86 | X-cloudapi-perfile-retain-staff-audit-txn-p2-050d | pg | API | pass on own driver; NOT COUNTED as pg (file hardcodes drivers; verify exit 3) | tests=16 pass=16 fail=0 skipped=0 | 2026-10-09T15:32:30-0500 | logs/X-cloudapi-perfile-retain-staff-audit-txn-p2-050d-pg.txt |
| 87 | X-cloudapi-perfile-role-gates-w1-023 | pg | API | PASS | tests=9 pass=9 fail=0 skipped=0 | 2026-10-09T15:32:50-0500 | logs/X-cloudapi-perfile-role-gates-w1-023-pg.txt |
| 88 | X-cloudapi-perfile-security-fixes-p2-056 | pg | API | pass on own driver; NOT COUNTED as pg (file hardcodes drivers; verify exit 3) | tests=23 pass=23 fail=0 skipped=0 | 2026-10-09T15:32:56-0500 | logs/X-cloudapi-perfile-security-fixes-p2-056-pg.txt |
| 89 | X-cloudapi-perfile-session-close-resolution-p2-042 | pg | API | PASS | tests=17 pass=17 fail=0 skipped=0 | 2026-10-09T15:33:07-0500 | logs/X-cloudapi-perfile-session-close-resolution-p2-042-pg.txt |
| 90 | B-p2057-teacher-hold | pg-browser | browser | SUPERSEDED — spec attempt (QA spec bug), rerun below | playwright pass=1 fail=1 skipped=0 | 2026-10-09T15:32:26-0500 | logs/ATTEMPT3-B-p2057-teacher-hold-pg-browser.txt |
| 91 | X-cloudapi-perfile-signed-synthetic-auth-p2-018 | pg | API | PASS | tests=7 pass=7 fail=0 skipped=0 | 2026-10-09T15:33:10-0500 | logs/X-cloudapi-perfile-signed-synthetic-auth-p2-018-pg.txt |
| 92 | X-cloudapi-perfile-sqlite-additive-columns-p2-042e | pg | API | pass on own driver; NOT COUNTED as pg (file hardcodes drivers; verify exit 3) | tests=4 pass=4 fail=0 skipped=0 | 2026-10-09T15:33:13-0500 | logs/X-cloudapi-perfile-sqlite-additive-columns-p2-042e-pg.txt |
| 93 | X-cloudapi-perfile-sse-live-read-roles-p2-021b | pg | API | PASS | tests=6 pass=6 fail=0 skipped=0 | 2026-10-09T15:33:15-0500 | logs/X-cloudapi-perfile-sse-live-read-roles-p2-021b-pg.txt |
| 94 | X-cloudapi-perfile-synthetic-csv-import-p2-017 | pg | API | PASS | tests=7 pass=7 fail=0 skipped=0 | 2026-10-09T15:33:18-0500 | logs/X-cloudapi-perfile-synthetic-csv-import-p2-017-pg.txt |
| 95 | X-cloudapi-perfile-visit-resolve-atomicity-p2-042f | pg | API | pass on own driver; NOT COUNTED as pg (file hardcodes drivers; verify exit 3) | tests=30 pass=30 fail=0 skipped=0 | 2026-10-09T15:33:21-0500 | logs/X-cloudapi-perfile-visit-resolve-atomicity-p2-042f-pg.txt |
| 96 | B-p2057-teacher-hold | pg-browser | browser | PASS (T3 skipped: not-run) | playwright pass=2 fail=0 skipped=1 | 2026-10-09T15:33:52-0500 | logs/B-p2057-teacher-hold-pg-browser.txt |
| 97 | U-rcc-vitest-all | sqljs | unit | PASS | Tests  200 passed (200) | 2026-10-09T15:35:25-0500 | logs/U-rcc-vitest-all-sqljs.txt |
| 98 | U-rcc-realapi-p2044 | pglite | unit | PASS | Tests  12 passed (12) | 2026-10-09T15:35:30-0500 | logs/U-rcc-realapi-p2044-pglite.txt |
| 99 | U-rcc-realapi-p2044 | pg | unit | PASS | Tests  12 passed (12) | 2026-10-09T15:35:38-0500 | logs/U-rcc-realapi-p2044-pg.txt |
| 100 | U-rcc-realapi-p2048c | pglite | unit | PASS | Tests  9 passed (9) | 2026-10-09T15:35:43-0500 | logs/U-rcc-realapi-p2048c-pglite.txt |
| 101 | U-rcc-realapi-p2048c | pg | unit | PASS | Tests  9 passed (9) | 2026-10-09T15:35:50-0500 | logs/U-rcc-realapi-p2048c-pg.txt |
| 102 | U-rcc-realapi-p2048h | pglite | unit | PASS | Tests  11 passed (11) | 2026-10-09T15:35:54-0500 | logs/U-rcc-realapi-p2048h-pglite.txt |
| 103 | U-rcc-realapi-p2048h | pg | unit | PASS | Tests  11 passed (11) | 2026-10-09T15:36:00-0500 | logs/U-rcc-realapi-p2048h-pg.txt |
| 104 | U-teacher-web | none | unit | PASS | 62/62 pass | 2026-10-09T15:36:04-0500 | logs/U-teacher-web-none.txt |
| 105 | U-parent-web | none | unit | PASS | 23/23 pass | 2026-10-09T15:36:05-0500 | logs/U-parent-web-none.txt |
| 106 | U-delegate-web | none | unit | PASS | 25/25 pass | 2026-10-09T15:36:07-0500 | logs/U-delegate-web-none.txt |
| 107 | U-contracts | none | unit | PASS | validate-schemas passed=102 failed=0 | 2026-10-09T15:36:08-0500 | logs/U-contracts-none.txt |

The `pg` per-file rows (`X-cloudapi-perfile-*`) are exploratory. Each cloud-api test file ran against its own fresh guarded DB (`tests/acceptance/p2-054/pg-file-db.ts`). `verify` exits 3 when the file never touched that DB because it opens its own sqljs/pglite stores. Those 15 files passed on their own drivers, but they are **not** counted as pg coverage. The authoritative full-suite runs are `R-cloud-api-full` on sqljs and pglite (446/446 each).

## Section 1 — p2048b-api extension, cases a–f (`tests/acceptance/p2-054/p2048b-api.test.ts`)

The existing assertions are unchanged. New synthetic identities use the separate range `…4057xx`: 405701 deactivated app_user (exception_operator); 405702 device_adapter; 405703 classroom_staff only; 405704–405706 owners X/Y/pre-proposal; 405707 pickup_staff; 405708 Pine-only staff; 405709 a3 temporary. userOakRcc is not elevated (checked in "QA identities resolve"). Result: **40/40 on sqljs, pglite and pg.** Per-item JSONL is in `logs/p2048b-api-results-<driver>.jsonl`.

| case | oracle | what is asserted | result (sqljs / pglite / pg) |
|---|---|---|---|
| a0 | P2-048e | GET eligible-owners: school_admin and exception_operator only (others 403 ROLE_DENIED), cross-school 404, no writes | PASS ×3 |
| a1 | P2-048e parity | every listed user is assigned through POST owner → 200 (30 users, 0 failures); list schema and expected population | PASS ×3 |
| a2 | P2-048e parity | every non-listed app_user and an unknown uuid → 422 OWNER_NOT_ELIGIBLE; anyone the route accepts is listed | PASS ×3 |
| a3 | P2-048e | deactivating a membership removes the user from the list, and the route returns 422 | PASS ×3 |
| b1 | Security NEW-1 (TASK-P2-048d / P2-054s) | owner X reassigns to Y after the proposal, then X approves → 403 SELF_APPROVAL_FORBIDDEN; nothing written (case type staff_disagreement) | PASS ×3 |
| b2 | NEW-1 | ownership round trip X→Y→X→Y: still refused; review read shows no valid approval | PASS ×3 |
| b3 | P2-048d | approver who later becomes owner → reviewerStillEligible false | PASS ×3 |
| b4 | P2-048d control | owner only before the current proposal may approve → 201 | PASS ×3 |
| c1 | P2-048g / P2-056 | GET /v1/dismissals, snapshot and SSE: guardian, device_adapter and seeded guardian Avery → 403 ROLE_DENIED; staff → 200; Pine operator with the Oak header → CROSS_SCHOOL_DENIED | PASS ×3 |
| d1 / d2 | P2-048g | hold and retain with each of restrictionDetail, custodyNarrative, custodyText, custodyDetail, narrative → 422 RESTRICTION_DETAIL_FORBIDDEN; row, audit, outbox and idempotency unchanged | PASS ×3 |
| e1 | P2-050c DismissalRow | Alice held and Bob retained while a real SSE subscription is open. reason, responsibleStaffId and safeDisposition are present and identical on GET /dismissals, snapshot and the live SSE stream (first SSE snapshot without detail, later one with it); plain row Riley has no detail; no extra fields | PASS ×3 |
| e2 | P2-050c / classroom scope | classroom_staff in scope sees detail only for rows in scope (e2-obs: no assignment → 200 with an empty list) | PASS ×3 |
| f1 | P2-050d | retain **and** hold with responsibleStaffId = unknown uuid, guardian-only, deactivated membership, Pine-only staff, no membership, device_adapter → 422 RESPONSIBLE_STAFF_INVALID; nothing changes; control with active classroom_staff → 200 | PASS ×3 |
| f2-obs | not specified at f19e4a7 | responsible staff whose **app_user** is deactivated (membership still active): retain 200, hold 200, while GET /v1/me for that user → 401 UNAUTHENTICATED | recorded, not asserted (see Observations) |

Erratum (QA, test title only): the f1 `it(...)` title lists "deactivated app_user", but that identity is not in f1's case list. It is covered as f2-obs. The title was left as run so the committed file matches the logs.

## Section 2 — browser specs (pg, fresh DB per spec)

| spec | tests | result | notes |
|---|---|---|---|
| P2-035 delegate journey (`PRESENTATION_TTL_MS=600000`, fresh DB, stack j035) | journey; revoked; expired | 3/3 PASS | |
| p2-045-rcc-closure (stack rcc045) | 7a, 7b, 7c, 7d | 4/4 PASS | Screenshots: `screenshots/p2045-rcc-closure/`. An earlier run on the non-fresh j035 DB is INVALID (see attempts). |
| **NEW p2-057-rcc-owner-picker** (stack owner057) | O1, O2, V1 | 3/3 PASS | details below; `logs/browser-owner-picker.jsonl`, `screenshots/p2057-owner-picker/` |
| **NEW p2-057-teacher-hold-reason** (stack teacher057d) | T1, T2, T3 | 2 PASS, T3 not-run | details below; `logs/browser-teacher-hold.jsonl`, `screenshots/p2057-teacher-hold/` |

**Owner picker (oracle P2-048e/h, P2-048a §2):**
- **O1, as school_admin (RCC 5281):**
  - The picker `<option>` values and the list items equal the GET eligible-owners response, element by element and in order.
  - Empty and spaces-only reasons are blocked in the UI with "REASON_REQUIRED … No request will be sent.", and a blank reason sent straight to the server returns 422 REASON_REQUIRED.
  - After submit the backend shows owner = selected user 404503 and a bumped version. The audit `exception_owner_assign` has actor = admin, the reason, and before null → after 404503. Exactly one event was emitted.
  - After a reload, the owner shown and the RCC audit-strip row both carry the reason.
  - A reassign shows audit before/after.
- **O2, as userOakRcc (rcc_operator + pickup_staff, not elevated):** the owner panel is read-only with no picker, and the API returns 403.
- **V1:**
  - A visit is disassociated via the API and stays `queued`.
  - In RCC Live the operator selects that visit and clicks "Create + lock batch". RCC shows "VISIT_DISASSOCIATED: This visit observation was disassociated (a recorded visit disassociation, not an exception resolution) …".
  - No "exception resolved" wording, no batch created, no signal sent.

**TeacherView hold reason (oracle P2-050c "clients … never invent it", OpenAPI holdDismissal roles pickup_staff | rcc_operator):**
- **T1 PASS:** classroom_staff (Oak Classroom Staff) clicks "Mark held" with a reason. The server returns 403 ROLE_DENIED and the backend state stays `ready_for_pickup`. The card shows the ROLE_DENIED error and no held state (no fake success).
- **T2 PASS:**
  - A hold with a reason is set via the API by pickup_staff 404508, with responsible staff 404509.
  - TeacherView's Jordan card shows `Reason: <reason>` (`data-testid=hold-reason`).
  - After **2 full page reloads** it shows the same text.
  - That text equals the backend GET /v1/dismissals row: state held, disposition held, same reason. No "unavailable".
- **T3 NOT-RUN:** in the pickup workspace (userOakRcc), the held Jordan row is not offered for Retain ("No students ready for handoff"; screenshot `T3-0-pickup-no-retain.png`). This was recorded and skipped, not faked. Owner: RG Teacher (product question, see below).

## Failures (actual vs expected, owner)

None in product behavior on f19e4a7. The red attempts were all QA-side and are listed under *Attempts* below.

## Skips

| item | why | owner |
|---|---|---|
| browser T3 (pickup-workspace retain of a held row via the TeacherView dialog) | the pickup workspace does not list a held row with a Retain action at f19e4a7, so the step cannot be driven | RG Teacher |
| pg counting of 15 cloud-api files (b1-a2-fixes-042d, deactivated-owner-reviewer-050e, disassoc-owner-048b, dismissal-hold-detail-050b, eligible-owners-048f, event-payloads-042b, p2-039-pg-schema-backfill, p2-042-pg-cancel-and-migration, past-owner-approval-048d, pg-path-fixes-042g, pglite-store-w1-022, retain-staff-audit-txn-050d, security-fixes-056, sqlite-additive-columns-042e, visit-resolve-atomicity-042f) | the files open their own sqljs/pglite stores, so CLOUD_DB_DRIVER=pg cannot reach them (`verify` exit 3). Their tests passed on their own drivers. The p2-050x/048x behaviors are also covered on real pg by p2048b-api-ext a–f | RG Backend / RG QA (make the files driver-injectable) |

## Intentionally blocked actions vs unfinished / not-run work

**Intentionally blocked (by constraint or contract; correct behavior)**

| action | blocked by | evidence |
|---|---|---|
| any connection to demo Postgres 5432 / `rideguard_cloud`, non-loopback hosts, unix sockets, `?host=` | QA guard (G1 11/11, G2 10/10); every pg open logged `GUARD OK` on 127.0.0.1:55449 | `logs/G1-*.txt`, `logs/G2-*.txt`, `logs/pg-guard.jsonl` |
| touching demo ports 4000/4100/3002/5173, seed --force/--reset, restarting the demo | task constraint | demo PIDs unchanged (below) |
| elevating userOakRcc, expanding G1, closing RG-016 / SEC-004 | task constraint | not done; O2 confirms userOakRcc is read-only on owner |
| classroom_staff hold from TeacherView | server contract (403 ROLE_DENIED) | T1 |
| self/past-owner approval, custody-text keys, invalid responsible staff, guardian/device_adapter dismissals read | server contract | b, d, f1, c |
| push / merge / messaging anyone | task constraint | local commit only |

**Unfinished / not-run (work that did not happen)**

| item | status | owner |
|---|---|---|
| T3 pickup-workspace retain of a held row in TeacherView | not-run: UI does not offer it | RG Teacher |
| real-pg coverage of the 15 hardcoded-driver cloud-api files | not-run on pg (passed on their own drivers) | RG Backend / RG QA |
| full cloud-api suite on TCP pg as one process | not-run as one suite; replaced by the per-file pg run (21 files really on pg, all pass) | RG QA |
| P2-058 (90e91f8) and other commits after f19e4a7 | not tested (out of scope: pinned to f19e4a7) | RG QA (next pass) |

## Observations (not failures; open questions, with owner)

1. **f2: a deactivated app_user can be named responsible staff (hold and retain → 200, on all 3 drivers) while that user cannot authenticate (/v1/me → 401).** At f19e4a7 the contract keys on an *active staff membership*, and P2-050e only tightened owner and reviewer. Owner: RG Architect / RG Backend. **Note:** P2-058 D-3 (90e91f8, after f19e4a7) changes exactly this to 422 RESPONSIBLE_STAFF_INVALID. That is untested here.
2. **A4-obs:** reserve/commit with `visitId: null` for a student whose visit is disassociated → 200 / consumed (P2-048a keys on the visit; not specified). Owner: RG Architect.
3. **B9-obs:** reassigning to the current owner → 200 with a version bump (P2-048a open question 2). Owner: RG Architect.
4. **TeacherView classroom workspace offers "Mark held" and "Retain (not collected)" to classroom_staff, but the server roles are pickup_staff | rcc_operator,** so the buttons always end in 403 (T1). The behavior is honest, but the affordance is misleading. Owner: RG Teacher.
5. **TeacherView full reload on /classroom (or a direct goto) returns to "/" (home).** The actor is still in sessionStorage; the classroom page's `if (!actor) router.replace('/')` runs before hydration. Recorded in `browser-teacher-hold.jsonl` ("reload landing … bounced: true", twice). The data survives (T2), but the user has to re-open the workspace. Owner: RG Teacher.
6. **Doc drift:** (a) the OpenAPI separation text names "proposer, creator, current owner" and does not mention past owners (NEW-1 is only in TASK-P2-048d / P2-054s). (b) RG016 P2-048g §1 still says retain responsibleStaffId → CROSS_SCHOOL_DENIED "unchanged", but P2-050d returns 422 RESPONSIBLE_STAFF_INVALID (f1 tests the 422). Owner: RG Architect.
7. A3-obs: replaying the pre-disassociation reserve Idempotency-Key → 200 without a new reservation (informational).

## Attempts / QA-side issues (honest record, not counted)

| attempt | what happened | fix |
|---|---|---|
| run-api stop at `R-past-owner-approval-p2-048d [pglite]` | the proof guard STOPPED because Next dev rewrote `apps/*/next-env.d.ts` | the guard lists dev-generated files separately; resumed with `RESUME_FROM`; files reverted at the end |
| `INVALID-nonfresh-B-p2045-rcc-closure` (3 pass, 1 fail in 7d) | `api-down` did not kill the npx/tsx child, so the spec ran on the P2-035 journey DB (not fresh) | `api-down` fixed; `api-up` refuses a bound port; rerun on a fresh stack: 4/4 |
| `ATTEMPT1-B-p2057-teacher-hold` | spec did `goto /classroom` directly and bounced to sign-in | spec navigates via the home button |
| `ATTEMPT2-…` | the classroom-only actor auto-redirects to /classroom; the spec waited for the home session select | spec accepts the auto-redirect |
| `ATTEMPT3-…` (T1 pass, T2 fail) | after `page.reload()` /classroom bounced to "/" (Observation 5); the spec had assumed it stays | spec records the landing and re-enters via the product's "Open … workspace" button; final run T1/T2 pass |

Each attempt ran on a fresh stack (teacher057, b, c, d) and has its own proof line.

## Product changes after the tested commit (`git log f19e4a7..main`, main = 9d518a9; no remote)

| commit | time (CT) | kind | paths |
|---|---|---|---|
| 9c8b111 docs(security): P2-057s re-check evidence | 2026-10-09 15:24 | evidence only | `evidence/handoffs/TASK-P2-057s-security-recheck.md`, `evidence/test-runs/2026-10-09-p2-057s-security-recheck/*` |
| 3165a8e Merge task/P2-057s-security-recheck | 15:25 | merge | — |
| **90e91f8 fix(cloud-api): P2-058 D-1..D-4** | 15:33 | **PRODUCT** | `services/cloud-api/src/db/client.ts`, `src/db/pg-store.ts`, `src/db/pglite-store.ts`, `src/db/types.ts`, `src/services/batchService.ts`, `src/services/dismissalService.ts`, `src/types/sqljs.d.ts`, `test/dismissal-row-count-p2-058.test.ts`, `test/visit-resolve-atomicity-p2-042f.test.ts` |
| 3908790 docs(evidence): P2-058 handoff | 15:36 | evidence only | `evidence/handoffs/TASK-P2-058.md`, `evidence/test-runs/2026-10-09-p2-058/*` |
| 9d518a9 Merge task/P2-058-dismissal-row-count | 15:36 | merge | — |

None of these were tested here. P2-058 changes dismissal/batch transitions (D-1 row counts), the listDismissals service gate (D-2), and responsible-staff checks (D-3 deactivated app_user → 422, which affects f2-obs; D-4 non-uuid → 422). This matrix is valid for f19e4a7 only.

## Guard proof

- 167 lines in `logs/pg-guard.jsonl`. Every `inet_server_port` (117), `poolPort` (17) and `urlPort` (17) is **55449**, and `inet_server_addr` is 127.0.0.1/32. There are 0 occurrences of `rideguard_cloud` or `:5432/`. Each `GUARD OK` line records driver, storeClass PgStore, `SELECT version()` (PostgreSQL 18.4), inet_server_addr/port and current_database.
- Per-file DBs: 28 `usedByTestFile: true`: 4 section-1 cloud-api files (cancel-029a, classroom-030a, 031b, 036), 21 exploratory cloud-api files and 3 RCC realapi files. 22 `false` (verify exit 3): 7 section-1 rows (048b, 048d, 048f, 050b, 050d, 050e, 056) and the same 7 plus 8 more in the exploratory run. Every per-file DB was dropped.
- The password lives only in `/tmp/p2057-pg/pwfile` (now deleted). Logs replace it with `***`.
- Cluster: the 1 leftover DB at teardown (`rg_qa_p2057_c19d…`, the last browser stack, killed not closed) went with the cluster. Stopped `pg_ctl -m fast` at 15:36:45 CT and deleted `/tmp/p2057-pg`. The logs are kept as `logs/postgres-55449.txt` and `logs/initdb-55449.txt`.

## Demo untouched

At the end, PIDs 2386588 (4000), 2386594 (4100), 2386562 (5173), 1596321 (5432 postgres) and 2386638 (next-server, 3002) were all still running with their original uptimes (8740 s; postgres 152204 s), and ports 4000/4100/3002/5173/5432 were still listening. I never connected to them and killed only processes whose cwd was in this worktree.

## Housekeeping

- Reverted `apps/{teacher,parent,delegate}-web/next-env.d.ts` to f19e4a7 and deleted the untracked dev-generated `apps/{parent,delegate}-web/{AGENTS,CLAUDE}.md`. `.next/` is git-ignored and untracked.
- Removed `evidence/…/db/` (sqlite files). No DB files, secrets or node_modules are committed.
- Test-side files changed or added: `tests/acceptance/p2-054/p2048b-api.test.ts` (extension), `tests/e2e/specs/p2-045-rcc-closure.spec.ts` (E2E_SHOTS_DIR override only), `tests/e2e/playwright.p2057.config.ts`, `tests/e2e/specs/p2-057-rcc-owner-picker.spec.ts`, `tests/e2e/specs/p2-057-teacher-hold-reason.spec.ts`.
