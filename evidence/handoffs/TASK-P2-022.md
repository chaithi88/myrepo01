# Handoff — TASK-P2-022 / Stream C (TCP Postgres startup)

**Owner:** RG DevOps  
**Branch:** `task/P2-022-devops-tcp-pg-startup`  
**Base tip:** `7a5b3e2`  
**Date:** 2026-09-25 America/Chicago (CT)  
**Status:** **tcp_up** (not G1/production ready)

## Outcome

Disposable **TCP PostgreSQL 18.4** runs **inside the agent Linux box** via npm `embedded-postgres@18.4.0-beta.17` + `@embedded-postgres/linux-x64`, managed with `pg_ctl` (detached postmaster). No Docker, no apt, no Chandra Mac install, no paid cloud.

| Criterion | Result |
|-----------|--------|
| TCP accepts ≥2 concurrent clients | **PASS** |
| Migrations on TCP | **PASS** (`schema.sql` + 0002…0007 → 41 public tables) |
| Locking / isolation test | **PASS** (3/3) |
| Startup procedure documented + dry-run | **PASS** (see runbook + evidence) |
| Data preserved by default | **PASS** (`--reset` / `RESET=1` only for wipe) |
| PGlite evidence kept separate | **PASS** |

## Exact procedure

See **`infra/RUNBOOK-tcp-startup.md`**. Short form:

```bash
cd infra/tcp-postgres && npm install
npm run start                 # or --reset for wipe
npm run migrate
npm run health && npm run locking-test
export CLOUD_DATABASE_URL=postgresql://rideguard:rideguard@127.0.0.1:5432/rideguard_cloud
export EDGE_DATABASE_URL=postgresql://rideguard:rideguard@127.0.0.1:5432/rideguard_edge
export CLOUD_DB_DRIVER=pg
export SIGNAL_ACTUATION_ENABLED=false
npm run build -w @rideguard/domain -w @rideguard/api-client -w @rideguard/device-adapters
CLOUD_DB_DRIVER=pg CLOUD_DATABASE_URL="$CLOUD_DATABASE_URL" npm run seed -w @rideguard/cloud-api
npm run mint-token -w @rideguard/cloud-api -- --sub 33333333-3333-4333-8333-333333333301
CLOUD_DB_DRIVER=pg CLOUD_DATABASE_URL="$CLOUD_DATABASE_URL" SIGNAL_ACTUATION_ENABLED=false \
  npm start -w @rideguard/cloud-api
SIGNAL_ACTUATION_ENABLED=false EDGE_PORT=4100 CLOUD_API_BASE_URL=http://127.0.0.1:4000 \
  npm start -w @rideguard/edge
```

## What worked

- `embedded-postgres` binaries + `pg_ctl start -w` → listen `127.0.0.1:5432`, user `rideguard`/`rideguard`
- DBs `rideguard_cloud` + `rideguard_edge`
- Migrations via **node-pg** (no `psql` binary in embedded package)
- `FOR UPDATE` blocks second txn; READ COMMITTED isolation; 3 concurrent clients
- cloud-api dry-run: **`Persistence driver: pg`**
- edge dry-run: **`actuationEnabled:false`**, `simulationMode:true`
- mint-token CLI OK

## What failed / gotchas

- System Docker / apt / `psql` still absent — **not needed** after embedded path
- `seed-cli` always **prints** sqlite file path even when driver is `pg` (cosmetic; seed did land in TCP after fix)
- Early migrate smoke-tenant insert blocked Backend seed (`COUNT(*) FROM tenant > 0` early-return) — **removed** from TCP migrate; seed then succeeded
- Port 4000 can linger after `timeout` kills if process group odd — free with `fuser -k 4000/tcp` before re-start

## Chandra action

**None required.** No sudo / Docker wall hit. Optional later: Docker on a developer laptop remains secondary (`infra/docker-compose.yml`).

## Ask — RG Backend (id: 7ff548ba-825a-43b5-82eb-85c6deddb188)

Parent may `SendToAgent` Backend:

1. **seed-cli logging:** `seed-cli.ts` always logs `services/cloud-api/data/rideguard-local.sqlite` even when `CLOUD_DB_DRIVER=pg`. Please print actual driver + `CLOUD_DATABASE_URL` (redacted) so operators do not think seed went to sqlite.
2. **seed early-return:** `seedSyntheticFixture` returns immediately if any tenant exists. Documented; DevOps TCP migrate no longer inserts a smoke tenant. Confirm whether Backend wants an explicit `--force` / truncate flag for TCP reseeds.
3. **TCP URL assumptions:** `PgStore` works with `CLOUD_DATABASE_URL=postgresql://rideguard:rideguard@127.0.0.1:5432/rideguard_cloud` and `CLOUD_DB_DRIVER=pg` (verified). Confirm no other env (SSL, schema search_path, statement_timeout) is required for local Pool. `migrate: false` by default on PgStore is correct — DevOps owns schema apply.
4. Optional: align PGlite migrate smoke-tenant with the same “don’t block seed” rule if Backend uses PGlite seed path.

## Ask — RG Edge (id: db6b4556-8dea-421d-8af6-3ed69a3db3fd)

Parent may `SendToAgent` Edge for **sim signal feedback / recovery** without live hardware:

1. Keep **`SIGNAL_ACTUATION_ENABLED=false`** (edge already forces actuation off for W1).
2. Edge current path uses **`EDGE_DATA_DIR` journal**, not `EDGE_DATABASE_URL` — TCP `rideguard_edge` is provisioned for future/parity; say if Edge will consume TCP edge DB soon.
3. For feedback/recovery tests against local stack:
   - cloud-api on `:4000` with `CLOUD_DB_DRIVER=pg` + seeded TCP cloud DB
   - edge on `:4100` with `CLOUD_API_BASE_URL=http://127.0.0.1:4000`
   - mint Bearer via `npm run mint-token -w @rideguard/cloud-api -- --sub $EDGE_ACTOR_ID` (default Oak RCC `33333333-3333-4333-8333-333333333301`); do not send raw UUID Bearer
4. Please document Edge’s preferred scenario commands / journal replay hooks for sim recovery once you wire tests; DevOps can add a thin wrapper under `infra/` if you name the exact entrypoints.

## Evidence

`evidence/test-runs/2026-09-25-p2-022-tcp-pg/` (SEPARATE from PGlite).

## Docs updated

- `infra/tcp-postgres/**`
- `infra/RUNBOOK-tcp-startup.md`
- `infra/README.md`, `infra/RUNBOOK-local-db.md`
- `docs/delivery/ACCESS_INVENTORY.md`
- `docs/delivery/OPEN_DECISIONS.md` (**L01 → mitigated on box (TCP)**)

## Readiness classification

**local_tcp_ready** for multi-connection / `pg` Pool / migrate / seed / mint dry-runs on the agent box.  
**Not** G1, **not** production, **not** hardware-actuation ready.
