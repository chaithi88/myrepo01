# TASK-P2-071 — Snapshot-restore hardening (DevOps)

Base: main 86e6093. Branch task/P2-071-snapshot-restore. Local only, no push.

## Root cause
Box snapshot restore does not preserve empty directories, loosens the data-dir mode
(0755) and keeps the old box's postmaster.pid; node_modules are also absent. Postgres
then refuses to start (first failure: "data directory has invalid permissions", then missing
pg_notify/pg_stat/... and the stale pid). start.mjs had no repair path, so P2-063 needed a
manual recovery.

## Change
- infra/tcp-postgres/pgctl.mjs: `repairStoppedCluster()` + `EMPTY_CLUSTER_DIRS`. Only for an
  initialised, stopped cluster: refuses if global/pg_control, pg_wal or base missing; mkdir
  missing empty dirs; chmod 0700; move (not delete) postmaster.pid aside unless it names a
  live postgres for this data dir.
- infra/tcp-postgres/start.mjs: calls it before pg_ctl start (not on --reset/running paths).
- infra/LOCAL_DEMO.md: "After a box snapshot restore" procedure (backup tarball, `npm ci`
  root + infra/tcp-postgres, start, migrate).

## Verification (disposable, :55432)
evidence/test-runs/2026-10-15-p2-071-snapshot-restore/: before EXIT=1, after EXIT=0 with
72 cloud rows preserved, idempotent re-run, negative (missing pg_wal) refused.

## Live demo
Untouched: p2063 postgres pid 123222 and all six loopback ports unchanged; no restart.

## Residual risk
- node_modules is not auto-installed (start prints the npm ci hint); deliberate — no network
  side effects from start.
- Repair cannot recover a snapshot taken mid-write beyond what WAL crash recovery gives.
- Service processes (cloud-api/edge/UIs) still need manual restart after restore.
Chandra: none.
