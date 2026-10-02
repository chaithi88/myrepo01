# Handoff — TASK-P2-032 local demo

**Owner:** RG DevOps  
**Branch:** `task/P2-032-local-demo`  
**Base:** `ebbb905` (main tip at branch create; board docs only — procedure unchanged)  
**Date:** 2026-10-02 America/Chicago (CT)  
**Status:** **stack_up** (loopback demo). Not production. No public tunnel.

## Access (processes left running: YES)

| What | URL | Check |
|------|-----|--------|
| TCP Postgres 18.4 | `127.0.0.1:5432` | `cd infra/tcp-postgres && npm run health` |
| cloud-api | http://127.0.0.1:4000/health | `persistence` = `pg` |
| edge | http://127.0.0.1:4100/health | `actuationEnabled: false` |
| RCC | http://127.0.0.1:5173/ | HTTP 200 |
| TeacherView | http://127.0.0.1:3002/ | HTTP 200 |

Listener PIDs at handoff time (confirm with `ss -ltnp`; they change if restarted):

- postgres **1178621**
- cloud-api node **1181121** (npm **1181030**)
- edge node **1186546** (npm **1186518**)
- rcc vite **1187894** (npm **1187848**)
- teacher next **1187930** (npm **1187849**)

### Env

```bash
export CLOUD_DATABASE_URL=postgresql://rideguard:rideguard@127.0.0.1:5432/rideguard_cloud
export CLOUD_DB_DRIVER=pg
export SIGNAL_ACTUATION_ENABLED=false
export CLOUD_API_BASE_URL=http://127.0.0.1:4000
export EDGE_PORT=4100
export EDGE_HOST=127.0.0.1
export EDGE_SCHOOL_ID=22222222-2222-4222-8222-222222222201
export EDGE_DATA_DIR=/workspace/rideguard-wt-devops-p2032/services/edge/data
# Do not set EDGE_DATABASE_URL for Edge start (NDJSON journal).
```

Local DB password is the documented dev placeholder `rideguard` (not a production secret).

Synthetic tenant already present (`11111111-1111-4111-8111-111111111111` / Synthetic District Alpha). `npm run seed` **skipped**. No `--force`.

Mint (JWT not stored in git):

```bash
npm run mint-token -w @rideguard/cloud-api -- --sub 33333333-3333-4333-8333-333333333301
```

## Shutdown (verified, then restarted and left up)

```bash
cd /workspace/rideguard-wt-devops-p2032/infra/tcp-postgres
npm run stop          # preserves data — proven 2026-10-02 (port 5432 closed)
npm run start         # bring postmaster back

# apps (npm parent or fuser if the child keeps the port)
fuser -k 4000/tcp     # cloud-api — proven closed, then restarted
fuser -k 4100/tcp     # edge — proven closed, then restarted
fuser -k 5173/tcp     # RCC (left up; not cycled)
fuser -k 3002/tcp     # TeacherView (left up; not cycled)
```

Do not use `npm run stop -- --reset` or `seed --force` for this demo.

## Data preservation note

Existing cluster reused via symlink:

`infra/tcp-postgres/data` → `/workspace/rideguard-wt-devops/infra/tcp-postgres/data`

Start failed first because the directory was mode `0755`, `postmaster.pid` was stale (pid 103726 dead), and several empty Postgres dirs (`pg_notify`, `pg_logical/snapshots`, …) were missing. Those were repaired **in place**. `base` / `global` / `pg_wal` kept. **No `--reset`.** After recovery: cloud **43** public tables, **1** tenant; edge DB **42** tables, **0** tenants. `npm run migrate` now treats `relation already exists` on `schema.sql` as an idempotent skip so `0008_p2_020a_pickup_plan_change.sql` can still apply (`pickup_plan_change_request` added).

Worktree `node_modules` must be a real install in that checkout. A symlink to another checkout resolves `@rideguard/*` to the wrong `packages/*/dist` and edge fails with `ERR_MODULE_NOT_FOUND`.

## Evidence

`evidence/test-runs/2026-10-02-p2-032-local-demo/`  
Procedure: `infra/LOCAL_DEMO.md` (also pointed from `infra/RUNBOOK-tcp-startup.md` §8).

## Chandra action

**None.** No sudo, no Mac install, no paid cloud, no public tunnel.

## Coordinator

Integrate `task/P2-032-local-demo`. Stack is already up on this box for demo access at the URLs above.
