# P2-129r — local demo restore after box reboot (STOPPED at PG safety gate)

Observed Thursday, Nov 12, 2026, from 5:00 PM CST through 5:04 PM CST (America/Chicago). Local synthetic demo only. This is not authorization to migrate, start PG into crash recovery, rebuild, or restore over the live data dir.

## Objective / requirements
Bring the loopback demo back exactly as last served: product `ff0554ab` from `/workspace/rideguard-wt-devops-p2109f-serve`, Postgres 18.4 on 127.0.0.1:5432 using the p2089 embedded binaries and the existing data dir `/workspace/rideguard-wt-devops/infra/tcp-postgres/data/cluster`. Fresh logical backup, count comparison vs the Nov 7 p2-127 inventory, then start the six apps, GET-only verification. 0019 stays pending. No initdb, pg_resetwal, reset, wipe, seed, migrate, journey writes, or product fixes. Local evidence commit only; no push.

## Input revision
Current main at branch time: `5e4537d1` ("Board: P2-124b merged"). Main has moved since P2-129-pre (`585d3e16`) and P2-109f docs (`501fe3e2`). Serving worktree HEAD verified read-only: `ff0554ab2459158b899df3fd97d082253296640e`, clean. p2089 worktree was not modified by this task; it already had pre-existing dirty next-env.d.ts / AGENTS.md / CLAUDE.md / recovery log files which were left untouched.

## Verification that the demo is down
Commands (CST):
```
date; uptime; who -b; df -h / /workspace; df -i / /workspace
ss -ltnp '( sport = :5432 or sport = :4000 or sport = :4100 or sport = :5173 or sport = :3002 or sport = :3003 or sport = :3004 )'
```
Results:
- Boot: 2026-11-12 14:50 CST (`who -b`). Uptime at first check 5:00:14 PM CST: 2:09. Capacity: 128G, 16G used, 112G free (13%); inodes 26% (518743/2048000).
- No listeners on 5432/4000/4100/5173/3002/3003/3004.
- No postgres process for the demo data dir. PID 38233 from the leftover postmaster.pid is absent (`/proc/38233` missing).
- An unrelated postgres (pid 83010) is bound only at 127.0.0.1:55891 with `-D /tmp/pg-p2125s3/cluster`. It was not touched and is not the demo.

## PG safety gate (run before any start; start was not performed)
Existing p2089 `node_modules` (and therefore `postgres`/`pg_ctl`/`pg_controldata`) are **absent**. `/usr/lib/postgresql/18/bin` is also absent; only Debian postgresql-client-17 wrappers remain. The dedicated tool tree at `/workspace/rideguard-tools/embedded-pg-18.4/` had only `package.json` and `package-lock.json`.

To obtain an official 18.4 `pg_controldata` without installing a PostgreSQL server or touching p2089:
- Restored the dedicated 18.4 package with `npm ci --ignore-scripts --no-audit --no-fund` in that tool directory (not a worktree) and ran `hydrate-symlinks.js` from `node_modules/@embedded-postgres/linux-x64`. `postgres`/`pg_ctl --version` report **18.4** when `LD_LIBRARY_PATH` includes that package's `native/lib` (libicu soname 60). The embedded package does not ship `pg_controldata`.
- PGDG apt metadata was readable; Debian mirrors returned HTTP 500, so `postgresql-client-18` was not installed. Downloaded `postgresql-18_18.4-1.pgdg13+1_amd64.deb` (SHA256 verified `2f40e14d05c475a9fd017fc03cd0aff6e4f9de2696a32bb665ed6146e26a8a49`), extracted only, did **not** `dpkg -i` (avoids `pg_createcluster`/initdb). Ran:
```
/tmp/p2129r-pgdec/extract/usr/lib/postgresql/18/bin/pg_controldata /workspace/rideguard-wt-devops/infra/tcp-postgres/data/cluster
```
`pg_controldata` version: PostgreSQL 18.4 (Debian 18.4-1.pgdg13+1). Full redacted output: `evidence/test-runs/2026-11-12-p2-129r/pg_controldata.txt`.

**Database cluster state: in production.** Therefore the procedure STOPPED. Postgres was not started. Apps were not started. The stale `postmaster.pid` was recorded and **left in place**.

Material control-file fields:
- pg_control last modified: Fri Oct 30 14:48:57 2026
- Latest checkpoint location: 0/90739C0
- Latest checkpoint's REDO location: 0/9073968
- Latest checkpoint's REDO WAL file: 000000010000000000000009
- Time of latest checkpoint: Fri Oct 30 14:48:53 2026
- TimeLineID 1; NextXID 0:3046; checksum version 1
- WAL files 000000010000000000000009 through 00000001000000000000000B, `global/pg_control`, and `base/` oid dirs are present. PG_VERSION=18.

Starting this cluster would imply crash recovery. That is the explicit stop condition.

Stale pid file (not removed): pid 38233, data dir matches, start timestamp 1793384931 = 2026-10-30 13:28:51 CDT (America/Chicago, then UTC-5), port 5432, listen 127.0.0.1, last line `ready`. No live process. `postmaster.opts` still points at the missing p2089 embedded `postgres` binary with `-p 5432 -h 127.0.0.1`.

Missing expected runtime subdirectories (not created, because start was aborted): pg_commit_ts, pg_dynshmem, pg_logical/mappings, pg_logical/snapshots, pg_notify, pg_replslot, pg_serial, pg_snapshots, pg_stat, pg_stat_tmp, pg_tblspc, pg_twophase, pg_wal/archive_status, pg_wal/summaries. Core files required by the runbook (PG_VERSION, pg_control, base, pg_wal) are present. Data dir mode is 755, not 700.

No current post-reboot server log exists (`/tmp/rg-postgres.log` and `$D/log` absent). Historical excerpts from `/workspace/rideguard-wt-devops-p2089/evidence/test-runs/2026-10-30-p2-090b-restart-recovery/logs/postgres.log` show that the same pid 38233 previously recovered on 2026-10-30 13:28:51 CDT ("database system was not properly shut down; automatic recovery in progress", redo 0/903D2A8..0/903D3B0, then "ready to accept connections"), and the last checkpoint in that log at 2026-10-30 14:48:57 CDT is LSN 0/90739C0 / redo 0/9073968 — the same LSNs now in pg_control. That is context only; it is not permission to start crash recovery now.

Filesystem mtimes under the data dir and much of `/workspace` are 2026-11-10 08:29–08:31 CST, consistent with a later copy or snapshot restamp. Combined with a control-file time still at Oct 30 14:48, this does not prove the on-disk cluster contains every later read-only session's expected bytes; the Nov 7 logical dumps remain the preserved verified copy (see below). No restore over the live dir was attempted.

## Additional blockers (would have stopped app start even if PG were cleanly shut down)
Per the task: do not `npm ci`/rebuild unless existing builds are genuinely missing, and if they are missing, stop and report.
- p2089 `infra/tcp-postgres/node_modules` is entirely missing, so the required demo postgres/pg_ctl binaries are not available at the mandated path. Dedicated 18.4 tools were version-smoked only; they were not used to start the demo, and p2089 was not reinstalled.
- `/workspace/rideguard-wt-devops-p2109f-serve/node_modules` and all four package `dist/` trees are missing. No rebuild was performed. The serving worktree contents were not modified.
- PostgreSQL 18 client tools (`pg_dump` 18) are not installed (Debian apt mirrors returned 500 during `apt-get update`; PGDG-only metadata was available). A fresh 2026-11-12 logical backup therefore could not be taken and was not attempted, because PG was not started.

## Backup / counts / 0019 / health (not run)
PG was not started, so there is no new `/workspace/rideguard-backups/2026-11-12-p2-129r/`, no live row-count comparison, no 0019/index confirmation against a running catalog, no dismissal_session status counts, and no app health or `/v1/me` checks.

The existing Nov 7 backup is still present at `/workspace/rideguard-backups/2026-11-07-p2-127-144831/`. `sha256sum -c SHA256SUMS` passed:
- rideguard_cloud.dump: 30b0afc3080f3e35d09df851f73d4e40235cd50f3b267bad44e03e58d06f9c3e
- rideguard_edge.dump: 9267ba4cf12d5b3579ded9611813e599f51234795d0b62b5b5c5195cc8cbf0a1
Files remain mode 600. The directory mode is now 755 (was 700 on Nov 7); this was recorded, not "fixed." p2-127 inventories remain in `/workspace/rideguard-wt-devops-p2127/evidence/test-runs/2026-11-07-p2-127-token-dry-run/`.

## Live unchanged / no-write assurance
No demo PG or app process was started. No listener appeared on the seven demo ports. No initdb, pg_resetwal, migrate, seed, wipe, direct SQL, session start, journey POST, or QR helper. p2089 node_modules was not created or cleaned. The dedicated tool install was limited to restoring missing package files already specified by its lockfile, for read-only controldata support and a version smoke; no cluster was created there. The `/tmp/pg-p2125s3` instance was not touched. Reachability remains loopback-only once a future authorized start occurs; Chandra cannot reach this demo from her own device, only via this computer's desktop browser — and right now there is nothing listening on the demo ports.

## Files changed / interfaces / migrations
Evidence only, in this worktree: `evidence/test-runs/2026-11-12-p2-129r/` and `evidence/handoffs/TASK-P2-129r.md`. No product, schema, or migration edits. 0019 was not applied.

## Next owner / smallest action / rollback
Owner: Coordinator / Chandra. The exact blocker is the pg_controldata state **in production**, which forbids starting PG under this task. After an explicit scoped decision, a later task would still also need: (1) sanctioned restoration of the p2089 18.4 binaries or an approved substitute, without cleaning a live install; (2) a decision on whether to allow crash recovery on this data dir versus some other approved recovery path; (3) npm ci/rebuild of the missing p2109f-serve builds, which this task was told to stop and report rather than perform; (4) PostgreSQL 18 client tools for the required logical backup before apps start. Re-run pg_controldata immediately before any later start. Rollback: none for the demo databases (no start, no writes). Evidence-only commit may be reverted with a new commit. m-db rollback remains print-only. No production/pilot/G1 claim.

## Timestamps (America/Chicago)
- Boot: 2026-11-12 2:50 PM CST
- First down-check: 2026-11-12 5:00:14 PM CST
- pg_controldata: 2026-11-12 5:03 PM CST
- PG start / backup / app start / verification: not performed
