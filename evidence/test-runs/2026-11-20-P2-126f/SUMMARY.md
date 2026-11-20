# P2-126f independent rerun — SUMMARY

Written 2026-11-20, America/Chicago (CST, UTC-6).
Worktree `/workspace/rideguard-wt-qa-p2126f`, branch `task/P2-126f-qa` from local main `b1fca214903e5a6d95139c689324a0968d9938c4` (Merge P2-127t, 2026-11-20 03:24:19 -0600).
Control SHA `c2cc4f8ea3ea6eaea27a549e48f957d88f583cc1` (Merge P2-126e, 2026-11-20 03:11:37 -0600).
QA paths only. No product edits. Journey oracles unmodified. Local commits, no push.

Product diff vs `c2cc4f8e`: `diff/PRODUCT-DIFF.md`. Coordinator named the tip as P2-127t + P2-123h; the actual range also includes P2-123j (Backend AU) and P2-125s3 / P2-120f (Security evidence). Runtime product source is 10 files, +440/−72 (teacher-web P2-127t panel fix; cloud-api P2-123j audit). No new migrations.

## 1. Official3 journeys (`run-p2091.sh`)

Harness from this QA tree (`b1fca214`, already contains P2-126e Avery fixture alignment also present on `c2cc4f8e`). `RG_QA_PG_*` unset except `RG_QA_PG_NATIVE` and a unique `RG_QA_PG_ROOT` per run. Throwaway TCP PostgreSQL 18.4 on `127.0.0.1:55480` (port hardcoded by `run-p2091.sh`; was free at start; not 5432 / demo / 55410). `AUTH_MODE=signed-synthetic`. One fresh DB per journey. Command: `bash tests/e2e-journeys/p2-091/run-p2091.sh <sha> "" <evid>/journeys-official3-<label>`.

| run | product SHA | passed | failed | skipped | not-run | total | start – end (America/Chicago, UTC-6) | exit |
|---|---|---|---|---|---|---|---|---|
| official3 | `b1fca214` | **138** | **0** | **5** | **0** | 143 | 03:26:43 – 03:27:23 | 0 |
| official3 control | `c2cc4f8e` | **134** | **1** | **5** | **3** | 143 | 03:27:23 – 03:28:18 | 1 |

Journey windows inside SUMMARY.md (after PG/API setup): `b1fca214` 03:27:00–03:27:21 CST; `c2cc4f8e` 03:27:41–03:28:17 CST.

**J2B.06** passed on `b1fca214` (status=passed in results.json). Failed on `c2cc4f8e`: Playwright `locator.waitFor` 15000ms for `getByRole('region', { name: 'Enhanced verifier panel' }).getByRole('button', { name: /^Driver verified$/ })`. J2B.07–J2B.09 not-run (depend on J2B.06). This is the pre-P2-127t teacher-web placeholder (`delegate-pat-synthetic` → 422 `DRIVER_PERSON_MISMATCH` after P2-123b), already classified in P2-126e as class (a) with a non-QA-owned fixture; P2-127t is the product fix under test. Oracles unchanged.

The five skipped steps are the same open-Chandra items as prior official3 (J1.15, J4.19, J5.10, J5.11, J8.09).

Closed-port control (before official3): `CLOUD_DB_DRIVER=pg` against `127.0.0.1:55791` (not listening). Exit 1, `ECONNREFUSED 127.0.0.1:55791`, 0 pass / 1 cancelled, no sqljs/PGlite success path. 03:26:42–03:26:43 CST. Log: `logs/closed-port-control.txt`.

## 2. teacher-web unit suite (`npm run test -w @rideguard/teacher-web`)

| SHA | passed | failed | skipped | cancelled / not-run | tests | start – end (America/Chicago, UTC-6) | exit |
|---|---|---|---|---|---|---|---|
| `b1fca214` (QA worktree) | **299** | **0** | **0** | **0** | 299 | 03:28:31 – 03:28:33 | 0 |
| `c2cc4f8e` (detached `/tmp/rg-p2126f-control-c2cc4f8e`, removed after) | **284** | **1** | **0** | **0** | 285 | 03:29:24 – 03:29:26 | 1 |

`b1fca214` includes P2-127t tests (`test/driver-verification-p2127t.test.ts`) and a widened seed-guard regex (`/(?:#|ℹ) pass 0\b/`). The known Node 24 seed-guard failure is **absent** on `b1fca214`.

On `c2cc4f8e` the single failure is `test/seed-guard.test.ts`: `assert.match(out, /# pass 0/)` vs the Node 24 spec reporter line `ℹ pass 0` (captured subprocess of live tests without cloud-api is 0 pass / 15 cancelled, as designed; only the TAP `#` vs `ℹ` regex is wrong). Classification: test/env, pre-existing on this SHA, not a product regression. Worktree removed after the run.

## 3. Canonical TCP pg 121 set (`b1fca214` only)

Throwaway TCP PostgreSQL 18.4 on `127.0.0.1:55790`, `RG_QA_PG_ROOT=/tmp/rg-qa-p2126f-canonical-pg`, user `rg_qa_p2126f`. `CLOUD_DB_DRIVER=pg`, `RG_QA_PG_ADMIN_URL` set (not written into evidence). `P2045_EVIDENCE_DIR` redirected under this evidence tree; `P2045_BYPASS_PORT=45773`, `P2045_PG_PORT=45775`. Command: `node --import tsx --test --test-concurrency=1` on the same 11 files as P2-126d:

- tests/acceptance/hold-retain-snapshot.test.ts
- tests/acceptance/p2-045/closure-matrix.test.ts
- tests/acceptance/p2-045/disassociation-bypass.test.ts
- tests/acceptance/p2-045/pg-path-cases.test.ts
- tests/acceptance/p2-054/p2048b-api.test.ts
- tests/acceptance/parent-enhanced/priority-negatives.test.ts
- tests/acceptance/parent-enhanced/t17-t23-protocol.test.ts
- tests/acceptance/parent-enhanced/t24-t29-resilience.test.ts
- tests/acceptance/priority-failures.test.ts
- tests/acceptance/t01-standard-single-child.test.ts
- tests/acceptance/t08-partial-pickup.test.ts

| SHA | passed | failed | skipped | cancelled / not-run | tests | start – end (America/Chicago, UTC-6) | exit |
|---|---|---|---|---|---|---|---|
| `b1fca214` | **121** | **0** | **0** | **0** | 121 | 03:28:47 – 03:28:59 | 0 |

PG cluster stopped and root removed after the run. p2048b jsonl defaulted to the pre-existing `evidence/test-runs/2026-10-09-p2-054/logs/` path; the new rows were copied here (`canonical-pg/p2048b/`) and the old path was reverted (not committed).

## Hygiene

Demo PIDs recorded read-only before (03:25:17 CST) and after (03:29:49 CST). Demo ports 5432/4000/3002/3003/5173/4100/3004 were not listening and were never touched. Pre-existing postgres pid 330135 on `127.0.0.1:55895` (`/tmp/pg-p2125s4-r`) was present before this task and was left unchanged. Throwaway ports 55480, 4185, 3185, 55790, 55791, 45773, 45775 were free after teardown. No leftover `/tmp/rg-qa-p2126f*` or control worktree. Secret scan with positive control: canary detected, then removed; PG URLs already `***`/`REDACTED`. Logs are `.txt`. package.json not churned. Disk matches `git ls-files` for this evidence tree at the evidence commit.
