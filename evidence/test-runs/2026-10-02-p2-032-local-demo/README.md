# P2-032 local demo evidence — 2026-10-02 CT

Worktree: /workspace/rideguard-wt-devops-p2032
Branch: task/P2-032-local-demo
Base: ebbb905 (Board: start P2-028 local completion wave)

## Commands (preserve data; no --reset; no seed --force)

```
cd infra/tcp-postgres && npm install
# repair only (documented in LOCAL_DEMO.md): chmod 700 cluster; drop stale postmaster.pid; mkdir missing empty pg_* dirs
npm run stop     # verified down
npm run start    # verified up, data preserved
npm run health   # PASSED — cloud 43 tables / 1 tenant; edge 42 tables / 0 tenants
cd ../..
npm run seed -w @rideguard/cloud-api   # skipped: tenant already present
```

cloud-api: CLOUD_DB_DRIVER=pg CLOUD_DATABASE_URL=postgresql://rideguard:rideguard@127.0.0.1:5432/rideguard_cloud SIGNAL_ACTUATION_ENABLED=false HOST=127.0.0.1 PORT=4000 npm start -w @rideguard/cloud-api
Stop proof: port 4000 closed, then restarted.
Health: {"ok":true,"service":"cloud-api","persistence":"pg"}

edge: SIGNAL_ACTUATION_ENABLED=false EDGE_HOST=127.0.0.1 EDGE_PORT=4100 CLOUD_API_BASE_URL=http://127.0.0.1:4000 EDGE_DATA_DIR=<worktree>/services/edge/data npm start -w @rideguard/edge
Stop proof: port 4100 closed, then restarted.
Health: actuationEnabled false, simulationMode true (see 07-edge-health.json)

mint-token --sub 33333333-3333-4333-8333-333333333301 → compact JWT (redacted, not stored). See 06-mint.txt.

Optional UI left up: RCC http://127.0.0.1:5173/ HTTP 200; TeacherView http://127.0.0.1:3002/ HTTP 200. Not stop-cycled.

## Left running (2026-10-02 ~17:30 CT)

| Process | PID (listener) | Parent npm PID | Bind |
|---------|----------------|----------------|------|
| postgres | 1178621 | pg_ctl detached | 127.0.0.1:5432 |
| cloud-api node | 1181121 | 1181030 | 127.0.0.1:4000 |
| edge node | 1186546 | 1186518 | 127.0.0.1:4100 |
| rcc vite node | 1187894 | 1187848 | 127.0.0.1:5173 |
| teacher next-server | 1187930 | 1187849 | 127.0.0.1:3002 |

PIDs are box-local and will change after a restart. Confirm with `ss -ltnp`.

## Files

- 01-pg-stop.txt — stop + status running false + port 5432 closed
- 02-pg-start.txt — start preserve data
- 03-pg-health.txt — health PASSED
- 04-seed-no-force.txt — seed skipped (tokens in CLI output already truncated by the tool)
- 05-cloud-health.json
- 06-mint.txt — redacted
- 07-edge-health.json
