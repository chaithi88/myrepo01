# P2-090b restart recovery (local synthetic, Fri 2026-10-30 CT)

Same procedure as P2-090 (Oct 16) and runbook §1. Loopback only, no push, no migrations, seed, reset, restore or initdb.

**Cause: box restart / snapshot re-hydration, not a Postgres crash.** Box booted 2026-10-30 12:14 CT (`uptime -s`;
`last` not installed, no journal) on a fresh OS image (/var/log dated Oct 22). Every /workspace file was rewritten
between 16:42 and 16:46 CT on Oct 25 (diagnosis.txt timeline). After that, nothing in any RideGuard tree changed until other
agents' work today. All gitignored or out-of-/workspace state was gone: p2089 node_modules, packages/*/dist,
apps/*/.next, infra/tcp-postgres/node_modules (embedded binaries) and /usr/bin pg_dump/psql/pg_restore. The previous PG
log (p2-090 logs/postgres-start.log) ends at 2026-10-25 15:04:36 CT with a routine checkpoint. It has no shutdown,
PANIC or crash lines; its only FATALs are 3 "database p2092_scratch_cloud_fresh does not exist" lines from P2-092 scratch
work at 14:28. postmaster.pid still held the Oct 16 P2-090 postmaster (pid 34180, status "ready"), so Postgres was
killed with the box, not crashed. The demo has most likely been down since about Oct 25 16:40 CT.

**Data dir** `/workspace/rideguard-wt-devops/infra/tcp-postgres/data/cluster`: intact. PG_VERSION=18; base/ has 15 DB
dirs (7139 files); global/pg_control is present; pg_wal has segments 09, 0A and 0B. As after P2-090, the mode was 755,
the 14 required empty dirs were missing, and postmaster.pid was stale (34180, dead). Before any change I took a raw copy:
`/workspace/rideguard-backups/raw-cluster-20261030T1328-p2090b.tgz`
(sha256 46f0d666ad197371ac9245962671e4c1c584caa03852419c6ffadd1ca6de0b83). The P2-089 and P2-092 dump checksums still verify OK.

**Repairs (P2-071-safe only, repairs.txt):** I recreated the 14 empty dirs, set chmod 0700 and moved postmaster.pid to
postmaster.pid.stale-34180. I re-hydrated the binaries with `npm ci` in p2089 infra/tcp-postgres, which installed
embedded-postgres 18.4.0-beta.17, then ran its hydrate-symlinks.js by hand because npm blocks the postinstall.
**Start:** `pg_ctl start` on the existing dir with `-p 5432 -h 127.0.0.1`. Crash recovery ran from redo 0/903D2A8 to
0/903D3B0 (under 1 record), finished with an end-of-recovery checkpoint and reported ready (logs/postgres.log).

**Counts:** cloud has 49 tables and edge has 47. Both are **identical (0 deltas)** to P2-089 counts-after-*, P2-090
counts-*-after-smoke and P2-092 counts-live-after-* (Oct 25 14:19), with visit_party=1, audit_event=4,
outbox_event=5 and idempotency_record=14. The newest row timestamp in cloud is still 2026-10-16 10:46:15 CT, from the
P2-089 smoke (last-writes-cloud.txt). The demo activity after P2-090 that P2-102 noted was read-only. That includes the
Oct 25 15:00 `uuid "undefined"` error on a pickup_plan_change_request SELECT, which matches the known P2-089
non-UUID cancel defect class but is only a read. The edge NDJSON journal (p2038) is 0 bytes, as before.

**Demo:** I ran root `npm ci` plus the four prebuilds in p2089 only (logs/npm-ci-build.txt), then started the services
with scripts/start-services.sh, which is identical to P2-090 and runbook §5. Serving worktree HEAD 7412a7a has no
product diff against e453dc0. delegate-web was not started.
Health: all 5 return 200; cloud persistence=pg; edge actuationEnabled=false and signalActuationEnabled=false;
SIGNAL_ACTUATION_ENABLED=false on all 5 PIDs. Every listener is bound to 127.0.0.1, with 0 non-loopback binds on the demo
ports. Read-only GETs all returned 200: /v1/me, /v1/parent/today (Avery), the session snapshot and the sessions list. With
timestamp keys stripped, the bodies are identical to the P2-090 probes for the same dates. Counts are unchanged after the smoke.
PIDs: pids.txt and serving.txt. Commands: commands.txt.

The logs under logs/ keep growing while the demo runs, so the committed copies are a snapshot taken at commit time.
