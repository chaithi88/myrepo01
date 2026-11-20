# TASK-P2-123j-nf-backend — NF-22 and NF-23

P2-123j Step A — NF-22 revoke CAS + already_committed; NF-23 transactional presentation mint.
Recorded: 2026-11-20 02:57:50 CST (America/Chicago UTC-6)
Worktree: /workspace/rideguard-wt-backend-P2-123j
Branch: task/P2-123j-nf22-nf23 (clean of AU work; AU WIP is in stash@{0} "P2-123j AU WIP safeguarded 2026-11-20 CST" and /workspace/P2-123j-AU-WIP-2026-11-20/)
Base main: e5b5bc3fd31b48c88b12cb91793cdb517b2cbadf (verified live; still the tip of local /workspace/rideguard main)
Product (NF-22/NF-23): 8e7fee31e1d4b43f201eb79749aa7243f6665723 (2026-11-12 18:58:21 CST; parent is the base above)
Type-only follow-up: 3f6981a7b9ee129e3a29bb1638b5866e55d8e1d3 (2026-11-20 02:56:02 CST) — add `version` to claimPresentationService's local DelegationRow so tsc accepts the locked row passed to lazyExpireDelegation. SELECT * already returned the column. No runtime, schema, route, role, or contract change.
Evidence commit follows; see git log -1 for delivery SHA.

Resume: work stopped 2026-11-13 after a usage outage. Live inspection 2026-11-20 02:50 CST confirmed the branch and SHAs above, plus uncommitted AU source/tests (also auditEvent.ts and audit-coverage-p2-123j.test.ts, not only the two invitation tests) and leftover own throwaway pg on 127.0.0.1:55400 (/tmp/pg-p2123j). AU work was snapshotted and stashed 02:51:13 CST before any Step A rerun. Own leftover pg 55400 was stopped and /tmp/p2123j + /tmp/pg-p2123j removed 02:51:23 CST. A leftover Security postgres previously seen on 55893 was not touched. Demo ports and rideguard_cloud were not used. Local only, synthetic data only. No tests/state-machine or QA acceptance edits. No push/merge.

This tip is for Security recheck of NF-22/NF-23 while AU-1/AU-2 continues on a follow-on branch.

================================================================================
NF-22 — revoke CAS + already_committed (spec 05:26)
================================================================================
Product (already at 8e7fee31, delegationService.ts): lock the delegation row, decideRevoke before the version check, and require exactly one updated active row (`AND state = 'active'` plus row-count). If commit already won, return OpenAPI `already_committed` with `staffAlertRecommended` (and `alreadyCommittedRelease`), never a false confirmed 200.

Contracts gap: none. Spec 05 already-committed is already contracted:
- packages/contracts/openapi/openapi.yaml `RevokeDelegationResponse.revocationStatus` enum `[confirmed, already_committed, pending_unknown]`, plus `alreadyCommittedRelease` and `staffAlertRecommended`
- packages/contracts/events/delegation-revoked.payload.schema.json same enum
- revoke operation description already documents serialization against release commit
No contract edits in this task.

Repro and fix tests (live, 2026-11-20 CST), tests/security/p2-125s2/p2-125s2-authz-revision.test.mts, PROBE_EXPECT=fixed. Probe file-level exit 1 is process.exitCode=3 from known open T6/T7/T8 findings (forged / malformed authorizationRevision), present before and after, out of scope. NF-22 itself is the T10 / finding('NF22') line.

Before (unmodified e5b5bc3f, worktree /workspace/rideguard-wt-backend-P2-123j-nf-before):
  sql.js  02:56:48–02:56:49 CST  NF22 48 pairs, 0 lost-update, PASS (single-threaded; race does not reproduce)
  PGlite  02:56:49–02:56:55 CST  NF22 48 pairs, 0 lost-update, PASS
  TCP pg  02:56:26–02:56:30 CST  NF22 120 pairs (N=30 × 4 modes): 6 lost-update responses (false 200/confirmed while the grant ended consumed). FINDING. T10: 0 5xx, 0 commit on a revoked grant.

After (8e7fee31; type-only 3f6981a7 does not change runtime):
  sql.js  02:53:24–02:53:25 CST  NF22 48 pairs, 0 lost-update, PASS. already_committed vs commit win: 6 (route D) + 6 (route P).
  PGlite  02:53:33–02:53:39 CST  NF22 48 pairs, 0 lost-update, PASS. already_committed: 6 + 6.
  TCP pg  02:53:45–02:53:47 CST  NF22 120 pairs, 0 lost-update, PASS. T10: 0 5xx, 0 commit on a revoked grant. already_committed when commit won: 3 (route D) + 9 (route P).

p2-004 (sql.js, CLOUD_DB_DRIVER unset) 02:55:13–02:55:14 CST: 2/2 pass, including "commit-before-revoke returns already_committed + staff alert". A first attempt that still had CLOUD_DB_DRIVER=pg from the nf23 runner failed closed (no CLOUD_DATABASE_URL; no demo DB touch); log kept in after/env-misconfig/.

Nov 12 historical before (same probes on the same base) also showed the pg-only lost-update (2/120 that day; count is racy). Live 2026-11-20 rerun is the official before/after.

================================================================================
NF-23 — transactional presentation mint (spec 05:18)
================================================================================
Product (already at 8e7fee31, claimPresentationService.ts): mint or renew in one transaction under a delegation row lock; invalidate prior presentations; next key_version; re-check eligibility after the lock. One live row, unique key_version. No schema/migration.

Repro and fix tests: tests/security/p2-125s2/p2-125s2-lazy-expiry-claims.test.mts (B6 / finding('NF23'), 6 rounds × 12 parallel mints) plus private /tmp/p2123j/nf23-refuse.mts (sequential replacement leaves prior QR_EXPIRED; concurrent mints leave one valid opaque). Probe file-level exit 1 is known open A1/A2/B2/B4/B5/B7/B9 findings, out of scope (AU follows in Step B). NF-23 itself is the concurrent-mint line.

Before (e5b5bc3f):
  sql.js  lazy 02:56:55–02:57:02 CST  NF23 PASS live=1,1,1,1,1,1 dups 0/6; nf23-refuse 02:57:17 CST live=1 stillValid=1 5xx=false
  PGlite  lazy 02:57:02–02:57:17 CST  NF23 PASS live=1×6 dups 0/6; nf23-refuse 02:57:17–02:57:19 CST live=1 stillValid=1
  TCP pg  lazy 02:56:30–02:56:39 CST  NF23 FINDING live=12,12,12,12,12,12 dups 6/6; nf23-refuse 02:57:19–02:57:20 CST minted=12 live=7 stillValid=7 5xx=false

After (8e7fee31):
  sql.js  lazy 02:53:52–02:53:58 CST  NF23 PASS live=1×6 dups 0/6; nf23-refuse 02:54:51–02:54:52 CST live=1 stillValid=1 5xx=false
  PGlite  lazy 02:53:58–02:54:14 CST  NF23 PASS live=1×6 dups 0/6; nf23-refuse 02:54:52–02:54:55 CST live=1 stillValid=1
  TCP pg  lazy 02:54:14–02:54:25 CST  NF23 PASS live=1,1,1,1,1,1 dups 0/6; nf23-refuse 02:54:55 CST minted=12 live=1 stillValid=1 5xx=false

================================================================================
tsc and contracts
================================================================================
cloud-api tsc --noEmit at 8e7fee31 (02:55:14–02:55:15 CST): FAIL — DelegationRow missing `version` when calling lazyExpireDelegation (same error already in Nov 12 owned-packages.log, unfixed at the outage).
After type-only 3f6981a7 (dirty tree then committed): npm run typecheck -w @rideguard/domain, device-adapters, and cloud-api, 02:55:59–02:56:02 CST, EXIT 0.
Root `npm run typecheck` still fails in services/edge on pre-existing missing @rideguard/api-client / device-adapters modules. Out of scope; unchanged by this tip.

packages/contracts `npm test` 02:55:15–02:55:16 CST: passed=255 failed=0, EXIT 0.

================================================================================
Environment, constraints, leftovers
================================================================================
Fresh throwaway TCP pg 127.0.0.1:55410 started 02:52:52 CST (user rg_p2123j, /tmp/pg-p2123j, PostgreSQL 18.4, fail-loud). Not 5432 / rideguard_cloud. Prefix rg_sec_p2125s2 for 125s2 probes. Private runner /tmp/p2123j/run-leg.sh (does not use tests/security/tools/run-leg.sh).
Inodes/disk at inspection: disk ~25% (~96G free), inodes healthy. Nov 12 untracked evidence left on disk (not part of this tip).
P2-123h remains paused; not resumed.
Throwaway pg 55410 and worktree node_modules are still up for Step B (AU-1/AU-2). Teardown, credential scan of the AU evidence, and node_modules removal happen after the AU handoff. The before worktree at e5b5bc3f can be removed after this tip is recorded.
QA-owned tests/state-machine: NONE edited.
