# P2-126b execution — Nov 12 resume; partial verification, NOT full acceptance

Resume recorded 2026-11-12T17:07:51.613546-06:00 (America/Chicago, UTC-6). The box rebooted around 2:50 PM CT; prior throwaway PostgreSQL 55626 and QA APIs were gone. This resume used a new cluster 127.0.0.1:55712, root `/tmp/rg-qa-p2126b-r2-pg`, user `rg_qa_p2126b_r2`. Demo ports 5432/4000/3002/3003/5173 (and 4100/3004) were not listening at resume start; they were never touched. DevOps restore may change those PIDs later.

Product: `a2227ecbba1d5aea01d3ef415f5814274649d19a` unchanged. Branch `task/P2-126-qa`. No push, no history rewrite, no product-path edits.

## Outcome (authoritative current)

- Primary plan groups (authoritative current rows): **217 passed, 1 failed, 1 skipped, 11 not-run** (230). See GROUP-COUNTS-RESUME.md and effective-primary-case-matrix-resume-2026-11-12.json.
- Sole primary failure: **RF5-crossproduct-consumed-verification-fresh**. P2-120d required a consumed-grant verification refusal; implemented path returns 201 and inserts `driver_verification` after return-to-class. Downstream reserve/commit/handoff/physical stay refused. Not an established release bypass; oracle not weakened. Owner Architect+Backend. Repro: rulings-official-resume-rerun in commands.jsonl, filter the case id. Finding JSON in that evidence directory.
- P2-120d O2-expired: lazy expiry on the refused old reserve is permitted bookkeeping (cite ruling 1). Official resume rerun passed: takeover 200, old reserve 409 VISIT_MISMATCH, history kept, no revival, only allowed state/version clock fields changed.
- RTC same-party reauth and O2-takeover→guardian (supported A/B) passed. Different new delegate: Q-RTC1 pending; asserted current 409 VISIT_PARTY_CONFLICT fail-closed only, not approved policy.
- RF5: 21 required cells executed (20 passed, 1 failed); 106 covered-by-E-line and 50 N/A recorded individually and not counted as extra executed passes.

## Canonical reconciliation

**121/0 is supported**, not retracted. Initial Nov 7 115/6 is preserved. Official Nov 7 121/0 and official Nov 12 resume 121/0 (17:04:32–17:04:44 CT, exit 0, actual migrate.mjs including 0019, PostgreSQL 18.4 127.0.0.1:55712) agree. Details: CANONICAL-RECONCILIATION.md, CANONICAL-RECONCILIATION-RESUME.md.

## Legacy official suites (Nov 7 preserved; Nov 12 confirmation)

| Suite | Nov 7 official | Nov 12 resume | Notes |
|---|---|---|---|
| p2-088q guardian | 11/0 | 11/0 | Q1/Q5/Q8 fixture repairs; oracles preserved |
| handoff-r1-r2 | 7/0 | 7/0 | R1-a/b, R2-c/d/e; oracles preserved |
| p2-108f QR | 10 passed, 2 superseded skips | 10 passed, 2 superseded skips | F1/F3/F9/F10 current cases; F9/F10 historical topology skipped with citations |

As-is Nov 7 failures remain preserved and are not declared green.

## RCC real-API (item 4d)

Rerun against product **a2227ecb** with a temporary overlay of four test files from main **2ffe0a2a / 5e4537d1** (origin ac4fdb22, P2-124b fixture repairs). Overlay manifest: rcc-p2124b-overlay/MANIFEST.json. Files were reverted after the suite. OpenAPI/P2-120c was not overlaid.

Result: **11 files, 77 leaf tests, 77 passed / 0 failed**. Previously on a2227ecb fixtures without P2-124b, P2-126 reported 80 passed / 7 failed. The seven historically failing files (p2048c, p2096, p2118r, p2118r2) pass with the 124b fixtures. Per-file TCP proofs in rcc-realapi-resume/matrix.json.

## Item 2 — main SHA comparison

See MAIN-SHA-DIFF.md. No runtime product differences in services, apps src, database, infra, or domain packages. Four RCC real-API tests plus docs/evidence. Contract OpenAPI and validate-schemas.mjs differ via P2-120c prose ("docs/contracts only, no behavior change") and were **not** treated as a clean tests/docs-only tip; they were not overlaid.

## Environment

Fresh `npm ci` and prebuilds of domain, api-client, device-adapters, ui, then cloud-api, all exit 0. Closed-port control against 127.0.0.1:55713: migrate.mjs exit 1, ECONNREFUSED, no sqljs/PGlite fallback keywords. Engine proof: PostgreSQL 18.4, inet 127.0.0.1/32 port 55712. AUTH_MODE=signed-synthetic. Explicit QA API URLs. Inherited RG_QA_PG_* unset by run.py. School timezone America/Chicago; clock not frozen. First Nov 12 rulings official-resume preserved 26 passed / 2 failed (stale hardcoded port 55626 plus consumed-verification); harness then asserted the live admin URL port; official rerun 27/1.

## Group counts (authoritative current primary)

| Plan group | Passed | Failed | Skipped | Not-run |
|---|---:|---:|---:|---:|
| ENV | 4 | 0 | 0 | 2 |
| Q3 | 6 | 0 | 0 | 0 |
| O2-A | 7 | 0 | 0 | 0 |
| O2-B | 10 | 0 | 0 | 0 |
| Q5-A | 4 | 0 | 0 | 0 |
| Q5-B | 4 | 0 | 0 | 1 |
| C1-A | 2 | 0 | 0 | 0 |
| C1-B | 8 | 0 | 0 | 0 |
| RF5 | 97 | 1 | 0 | 0 |
| PF2-A | 2 | 0 | 0 | 1 |
| PF2-B | 10 | 0 | 0 | 1 |
| NF14 | 5 | 0 | 0 | 1 |
| SESSION | 3 | 0 | 0 | 0 |
| REOPEN | 11 | 0 | 0 | 0 |
| RTC-A | 10 | 0 | 0 | 1 |
| RTC-B | 6 | 0 | 0 | 1 |
| ACCOUNT | 1 | 0 | 0 | 0 |
| DISPOSITION | 4 | 0 | 0 | 2 |
| NF18 | 9 | 0 | 0 | 0 |
| REG-DELEGATE | 6 | 0 | 0 | 0 |
| REG-STANDARD | 8 | 0 | 1 | 1 |

Authoritative current primary rows only (O2-expired historical id is retained in the matrix as superseded by O2-expired-P2120d-permitted-clock-bookkeeping, not double-counted). Nov 12 official rulings rerun overlaid for those case ids. Supplemental suites are separate.



## Open dependencies

NF14 Security closure gate still missing (prep only; Security alone closes). Q-RTC1 pending. PF2 guardian-on-foot and person-specific authorized_driver still pending. Other not-run blockers in DEPENDENCIES.md. QUESTIONS.md lists exact parent questions; no peer messages were sent.

## Evidence and hygiene

Commands, CT timestamps with offset, DB, and paths: commands.jsonl, setup-record-resume-2026-11-12.json. Initial failures and official reruns are separate. Secret scan with positive controls ran before teardown. Demo PID/listener snapshots are read-only at resume start and after cleanup. Nov 7 p2048b run-churn was copied to run-churn-resume/ then the tracked original was restored.
