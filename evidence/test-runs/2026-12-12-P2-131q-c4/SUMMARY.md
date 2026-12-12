# P2-131q — Backend c4 verification — 2026-12-12 (America/Chicago, CST)

**Target:** `7908990b` (merge of Backend c4 `f38eb4e2`; parents `0eadea62`, `f38eb4e2`; contains `0eadea62`). **Branch:** `task/P2-131q-qa-c4` from `7908990b`. **QA test commit:** `ab4134f7`.

## Diff verification (`diff-verification.txt`)
Non-evidence diff `0eadea62..7908990b`: `services/cloud-api/src/services/dismissalService.ts`, `terminalVisit.ts`, new `services/cloud-api/test/p2-131c4-terminal-all-modes-nf30.test.ts`. No change in database/, packages/, docs/, apps/, infra/, tests/. The claim holds.

## Results (CST)

| suite | SHA | window | passed/failed/skipped/not-run | exit |
|---|---|---|---|---|
| P2-131q before fix, unmodified (TCP pg 18.4 `127.0.0.1:55647`) | 7908990b | 01:12:57–01:13:04 | **99/2/14/22** (137) | 1 |
| closed-port control before fix (`:55699`) | 7908990b | 01:13:04–01:13:05 | `ECONNREFUSED 127.0.0.1:55699`, no fallback | 1 |
| P2-131q after fixture fix (same PG) | ab4134f7 | 01:14:12–01:14:18 | **101/0/14/25** (140) | 0 |
| closed-port control after fix (`:55699`) | ab4134f7 | 01:14:18–01:14:19 | `ECONNREFUSED 127.0.0.1:55699`, no fallback | 1 |
| canonical 11-file set (`--test-concurrency=1`) | ab4134f7 | 01:14:19–01:14:32 | **123/0/0/0** | 0 |
| contracts | ab4134f7 | 01:14:32–01:14:33 | **317/0** | 0 |
| official3 (headless, absolute evidence path) | ab4134f7 | 01:14:36–01:15:22 | **138/0/5/0** (143) | 0 |

Backend 99/2/14/22: **confirmed** on unmodified 7908990b.
After fix: the 2 revert cells pass (+2 passed); 3 sql.js ruling-pending rows were added as not-run (+3 not-run, total 140).

## Fixture claim
Confirmed as a QA fixture defect. See `fixture-claim/VERDICT.md`, `fixture-claim/qa-probe-revert-stale-vs-fresh.txt`, `fixture-claim/fixture-fix.diff`. No other a8 or c3 cell has the same stale-version pattern.

## Classification (`cells-before-after.txt`)
- Before fix: 2 failures, both **QA fixture** (NF-30 revert upper/mixed on pg: 409 `VERSION_CONFLICT` from stale expectedVersion 1, row at 2). expected-awaiting-c4: 0. new: 0.
- After fix: 0 failures.
- All a8 Standard terminal-visit cells and the other NF-30 pg cells pass on c4.
- sql.js NF-30 cells (mark-absent, dismiss-other-method, revert): catalogued not-run, reason "ruling-pending: Architect §15.5.4 vs §15.4.2". Neither reading encoded.
- PGlite NF-30 cells remain not-run (harness pg-only).

## Hygiene
Demo PIDs before 01:12:29 CST and after unchanged. tsc clean for tests/acceptance/p2-131q/*.ts. Secret scan with canary: canary detected, evidence 0 hits.
