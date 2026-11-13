# Migration 0019 — FINAL analysis (read of `database/migrations/0019_p2_123d_session_release_recovery.sql` @ `d0d25eb5`, plus a throwaway-pg probe; demo NOT touched)

## Exact definition
```sql
CREATE UNIQUE INDEX IF NOT EXISTS dismissal_session_one_operational_date
  ON dismissal_session (school_id, school_date) WHERE status IN ('active', 'reopened');
ALTER TABLE release_reservation ADD COLUMN IF NOT EXISTS invalidated_release_commit_id UUID;
ALTER TABLE release_reservation ADD COLUMN IF NOT EXISTS invalidated_at TIMESTAMPTZ;
```
(sha256 prefix `fda1e2f1712d`; same file at `a2227ecb` and `d0d25eb5`; the SQLite schema `database/sqlite/schema.sqlite.sql` carries the same index.)

## The constraint
`dismissal_session_one_operational_date` is the DB-level backstop for "at most one operational (active|reopened) session per (school_id, school_date)". The app also checks it (`sessionService.ts:104-107 assertOperationalSlot`, 409 SESSION_DATE_ACTIVE) and maps the unique violation to the same code (`sessionService.ts:101-103,145`). A `closed` session does not count; starting a replacement for a closed dated session is refused ("Reopen the existing dated session", `sessionService.ts:134-135`).

## Safety and reversibility (measured on a throwaway pg :55891, `tests/security/tools/mig0019-probe.mjs`, log `migration/mig0019-probe-d0d25eb5-pg.log`, 2026-11-12 17:56 CT)
- Additive only: `IF NOT EXISTS` index + two nullable columns; no UPDATE/DELETE/DROP; nothing rewritten. **PASS** (clean data: apply OK, re-apply idempotent, DB refuses a 2nd operational session even bypassing the API with SQLSTATE 23505, further closed sessions allowed).
- Reversible: `DROP INDEX dismissal_session_one_operational_date; ALTER TABLE release_reservation DROP COLUMN invalidated_at, DROP COLUMN invalidated_release_commit_id;` restores the pre-0019 schema with no data row lost. **PASS** (probe A). Note: dropping the columns discards any return-to-class history written after the apply, so roll back only before return-to-class is used.
- **Apply risk:** if any school+date already has 2+ rows with status in (active, reopened), `CREATE UNIQUE INDEX` **fails loudly** (23505) and the whole migration is **atomic** (probe B: no index and no columns added, no row changed or auto-closed). Nothing is auto-repaired; an operator must review and close/merge the duplicates, then re-apply (probe B: apply succeeds after remediation).
- Locking (from Postgres semantics, not measured under load): non-concurrent `CREATE UNIQUE INDEX` blocks writes to `dismissal_session` while it builds, and `ADD COLUMN` takes a brief ACCESS EXCLUSIVE lock on `release_reservation`. Both tables are small; apply with the API stopped or in a maintenance window. Not code-only: the demo needs 0019 applied (or an equivalent) before the new code runs against it, and the demo restart is Coordinator's decision.

## What data makes it fail
Any school+date with two or more `active`/`reopened` sessions (legacy multi-session demos, crashed partial starts, manual SQL). `closed + active` on one date is fine.

## Read-only pre-apply query (run by an operator against the target; read-only, no writes)
```sql
SELECT school_id, school_date, COUNT(*) AS operational_rows,
       array_agg(id ORDER BY created_at) AS session_ids,
       array_agg(status ORDER BY created_at) AS statuses
FROM dismissal_session
WHERE status IN ('active','reopened')
GROUP BY school_id, school_date
HAVING COUNT(*) > 1;
```
**Expected result: zero rows.** Any row blocks the apply. (The probe proved it returns 0 rows on clean data and exactly the duplicate groups otherwise.) Security did not run this against the demo DB; P2-129-pre's own read-only check reported 0 duplicates and Security neither confirms nor re-runs it.

## Test-hygiene note found while running the suites
`services/cloud-api/test/disposition-unknown-state-r4-p2-094.test.ts:101` hard-codes school date `'2026-11-12'`, which equals `SEED_SCHOOL_DATE` (today in America/Chicago, `seed.ts:9-19`) on the day of this run, so the new one-session-per-date rule makes its `newSession` start return 409 (2 failures: sqljs + pglite). It passes at control (no rule) and passes with the date changed (6/6). A date-fragile test, not a product defect; see README.
