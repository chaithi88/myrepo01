# Engineering handoff

Task ID and requirement IDs: **TASK-P2-022 (Backend support)** — seed-cli honors pg driver + `--force` reseed (DevOps Ask from `evidence/handoffs/TASK-P2-022.md`)
Author and reviewer: RG Backend (implementer); reviewer: RG DevOps / RG Coordinator
Repository branch and commit: `task/P2-022-backend-seed-cli-pg` — implementation `c429aa6e16aed535a2341c4d15ba3b948d77a744`; parent tip `5a5f844df76b6f0fb10eb12111e9982f805ef2bf` (branch tip = `git rev-parse HEAD` after stamp commit)
Specification and contract revisions read: `evidence/handoffs/TASK-P2-022.md` (DevOps Ask items 1–3); `services/cloud-api/src/db/client.ts` (`openCloudDb` / `PgStore`); `services/cloud-api/src/db/seed.ts`

## What is implemented
- `seed-cli.ts` opens via `openCloudDb({})` honoring `CLOUD_DB_DRIVER` / `CLOUD_DATABASE_URL` / `CLOUD_SQLITE_PATH` (same selection as `index.ts`).
- Logs **driver** + target: sqljs file path; pg URL with `user:pass` redacted to `***`; pglite data dir.
- `--force`: before seed, wipe synthetic rows via exported `resetSyntheticData(db)` (pg/pglite `TRUNCATE … CASCADE`; sqljs file `reset: true`). **Does not drop schema** — DevOps owns TCP migrate.
- Without `--force` on sticky pg/pglite: keep early-return when tenant exists; log `seed skipped: tenant already present (pass --force to reseed)`.
- Default sql.js `npm run seed` still recreates the local sqlite file (legacy path unchanged).
- README seed section documents pg + `--force`.

## Confirmations (DevOps Ask)
- **Pool env:** local TCP needs only `CLOUD_DB_DRIVER=pg` + `CLOUD_DATABASE_URL=postgresql://…` — **no** SSL / `search_path` / `statement_timeout` required for local `new Pool({ connectionString })`.
- **`migrate: false` default on PgStore remains correct** (DevOps owns schema apply).
- **`SIGNAL_ACTUATION` stays false** — not touched.
- **sql.js / PGlite evidence stays separate from TCP proof.**

## Exact log lines

### Before (bug — pg env still printed sqlite path)
```
Seeded synthetic two-school fixture at …/services/cloud-api/data/rideguard-local.sqlite
```

### After (pg, tenant already present, no `--force`)
```
Seed driver: pg
Seed target (pg URL): postgresql://***@127.0.0.1:5432/rideguard_cloud
seed skipped: tenant already present (pass --force to reseed)
```

### After (pg + `--force`)
```
Seed driver: pg
Seed target (pg URL): postgresql://***@127.0.0.1:5432/rideguard_cloud
`--force`: wiping synthetic rows (truncate/delete; schema kept)
Seeded synthetic two-school fixture
```

## How to verify
```bash
# Typecheck
npm run typecheck -w @rideguard/cloud-api

# Optional TCP (when DevOps TCP is up)
CLOUD_DB_DRIVER=pg CLOUD_DATABASE_URL=postgresql://rideguard:rideguard@127.0.0.1:5432/rideguard_cloud \
  npm run seed -w @rideguard/cloud-api -- --force

# Default sqlite path still works
npm run seed -w @rideguard/cloud-api
```

## Out of scope / not done
- No push to remote.
- No SIGNAL_ACTUATION / edge changes.
- No schema/migrate ownership change.

## No G1
Local demo tooling only.
