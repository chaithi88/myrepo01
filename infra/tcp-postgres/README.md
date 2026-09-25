# TCP PostgreSQL (embedded-postgres) — RideGuard local box

**Owner:** RG DevOps (TASK-P2-022)  
**SEPARATE from** `infra/pglite/` (WASM in-process). Do not conflate evidence.

## What this is

User-space **PostgreSQL 18.x** binaries from npm (`embedded-postgres` + `@embedded-postgres/linux-x64`), managed with `pg_ctl` so the postmaster stays up after Node exits. No Docker, no apt, no root.

| Item | Value |
|------|-------|
| Listen | `127.0.0.1:5432` (override with `RG_PG_PORT`) |
| User / password | `rideguard` / `rideguard` (match `.env.example`) |
| Databases | `rideguard_cloud`, `rideguard_edge` |
| Data dir | `infra/tcp-postgres/data/cluster` (gitignored) |
| Wipe | only `--reset` or `RESET=1` |

## Exact commands

```bash
cd infra/tcp-postgres
npm install
npm run start              # preserve data by default
npm run migrate            # Backend-owned database/schema.sql + migrations/*
npm run health
npm run locking-test       # multi-connection FOR UPDATE / isolation
npm run verify             # start + migrate + health + locking-test
npm run stop               # stop postmaster; PRESERVE data
npm run start -- --reset   # wipe + re-init (or RESET=1)
npm run stop -- --reset    # stop + wipe data
```

Wrappers: `./infra/scripts/tcp-pg-*.sh`

## Connection URLs

```bash
export CLOUD_DATABASE_URL=postgresql://rideguard:rideguard@127.0.0.1:5432/rideguard_cloud
export EDGE_DATABASE_URL=postgresql://rideguard:rideguard@127.0.0.1:5432/rideguard_edge
export CLOUD_DB_DRIVER=pg
export SIGNAL_ACTUATION_ENABLED=false
```

Migrations are applied via **node-pg** (embedded binaries ship `initdb` / `pg_ctl` / `postgres` only — no `psql`).

See `infra/RUNBOOK-tcp-startup.md` for full cloud-api + edge + seed + mint procedure.
