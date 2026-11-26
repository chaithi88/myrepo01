# P2-129b live cutover — 2026-11-25 (America/Chicago, CST)

Chandra's own yes in chat: Wed Nov 25, 2026, 7:24 PM CT — "Yes, start the real database, apply 0019 and serve c8e0662e".
Live cutover of the local synthetic demo only. No journey writes on live. Guardian / delegate journeys remain reserved for Chandra; they were verified on a copy on Nov 24, not live.

## Re-verify (read-only, before start)

19:25:05–19:25:22 CST:

- Demo ports 5432/4000/4100/5173/3002/3003/3004 free. No postgres processes. No 55xxx listeners.
- Original cluster still `in production`. Last modified Fri Oct 30 14:48:57 2026. Checkpoint 0/90739C0, redo 0/9073968, WAL `000000010000000000000009`.
- SHA256 vs Nov 24 / Nov 12 manifest (manifests identical): 7206 files, 197639143 bytes, **SHA256_PASS**. `postmaster.pid` present, recorded PID 38233 not alive.
- Dedicated 18.4 tools intact (`postgres`/`pg_ctl` 18.4). PGDG clients 18.7. Serve worktree `/workspace/rideguard-wt-devops-p2129b-serve` detached at `c8e0662e7325f4629fccfa285e2b427886cab6fd`, clean, four package dists present.
- `df`: `/` 5% used, 123G / 1.97M inodes free; `/workspace` 21% used, 95G / 7.37M inodes free.

## Start attempts (no WAL repair)

1. **19:26:57 CST** — script removed stale `postmaster.pid` (dead 38233) and started 18.4. Postgres refused: data dir mode was **0755** (hydration). FATAL: invalid permissions (wants 0700 or 0750). No recovery ran. File count after pid removal: 7205 / 197639014 (exactly minus the 129-byte pid). Control file unchanged. Log: `live-logs/postgres-startup.attempt1-perms-denied.log`. Then `chmod 700` on the data dir only (19:27:23 CST).
2. **19:27:29 CST** — FATAL: `could not open directory "pg_notify": No such file or directory`, then shut down. Not PANIC, corruption, invalid page, or checksum. Empty runtime dirs were absent (same snapshot/hydration gap as P2-071 / Nov 12 and Nov 24 rehearsals). Core `PG_VERSION`, `global/pg_control`, `pg_wal`, `base` present. Log: `live-logs/postgres-startup.attempt2-missing-pg_notify.log`. Created only the missing empty P2-071 dirs (mode 700): pg_commit_ts, pg_dynshmem, pg_logical/mappings, pg_logical/snapshots, pg_notify, pg_replslot, pg_serial, pg_snapshots, pg_stat, pg_stat_tmp, pg_tblspc, pg_twophase, pg_wal/archive_status, pg_wal/summaries. No initdb, no pg_resetwal, no data rewrite.
3. **19:28:13 CST** — start succeeded. PID **58104**. Bind 127.0.0.1:5432, socket `/tmp/p2129b-live-sock`.

### Recovery log summary (successful start)

Same short redo as the Nov 12 and Nov 24 copy rehearsals:

- interrupted; last known up 2026-10-30 14:48:57 CDT
- not properly shut down; automatic recovery in progress
- redo starts at 0/9073968
- normal end-of-WAL: `invalid record length at 0/9073A70: expected at least 24, got 0`
- redo done at 0/9073A38
- end-of-recovery checkpoint; ready 19:28:13.802 CST

No PANIC, corruption, invalid page, or checksum errors.

## Pre-0019 dumps

`/workspace/rideguard-backups/2026-11-24-p2-129b/live-pre-0019/` (700/600), taken 19:28:13 CST with `PGOPTIONS` read-only, APIs down:

- `rideguard_cloud.dump` 141231 B  SHA256 `480bbe16c844332aaca9e6ce0ebf2f4321e1cc997773e5620a710b88e70d176b`
- `rideguard_edge.dump` 124741 B  SHA256 `95ca4a93464645e6561b441685cf5a745811e1806ffd58e1160ec57f5790c73f`
- `sha256sum -c` OK; `pg_restore --list` wrote toc files.
- SHA256(`SHA256SUMS`)=`b81a3892374e8a8034fd40b8bfd16bc07185d8dface47fd5823548f5c52cc40a`
- Public table row counts (49 cloud / 47 edge) **match** the Nov 24 rehearsal pre-0019 inventory exactly. Dump file hashes differ from the rehearsal dumps (same sizes; pg_dump metadata), data counts match.

## Pre-apply query

Security query in a `BEGIN READ ONLY` transaction, API stopped: **0 rows**. Operational-session duplicate groups = 0. GO condition met.

The prepared script then false-refused: the follow-up `-At` count used `SET ...; SELECT COUNT(*)` so psql printed `SET` plus `0`, and the `= 0` check failed. **0019 was not applied in that invocation.** The script's count check was later corrected to a single `SELECT` under `PGOPTIONS` read-only. Cutover continued from the already-running PG with a correctly parsed count of 0, then 0019 was applied with the same `psql -X -1 -v ON_ERROR_STOP=1` method.

## 0019 (cloud-only) — 19:28:46 CST

```
psql -h 127.0.0.1 -p 5432 -U rideguard -X -1 -v ON_ERROR_STOP=1 -d rideguard_cloud \
  -f database/migrations/0019_p2_123d_session_release_recovery.sql
```

Never `npm run migrate`. Log: `CREATE INDEX` + two `ALTER TABLE`.

- Index `dismissal_session_one_operational_date` present on `rideguard_cloud`.
- `release_reservation.invalidated_at` (timestamptz, nullable) and `invalidated_release_commit_id` (uuid, nullable) present.
- Edge: 0019 index count 0, those columns count 0.
- Row counts unchanged vs pre-0019 (NO_DIFFERENCES) on both DBs.

## Apps — started 19:29:09 CST, health 200 at 19:29:14 CST

From `/workspace/rideguard-wt-devops-p2129b-serve` at `c8e0662e`, agent-env cleared, `SIGNAL_ACTUATION_ENABLED=false`, helpers unset, 127.0.0.1 only. `next-env.d.ts` reverted after start; no uncommitted AGENTS.md/CLAUDE.md. p2109f-serve left in place. EDGE_DATA_DIR is the documented empty journal path `/workspace/rideguard-wt-devops-p2038/services/edge/data` (the p2038 worktree was absent after hydration; edge created the empty journal).

| Service | Bind | Listener PID | npm PID | Health 19:29:31 CST |
|---|---|---|---|---|
| postgres 18.4 | 127.0.0.1:5432 | 58104 | — | accepting connections |
| cloud-api | 127.0.0.1:4000 | 59218 | 59073 | 200 `{"ok":true,"service":"cloud-api","persistence":"pg"}` |
| edge | 127.0.0.1:4100 | 59217 | 59075 | 200 actuationEnabled/signalActuationEnabled false |
| RCC | 127.0.0.1:5173 | 59170 | 59077 | 200 UI root |
| Teacher | 127.0.0.1:3002 | 59271 | 59079 | 200 UI root |
| Parent | 127.0.0.1:3003 | 59270 | 59081 | 200 UI root |
| delegate-web | 127.0.0.1:3004 | 59272 | 59083 | 200 UI root |

## Read-only verification (no journey writes)

All PASS at 19:29:31–19:29:33 CST:

- Health and UI roots 200 on all six; every listener 127.0.0.1 only.
- GET `/v1/me` for personas …01,02,04,05,06,07,a6: 200 (Oak RCC Operator, Classroom Staff, School Admin, Enhanced Verifier, Avery Quinn, Casey Quinn, Pickup Staff).
- Jordan dismissal `bbbb2222-…221`: **`ready_for_pickup` v1** on visit `bbbb2222-…211` (live inventory unchanged; the Nov 24 copy rehearsal had already handed this off on the copy only).
- Row counts after app start equal post-0019 / pre-app counts on both DBs.

Journey evidence remains the Nov 24 copy rehearsal (`evidence/test-runs/2026-11-24-P2-129b/`), labelled **verified on a copy, not live**.

## Access (localhost only)

Chandra can reach the demo only through **this computer's desktop browser** (or an equivalent loopback tunnel she sets up herself). Nothing is published off-box.

- RCC http://127.0.0.1:5173
- Teacher http://127.0.0.1:3002 (pickup `/pickup`)
- Parent http://127.0.0.1:3003
- delegate-web http://127.0.0.1:3004
- cloud-api http://127.0.0.1:4000/health
- edge http://127.0.0.1:4100/health

Do not click RCC Open / start session. Use recorded pickup-person ids, not P2-109 placeholders. See finalized `DEMO_SCRIPT.md`.
