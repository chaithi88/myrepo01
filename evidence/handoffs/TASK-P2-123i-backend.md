# TASK-P2-123i-backend — NF-20, NF-21, NF-19

P2-123i — NF-20 lock order, NF-21 same-key retries, NF-19 non-UUID 4xx
Recorded: 2026-11-12 18:47:23 CST
Worktree: /workspace/rideguard-wt-backend-P2-123i
Branch: task/P2-123i-nf19-20-21
Base main: 6d6d7da1ba8f97b73454242cd6277c488af41f5e (verified; equals local main at start)
Product fix: 25ec8806d10eebcad00dd69d90dc42429d015271
Evidence commit follows; see git log -1 for delivery SHA.

P2-123h remains paused (no WIP commit) at /workspace/rideguard-wt-backend-P2-123h on task/P2-123h-date-independence-sweep, HEAD e07165b2, with PAUSED.txt. Its throwaway pg 55380 was stopped on pause. Not resumed.

Started from Security candidates in evidence/test-runs/2026-11-07-p2-125s-security-recheck/ (FINDINGS-NF19-NF20-NF21.md and candidate-fixes/) and owned/verified the fix. No schema, migration, route, role, or contract changes. No tests/state-machine or QA acceptance edits.

Setup (CST, America/Chicago UTC-6):
- worktree from 6d6d7da1; plain npm ci 18:28:39–18:28:48 CST exit 0; packages/domain build exit 0 at 18:28:49 CST
- throwaway TCP pg 127.0.0.1:55390 started 18:28:49 CST (user rg_p2123i, /tmp/pg-p2123i, PostgreSQL 18.4). Fail-loud; not 5432 / rideguard_cloud.
- Cluster settings for races: max_connections=300, log_lock_waits=on, deadlock_timeout=1s (restarted 18:30:30 CST).
- Official probes use RG_QA_PG_DB_PREFIX=rg_sec_p2125s (required by tests/security/probe-db.mts). A first pg attempt at 18:32 with prefix rg_p2123i failed openCtx ("unexpected db name"); those logs are in before/prefix-misconfig/ and are not the official before-run.

================================================================================
NF-20 Medium — advisory student lock first
================================================================================
Product: both commit routes now pre-read student_id (unlocked), take lockStudentRelease, then the reservation row-lock UPDATE, matching return-to-class (dismissalService.ts:896 advisory, then reservation/visit_party writes). reserveRelease, reserveVisitRelease, and takeoverGuardianArrival were also reordered to advisory then visit-party row lock.

Lock-order audit (paths that take both the per-student advisory lock and a reservation or visit_party row lock):
- returnToClass: advisory FIRST, then UPDATE release_reservation and visit_party. Already correct.
- commitReservation (neutral POST /v1/release-reservations/:id/commit-consumption): WAS row lock then advisory. FIXED.
- commitConsumption (delegate POST /v1/delegations/:id/commit-consumption): WAS row lock then advisory. FIXED.
- reserveRelease and reserveVisitRelease: WERE visit-party then advisory. FIXED (advisory first).
- takeoverGuardianArrival: WAS visit-party then advisory. FIXED (advisory first).
- authorizeRelease / confirmPhysicalHandoff: advisory in guardInTx BEFORE the student_dismissal CAS UPDATE. No reservation row lock. Already advisory-first relative to their writes.
- recordDelegateVisitParty (QR validate): visit_party row lock only; no advisory. Unchanged.
- recordDriverVerification: visit_party locks only; no advisory. Unchanged.

Repro-first (existing Security probes, PROBE_EXPECT=fixed, N2=24 N3=12 STRESS=160):

Before (unmodified 6d6d7da1):
  sql.js  18:30:42–18:31:00 CST  races 16/16 pass; dlk2 0/24 5xx; dlk3 0/12 5xx; stress 0/160 5xx, 0 hangs, 0 invariant violations. Delegate 24x2 and 12x3: 0 5xx. Half-writes 0.
  PGlite  18:31:19–18:31:56 CST  races 16/16; same 0 5xx / 0 hangs / 0 violations. Delegate 0 5xx. Half-writes 0.
  TCP pg  official before 18:33:01–18:34:03 CST
    Neutral commit vs return-to-class: dlk2 4/24 rounds 5xx; dlk3 4/12 rounds 5xx; stress 14/160 rounds 5xx, 0 hangs, 0 invariant violations, 0 half-writes (state always release_authorized+commit or expected+invalidated).
    Delegate commit vs return-to-class: 8/24 (24x2) and 6/12 (12x3) rounds 5xx; 0 half-writes (invariants held on every round).

After (25ec8806):
  sql.js / PGlite / TCP pg: dlk2 0/24, dlk3 0/12, stress 0/160 5xx, 0 hangs, 0 invariant violations, 0 half-writes, 0 double releases.
  Delegate 24x2 and 12x3: 0/24 and 0/12 5xx, 0 half-writes.
  pg races 16/16 pass 18:39:27–18:39:50 CST; delegate pg 18:39:25–18:39:26 CST.

================================================================================
NF-21 Low — same-key concurrent retry
================================================================================
Product: POST /v1/visits/:visitId/driver-verifications uses createIdempotentInTx (verification insert + idempotency record in one transaction; beforeReplay re-runs assertDriverPersonBound). POST /v1/qr-presentations/validate uses completeIdempotentOrReplay (ON CONFLICT DO NOTHING, replay stored body). Nested db.transaction joins the outer tx (txScope).

Before (unmodified):
  sql.js 18:30:41 CST and PGlite 18:31:10–18:31:14 CST: 24/24 201/201, 1 row, 0 5xx, relabel=0.
  TCP pg 18:32:59–18:33:01 CST: 12/24 rounds 201/500 with 2 verification rows and 1 idempotency record; 12/24 clean 201/201; relabel=0, badPerson=0, replayMissing=0. FINDING.

After:
  sql.js, PGlite, TCP pg nf21-repro: 24/24 201/201, 1 row, 0 5xx, 0 duplicate rows (pg 18:39:20–18:39:22 CST).
  samekey matrix 8 routes x 24 rounds on pg 18:39:22–18:39:25 CST: driver-verifications and QR validate 0 5xx / 1 effect; also guardian-arrival, both reserve routes, guardian commit, hold, session start: 0 5xx, <=1 effect. Exit 0.

Remaining bare completeIdempotent sites (35; not swept): evidence/test-runs/2026-11-12-P2-123i-backend/completeIdempotent-sites.txt (file:line + per-site risk).

================================================================================
NF-19 Low — non-UUID POST path id is existing 4xx, not 500
================================================================================
Product: validate UUID shape at the service boundary and throw the same not-found code already used on a miss, before any uuid-column read:
  getDismissalScoped → 404 DISMISSAL_NOT_FOUND
  getVisitScoped → 404 VISIT_NOT_FOUND
  getSessionScoped → 404 SESSION_NOT_FOUND
  loadDelegation / reserveRelease / commitConsumption path id → 404 NOT_FOUND "Delegation not found" (sql.js E5/E17 code)
  loadSessionMode → 404 NOT_FOUND "Session not found"
  takeoverGuardianArrival → 404 NOT_FOUND "Visit not found" (before visit_party lock)
No new error codes. sql.js behavior unchanged (still 404/NOT_FOUND on E5).

Affected POST routes in the Security E17/E5 matrix (and the codes used):
  POST /v1/delegations/:delegationId/reserve-release          404 NOT_FOUND (was 500 on pglite/pg; E5 + E17)
  POST /v1/delegations/:delegationId/commit-consumption       422 VALIDATION on bad body reservationId; 404 NOT_FOUND on bad path id
  POST /v1/delegations/:delegationId/revoke                   404 NOT_FOUND (already had assertDelegationId)
  POST /v1/release-reservations/:reservationId/commit-consumption  404 RESERVATION_UNKNOWN (already isUuid)
  POST /v1/visits/:visitId/students/:studentId/reserve-release 404 NOT_FOUND (already isUuid on visitId)
  POST /v1/visits/:visitId/guardian-takeover                  404 NOT_FOUND
  POST /v1/visits/:visitId/driver-verifications               404 VISIT_NOT_FOUND
  POST /v1/dismissals/:dismissalId/handoff                    404 DISMISSAL_NOT_FOUND
  POST /v1/dismissals/:dismissalId/confirm-physical-handoff   404 DISMISSAL_NOT_FOUND
  POST /v1/dismissals/:dismissalId/return-to-class            404 DISMISSAL_NOT_FOUND
  GET  /v1/delegations/:delegationId                          404 NOT_FOUND (already assertDelegationId; in E17)

Other POST routes that take a path id and now inherit the scoped-getter checks (sessions start/close/reopen, other visit/dismissal POSTs). Batch, invitation, exception, import, claim, and pickup-plan path-id POSTs were not in the E17 matrix and were not separately swept.

OBS-9 (Info, not in this task): UPPER-CASE reservationId on the neutral commit still succeeds on pglite/pg (uuid folds case) and is 404 RESERVATION_UNKNOWN on sql.js. Left unchanged so we do not alter accepted uppercase-UUID behavior on pg. E7 still records this as FINDING (exit 3) on pglite/pg; NF-19 lines are PASS.

Repro-first:
  sql.js before 18:30:39–18:30:41 CST: E5 404/NOT_FOUND, E17 0 5xx, 18/18 pass.
  PGlite before 18:31:00–18:31:10 and pg official before 18:32:56–18:32:59: E5 500/INTERNAL; E17 500 on delegations/dismissals/visits not-a-uuid (and SQL-injection ids); 0 writes.
  After final NF-19 guards (elines rerun 18:40:42–18:40:57 CST): sql.js 18/18; pglite/pg E5 404/NOT_FOUND and E17 0 5xx on every bad id (PASS). Only remaining FINDING is OBS-9.

================================================================================
Suites, regressions, tsc, contracts
================================================================================
Full default sql.js + PGlite cloud-api suites, 87 files in chunks of 3, 18:41:31–18:43:16 CST:
  1486 tests, 1485 pass, 0 fail, 1 skip, 0 cancelled.
cloud-api tsc --noEmit: exit 0 (18:37:42 and again 18:41:18 CST after the last NF-19 guards).
packages/contracts test: passed=253 failed=0 (18:41:18 CST).

Security regressions after the fix, all 3 drivers, exit 0:
  NF-14 replay/race 5/5 (sqljs 18:43:20, pglite 18:43:21, pg 18:43:26 CST), including same-key 24x2 / 12x3 all 201.
  P2-123e RTC-first and mixed races 5/5 (pg 18:43:38–18:43:41 CST), 0 5xx, 0 writes after RTC.
  NF-18 oracle VERBATIM 24/24 (sqljs 18:44:20, pglite 18:45:48, pg 18:46:35 CST), 0 5xx. Pre-existing NEW-STRAND-HOLD / P2-123d oracle drift on HOLD/RET-C/OTHER is unchanged (fail-closed, documented in the probe).

tests/state-machine: NO EDITS. QA acceptance tests: NO EDITS.

## QA-owned paths
- tests/state-machine: NO EDITS.
- QA acceptance tests: NO EDITS.

## Product
No schema, migration, route, role, or contract changes. Product edits are limited to
services/cloud-api/src/routes/register.ts, authorizationProtocolService.ts,
guardianArrivalService.ts, dismissalService.ts, visitService.ts, and sessionService.ts.

## Delivery
Local only; no push or merge. P2-123h stays paused until the Coordinator says to resume.
