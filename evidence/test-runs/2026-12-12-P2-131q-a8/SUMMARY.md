# P2-131q — Architect a8 §15.5 QA delta — 2026-12-12 (America/Chicago, CST)

**Branch:** `task/P2-131q-qa-a8` from main `c8c45b92` (after the c3 QA merge). `c8c45b92` contains `d07af09b` (c3 merge) and `b6749e9c` (a8). **QA test commit:** `c5d6d576`.

## a8 merge
`b6749e9c` = merge of `5ff98b03` into `e93d9b0a`. Contents: docs (DECISIONS.md, design doc), architect handoff §15, six `terminal-visit.standard-*.error.json` fixtures, openapi.yaml (+26/-), validate-schemas.mjs. No services/, database/ or apps/ change. See `diff/a8-verification.txt`.
Runtime diff `d07af09b..HEAD` in apps/, packages/: apps/rcc, apps/teacher-web, apps/parent-web (fixtures/tests) and packages/contracts changed (RCC P2-131r, Teacher P2-131t2, Parent P2-131p4, a8 contracts). No services/ or database/ change. official3 and canonical were therefore rerun.

## §15.5 text vs Coordinator summary (`diff/handoff-15.5-verbatim.txt`)
- :524 item 1 names the NF-33 window explicitly: "Standard cancel (`all_students_non_car`) or exit, Q2 revert, stage to `ready_for_pickup`, then handoff on the terminal visit", and "Cells that cannot be reached through product routes are declared not-run with the reason". The summary says "including the cancel→revert window" and omits the exit variant and the staging step.
- :525 item 2: "Enhanced cells for the same two routes stay as they are (regression)." Not in the summary.
- :526 item 3 adds "not-found / scope still wins". The summary lists only precedence over STUDENT_UNAVAILABLE and NOT_ASSOCIATED.
- :527 item 4 gives the NF-30 oracle: "same status as lower-case; `idempotency_record.target` lower-case; lower then upper with the same key and body replays (one record, one audit row). sql.js: upper-case id stays 404." The summary says only "with replay".
- :528 item 5: uncovered routes in 15.3 are inventory only, not QA failures.

## Results (CST)

| suite | SHA | window | passed/failed/skipped/not-run | exit |
|---|---|---|---|---|
| P2-131q (TCP pg 18.4 `127.0.0.1:55631`) | c5d6d576 | 00:54:30–00:54:37 | **89/12/14/22** (137) | 1 |
| closed-port control (`:55699`) | c5d6d576 | 00:54:37 | `ECONNREFUSED 127.0.0.1:55699`; no fallback | 1 |
| contracts | c5d6d576 | 00:54:37–00:54:38 | **317/0** | 0 |
| canonical 11-file set (`--test-concurrency=1`) | c5d6d576 | 00:54:38–00:54:51 | **123/0/0/0** | 0 |
| official3 (headless, `:55480`) | c5d6d576 | 00:54:55–00:55:42 | **138/0/5/0** (143) | 0 |

Catalog grew from 115 to 137 (+22 a8 rows). The previous 88 passed + 1 new pass (not-found check order) = 89.

## Cells (`scaffold/a8-cells.txt`)
Standard mode, expected 409 `INVALID_TRANSITION`, zero writes:
- authorizeHandoff cancelled: actual 409 `STUDENT_UNAVAILABLE`, writes none — failed.
- authorizeHandoff exited / pickup_resolved: actual 403 `NOT_READY`, writes none — failed.
- confirmPhysicalHandoff exited / pickup_resolved: actual 403 `NOT_AUTHORIZED`, writes none — failed.
- confirmPhysicalHandoff cancelled: not-run (no matching releaseCommitId can exist on a cancelled visit; RELEASE_COMMIT_MISMATCH comes first).
- Window (cancel → revert → new visit → ready_for_pickup), authorizeHandoff naming the cancelled visit: actual 409 `NOT_ASSOCIATED`, writes none — failed.
- Window confirmPhysicalHandoff: not-run (confirm decides on the stored visit; after revert + rebind the stored visit is the new live one).
- Window exit variant: not-run (bound rows are handed_over after exit; Q2 revert does not apply).
- Check order, unknown visitId in the window: 404 `VISIT_NOT_FOUND`, writes none — passed.
- Enhanced authorizeHandoff ×3 and confirmPhysicalHandoff exited/pickup_resolved still pass (regression, item 2).

NF-30 on pg (upper and mixed case, each route):
- mark-absent, dismiss-other-method, revert: the cased request itself is 200, but `idempotency_record.target` stores the cased id, and the lower-case repeat with the same key and body returns 409 `VERSION_CONFLICT` instead of replaying. 6 failed.
- PGlite: 6 not-run. The P2-131q harness is pg-only by design (refuses `CLOUD_DB_DRIVER=pglite`); no explicit PGlite mode exists and none was built.
- sql.js 404 clause (:527): not requested for this wave; not run.

Classification: all 12 failures = **expected-fail: awaiting Backend c4**. Failures outside that class: **0**. Raw counts unchanged; allowlist and exit policy unchanged.

## Hygiene
Demo PIDs before 00:54:22 and after identical to earlier waves. tsc clean for `tests/acceptance/p2-131q/*.ts`. Secret scan with canary: canary detected, evidence 0 hits.
