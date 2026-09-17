# Engineering handoff

Task ID and requirement IDs: **TASK-W1-019** / **RG-004** — disposable PostgreSQL + reproducible local simulation under `infra/`; CI notes; ACCESS_INVENTORY; follow-on from L01
Author and reviewer: RG DevOps (implementer); reviewer: RG Coordinator
Repository branch and commit: `task/W1-019-devops-postgres-ci` — implementation `d3e0759787d2cd493cb853937b2559aedb6f6cb3`; tip `496e092b21b16e69578b32346353545e826e373e`
Specification and contract revisions read: `AGENTS.md`, `docs/source-package/agents/13_DevOps.md`, `docs/delivery/ACCESS_INVENTORY.md`, `OPEN_DECISIONS.md` (L01), `infra/README.md`, `.env.example`, `.github/workflows/ci.yml`, `database/sqlite/README.md`, `database/schema.sql`, `database/migrations/*`, `templates/HANDOFF.md`

## What is implemented
- **Primary local path (no Docker/root):** `infra/pglite` using `@electric-sql/pglite` 0.5.8 → reports **PostgreSQL 18.3**. Scripts: `start` / `migrate` / `health` / `stop` / `verify`.
- Separate disposable data dirs for **rideguard_cloud** and **rideguard_edge** matching `.env.example` plane split.
- Migration apply calls Backend-owned `database/schema.sql` + `0002_w1_006_observation_metadata.sql` (adapts at apply time: skip `pgcrypto` extension + psql `\i` meta; does not rewrite Backend files).
- Optional **`infra/docker-compose.yml`** + `infra/docker/init-databases.sql` for when Docker appears later.
- Shell wrappers under `infra/scripts/`; TCP migrate helper `postgres-migrate-tcp.sh` (requires `psql`).
- CI: existing `lint-test` unchanged; added **`postgres-integration`** job with `services: postgres` + optional PGlite cross-check.
- Docs: `infra/README.md`, `infra/RUNBOOK-local-db.md`, `.env.example` PGlite notes, `ACCESS_INVENTORY.md` re-verified, **L01 → partially mitigated**.

## Files changed
- `infra/README.md`, `infra/RUNBOOK-local-db.md`, `infra/docker-compose.yml`, `infra/docker/init-databases.sql`
- `infra/pglite/*` (package.json, package-lock.json, scripts, README)
- `infra/scripts/pglite-*.sh`, `infra/scripts/postgres-migrate-tcp.sh`
- `.github/workflows/ci.yml`
- `.env.example`, `.gitignore`
- `docs/delivery/ACCESS_INVENTORY.md`, `docs/delivery/OPEN_DECISIONS.md`
- `evidence/test-runs/2026-09-17-w1-019-pglite/*`, `evidence/handoffs/TASK-W1-019.md`

## Interfaces and migrations
- No Backend schema ownership change. DevOps applies existing SQL.
- Connection placeholders:
  - PGlite: `pglite://rideguard_cloud` / `pglite://rideguard_edge` (in-process)
  - TCP (Compose/GHA): `postgresql://rideguard:rideguard@localhost:5432/rideguard_{cloud,edge}`
- Backend store swap to PGlite/`pg` **not implemented** (Backend-owned).

## How to run
```bash
cd /workspace/rideguard-wt-devops/infra/pglite
npm install
npm run verify
```

## Exact verification commands
```bash
cd /workspace/rideguard-wt-devops/infra/pglite && npm run verify
command -v docker || echo 'docker: NOT FOUND'
command -v psql || echo 'psql: NOT FOUND'
# apt-get update  # DENIED — Permission denied; do not retry as primary path
```

## Observed pass fail blocked or not run results
- `npm run verify`: **PASS** — both planes 36 public tables; health PASSED (2026-09-17 CT)
- Docker / system `psql` / `postgres`: **NOT FOUND**
- `apt-get update`: **DENIED** (Permission denied)
- GHA `postgres-integration`: **not run** (no git remote / D02)
- Multi-connection `FOR UPDATE` / Nest `pg` TCP: **not run**
- Backend SQLite→Postgres store swap: **not done** (out of DevOps ownership)

## Screenshots logs and test artifacts
- `evidence/test-runs/2026-09-17-w1-019-pglite/verify-output.txt`
- `evidence/test-runs/2026-09-17-w1-019-pglite/npm-install.txt`
- `evidence/test-runs/2026-09-17-w1-019-pglite/tool-probe.txt`
- `evidence/test-runs/2026-09-17-w1-019-pglite/SUMMARY.txt`

## Negative case and side-effect evidence
- Honest tool failures recorded (docker/psql/apt) — no fabricated TCP Postgres.
- PGlite cannot satisfy TCP `CLOUD_DATABASE_URL` for stock `pg` Pool without an adapter.

## Security privacy and operational implications
- Synthetic tenant only; local placeholders `rideguard`/`rideguard` — not production secrets.
- No cloud purchase; no production deploy; SIGNAL_ACTUATION remains false.

## Known limitations and unresolved decisions
- L01 **partially mitigated**: dialect + disposable DBs via PGlite; TCP Postgres / Docker / apt still blocked on this box.
- D02: no origin — GHA job is ready but unexecuted remotely.
- SQLite/sql.js may remain temporary demo adapter until Backend wires store.

## Rollback and compatibility
- Delete `infra/pglite/data/` (`npm run stop`); revert listed files. No remotes/push. Additive CI job only.

## Next owner and concrete next task
- **RG Backend:** wire optional `PgliteStore` (or `pg` Pool) behind existing SqliteDb APIs; point at `infra/pglite/data/rideguard_cloud` after migrate; re-run concurrency suite.
- **RG Coordinator:** integrate branch when ready; note L01 partial.
- **Chandra (only if full system Postgres/Docker required on this box):** one-line remaining action below.

## Chandra remaining action (if full TCP Postgres on this box is required)
Grant the agent box either (a) passwordless sudo/`apt-get install postgresql postgresql-contrib` + client tools, or (b) Docker Engine on PATH — then re-run `infra/docker-compose.yml` + `./infra/scripts/postgres-migrate-tcp.sh`.

## Readiness stage
**simulated** — disposable Postgres-compatible schema apply verified on-box via PGlite; not bench-tested against multi-connection TCP Postgres; not approved for any named production environment.
