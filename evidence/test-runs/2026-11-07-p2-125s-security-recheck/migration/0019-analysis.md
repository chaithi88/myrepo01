# Migration 0019 analysis (code/migration read only — demo not touched)

**File:** `database/migrations/0019_p2_123d_session_release_recovery.sql`

## Exact definition
```sql
CREATE UNIQUE INDEX IF NOT EXISTS dismissal_session_one_operational_date
  ON dismissal_session (school_id, school_date)
  WHERE status IN ('active', 'reopened');

ALTER TABLE release_reservation ADD COLUMN IF NOT EXISTS invalidated_release_commit_id UUID;
ALTER TABLE release_reservation ADD COLUMN IF NOT EXISTS invalidated_at TIMESTAMPTZ;
```
SQLite/PGlite equivalents registered in product schema helpers (Backend P2-123d handoff).

## Is it the DB constraint behind one-session-per-date?
**Yes.** The partial unique index is the atomic DB-level enforcement for “at most one operational (`active`|`reopened`) session per `(school_id, school_date)`”. Application code also refuses competing starts with `409 SESSION_DATE_ACTIVE` / closed replacement with `409 INVALID_STATE`. The index makes concurrent starts fail closed at the DB even if app checks race.

## Safe / reversible?
- **Additive / non-destructive:** `IF NOT EXISTS` index + two nullable columns. No DROP/DELETE/UPDATE of existing row data.
- **Reversible (operational):** dropping the index and columns would reverse the schema addition; not automatic. No data rewrite to undo.
- **Apply risk:** if existing data already has **two or more** rows with `status IN ('active','reopened')` for the same `(school_id, school_date)`, **index creation fails loudly** and does not auto-repair. Backend handoff + P2-129-pre: demo preflight reported **0 duplicates**; Security did not connect to demo.

## What existing data could make apply fail?
Any duplicate operational sessions on one school+date (legacy multi-session demos, crashed partial starts, manual SQL). Operators must review/resolve duplicates before apply — never auto-close.

## Code-only?
**No.** Demo restart that needs the unique index requires applying 0019 (or equivalent). Schema columns for return-to-class invalidation history also come from 0019.
