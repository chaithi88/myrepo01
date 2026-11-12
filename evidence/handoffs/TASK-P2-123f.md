# TASK-P2-123f — P2-094 R4 date independence

P2-123f — P2-094 R4 session dates independent of the wall clock
Recorded: 2026-11-12 17:29:04 CST
Worktree: /workspace/rideguard-wt-backend-P2-123f
Branch: task/P2-123f-p2094-date-independence
Base: eafd11bdc8d8c1e99fc33cfa2c90fbbb8ef109bc (verified). Local main had later moved to 27330d0e (OPEN_DECISIONS: Q-VH1 added), which only edits docs/delivery/OPEN_DECISIONS.md and does not touch services/, packages/, or tests. This branch was taken from the Coordinator-named base eafd11bd.
Repro evidence (pre-change): captured on eafd11bd before the test edit.
Fix commit: 463ce41c2d77790fe81d48d0d02ee818ef6313fb
Evidence commit follows; see git log -1 for delivery SHA.

Test-only. No product, seed, contract, tests/state-machine, or QA acceptance edits.

Choice and justification:
  Dates are derived as SEED_SCHOOL_DATE + 1, +2, and +3 calendar days (UTC date-only arithmetic, so DST cannot skip or duplicate a day).
  That is more robust than a single fixed date (e.g. 2099-01-01): SEED_SCHOOL_DATE is itself computeSeedSchoolDate() in America/Chicago, so a literal still collides on that calendar day. Offsets from the seed are guaranteed different from the seeded active Oak session on every wall-clock day, including year wrap and leap days. The three cases already need three distinct dates because each starts a session and leaves it active (one active session per school + date).

Setup (CST, America/Chicago UTC-6):
- worktree 2026-11-12 17:25:05 CST; plain npm ci and domain build exit 0 at 17:25:23 CST
- throwaway TCP pg 127.0.0.1:55350 started 17:25:50 CST (user rg_p2123f, /tmp/pg-p2123f). Fail-loud; not 5432 / rideguard_cloud.

Before (unmodified test, today SEED_SCHOOL_DATE=2026-11-12), 2026-11-12 17:25:58–17:26:01 CST:
  9 tests, 6 pass, 3 fail (one fail per driver).
  sql.js: 2 pass / 1 fail
  PGlite: 2 pass / 1 fail
  TCP pg: 2 pass / 1 fail
  The failing case is "unknown state with every other row terminal", which called newSession('2026-11-12'). Start returned 409 (SESSION_DATE_ACTIVE) instead of 200 because the seed already has an active Oak session on that date. The 2026-11-11 and 2026-11-13 cases passed today.

After (same assertions, derived dates), 2026-11-12 17:26:25–17:26:27 CST:
  sql.js 3/3, PGlite 3/3, TCP pg 3/3. Total 9/9, fail 0.

Clock-robustness proof (computeSeedSchoolDate only; no product change, no system clock change): evidence/test-runs/2026-11-12-P2-123f/clock-robustness.json
  Simulated now in America/Chicago:
  - 2026-11-11: old code collides on '2026-11-11'; new dates 11-12, 11-13, 11-14
  - 2026-11-12 (today): old collides on '2026-11-12'; new 11-13, 11-14, 11-15
  - 2026-11-13: old collides on '2026-11-13'; new 11-14, 11-15, 11-16
  - 2026-11-02, 2026-11-10, 2026-12-31, 2027-01-01, 2028-02-28, 2028-02-29, 2028-03-01: old literals do not collide; new +1/+2/+3 never equal the seed, including year wrap and the 2028 leap day.
  allNewNeverCollide=true.

Full default sql.js + PGlite suites, 87 files in chunks of 3, 17:26:43–17:28:31 CST, totaled 17:28:39 CST:
  1486 tests, 1485 pass, 0 fail, 1 skip, 0 cancelled.
  (On this same calendar day before the fix, the two R4 sql.js/PGlite failures were the only suite failures.)
cloud-api tsc --noEmit: exit 0.

Other tests that use a wall-clock or hardcoded school date with newSession / session create (listed only; not fixed):
  Same class of risk (newSession then start, hardcoded YYYY-MM-DD will 409 SESSION_DATE_ACTIVE when that date is SEED_SCHOOL_DATE):
  - services/cloud-api/test/session-close-resolution-p2-042.test.ts — newSession('2026-11-02'..'2026-11-06')
  - services/cloud-api/test/b1-a2-fixes-p2-042d.test.ts — newSession('2026-11-23'..'2026-11-28')
  - tests/acceptance/p2-045/pg-path-cases.test.ts — newSession('2027-02-01','2027-02-02') (QA-owned; not edited)
  Hardcoded POST /v1/sessions schoolDate in cloud-api tests (may collide on that calendar day if the test also starts, or if create itself refuses a duplicate date):
  - disposition-order-r2-p2-094.test.ts '2026-11-10'
  - disposition-incomplete-details-rg016-p2-094.test.ts '2026-11-09'
  - hold-staff-id-p2-061b.test.ts '2027-11-03'
  - event-payloads-p2-042b.test.ts '2026-11-20'
  - pg-path-fixes-p2-042g.test.ts '2026-11-20'
  - api.test.ts '2026-09-17'..'2026-09-23'
  - pglite-store-w1-022.test.ts '2026-09-19'..'2026-09-21'
  - role-gates-w1-023.test.ts '2026-10-10','2026-10-14','2026-10-16'
  - session-date-validation-p2-066.test.ts '2028-02-29' (leap-day validation case)
  - past-owner-approval-p2-048d.test.ts '2026-11-30'
  - deactivated-owner-reviewer-p2-050e.test.ts '2026-12-01'
  - observations-w1-006.test.ts '2026-10-01'
  Hardcoded schoolDate on delegation/claim paths (not newSession; different collision surface):
  - delegate-pass-timezone-p2-094.test.ts, delegate-pass-invalid-null-p2-094.test.ts '2026-10-15','2026-11-01','2026-11-02','2027-03-14'
  - delegation-create-atomic-p2-110.test.ts, delegation-claim-token-cleanup-p2-105b.test.ts, delegation-claim-token-idempotency-p2-105b.test.ts, pg-iso-dto-p2-103.test.ts '2026-12-01'
  QA / other acceptance (not edited):
  - tests/acceptance/t01-standard-single-child.test.ts '2026-09-17'
  - tests/acceptance/p2-045/disassociation-bypass.test.ts '2026-12-20'
  - tests/acceptance/priority-failures.test.ts '2026-10-05','2026-10-06'
  - tests/security/ab-pd-12-csrf-delegation.test.ts '2099-01-01'
  - services/edge/test/http-server.test.ts '2026-09-17'
  Uses SEED_SCHOOL_DATE correctly (closes the seed session or stays on the seed date):
  - owner-reserve-rules-p2-059b.test.ts and several others that import SEED_SCHOOL_DATE for plans/delegations.

The after-handoff verification question was left alone (no P2-123e follow-up here).
tests/state-machine: NO EDITS.

## QA-owned paths
- tests/state-machine: NO EDITS.
- QA acceptance tests: NO EDITS. The p2-045 hardcoded newSession dates are only listed above.

## Product
No product, seed, schema, or contract changes. Only services/cloud-api/test/disposition-unknown-state-r4-p2-094.test.ts.

## Delivery
Local only; no push or merge.
