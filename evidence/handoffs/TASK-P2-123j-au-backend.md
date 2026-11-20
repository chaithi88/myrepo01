# TASK-P2-123j-au-backend — AU-1 / AU-2

P2-123j Step B — additive same-transaction success `audit_event` coverage (P2-120f items 7–12, 13–14 by non-change).
Recorded: 2026-11-20 03:10:15 CST (America/Chicago UTC-6)
Worktree: /workspace/rideguard-wt-backend-P2-123j
Branch: task/P2-123j-au (on top of Step A `task/P2-123j-nf22-nf23`, no rebase; local main still e5b5bc3f)
Base main: e5b5bc3fd31b48c88b12cb91793cdb517b2cbadf
Step A tip (parent of the first AU commit): c1ccd7a648c8c755292c793a9843d9acbbb97758
Failing tests: c6a740c014b45fa6140484dfd3c213e997a6f3bc (2026-11-20 03:01:50 CST)
Product fix: 38f8cc1a89a5b726a3b0986b937dbad2edd92616 (2026-11-20 03:02:10 CST)
Evidence commit follows; see git log -1 for delivery SHA.

Resumed from the Nov 12 uncommitted AU WIP (stashed 02:51:13 CST, restored 02:59:05 CST onto this branch and reviewed before use). The WIP already matched P2-120f items 8–12; this tip adds the required pg races (expire vs accept/approve, revoke vs commit, duplicate-event checks) and follows repro-first (failing tests committed, then the fix). Type-only `DelegationRow.version` was already on the Step A tip (3f6981a7), so the stash's one-line claimPresentationService change was a no-op.

No schema, migration, route, role, or contract changes. GET /audit-events visibility unchanged. No tests/state-machine or QA acceptance edits. No retention, purge, outbox events, new audit columns, or `expired_at`. No audit rows for refusals or `already_committed`. Local only, synthetic data only, throwaway TCP pg 127.0.0.1:55410 (PostgreSQL 18.4). Demo ports and rideguard_cloud not used. AR-1/2/3 held until Security rules.

================================================================================
P2-120f Backend implementation list (14 items)
================================================================================
HOLD (AR-1/2/3, until Security rules):
  1. Pre-DB authorizationRevision validation (422 VALIDATION) on POST /v1/visits/:visitId/driver-verifications
  2. Return the matched party from assertDriverPersonBound
  3. Same-tx 409 STALE_AUTHORIZATION compare for a sent revision on a delegate party
  4. Store the server revision (delegate) or 0 (guardian)
  5. No other change to route order / role gate / idempotency / handoff compare
  6. Optional driver_verification.recorded after_state — not done (optional; AR held)

DONE:
  7. NF-22 revoke CAS + already_committed (prerequisite for 8) — product 8e7fee31 on this branch; live rerun in TASK-P2-123j-nf-backend.md
  8. delegation.revoked — same tx, only after the NF-22 UPDATE changes === 1; reason = trimmed request reason; no row for already_committed or refusals
  9. delegation.created — same createDelegation transaction after the claim insert; contracted after_state keys only; never name/contact/token/hash/claim id; replay does not re-enter
  10. delegation.expired — lazyExpireDelegation wraps CAS + INSERT in db.transaction (joins the caller tx); INSERT only when changes === 1; actor_id=system-lazy-expire; a 409 that rolls back the caller also rolls back the flip and the audit row
  11. Delegation-route release.reserve / release.commit — reuse auditRelease after the INSERT / guarded reservation UPDATE; route:'delegation'; replays and lost races write nothing
  12. guardian_invitation.expired — expireOpenInvitations is one transaction: SELECT overdue open rows, then per-row CAS UPDATE + audit only when changes === 1; never note/permissions/accept_token_hash/guardian_user_id; sweep placement unchanged (approve in-tx; deny/accept pre-check)

N/A (required non-change, observed):
  13. GET /v1/audit-events was not changed (Q-AUD-READ remains OPEN). New success rows are visible to the same read roles as every other success row.
  14. Not added: retention, deletion, purge, cleanup jobs, migration DELETEs, refusal audit rows, outbox events, new audit_event columns, or an expired_at column.

================================================================================
Product
================================================================================
- services/cloud-api/src/util/auditEvent.ts — insertSuccessAuditEvent (outcome=success, no new columns)
- delegationService.ts — created / revoked / expired as above
- authorizationProtocolService.ts — delegation-route reserve/commit auditRelease calls
- guardianService.ts — per-row invitation expiry CAS + audit

================================================================================
Tests (repro-first, all three drivers; races on pg)
================================================================================
New: services/cloud-api/test/audit-coverage-p2-123j.test.ts
Adjusted: invitation-expiry-p2-104.test.ts, invitation-decide-atomic-p2-107.test.ts (expiry audit is expected; refusals still write no non-expiry audit).

Before (product = Step A tip c1ccd7a6 / 3f6981a7, tests uncommitted then committed as c6a740c0):
  sql.js+PGlite only  03:01:29–03:01:34 CST  70 tests, 46 pass, 24 fail
  3-driver (RG_TEST_TCP_PG=1, throwaway 55410)  03:01:42–03:01:50 CST  105 tests, 69 pass, 36 fail
  Official before: 36 failing assertions of the new coverage (created/revoked/expired/release audits and the new races). "refused create writes no audit" already passed at baseline.

After (38f8cc1a):
  3-driver  03:02:02–03:02:10 CST  105 tests, 105 pass, 0 fail, EXIT 0

Race tallies (after):
  Concurrent expire vs accept/approve: pg 12+12 rounds, sql.js/PGlite 4+4; every round 409 INVITATION_EXPIRED, exactly one guardian_invitation.expired, state=expired version=2, decided_at unset, no 5xx.
  Concurrent revoke vs commit: sql.js 6/6, PGlite 6/6, pg 20/20 this run were revoke=200/confirmed, commit=409, state=revoked, revokedAudits=1, commitAudits=0 (no 5xx, no double events, no commit audit on a revoked grant). Commit-wins + already_committed with zero revoke audit is covered sequentially in the same file (commit then revoke → already_committed, staffAlertRecommended, 0 delegation.revoked rows, 1 release.commit).
  Duplicate-event: 10 concurrent GET first-touch readers → exactly one delegation.expired; two concurrent expireOpenInvitations → exactly one invitation expiry audit.

================================================================================
Full suites, regressions, tsc, contracts
================================================================================
Owned tsc (domain, device-adapters, cloud-api) 03:02:41–03:02:43 CST EXIT 0.
packages/contracts npm test 03:02:43 CST passed=255 failed=0. No contract edits.

Full default sql.js + PGlite suites, 88 cloud-api files in chunks of 3, plus domain and device-adapters, 03:02:54–03:04:54 CST:
  TOTAL tests=1548 pass=1539 fail=8 skip=1 cancelled=0
  The 8 fails are pre-existing and out of scope (P2-123h date-independence, still paused): event-payloads-p2-042b (6) and pg-path-fixes-p2-042g (2) hit SESSION_DATE_ACTIVE / expectedVersion on session close/reopen/hold-close. Reproduced identically in isolation on this tip and on pre-AU 3f6981a7 (same 6+2). The other four files in those chunks pass in isolation. Not caused by AU-1/AU-2.

Security regressions (PROBE_EXPECT=fixed, prefix rg_sec_p2125s, 03:05:59–03:09:58 CST), all EXIT 0:
  NF-14  5/5 sql.js, PGlite, pg
  NF-18  verbatim oracle 24/24 all three drivers, 0 5xx
  NF-21  repro 1/1 all three drivers
  P2-123e races 5/5 all three drivers, 0 5xx
  NF-20 delegate 2/2 and NF-20 races 16/16 all three drivers; pg dlk2 0/24 5xx, dlk3 0/12 5xx, stress 0/160 5xx, 0 hangs

================================================================================
Environment / teardown
================================================================================
Throwaway TCP pg 127.0.0.1:55410 started 02:52:52 CST for Step A and reused for Step B. Torn down after this handoff. Worktree node_modules removed after the evidence commit. AU WIP also snapshotted at /workspace/P2-123j-AU-WIP-2026-11-20/ (not in git). Nov 12 untracked evidence left on disk, not part of this tip.
QA-owned tests/state-machine: NONE edited.
P2-123h remains paused; not resumed.
