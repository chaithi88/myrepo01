# Local demo — TASK-P2-032

**Scope:** loopback only (`127.0.0.1`). No public tunnel, no paid cloud, no production deploy.  
**Actuation:** `SIGNAL_ACTUATION_ENABLED=false` always. Edge still ignores it for enablement and reports `actuationEnabled: false`.  
**Data:** preserve the existing TCP cluster. Do **not** pass `--reset` or `seed --force` unless you intend to wipe synthetic rows.

Worktree used for this bring-up: `/workspace/rideguard-wt-devops-p2032` on `task/P2-032-local-demo` (base `ebbb905`).

## What is listening (after a successful start)

| Service | URL | Notes |
|---------|-----|--------|
| TCP Postgres 18.4 | `127.0.0.1:5432` | user/password `rideguard` / `rideguard` (local only) |
| cloud-api | http://127.0.0.1:4000/health | `{"persistence":"pg"}` |
| edge | http://127.0.0.1:4100/health | `actuationEnabled: false`, NDJSON journal |
| RCC (optional) | http://127.0.0.1:5173/ | Vite; default API `http://127.0.0.1:4000` |
| TeacherView (optional) | http://127.0.0.1:3002/ | Next; `NEXT_PUBLIC_API_BASE_URL` defaults to `:4000` |

Cloud DB: `postgresql://rideguard:rideguard@127.0.0.1:5432/rideguard_cloud`  
Edge runtime does **not** use `EDGE_DATABASE_URL`. Journal: `EDGE_DATA_DIR` (this demo: `services/edge/data` in the worktree). `rideguard_edge` is provisioned for parity only.

## Startup (preserve data)

```bash
cd /workspace/rideguard-wt-devops-p2032   # or any checkout of this branch
cd infra/tcp-postgres && npm install && npm run start    # no --reset
npm run migrate    # schema.sql "already exists" is skipped; additive migrations still run
npm run health

cd /workspace/rideguard-wt-devops-p2032
npm install   # worktree must have its own node_modules (do not symlink another checkout)
npm run build -w @rideguard/domain -w @rideguard/api-client -w @rideguard/device-adapters

export CLOUD_DATABASE_URL=postgresql://rideguard:rideguard@127.0.0.1:5432/rideguard_cloud
export CLOUD_DB_DRIVER=pg
export SIGNAL_ACTUATION_ENABLED=false
export HOST=127.0.0.1 PORT=4000

# Sticky synthetic tenant: seed skips. Do not --force unless you mean to truncate rows.
npm run seed -w @rideguard/cloud-api

npm start -w @rideguard/cloud-api
# separate shell:
SIGNAL_ACTUATION_ENABLED=false EDGE_HOST=127.0.0.1 EDGE_PORT=4100 \
  CLOUD_API_BASE_URL=http://127.0.0.1:4000 \
  EDGE_SCHOOL_ID=22222222-2222-4222-8222-222222222201 \
  EDGE_DATA_DIR="$PWD/services/edge/data" \
  npm start -w @rideguard/edge

# optional UIs
npm run dev -w @rideguard/rcc -- --host 127.0.0.1 --port 5173 --strictPort
npm run dev -w @rideguard/teacher-web -- --hostname 127.0.0.1 --port 3002
```

Mint (do not commit the JWT):

```bash
npm run mint-token -w @rideguard/cloud-api -- --sub 33333333-3333-4333-8333-333333333301
```

## After a box snapshot restore (P2-071)

A box/VM snapshot restore can come back with: no demo processes running, every
`node_modules` missing, the cluster's empty subdirectories dropped (pg_notify,
pg_stat, pg_tblspc, pg_snapshots, pg_serial, pg_commit_ts, pg_dynshmem,
pg_replslot, pg_twophase, pg_logical/{snapshots,mappings}, pg_wal/{archive_status,summaries}),
the data dir mode loosened to 0755, and a stale `postmaster.pid` from the old box.
Postgres refuses to start in that state.

Procedure (preserves data; never `--reset`):

```bash
# 0. Back up the raw data dir FIRST (outside git), e.g.
tar czf /workspace/<backup-dir>/tcp-postgres-data-$(date +%Y%m%dT%H%M).tgz -C infra/tcp-postgres data
# 1. Reinstall dependencies in the SERVING worktree (lockfiles, no upgrades)
npm ci                                    # repo root workspaces
(cd infra/tcp-postgres && npm ci)         # embedded-postgres binaries live here
# 2. Start. Since P2-071 start.mjs repairs a STOPPED cluster automatically:
#    recreates missing empty dirs, chmod 0700, moves a stale postmaster.pid aside
#    (only if its pid is not a live postgres for this data dir). It REFUSES if
#    PG_VERSION is present but global/pg_control, pg_wal or base is missing —
#    that is real data loss: restore the tarball instead.
(cd infra/tcp-postgres && npm run start)  # no --reset; crash recovery runs on first start
# 3. Then migrate (additive) and start the services as in "Startup" above.
```

Never run start/repair experiments against the live cluster; copy the data dir
and use `RG_PG_PORT=<alt port>` in a scratch worktree (see
`evidence/test-runs/2026-10-15-p2-071-snapshot-restore/`).

## Health checks

```bash
curl -s http://127.0.0.1:4000/health    # persistence pg
curl -s http://127.0.0.1:4100/health    # actuationEnabled false
cd infra/tcp-postgres && npm run health
```

## Shutdown (verified 2026-10-02 CT, then stack restarted and left up)

Postgres stop **preserves** data:

```bash
cd infra/tcp-postgres && npm run stop          # proven: port 5432 closed, status running=false
# npm run stop -- --reset                      # WIPE — not used for this demo
```

App processes: stop the `npm start` / `npm run dev` PID, or if the port stays open:

```bash
fuser -k 4000/tcp 4100/tcp 5173/tcp 3002/tcp
```

P2-032 proved stop-then-start for Postgres, cloud-api, and edge. RCC and TeacherView were left running (HTTP 200) and were not cycled.

## This box's preserved cluster

The P2-022 data directory is the real directory  
`/workspace/rideguard-wt-devops/infra/tcp-postgres/data`  
and is symlinked into this worktree as `infra/tcp-postgres/data` (gitignored).  
On 2026-10-02 the cluster would not start until, **without `--reset`**:

1. `chmod 700` on `data/cluster` (was `0755`; Postgres requires `0700` or `0750`).
2. Remove stale `postmaster.pid` (pid 103726 was not running; pid file still named the old worktree path).
3. Recreate empty missing directories (`pg_notify`, `pg_logical/snapshots`, `pg_logical/mappings`, and the other initdb empty dirs). `base/`, `global/`, and `pg_wal/` were kept. Recovery completed. Tenant `Synthetic District Alpha` (`11111111-1111-4111-8111-111111111111`) still present — seed skipped.

If that symlink is absent, `npm run start` creates a **new** cluster under the checkout (still no wipe of the old directory).

## P2-038 rebuild (2026-10-03 CT)

Serving checkout is `/workspace/rideguard-wt-devops-p2038` at `bc9bc0180bc3cc23f79da30693a61af8bfa65c01` (not the P2-032 worktree). Same preserved cluster via symlink `infra/tcp-postgres/data` → `/workspace/rideguard-wt-devops/infra/tcp-postgres/data`. Startup commands above still apply from that checkout. See `evidence/handoffs/TASK-P2-038.md`.

## P2-040 refresh (2026-10-03 CT)

Serving checkout is `/workspace/rideguard-wt-devops-p2040` on `task/P2-040-devops-demo-refresh`. Processes were started from main tip `eaf688462cddf3205e969dd151edc7153a8ff773` (a later evidence commit on this branch does not change running code until the next restart). Same preserved cluster via symlink `infra/tcp-postgres/data` → `/workspace/rideguard-wt-devops/infra/tcp-postgres/data`. Edge journal left at `/workspace/rideguard-wt-devops-p2038/services/edge/data`. `SIGNAL_ACTUATION_ENABLED=false`. Parent UI (`apps/parent-web`, port 3003) is not part of this stack. See `evidence/handoffs/TASK-P2-040.md`.

## P2-046 refresh (2026-10-09 CT)

Serving checkout is `/workspace/rideguard-wt-devops-p2046` on `task/P2-046-devops-demo-refresh`, started from main `25dd228` (product = `4606f78`). Migrations 0013/0014 applied to `rideguard_cloud` only (additive). Same preserved cluster via the `infra/tcp-postgres/data` symlink. Edge journal still `/workspace/rideguard-wt-devops-p2038/services/edge/data`. **Parent web now runs**:

```bash
NEXT_PUBLIC_CLOUD_API_URL=http://127.0.0.1:4000 NEXT_PUBLIC_API_MODE=cloud \
  npm run dev -w @rideguard/parent-web -- --hostname 127.0.0.1   # port 3003 from package.json
```

Sign in as a synthetic guardian in the panel. Set School date to today; the default is a stale fallback. See `evidence/handoffs/TASK-P2-046.md`.
