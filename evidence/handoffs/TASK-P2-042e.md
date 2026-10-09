# TASK-P2-042e — SQLite additive columns for existing files

- Branch: `task/P2-042e-sqlite-additive-columns` (local only, not pushed, not merged)
- Parent: main `f3b249e02e98180fd23f3e99a9920dfc3bfe7168`
- Impl: `dafafec215fd6554a784834834331aba591310ac`
- No policy change. RG-016 open, SEC-004 open, G1 unchanged. Shared demo (4000/4100/3002/5173) not touched; no seed/reset; no live DB file opened (only temp copies).

## Finding: a persistent SQLite path exists

| Path | Evidence |
|---|---|
| cloud-api server, default driver | `services/cloud-api/src/index.ts:14-20` — `CLOUD_SQLITE_PATH ?? services/cloud-api/data/rideguard-local.sqlite`, `openCloudDb({ filePath, seed })`. `inferDriver` (`src/db/client.ts:143-153`) returns `sqljs` unless `CLOUD_DB_DRIVER` / a postgres or pglite URL is set. |
| sql.js file load + write-back | `src/db/client.ts` `SqliteDb.open`: reads the existing file (`fs.existsSync(filePath) && !reset` → `new SQL.Database(buf)`), then `db.exec(schema.sqlite.sql)`, and `persist()` writes `db.export()` back to the file after every write. So the file persists across restarts and re-uses `schema.sqlite.sql`, whose columns live only in `CREATE TABLE IF NOT EXISTS`. |
| seed CLI | `src/scripts/seed-cli.ts:12-14,39-42` — same file path, but `reset: inferred === 'sqljs'` recreates it, so seed-cli is not affected. |
| backfill CLI | `src/scripts/backfill-oak-exception-cover.ts:47` — `openCloudDb({ migrate:false })`; uses the default (sql.js, in-memory when no filePath) unless pg env is set. |
| edge | `services/edge/src/durable-event-log.ts:8` — JSONL journal + in-memory index, "no SQLite mirror yet". Edge does not use SQLite. |
| demo runbooks | `infra/LOCAL_DEMO.md:35`, `infra/RUNBOOK-tcp-startup.md:51` — shared demo runs `CLOUD_DB_DRIVER=pg` (TCP Postgres). Not a SQLite path. |

Real stale files on the box (temp copies probed only): `evidence/test-runs/2026-10-02-p2-028/rideguard-qa-p2028.sqlite` (committed), worktree `services/cloud-api/data/rideguard-local.sqlite` files (gitignored by `services/cloud-api/data/.gitignore`). All lack `membership.version`, `student_dismissal.held_responsible_staff_id`, `audit_event.session_id` and the 0011+ tables. Opening one with the parent code succeeded but left the old shapes: `SELECT version FROM membership` → `no such column: version`.

## Fix

`services/cloud-api/src/db/sqlite-additive-columns.ts`: `SQLITE_ADDITIVE_COLUMNS` lists every `ADD COLUMN IF NOT EXISTS` in `database/migrations` (0002, 0006, 0009, 0011, 0012, 0013, 0014) with its SQLite type from `schema.sqlite.sql` and the migration's nullability/default. `applySqliteAdditiveColumns` checks `PRAGMA table_info` and runs `ALTER TABLE … ADD COLUMN` only when missing; tables that do not exist yet are skipped (the schema creates them whole). `SqliteDb.open` calls it **before** applying the schema, because schema indexes name additive columns (e.g. `guardian_invitation_accept_token_hash_uidx`). No drops, no rewrites, no row updates; idempotent. 0013/0014 columns: `exception_case.delegation_id TEXT`, `student_dismissal.held_responsible_staff_id TEXT`, `exception_secondary_approval.proposal_id TEXT`, `proposal_revision INTEGER` (all nullable). `idempotency_record.response_status` is added as `INTEGER NOT NULL DEFAULT 0` (as in 0012). `database/sqlite/README.md` documents the rule.

## Tests

`services/cloud-api/test/sqlite-additive-columns-p2-042e.test.ts` (4):
1. Every `ADD COLUMN` in `database/migrations/*.sql` is in the list (drift guard).
2. Every listed column exists in `schema.sqlite.sql`; NOT NULL entries carry a DEFAULT; the pass is a no-op on a fresh schema.
3. Pre-0013 fixture file (membership without version, idempotency_record without response_status, pre-0013 student_dismissal/exception_case, pre-0014 exception_secondary_approval, with rows) opened twice via `SqliteDb.open`: columns present, original rows byte-for-byte unchanged, defaults/NULLs as expected, second pass no-op.
4. Temp copy of the committed pre-0011 p2-028 file opened twice: every table's rows unchanged, `membership.version` readable, committed file untouched.

Without the `client.ts` change, tests 3 and 4 fail.

- `cd services/cloud-api && npm test` → 252 tests, 62 suites, 252 pass, 0 fail
- `cd services/cloud-api && npx tsc -p tsconfig.json --noEmit` → exit 0
- Edge not touched; edge tests not run.
