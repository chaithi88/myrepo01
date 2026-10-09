# Infrastructure — RideGuard local simulation

**Owner:** RG DevOps  
**Requirement:** RG-004 (local DB / simulation environment)

## Primary path for TCP / multi-connection (P2-022): embedded-postgres

Disposable **real TCP PostgreSQL 18.x** via npm `embedded-postgres` under `infra/tcp-postgres/`. No Docker, no root. **Keep evidence separate from PGlite.**

| Plane | Database | Placeholder URL |
|-------|----------|-----------------|
| Cloud | `rideguard_cloud` | `postgresql://rideguard:rideguard@127.0.0.1:5432/rideguard_cloud` |
| Edge  | `rideguard_edge`  | `postgresql://rideguard:rideguard@127.0.0.1:5432/rideguard_edge` |

```bash
cd infra/tcp-postgres
npm install
npm run start          # preserve data (use --reset to wipe)
npm run migrate
npm run health
npm run locking-test   # FOR UPDATE / isolation — TCP only
npm run verify
npm run stop           # preserve data
```

Full procedure (seed, mint-token, cloud-api + edge): **`infra/RUNBOOK-tcp-startup.md`**.

## In-process path (no TCP): PGlite


Disposable **Postgres-compatible** databases via [`@electric-sql/pglite`](https://pglite.dev) (WASM Postgres 18.x) under `infra/pglite/`.

| Plane | Data directory | Placeholder URL |
|-------|----------------|-----------------|
| Cloud | `infra/pglite/data/rideguard_cloud` | `pglite://rideguard_cloud` |
| Edge  | `infra/pglite/data/rideguard_edge`  | `pglite://rideguard_edge` |

TCP URLs from `.env.example` (`postgresql://rideguard:rideguard@localhost:5432/rideguard_*`) remain the contract for **real** Postgres (Docker Compose optional artifact, or GitHub Actions `services: postgres`).

### Exact commands

```bash
cd infra/pglite
npm install          # once — installs @electric-sql/pglite into this folder
npm run start        # create/open cloud + edge data dirs
npm run migrate      # apply database/schema.sql + additive migrations
npm run health       # verify tables + synthetic tenant smoke
# or
npm run verify       # start && migrate && health

npm run stop         # wipe disposable data dirs
npm run stop -- --keep  # remove markers only
```

Wrappers (same effect):

```bash
./infra/scripts/pglite-start.sh
./infra/scripts/pglite-migrate.sh
./infra/scripts/pglite-health.sh
./infra/scripts/pglite-stop.sh
```

### Migration path (Backend-owned files)

DevOps scripts **call** Backend files; they do not rewrite schema ownership:

1. Baseline: `database/schema.sql` (migration `0001_m0_core.sql` is `\i ../schema.sql` for psql)
2. Additive: `database/migrations/0002_w1_006_observation_metadata.sql`

PGlite apply notes (`infra/pglite/sql-prep.mjs`):

- Skips `CREATE EXTENSION pgcrypto` (unavailable in WASM; `gen_random_uuid()` is built-in on PG16+)
- Skips psql meta-commands (`\i`, etc.)

When TCP Postgres exists (no `psql` needed since P2-051; the script runs `infra/tcp-postgres/migrate.mjs`, which applies `schema.sql` + every migration `0002`+ in order, additively):

```bash
export CLOUD_DATABASE_URL=postgresql://rideguard:rideguard@localhost:5432/rideguard_cloud
export EDGE_DATABASE_URL=postgresql://rideguard:rideguard@localhost:5432/rideguard_edge
./infra/scripts/postgres-migrate-tcp.sh
```

### What PGlite proves vs full Postgres

| Capability | PGlite (this box) | Full Postgres (TCP / GHA / Docker) |
|------------|-------------------|-------------------------------------|
| Apply `database/schema.sql` dialect | **Yes** (verified) | Yes |
| UUID / JSONB / TEXT[] / TIMESTAMPTZ | **Yes** | Yes |
| Disposable cloud + edge planes | **Yes** (two data dirs) | Yes (two DBs) |
| TCP `CLOUD_DATABASE_URL` for Nest/`pg` | **No** (in-process only) | Yes |
| Multi-connection races / `FOR UPDATE` | **Not proven** | Required for W1 concurrency suite |
| PostgreSQL RLS policies | **N/A** (none in schema yet) | When Backend adds policies |
| `pgcrypto` extension | Skipped (built-in UUID) | Available |

SQLite/sql.js remains a temporary cloud-api demo adapter (`database/sqlite/README.md`). Postgres validation path is now PGlite locally + GHA `services: postgres` when remote CI runs.

### Backend wire-up (store swap — Backend-owned)

Suggested adapter boundary (do not implement in DevOps paths):

1. Keep service APIs unchanged.
2. Add a `PgliteStore` (or `pg` Pool) behind the same interfaces as `SqliteDb`.
3. For local: `PGlite.create('infra/pglite/data/rideguard_cloud')` after `npm run migrate`.
4. For CI/real: `new Pool({ connectionString: process.env.CLOUD_DATABASE_URL })`.
5. Re-run Backend concurrency suite; attach evidence under `evidence/test-runs/`.

## Optional Docker Compose (when Docker appears)

`infra/docker-compose.yml` — **not** the primary path on this box (Docker not on PATH; apt denied).

```bash
docker compose -f infra/docker-compose.yml up -d
./infra/scripts/postgres-migrate-tcp.sh   # wrapper → infra/tcp-postgres/migrate.mjs (P2-051)
```

## CI

See `.github/workflows/ci.yml`:

- Existing `lint-test` Node job — unchanged.
- `postgres-integration` job with `services: postgres` — creates `rideguard_edge`, then runs `(cd infra/tcp-postgres && npm ci) && ./infra/scripts/postgres-migrate-tcp.sh` (P2-051b). The wrapper applies `database/schema.sql` + every additive migration via `CLOUD_DATABASE_URL` / `EDGE_DATABASE_URL` pointing at the GHA service DBs. Additive only; no reset. This box has no remote, so the job is not executed on real GitHub Actions here.

## Runbook

See `infra/RUNBOOK-local-db.md`.
