# SQLite adapter (W1 / L01 bridge)

PostgreSQL remains the authoritative store (`../schema.sql`, ADR-003).
This adapter lets cloud-api exercise INV-01, optimistic versions, school scope,
and idempotency via **sql.js** without Docker/Postgres (open decision **L01**).

## Type mappings

| Postgres | SQLite |
|----------|--------|
| UUID | TEXT (app UUIDv4) |
| TIMESTAMPTZ | TEXT ISO-8601 UTC |
| DATE | TEXT YYYY-MM-DD |
| BOOLEAN | INTEGER 0/1 |
| TEXT[] | TEXT JSON |
| JSONB | TEXT JSON |
| pgcrypto defaults | omitted (app generates IDs) |
| Partial unique indexes | Supported (INV-01 / INV-02) |
| Row-level security | Not available — enforce school scope in services |

## What this proves vs Postgres-only

**Exercised locally (sql.js serialized writes):** INV-01, version CAS denials, cross-school denials, idempotency replay, domain transitions persisted.

**Deferred until Postgres (L01) — do not fabricate:** multi-connection races / `FOR UPDATE`, PostgreSQL RLS, live `psql` migration apply.

## Postgres path when Docker arrives (L01)

1. Provision Postgres (`CLOUD_DATABASE_URL`).
2. Apply `database/migrations/0001_m0_core.sql` → `database/schema.sql`.
3. Swap `SqliteDb` → Postgres store behind same service APIs.
4. Re-run W1 concurrency suite; attach evidence under `evidence/test-runs/`.

Rollback: SQLite files disposable; Postgres migrations remain additive (Backend-serialized).

## Existing sql.js files: additive columns (P2-042e)

`schema.sqlite.sql` declares migration columns inside `CREATE TABLE IF NOT EXISTS`, which does not alter a table that already exists in a persisted file (`CLOUD_SQLITE_PATH`, default `services/cloud-api/data/rideguard-local.sqlite`). `SqliteDb.open` therefore runs `applySqliteAdditiveColumns` (`services/cloud-api/src/db/sqlite-additive-columns.ts`) **before** applying the schema: for each `ADD COLUMN IF NOT EXISTS` in `database/migrations/` it checks `PRAGMA table_info` and adds the column only if missing (nullable, or `NOT NULL` with the migration's default). No drops, no rewrites, idempotent. When a migration adds a column, add it to `SQLITE_ADDITIVE_COLUMNS` too; `test/sqlite-additive-columns-p2-042e.test.ts` fails otherwise.
