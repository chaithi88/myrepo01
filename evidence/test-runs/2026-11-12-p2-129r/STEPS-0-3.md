# P2-129r continuation — Steps 0–3 only (Thu Nov 12, 2026, America/Chicago)

This continues `evidence/handoffs/TASK-P2-129r.md`. Steps 0–3 only. Step 4 was not started: no Postgres on the original data dir, no app start, no npm ci/build of p2109f-serve. The original cluster at `/workspace/rideguard-wt-devops/infra/tcp-postgres/data/cluster` was used read-only and remains byte-for-byte unchanged (7206/7206 SHA256 match after rehearsal stop). Its stale postmaster.pid was left in place. Port 55891 / pid 83010 was not touched. No initdb, pg_resetwal, migrate, seed, or 0019.

## Step 0 — backup directory mode (5:06:41 PM CST)
`/workspace/rideguard-backups/2026-11-07-p2-127-144831` before: 755; after: 700. All five files remained 600. Evidence: `step0/`.

## Step 1 — tools (after df check at 5:06:18 PM CST)
Disk then 16% used, 108G free; inodes 34%. No demo listeners. Dedicated tool at `/workspace/rideguard-tools/embedded-pg-18.4/` was already present and intact from the earlier diagnostic restore: `package.json` / lock pin `embedded-postgres@18.4.0-beta.17`. It was reused, not reinstalled. `postgres` and `pg_ctl --version` report 18.4 (with `LD_LIBRARY_PATH` to that package's `native/lib`). p2089 `node_modules` was not recreated.

PostgreSQL 18 client tools were installed from PGDG only (`postgresql-client-18` and `libpq5` **18.7-1.pgdg13+2**), same major as the 18.4 server. `psql` / `pg_dump` / `pg_restore` are at `/usr/lib/postgresql/18/bin` and report 18.7. No tracked worktree files were changed for this install. Evidence: `step1/`.

## Step 2 — verified cold copy (5:07:12–5:07:13 PM CST)
Confirmed no process had the original data dir open. `cp -a` to `/workspace/rideguard-backups/2026-11-12-p2-129r/cold-cluster/`. Parent and cluster dirs mode 700. Copy files then set to 600 and subdirs to 700 (content unchanged).

- Files: 7206
- Bytes: 197639143
- SHA256SUMS.original and SHA256SUMS.cold-copy are identical
- `sha256sum -c`: 7206 OK in both directions
Checksums also stored under the backup parent (mode 600), not inside the original data dir. Evidence: `step2/`.

## Step 3 — rehearsal recovery (start 5:07:41 PM CST, stop 5:09:23 PM CST)
Second copy from the verified cold copy: `/workspace/rideguard-backups/2026-11-12-p2-129r/rehearsal-cluster/` (7206/7206 SHA256 OK before start). Removed `postmaster.pid` only there. Created missing runtime subdirs only there (P2-071 list). Started with dedicated 18.4 `pg_ctl`/`postgres`, `-p 55432 -h 127.0.0.1 -k /tmp/p2129r-rehearsal-sock`. PID 91304. Listen: 127.0.0.1:55432 only (not 5432, 55891, or 55712).

Startup log (`step3/rehearsal-startup.log`) summary:
- starting PostgreSQL 18.4, listening on 127.0.0.1:55432
- "database system was interrupted; last known up at 2026-10-30 14:48:57 CDT"
- "database system was not properly shut down; automatic recovery in progress"
- redo starts at 0/9073968
- `invalid record length at 0/9073A70: expected at least 24, got 0` — this is the normal end-of-WAL condition, not an invalid-page, checksum, PANIC, or FATAL error
- redo done at 0/9073A38 (sub-second, 0 buffers written at end-of-recovery checkpoint)
- "database system is ready to accept connections"
No PANIC, FATAL, invalid page, or checksum errors.

`CREATE EXTENSION amcheck` (1.5) was applied only on the rehearsal `rideguard_cloud` and `rideguard_edge` (a write on this copy). Then read-only (`PGOPTIONS default_transaction_read_only=on`, `BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY`, `SHOW transaction_read_only=on`):
- cloud: `bt_index_check(..., heapallindexed=true)` on 205 btree indexes, `verify_heapam` on 117 heap relations — 0 issues, exit 0
- edge: 200 btree indexes, 115 heap relations — 0 issues, exit 0

Row counts (every public table): recovered cloud 49 tables and edge 47 tables **exactly match** the Nov 7 p2-127 inventories and **exactly match** the Nov 7 dumps restored into `p2129r_p2127_scratch_cloud` / `p2129r_p2127_scratch_edge` on the same rehearsal instance (`pg_restore --no-owner --exit-on-error` exit 0; `sha256sum -c` of those dumps had already passed). Count diffs: 0 and 0. Timestamp/date `max()` comparison across 125 public columns (including created_at/updated_at and other timestamp columns on dismissal_session, release_reservation, visit/dismissal, idempotency_record, audit, invitations, delegations, claims, authorized_driver, and the rest): 0 differences.

0019 is **not** applied on the recovered cloud DB: index `dismissal_session_one_operational_date` ABSENT; `release_reservation.invalidated_release_commit_id` and `invalidated_at` ABSENT. `dismissal_session` status counts: active 1, closed 1.

Conclusion on data: the recovered cluster **carries data through the Nov 7 p2-127 snapshot and lacks nothing relative to that inventory or those dumps**.

`pg_ctl stop -m fast` at 5:09:23 PM CST succeeded; 55432 is closed; the rehearsal copy (including scratch DBs and amcheck) was left in place. Immediate re-hash of the **original** data dir still matches SHA256SUMS.original (7206 files). Original postmaster.pid is still present.

## Step 4 verdict (condition only — Step 4 was not executed)
**PASS** for the rehearsal integrity condition that would inform a later, separately authorized Step 4: crash recovery on an identical copy completed cleanly, amcheck found no errors, and recovered data is an exact match to the verified Nov 7 backups/inventories. The expected original start would still begin from state `in production` and should replay the same short redo (end of WAL at 0/9073A70).

Step 4 is **not authorized and was not run**. Remaining practical blockers if it is later approved: p2089 `node_modules`/binaries are still missing; p2109f-serve `node_modules` and package `dist/` trees are still missing; 0019 remains unapplied by design.

## Branch / artifacts
Evidence added under `evidence/test-runs/2026-11-12-p2-129r/step{0,1,2,3}/` plus this note. Local branch `task/P2-129r-restore` in `/workspace/rideguard-wt-devops-p2129r`. No push. No secrets or token values were written to evidence.
