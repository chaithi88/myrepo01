# TASK-P2-123h-backend — PARTIAL date-independence (today's two SESSION_DATE_ACTIVE failures)

TEST-ONLY. Recorded: 2026-11-20 CST (America/Chicago UTC-6)
Worktree: /workspace/rideguard-wt-backend-P2-123h
Branch: task/P2-123h-date-independence-sweep
Base / recorded local main tip: `23f16cb219083d3c7b4b0973dde07f507a738051`
  Recreated/reset onto this tip 2026-11-20 03:13:04–03:13:05 CST (branch had no unique commits; PAUSED.txt deleted).
Test-only commit: `3637b2a350693980bb6b53c898fa294714f4035a` (2026-11-20 03:25:17 CST)
Evidence commit: `06225af92043b5968f024bba6a63e30165edda21` (2026-11-20 03:25:17 CST)
SHA appendix: this commit fills the recorded SHAs in the handoff and SUMMARY.

This is a **partial** handoff. Coordinator narrowed the live task to the two files that fail today because 2026-11-20 equals `SEED_SCHOOL_DATE`. The rest of the Backend-owned inventory from TASK-P2-123f.md and TASK-P2-123g-qa.md, plus inventory-missed schoolDate/session date literals, is **deferred** (uncommitted sweep edits were reverted and are not in this tip).

No product, seed, tests/state-machine, QA, or edge edits. No contract, route, role, or migration changes. Local only; synthetic data only. Demo ports and rideguard_cloud not used. No throwaway TCP pg was started (both files already run sql.js + PGlite only; 042g does not cover pg; no pg matrix was added).

================================================================================
The two files fixed
================================================================================

Pattern (same as P2-123f/g): import `SEED_SCHOOL_DATE`; UTC date-only `schoolDateOffset(days)`; `SESSION_DATE = schoolDateOffset(1)` so POST /v1/sessions does not 409 `SESSION_DATE_ACTIVE` when the seed date is the former literal. Assertions unchanged.

| File | Old schoolDate | New | Drivers | Before (CST) | After (CST) |
|---|---|---|---|---|---|
| services/cloud-api/test/event-payloads-p2-042b.test.ts | `2026-11-20` | `schoolDateOffset(1)` (= `2026-11-21` today) | sql.js, PGlite (no pg) | 03:13:12–03:13:15, 12 tests, 6 pass, 6 fail, EXIT 1 | 03:13:49–03:13:52, 12/12/0, EXIT 0 |
| services/cloud-api/test/pg-path-fixes-p2-042g.test.ts | `2026-11-20` | `schoolDateOffset(1)` (= `2026-11-21` today) | sql.js, PGlite (no pg) | 03:13:15–03:13:18, 12 tests, 10 pass, 2 fail, EXIT 1 | 03:13:52–03:13:55, 12/12/0, EXIT 0 |

042b failures were session.closed, session.reopened, and the validator-is-strict cascade on both drivers. 042g failures were "hold with named staff… then close" on both drivers.

Logs: `evidence/test-runs/2026-11-20-P2-123h-backend/before/` and `after/`.

================================================================================
Full suites and tsc
================================================================================

Owned tsc (`tsc -p tsconfig.json --noEmit`) EXIT 0:
- cloud-api 03:22:12–03:22:13 CST
- domain 03:23:50–03:23:51 CST
- device-adapters 03:23:51 CST (and with the official test rerun 03:24:07–03:24:09 CST)

Full sql.js + PGlite suites + domain + device-adapters: **1548 tests, 1547 pass, 0 fail, 1 skip**
- cloud-api `test/*.test.ts` 03:22:12–03:23:17 CST: 1504 tests, 1503 pass, 0 fail, 1 skip, EXIT 0
- domain (`tests/state-machine`) 03:23:50–03:23:51 CST: 25 tests, 25 pass, 0 fail, EXIT 0
- device-adapters official after `npm run build -w @rideguard/device-adapters` 03:24:07–03:24:09 CST: 19 tests, 19 pass, 0 fail, EXIT 0

The first device-adapters attempt (03:23:51–03:23:52 CST) was 13 pass / 1 fail (`MODULE_NOT_FOUND` for `dist/index.js` on `scenario.test.ts`). That is an environment miss, not a product or date failure. Official rerun after the package build is 19/19.

This is the same 1548-test envelope as P2-123j AU, now with the previous 8 SESSION_DATE_ACTIVE failures gone.

================================================================================
Deferred (not in this tip)
================================================================================

Backend-owned inventory still pending, nearest-expiring first (042b/042g done):
- 2026-11-30 past-owner-approval-p2-048d
- 2026-12-01 deactivated-owner-reviewer-p2-050e; delegation-create-atomic-p2-110; delegation-claim-token-cleanup/idempotency-p2-105b; pg-iso-dto-p2-103
- 2027-11-03 hold-staff-id-p2-061b
- Already-passing still in scope: disposition-order-r2-p2-094; disposition-incomplete-details-rg016-p2-094; api.test.ts; pglite-store-w1-022; role-gates-w1-023; observations-w1-006; delegate-pass-invalid-null-p2-094
- KEEP (comments only when the sweep resumes): session-date-validation-p2-066 (invalid dates, leap day `2028-02-29`, calendar boundaries `2026-01-31`/`2026-12-31`); delegate-pass-timezone-p2-094 (timezone- and DST-fixed instants including `2027-03-14`); `2026-01-01` relationship/invitation `effective_from` / `accepted_at`; `2099-12-01` far-future window ends; sentinels such as `2000-01-01` / `2001-01-01T` expired/invalid stamps

Inventory-missed Backend-owned schoolDate/session literals (grep during this resume; deferred): classroom-assignment-p2-030a; live-freshness-w1-017; media-url-sec010-p2-027; rcc-gaps-w1-012; sse-live-read-roles-p2-021b; session-recovery-p2-123d (including a `2027-01-${day}` race template); security-fixes-p2-086; guardian-arrival-p2-077 (`2026-12-20` STANDARD session date only); invitation-import-iso-p2-104; authorization-protocol-p2-004 (`2026-12-03` session insert); qr-validate-visit-binding-p2-112b / visitid-case-p2-112c; guardian-reserve-commit-p2-088 (session dates `2026-11-05`/`2026-12-01`/`2026-12-02`; keep 2000-01-01 sentinels); delegation-dto-time-p2-094; dateSeq/day month templates that collide when the seed falls in that month: close-ack-cap-p2-065, dismissal-hold-detail-p2-050b, dismissal-row-count-p2-058, eligible-owners-p2-048f, exception-rowcount-p2-061, lock-batch-disassociated-p2-099, retain-staff-audit-txn-p2-050d, security-fixes-p2-056, session-rowcount-p2-073, stage-batch-validation-p2-103, visit-resolve-atomicity-p2-042f.

`disassoc-owner-p2-048b` already uses `SEED_SCHOOL_DATE` (closes the seeded session first); leave as-is when the sweep resumes.

================================================================================
QA / edge / acceptance / security / state-machine — listed only, not edited
================================================================================

- tests/acceptance/t01-standard-single-child.test.ts `2026-09-17`
- tests/acceptance/p2-045/disassociation-bypass.test.ts `2026-12-20`
- tests/acceptance/p2-045/pg-path-cases (already QA-fixed in P2-123g)
- tests/acceptance/priority-failures.test.ts `2026-10-05`, `2026-10-06`
- tests/security/ab-pd-12-csrf-delegation.test.ts `2099-01-01`
- services/edge/test/http-server.test.ts and signed-token-smoke.ts `2026-09-17`
- tests/state-machine (owned by domain; not edited)

Do not touch locked QA worktree `task/P2-123h-qa`.

================================================================================
P2-123j leftover check (delete was not performed)
================================================================================

Checked, then left in place, because the rule was to delete `P2-123j-AU-WIP-2026-11-20.patch` and `evidence/test-runs/2026-11-12-P2-123j-backend/` from the P2-123j worktree **only if both** are committed in `4c66664f` or durable in `/workspace/P2-123j-AU-WIP-2026-11-20/`.

- Neither path is in commit `4c66664f`.
- The patch is durable as `/workspace/P2-123j-AU-WIP-2026-11-20/AU-WIP.patch` (the untracked worktree copy is still at `/workspace/rideguard-wt-backend-P2-123j/P2-123j-AU-WIP-2026-11-20.patch`).
- The Nov 12 evidence directory is still in the P2-123j worktree and is **not** in `4c66664f` and **not** in the durable WIP directory.

================================================================================
Teardown
================================================================================

No own throwaway pg or /tmp cluster was started for this partial. Credential scan of evidence (this directory and the handoff) found no secrets, live URLs, or credentials. Worktree `node_modules` removed after the evidence commit.
