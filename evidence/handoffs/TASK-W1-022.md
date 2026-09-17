# Engineering handoff

Task ID and requirement IDs: **TASK-W1-022** / **L01** follow-on — Cloud-api PGlite/`pg` store swap and concurrency re-run (after W1-019)
Author and reviewer: RG Backend (implementer); reviewer: RG Coordinator
Repository branch and commit: `task/W1-022-backend-pglite-store` — implementation `c01d2e7a70abc6838ba5ff2214b377138b3b5e7b`
Specification and contract revisions read: `infra/README.md`, `infra/RUNBOOK-local-db.md`, `infra/pglite/*`, `database/schema.sql`, `database/sqlite/README.md`, `services/cloud-api` SqliteDb + tests, `evidence/handoffs/TASK-W1-019.md`

## What is implemented
- Shared async **`DbClient`** surface (`exec` / `get` / `all` / `run` / `transaction` / `close`) used by all services.
- Adapters:
  - **`SqliteDb`** (sql.js) — default demo; unchanged schema path `database/sqlite/schema.sqlite.sql`
  - **`PgliteStore`** — `@electric-sql/pglite`; applies Backend-owned `database/schema.sql` + `0002_*` via mirrored sql-prep; opens `infra/pglite/data/rideguard_cloud` or in-memory for tests
  - **`PgStore`** — light `pg` Pool behind same interface when `CLOUD_DATABASE_URL=postgresql://...` (TCP required)
- Selection: `CLOUD_DB_DRIVER=sqljs|pglite|pg` (default **sqljs**); URL infer for `postgresql://` / `pglite://`
- Service layer converted to async `DbClient` (minimal API churn; Fastify handlers already async)
- Compat shim `src/db/pg-compat.sql` adds `idempotency_record.response_status` (present in SQLite adapter, missing in `schema.sql`)
- Tests: `test/pglite-store-w1-022.test.ts` — seed, school scope, INV-01, version conflict, single-process parallel race
- README documents drivers + PGlite vs TCP residual gaps
- **No RG-011. No production.**

## Files changed
- `services/cloud-api/src/db/{types,client,pglite-store,pg-store,sql-prep,pg-compat,seed}.ts|sql`
- All cloud-api services / routes / auth / tests (async DbClient)
- `services/cloud-api/test/pglite-store-w1-022.test.ts` (new)
- `services/cloud-api/README.md`, `package.json` (+ `@electric-sql/pglite`, `pg`)
- `.env.example` — `CLOUD_DB_DRIVER` note
- `evidence/test-runs/2026-09-17-w1-022-pglite-store/*`, `evidence/handoffs/TASK-W1-022.md`

## Interfaces and migrations
- Schema ownership unchanged under `database/`; PGlite apply reuses DevOps prep rules (skip pgcrypto / `\i`)
- Additive service-local compat only: `response_status` on idempotency_record
- Membership seed IDs switched to UUIDs (Postgres UUID columns)

## How to run
```bash
cd /workspace/rideguard-wt-backend2
npm install
npm run build -w @rideguard/domain
# default sql.js demo
npm start -w @rideguard/cloud-api
# PGlite
cd infra/pglite && npm run verify
CLOUD_DB_DRIVER=pglite npm start -w @rideguard/cloud-api
```

## Exact verification commands
```bash
cd /workspace/rideguard-wt-backend2
git log -1 --oneline
cd infra/pglite && npm install && npm run verify
cd /workspace/rideguard-wt-backend2
npm install
npm run build -w @rideguard/domain
npm test
```

## Observed pass fail blocked or not run results
- `npm run build -w @rideguard/domain`: **PASS**
- `npm test`: **PASS** — domain 20, device-adapters 15, cloud-api 34 (includes 6 PGlite cases)
- `infra/pglite` `npm run verify`: **PASS** (36 public tables / plane)
- TCP `pg` Pool against live Postgres: **not run** (no Docker/psql on box)
- Multi-connection `FOR UPDATE` races: **not run** (PGlite single-connection limit)
- Production deploy / RG-011: **not run** (forbidden / out of scope)

## Screenshots logs and test artifacts
- `evidence/test-runs/2026-09-17-w1-022-pglite-store/npm-test-output.txt`
- `evidence/test-runs/2026-09-17-w1-022-pglite-store/domain-build.txt`
- `evidence/test-runs/2026-09-17-w1-022-pglite-store/CONCURRENCY-NOTES.md`
- `evidence/test-runs/2026-09-17-w1-022-pglite-store/SUMMARY.txt`

## Negative case and side-effect evidence
- Stale version → 409 `VERSION_CONFLICT` under PGlite
- Cross-school → 403
- INV-01 duplicate dismissal insert rejected
- Parallel twin starts → one success + one conflict on single connection

## Security privacy and operational implications
- Synthetic Oakridge/Pinecrest only; no production DB
- SIGNAL_ACTUATION remains false; no RG-011

## Known limitations and unresolved decisions
- PGlite cannot replace multi-connection TCP Postgres evidence
- `PgStore` migrate flag applies compat only — full DDL via DevOps `postgres-migrate-tcp.sh`
- sql.js remains default demo driver

## Rollback and compatibility
- Revert branch; sql.js path unchanged as default
- No remotes/push (D02)

## Next owner and concrete next task
- **RG Coordinator**: integrate branch; mark W1-022 done in backlog
- **RG QA**: optional GHA/`postgres-integration` concurrency when remote CI available
- **RG DevOps**: no change required unless TCP Compose appears on box

## Readiness stage
**simulated** — PGlite store wired and concurrency smoke green in-process; not bench-tested against multi-connection TCP Postgres; not approved for production.
