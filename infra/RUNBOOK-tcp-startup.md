# Runbook — TCP Postgres local startup (TASK-P2-022)

**Timezone:** America/Chicago (CT)  
**Path:** disposable TCP PostgreSQL inside the agent Linux box via `infra/tcp-postgres/`  
**Not:** PGlite (`infra/pglite/`), Docker Compose (secondary), or Chandra Mac installs.

`SIGNAL_ACTUATION_ENABLED=false` for all steps below.

## 0. Prerequisites (verified on box)

- Node ≥ 20, npm workspaces
- `cd infra/tcp-postgres && npm install` (pulls `embedded-postgres@18.4.0-beta.17`)
- Port `127.0.0.1:5432` free (or set `RG_PG_PORT` and update URLs)

## 1. Start TCP Postgres (preserve data by default)

```bash
cd /workspace/rideguard   # or devops worktree
cd infra/tcp-postgres
npm install
npm run start
# First wipe only when intentional:
# npm run start -- --reset
```

Expect: `PostgreSQL 18.x`, databases `rideguard_cloud` + `rideguard_edge`, detached postmaster.

## 2. Migrate (Backend-owned files)

```bash
cd infra/tcp-postgres && npm run migrate
```

Applies `database/schema.sql` (what `0001`'s `\i` points at) then **every** `database/migrations/NNNN_*.sql` from `0002` up, in lexical order (globbed, so new files are picked up automatically; `0014` at P2-051). Additive only: no DROP, no TRUNCATE, no reset; takes no flags. Does **not** insert seed tenants (Backend `seedSyntheticFixture` early-returns if any tenant exists).

Single migrate path (P2-051): `infra/tcp-postgres/migrate.mjs`. `./infra/scripts/postgres-migrate-tcp.sh` is now a thin wrapper that execs it (the old psql body only knew `0001`/`0002`). Target another database with full URLs; when either is set, only the URL(s) given are migrated and the `.migrated` marker is not written:

```bash
CLOUD_DATABASE_URL=postgresql://rideguard:rideguard@127.0.0.1:5432/<scratch_db> \
  ./infra/scripts/postgres-migrate-tcp.sh
```

A migration file (0002+) that raises "already exists" now fails the run instead of being skipped: node-pg sends a file as one implicit transaction, so the error rolls back the whole file. `database/schema.sql` is still skipped on an existing database, and the IF NOT EXISTS migrations bring it up to date (verified from a pre-P2-002 schema in P2-051).

## 3. Health + locking (TCP evidence)

```bash
cd infra/tcp-postgres
npm run health
npm run locking-test
# or: npm run verify
```

Locking test: two+ clients, `FOR UPDATE` blocks until commit, READ COMMITTED isolation.

## 4. Env for cloud-api + edge

```bash
export CLOUD_DATABASE_URL=postgresql://rideguard:rideguard@127.0.0.1:5432/rideguard_cloud
export CLOUD_DB_DRIVER=pg
export SIGNAL_ACTUATION_ENABLED=false
export CLOUD_API_BASE_URL=http://127.0.0.1:4000
export EDGE_PORT=4100
export EDGE_SCHOOL_ID=22222222-2222-4222-8222-222222222201
# Optional: EDGE_ACTOR_ID=33333333-3333-4333-8333-333333333301
# EDGE_DATABASE_URL is provisioned for future/parity only — Edge runtime does NOT use it today
# (durable path = EDGE_DATA_DIR NDJSON). Do not require it for Edge start.
# export EDGE_DATABASE_URL=postgresql://rideguard:rideguard@127.0.0.1:5432/rideguard_edge
```

## 5. Synthetic seed + mint-token

Build workspace packages once if needed:

```bash
npm run build -w @rideguard/domain -w @rideguard/api-client -w @rideguard/device-adapters
```

Seed (Backend P2-022 seed-cli): needs only `CLOUD_DB_DRIVER=pg` + `CLOUD_DATABASE_URL` (no SSL / search_path / statement_timeout for local). Logs driver + redacted pg URL. Sticky tenant skips unless `--force` (truncate/delete; schema kept — DevOps still owns migrate).

```bash
CLOUD_DB_DRIVER=pg CLOUD_DATABASE_URL="$CLOUD_DATABASE_URL" \
  npm run seed -w @rideguard/cloud-api
# Reseed disposable TCP data (schema preserved):
CLOUD_DB_DRIVER=pg CLOUD_DATABASE_URL="$CLOUD_DATABASE_URL" \
  npm run seed -w @rideguard/cloud-api -- --force
```

Requires Backend branch `task/P2-022-backend-seed-cli-pg` (or main after integrate). Until then, older seed-cli may still print a sqlite path string — ignore it when driver is pg.

Mint (SEC-014 / P2-018 signed synthetic — LOCAL ONLY):

```bash
npm run mint-token -w @rideguard/cloud-api -- --sub 33333333-3333-4333-8333-333333333301
# Oak guardian example:
npm run mint-token -w @rideguard/cloud-api -- --sub 33333333-3333-4333-8333-333333333306
```

## 6. Start cloud-api + edge

```bash
CLOUD_DB_DRIVER=pg CLOUD_DATABASE_URL="$CLOUD_DATABASE_URL" \
  SIGNAL_ACTUATION_ENABLED=false npm start -w @rideguard/cloud-api
# Expect: "Persistence driver: pg" on :4000

SIGNAL_ACTUATION_ENABLED=false EDGE_PORT=4100 \
  CLOUD_API_BASE_URL=http://127.0.0.1:4000 \
  npm start -w @rideguard/edge
# Expect: actuationEnabled:false, simulationMode:true on :4100
```

## 7. Stop / reset

```bash
cd infra/tcp-postgres
npm run stop                 # preserve data
npm run stop -- --reset      # wipe cluster data
```

## Failure modes

| Symptom | Action |
|---------|--------|
| Port busy | `RG_PG_PORT=5433 npm run start` and update URLs |
| `pg_ctl` missing | `cd infra/tcp-postgres && npm install` |
| Seed no-ops | Any tenant row blocks seed — migrate no longer inserts smoke tenant; if needed `TRUNCATE` tenants only on disposable DB |
| API not `driver: pg` | Export `CLOUD_DB_DRIVER=pg` and `CLOUD_DATABASE_URL=postgresql://...` |
| Conflating with PGlite | PGlite evidence stays under `evidence/test-runs/*pglite*`; TCP under `*-p2-022-tcp-pg*` |

## Edge sim signal feedback (RG Edge P2-022 reply)

Edge durable path today is **`EDGE_DATA_DIR` NDJSON** (`DurableEventLog`), not TCP `rideguard_edge`.
`EDGE_DATABASE_URL` is unused by Edge runtime — future/parity only. **Do not require it for Edge start.**
No Edge-specific infra startup hook beyond the commands below. No live hardware. See `evidence/handoffs/TASK-P2-022-edge-reply.md`.

```bash
npm test -w @rideguard/device-adapters
npm test -w @rideguard/edge
npm run smoke:signed-token -w @rideguard/edge

SIGNAL_ACTUATION_ENABLED=false EDGE_PORT=4100 CLOUD_API_BASE_URL=http://127.0.0.1:4000 \
  npm start -w @rideguard/edge
```

HTTP: `GET /health`; `POST /v1/local/signals/dispatch`; `POST /v1/local/signals/feedback`; `GET /v1/local/signals/:commandId`.
Mint Bearer for default Oak RCC actor:

```bash
npm run mint-token -w @rideguard/cloud-api -- --sub 33333333-3333-4333-8333-333333333301
```

Keep `SIGNAL_ACTUATION_ENABLED=false`. Restart hydrate reloads the journal only — expired/stale commands are **not** auto-replayed.

## Secondary path (not required on this box)

`infra/docker-compose.yml` remains optional when Docker appears. Primary box path is embedded-postgres TCP.


## 8. Full local demo stack (TASK-P2-032)

See **`infra/LOCAL_DEMO.md`** for URLs, preserve-data startup, health curls, and the verified shutdown recipe. Short rules:

- `npm run migrate` skips `database/schema.sql` when relations already exist, then applies every additive migration `0002`+ in order (through `0014` at P2-051). `./infra/scripts/postgres-migrate-tcp.sh` is the same path.
- Do not `seed --force` when the sticky synthetic tenant is present.
- Edge uses `EDGE_DATA_DIR` only (not `EDGE_DATABASE_URL`).
- Optional UI: RCC `127.0.0.1:5173`, TeacherView `127.0.0.1:3002`.
- No public tunnel.
