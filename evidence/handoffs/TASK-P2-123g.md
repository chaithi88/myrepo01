# TASK-P2-123g — P2-042 date independence

P2-123g — P2-042 session dates independent of the wall clock
Recorded: 2026-11-12 17:33:59 CST
Worktree: /workspace/rideguard-wt-backend-P2-123g
Branch: task/P2-123g-p2042-date-independence
Base main: cdbfd3545808e0aaf989d3fe1dfd0d46ece7036d (verified; equals local main)
Fix commit: c4b4160682c1e69b544fdfaae848bad130bdc648
Evidence commit follows; see git log -1 for delivery SHA.

Test-only. No product, seed, contract, tests/state-machine, or QA-owned edits (p2-045 left for QA).

Choice: same as P2-123f. Dates are SEED_SCHOOL_DATE + N calendar days with UTC date-only arithmetic.
  session-close-resolution-p2-042.test.ts: former 2026-11-02..06 (five consecutive days) → offsets +1..+5, spacing preserved.
  b1-a2-fixes-p2-042d.test.ts: former 2026-11-23..28 (six consecutive days) → offsets +1..+6, spacing preserved.
  Offsets cannot equal the seeded active Oak session on any wall-clock day, including year wrap and leap days. A fixed literal would still collide on that calendar day. Assertions unchanged.

No existing test-time clock or env override for SEED_SCHOOL_DATE was found (computeSeedSchoolDate(now) exists for direct calls, but SEED_SCHOOL_DATE is fixed at module load from new Date(); no RG_*DATE/CLOCK env). Therefore the pre-fix failure is shown with a computeSeedSchoolDate clock-proof (clock-robustness.json), and the live before-run on today is recorded as passing.

Driver coverage of these two files (unchanged; not expanded):
  session-close-resolution-p2-042.test.ts is sql.js only (openCloudDb default, no driver loop).
  b1-a2-fixes-p2-042d.test.ts is hardcoded sql.js + PGlite.
  A throwaway TCP pg was started on 127.0.0.1:55360 for the standard workflow, but these files have no pg matrix and were not rewritten to add one.

Setup (CST, America/Chicago UTC-6):
- worktree from cdbfd354; plain npm ci and domain build exit 0 at 2026-11-12 17:30:17 CST
- throwaway TCP pg 127.0.0.1:55360 started 17:31:14 CST (user rg_p2123g, /tmp/pg-p2123g). Fail-loud; not 5432 / rideguard_cloud.

Live before (unmodified tests, today SEED_SCHOOL_DATE=2026-11-12, no collision), 17:31:24–17:31:27 CST:
  69 tests, 69 pass, 0 fail (042 sql.js suites + 042d sql.js and PGlite).

Clock-proof (no product change, no system clock change):
  todayLiveWouldPass=true, allNewNeverCollide=true, anyOldCollides=true.
  Old 042 literals collide when seed is 2026-11-02 or 2026-11-06 (and the other days in 11-02..06).
  Old 042d literals collide when seed is 2026-11-23 or 2026-11-28 (and the other days in 11-23..28).
  Today 2026-11-12: no old collision. Derived +N dates never equal the seed, including 2026-12-31, 2027-01-01, and 2028-02-28/29/03-01, and remain consecutive.

Live after (same assertions, derived dates), 17:31:42–17:31:45 CST:
  69 tests, 69 pass, 0 fail (same driver set).

Full default sql.js + PGlite suites, 87 files in chunks of 3, 17:31:54–17:33:41 CST:
  1486 tests, 1485 pass, 0 fail, 1 skip, 0 cancelled.
cloud-api tsc --noEmit: exit 0.

tests/state-machine: NO EDITS. QA acceptance tests: NO EDITS.

## QA-owned paths
- tests/state-machine: NO EDITS.
- QA acceptance tests, including p2-045: NO EDITS.

## Product
No product, seed, schema, or contract changes. Only the two Backend test files named above.

## Delivery
Local only; no push or merge.
