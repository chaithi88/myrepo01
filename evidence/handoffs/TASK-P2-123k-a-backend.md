# TASK-P2-123k-a-backend — AR-1/2/3, C1/C3/C5/C8/C11/C13, OBS-10

P2-123k slice 123k-a (P2-120g items 1–3, plus P2-120f items 1–5 and OBS-10).
Recorded: 2026-11-20 (America/Chicago UTC-6). Evidence SHA filled in the appendix commit.
Worktree: /workspace/rideguard-wt-backend-P2-123k
Branch: task/P2-123k-ar-au-nf24
Assigned / recorded base: 04c5054c7e4b91dc2048f8add5bf120617db4335 (Merge P2-120g; worktree reset onto this SHA at 03:27 CST).
Ancestor check: 7142e4f3067cabb560f61cfe05339b0439685117 (Merge P2-120f ruling) is an ancestor of 04c5054c (verified 03:26 CST).
Failing tests: a80666f1a0f9a7548a9ae28eb163676238563ede (2026-11-20 03:31:15 CST)
Product: b7b12b3ee2c02dc52d73c802a99d112de60e74e2 (2026-11-20 03:42:59 CST)
Test fixture corrections: c11dc2acda5674249a4b8c55ce52076e16367ae2 (2026-11-20 03:42:59 CST)
Evidence: 972fdcda668d5206825d51b447646d133cf67b6c
SHA appendix (evidence SHA recorded): 24b4ec223f218d2a088cd80a3f0b175fcce8c1b1

P2-123h-partial was not rebased into this branch (stays on 23f16cb2; tip 9bceb267). Local only, synthetic data only. Throwaway TCP pg 127.0.0.1:55420 (PostgreSQL 18.4), cluster /tmp/p2123k-pg, user rg_p2123k. Demo ports and rideguard_cloud were not used. Port 55480 (in use by someone else) was left alone.

No schema, migration, route, role, or contract changes. No tests/state-machine or QA acceptance edits. authorizationRevision remains OPTIONAL in the contract (C9 held for Chandra). AU-3, NF-24, and NF-19 are not in this slice.

================================================================================
P2-120g items in this slice
================================================================================
DONE (items 1–3):
  1. C1/C5 (AR-1/2/3): raw integer 1..2147483647, never Number(v); omitted valid; null/invalid 422 VALIDATION with fixed message and no echo; delegate mismatch 409 STALE_AUTHORIZATION last, after 403 binding; store/echo grant revision, guardian 0; refusals write nothing and store no idempotency record.
  2. C3 / ADR-013 INV-AR-TERMINAL: enforcing test — every production UPDATE of delegation.authorization_revision increases it only in the same write that sets a terminal state; revoke is the sole bump; create/seed init at 1 is not a bump. This already held at base (2/20 before-pass); the test still ships.
  3. C11 canonical ids + C13 ordering: delegation-route release.reserve audit studentId is String(grant.student_id), not body.studentId. expireOpenInvitations overdue SELECT adds ORDER BY id. No duplicate expiry event on two sweeps.

HELD / not in this slice:
  4–14. AU-3 eight events and shared C8 rules for those new writers — deferred until Coordinator resumes (then AU-3, then NF-24, then NF-19).
  15. Policy held for Chandra: authorizationRevision requiredness (Coordinator C9 for this task), Q-AUD-READ, retention, refusal audits.

P2-120f item 6 (optional driver_verification.recorded after_state) is not in 120g items 1–3 and was not done.
C10 forbiddenPayloadKeys was already expanded by Architect in the P2-120g catalogs; contracts were not edited here.
C8 in this slice means the existing AU-1/AU-2 conventions: no audit on 0-row CAS, replay, refusal, or already_committed. The eight AU-3 events are not implemented here.
C9 (required vs optional): kept OPTIONAL per the contract; policy item held for Chandra. (Ruling-text C9 was revoke-reason exposure; Coordinator redefined C9 for this task as requiredness.)

================================================================================
Condition → test map
================================================================================
All C* product tests live in services/cloud-api/test/ar-au-obs-p2-123k.test.ts (per driver). Security T6/T7/T8 were not edited.

| Condition | Meaning in this slice | Product test(s) | Security / other |
| --- | --- | --- | --- |
| C1 | If sent, compare; 409 STALE_AUTHORIZATION on mismatch after 403 binding; store/echo grant revision, never the client value; guardian stores 0; 404 / ENHANCED_ONLY / binding 403 precede 422 and 409; revoked grant is 403 not 409 | C1: sent matching revision is 201 and stores the grant value; sent mismatch is 409 STALE_AUTHORIZATION after binding, nothing written. C1: guardian stores 0 and ignores a sent valid revision; person_ref is the guardian. C1: 404 / ENHANCED_ONLY / binding 403 precede 422 and 409; revoked grant is 403 not STALE_AUTHORIZATION | T6 (99 → 409 STALE_AUTHORIZATION; 0/-5 → 422; honest 1 → 201 + handoff 200). T7 (guardian 12345 → 201, probe allows stored 0/null; our C1 test asserts stored 0) |
| C3 | ADR-013 INV-AR-TERMINAL: authorization_revision changes only when the grant ends (same write that sets a terminal state); only revoke currently bumps it; create/seed init is not a bump. A live-grant bump would reopen P2-120f | C3 / INV-AR-TERMINAL: every production UPDATE of delegation.authorization_revision also sets a terminal state; revoke is the sole bump (source walk of services/cloud-api/src) | Already held at base 04c5054c (both sql.js and PGlite passed before the product commit) |
| C5 | Validate the RAW body before any coercion: integer 1..2147483647; 1e400, null, floats, strings → 422 VALIDATION, fixed message `"authorizationRevision must be an integer from 1 to 2147483647"`, no echo. Omitted is valid. JSON 1.0 is accepted (indistinguishable from 1). Checks after 404 and 403 | C5: present-but-invalid authorizationRevision is 422 VALIDATION (fixed message, no echo), nothing written. C5: JSON 1.0 is accepted; omitted derives the grant revision; stored/echoed value is the grant's, never the client's | T8 (1.5, 2^31, 2^53, "Infinity", "1e400", "", true, [7], "7", null, "abc" all 422, never stored, never 5xx). 1e400 is sent as a raw JSON string so Infinity is not stringified to null |
| C8 | No audit on 0-row CAS, replay, refusal, or already_committed (existing AU-1/AU-2 conventions). Not the eight AU-3 events | C8: 422/409 verification refusals and already_committed revoke write no audit, no idempotency, no verification row | audit-coverage-p2-123j + consumed-verification-p2-123e, 48/48/0 on 3 drivers after the product |
| C11 | Audit ids from server/DB rows, not request strings. Delegation-route reserve used body.studentId; now String(grant.student_id). Commit path already used the reservation-row student id | C11: delegation-route release.reserve audit studentId is the grant row value, not a client alias (structural source assert; delegation-route STUDENT_MISMATCH is case-sensitive so this is not proven by an UPPER-case body) | — |
| C13 | expireOpenInvitations overdue SELECT ORDER BY id for pg lock-order safety; two sweeps write one expiry audit and do not deadlock | C13: expireOpenInvitations SELECT is ordered by id; two sweeps write one expiry audit and do not deadlock (assert limited to the expireOpenInvitations function body; concurrent sweeps on the pg driver) | — |
| OBS-10 | Advisory key lower-cases studentId; NF-20 order unchanged (lockStudentRelease then lockVisitParty) | OBS-10: lockStudentRelease advisory key lower-cases studentId (stable across case variants; NF-20 order unchanged) | NF-20 delegate + races, 0 5xx / 0 deadlock |
| C9 | Policy: revision required or optional. Held for Chandra. Kept OPTIONAL | Noted only; no enforcing "required" test | — |
| C10 | forbiddenPayloadKeys already in Architect catalogs | Not edited | contracts 258/0, no contract diffs |

================================================================================
Product
================================================================================
- services/cloud-api/src/services/verificationService.ts — body.authorizationRevision?: unknown; after 404/ENHANCED_ONLY, if the key is present, raw integer 1..2147483647 else 422 VALIDATION with the fixed message; omitted valid; in-tx after assertDriverPersonBound, SELECT the grant revision (id+school+tenant+student); sent mismatch 409 STALE_AUTHORIZATION "Authorization revision mismatch" (no echo); store/echo grant revision; guardian stores 0.
- services/cloud-api/src/services/pickupPersonBinding.ts — BoundDriverPerson { personId, delegationId, studentId }; assertDriverPersonBound returns that object (P2-120f item 2). register.ts still only awaits it for the binding check (no route behavior change).
- services/cloud-api/src/services/authorizationProtocolService.ts — delegation-route auditRelease studentId: String(grant.student_id).
- services/cloud-api/src/services/guardianService.ts — expireOpenInvitations SELECT adds ORDER BY id.
- services/cloud-api/src/services/studentDateRelease.ts — exported studentReleaseLockKey(schoolId, studentId) uses studentId.toLowerCase(); lockStudentRelease uses that key; call order unchanged.

================================================================================
Tests (repro-first)
================================================================================
New: services/cloud-api/test/ar-au-obs-p2-123k.test.ts
Fixture-only follow-on (c11dc2ac): STANDARD session created with schoolDateOffset(1) (seed has no STANDARD session); C13 invitations use the real schema (no guardian_name; unique accept_token_hash; unique guardians to avoid guardian_invitation_one_open); C1 "no echo" asserts only message/code, not the full body (requestId can contain digits); OBS-10 checks first lockStudentRelease then later lockVisitParty; C13 assert limited to the expireOpenInvitations function body. Official after-passes include these fixtures.

Before (product = 04c5054c unfixed; tests later committed as a80666f1), official sql.js+PGlite 03:31:09–03:31:11 CST:
  20 tests, 2 pass (C3 both drivers; invariant already held), 18 fail, EXIT 1.

After (product + fixtures, official):
  sql.js+PGlite  03:32:53–03:32:55 CST  20 tests, 20 pass, 0 fail, EXIT 0
  3-driver (throwaway 127.0.0.1:55420)  03:33:28–03:33:32 CST  30 tests, 30 pass, 0 fail, EXIT 0 (includes C13 concurrent sweeps on pg)

AU-1/AU-2 + P2-123e 3-driver 03:34:18–03:34:29 CST: 48 tests, 48 pass, 0 fail, EXIT 0
(consumed-verification-p2-123e.test.ts + audit-coverage-p2-123j.test.ts).

================================================================================
Full suites, tsc, contracts
================================================================================
Owned tsc (domain, device-adapters, cloud-api) 03:33:42–03:33:44 CST EXIT 0.
packages/contracts npm test 03:33:42–03:33:43 CST passed=258 failed=0. No contract edits.

Official full default sql.js+PGlite cloud-api test/*.test.ts 03:34:15–03:35:28 CST:
  1524 tests, 1515 pass, 8 fail, 1 skip, WRAP_EXIT 1.
  The 8 fails are pre-existing SESSION_DATE_ACTIVE in event-payloads-p2-042b (6: session.closed, session.reopened, and the strict validator on sql.js and PGlite) and pg-path-fixes-p2-042g (2: hold-then-admin-close on sql.js and PGlite). Today 2026-11-20 equals SEED_SCHOOL_DATE. These two files are the TEST-ONLY scope of P2-123h-partial (tip 9bceb267 on 23f16cb2), which was not merged or rebased into 04c5054c / this branch. 123k-a did not edit them.

Supplementary cloud-api suite excluding those two files 03:41:13–03:42:17 CST:
  1500 tests, 1499 pass, 0 fail, 1 skip, WRAP_EXIT 0.

Domain 03:37:47–03:37:48 CST: 25 tests, 25 pass, 0 fail, DOMAIN_EXIT 0.
device-adapters (after npm run build -w @rideguard/device-adapters): 19 tests, 19 pass, 0 fail, DEVICE_EXIT 0.

Envelope including the two date files: 1568 tests, 1559 pass, 8 fail, 1 skip.
Envelope excluding them: 1544 tests, 1543 pass, 0 fail, 1 skip.

================================================================================
Security regressions (PROBE_EXPECT=fixed; this worktree as PROBE_ROOT)
================================================================================
P2-125s2 authz-revision T1–T10 + NF22, prefix rg_sec_p2125s2_, all three drivers, 10/10/0 EXIT 0, no 500 on pg:
  sqljs  03:34:43–03:34:46 CST
  pglite 03:34:46–03:34:57 CST
  pg     03:34:57–03:35:06 CST
  T6/T7/T8 as in the condition map. NF22: sql.js 48 pairs, PGlite 48 pairs, pg 120 pairs, 0 lost-update, 0 5xx.

NF-14 tests/security/p2-125s-r2-nf14.test.mts prefix rg_sec_p2125s, 5/5/0 EXIT 0 each driver 03:35:18–03:35:26 CST.

NF-18 tests/security/regr-p2115s-nf18-oracle-VERBATIM.test.mts, 24/24/0 EXIT 0 each driver 03:35:26–03:37:13 CST.

NF-20 delegate tests/security/p2-125s-r2-nf20-delegate.test.mts, 2/2/0 EXIT 0 each driver 03:37:47–03:37:58 CST; 24x2 and 12x3, 0 5xx / 0 deadlock.

NF-21 repro tests/security/p2-125s-r2-nf21-repro.test.mts, 1/1/0 EXIT 0 each driver 03:37:58–03:38:04 CST; 24 rounds, 0 5xx, 0 duplicate verification rows.

NF-20 races tests/security/p2-125s-r2-races.test.mts, 16/16/0 EXIT 0 each driver 03:38:11–03:39:32 CST; pg dlk2 0/24 5xx, dlk3 0/12 5xx, stress 0/160 5xx, 0 hangs, 0 invariant violations.

P2-123e races tests/security/p2-125s-r2-p2123e-races.test.mts, 5/5/0 EXIT 0 each driver 03:39:32–03:39:46 CST, 0 5xx / 0 40P01 / 0 hang.

NF-21 consistency tests/security/p2-125s3/p2-125s3-nf21-consistency.test.mts, 8/8/0 EXIT 0 each driver 03:40:01–03:40:15 CST.

NF-23 / lazy-expiry tests/security/p2-125s2/p2-125s2-lazy-expiry-claims.test.mts, prefix rg_sec_p2125s2_, 03:40:15–03:40:45 CST:
  NF23 concurrent-mint line PASS on all three drivers (live=1,1,1,1,1,1; dup-key_version rounds 0/6).
  File-level 15 tests, 14 pass, 1 fail, EXIT 1 on each driver — the same known-open A1/A2/B2/B4/B5/B7/B9 findings as P2-123j (expired_at/outbox, rate-limiter eviction, Cache-Control, unaudited list writes, presentation expiry cap, absent/dismissed mint). Out of scope for 123k-a. Security tests were not edited.

CLOUD_DB_DRIVER was unset after every pg leg.

================================================================================
Environment / teardown / deferred
================================================================================
Throwaway TCP pg 127.0.0.1:55420 started 03:33:12 CST, torn down after this handoff. Only this cluster (/tmp/p2123k-pg) and this port. Worktree node_modules removed after the evidence commit. Passwords are not in committed evidence (URLs redacted to postgresql://rg_p2123k:***@127.0.0.1:55420/postgres).

QA-owned tests/state-machine: NONE edited.
P2-123h-partial was not rebased (tip 9bceb267 remains based on 23f16cb2).
P2-123j leftovers were not deleted (neither path is in 4c66664f; Nov 12 evidence is not in the durable WIP dir).
AU-3, NF-24, and NF-19 were not started.
