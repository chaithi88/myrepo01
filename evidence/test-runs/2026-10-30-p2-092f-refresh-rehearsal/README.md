# P2-092f: refresh rehearsal prep (2026-10-30, 13:33–13:39 CT)

Local synthetic only, loopback only, no push. Worktree `/workspace/rideguard-wt-devops-p2092f`, branch
`task/P2-092f-refresh-rehearsal`, from local main `6e95e91`. The running demo was **not touched**: :5432 was
used only for the final read-only count check (`PGOPTIONS=-c default_transaction_read_only=on`).
Every command is in `commands.sh` / `commands.tsv` (start time, step, exit code, log), recorded by `scripts/rec.sh`.

## 1. PGDG client tools (runbook §1f) — `10-`, `11-`, `12-*.log`
Precheck: `/usr/bin/pg_dump` absent, `/usr/lib/postgresql` absent (wiped by the restart). Installed
`postgresql-client-18 18.6-1.pgdg13+2` (+ libpq5 18.6, postgresql-client-common 293) from apt.postgresql.org trixie-pgdg.
The Debian mirrors returned HTTP 500 during `apt-get update`; PGDG fetched fine and the install completed.
`/usr/bin/pg_dump`, `/usr/bin/pg_restore`, `/usr/bin/psql` (pg_wrapper) → **18.6 (Debian 18.6-1.pgdg13+2)**.

## 2. Throwaway cluster — `20-`, `21-`, `22-*.log`, `scripts/throwaway-env.sh`
- Binaries: embedded-postgres 18.4.0-beta.17 from `npm ci` in this worktree's `infra/tcp-postgres` + `hydrate-symlinks.js`
  (p2089's binaries not used). `postgres --version` = 18.4.
- NEW data dir `/workspace/rideguard-rehearsal/p2092f-cluster` (initdb `--auth=scram-sha-256 --username=rideguard
  --lc-messages=C --encoding=UTF8`, same as `pgctl.mjs initCluster`), started on **127.0.0.1:55432**, socket dir
  `/workspace/rideguard-rehearsal/p2092f-sock`, log `/workspace/rideguard-rehearsal/p2092f-postgres.log` (copy: `throwaway-postgres.log`).
- Role `rideguard` superuser. Server confirmed `inet_server_port=55432`, `listen_addresses=127.0.0.1`.

## 3. Restore verification — `30-` to `34-*.log`
- `/workspace/rideguard-backups/2026-10-25-p2-092/SHA256SUMS`: both dumps **OK**, and identical to the committed P2-092
  `backup-SHA256SUMS` (cloud `519f835d…a4aa07`, edge `847db9fa…7b810614`). File mtimes read 2026-10-25 16:46 (snapshot
  restore), but the archive header says `Archive created at 2026-10-25 14:19:06 CDT` = P2-092 `backup-taken-at.txt`.
- `pg_restore --no-owner --exit-on-error` into `rideguard_cloud` / `rideguard_edge` on :55432: exit 0 / 0.
  (First attempt `31-restore.log` failed with no password before any data; retried with PGPASSWORD in `32-`.)
- Counts: cloud **49 tables, 86 rows**; edge **47 tables, 0 rows**. Identical to P2-092 `counts-live-{before,after}`
  and to P2-090b (`9a4ed45`) `counts-{cloud,edge}-{before,after-smoke}`.

## 4. 0018 via migrate.mjs on the throwaway cloud DB only — `40-` to `44-*.log`
- Target: `scripts/migrate-throwaway.sh` sets only `CLOUD_DATABASE_URL=postgresql://rideguard:…@127.0.0.1:55432/rideguard_cloud`,
  unsets `EDGE_DATABASE_URL PGPORT RG_PG_PORT PGHOST RG_PG_HOST PGHOSTADDR PGSERVICE`, then `scripts/url-guard.mjs`
  refuses unless host 127.0.0.1, port 55432, db rideguard_cloud, and the live server reports port 55432 and data dir
  `/workspace/rideguard-rehearsal/p2092f-cluster`. Guard passed both runs.
- migrate.mjs (main 6e95e91, 0018 = P2-099 version `c8def5f`): **run 1 exit 0, run 2 exit 0**. Both: schema.sql
  idempotent skip, 0002–0018 applied, tables=49.
- Counts: before == after run 1 == after run 2 (49 tables, identical; `counts-0018-*.txt`).
- Objects after run 1 and run 2 (identical, `0018-objects-after-run{1,2}.txt`):
  - `release_reservation_exactly_one_party` CHECK, **convalidated = t**
  - `release_reservation_one_commit_per_visit_student` UNIQUE (session_id, student_id, visit_id) WHERE release_commit_id IS NOT NULL
  - FKs `release_reservation_guardian_user_id_fkey` → app_user(id), `release_reservation_visit_party_id_fkey` → visit_party(id) (both validated)
  - `delegation_id` now nullable; `guardian_user_id`, `visit_party_id` nullable uuid
- Additivity (`schema-cloud-before.sql` vs `-after-run1.sql`): only additions plus `delegation_id` losing NOT NULL;
  no drops. Run 2 schema == run 1 (ignoring pg_dump's random `\restrict` token).
- Note: `release_reservation` has **0 rows** in the demo snapshot, so the CHECK validated trivially; the P2-092
  rolled-back test (`dryrun-0018-xor-nonempty.txt`) covered non-empty legacy rows.
- Edge DB on the throwaway untouched (counts unchanged).
- **Pending migrations newer than 0017: only 0018.** No 0019+ on main, and no branch adds a migration beyond 0018.
  Only `c8def5f` and `ea95b85` touch `database/` since `e453dc0`.

## 5. delegate-web prep — `50-` to `54-*.log`
- Root `npm ci` exit 0; prebuilds domain, api-client, device-adapters, ui exit 0 (all four `dist/` present).
- `npm run build -w @rideguard/delegate-web` (Next 16.3.5): **exit 0**, routes `/`, `/_not-found`, `/d/[token]`.
- `-H` passthrough: package script is `next dev -p 3004`; `npm run dev -w @rideguard/delegate-web -- -H 127.0.0.1`
  runs `next dev -p 3004 -H 127.0.0.1` (`53-H-passthrough.log`; next documents `-H, --hostname`, default 0.0.0.0).
- Ready-to-run (**not executed**): `scripts/start-delegate-web.sh [worktree]` — refuses if :3004 is busy or the
  prebuilds are missing, sets `SIGNAL_ACTUATION_ENABLED=false NEXT_PUBLIC_API_MODE=cloud
  NEXT_PUBLIC_CLOUD_API_URL=http://127.0.0.1:4000`, unsets `NEXT_PUBLIC_RIDEGUARD_DEMO_HELPERS`, logs npm + listener
  PIDs to `$LOGS/delegate-web{.npm,}.pid`, and kills it if the bind is anything but 127.0.0.1:3004.
  Check: `scripts/check-delegate-web.sh` (bind, PID, env, GET / code).

## 6. End state — `60-`, `61-*.log`
- Throwaway cluster **stopped cleanly** (`pg_ctl -m fast stop`, shutdown checkpoint, no postmaster.pid); data dir kept
  at `/workspace/rideguard-rehearsal/p2092f-cluster` (75 MB, outside git, lost on a box restart). To restart:
  `. scripts/throwaway-env.sh; $TB/pg_ctl -D $TD -l $TLOG -o "-p $TPORT -h 127.0.0.1 -k $TSOCK" -w start`.
- Demo unchanged: same listeners/PIDs (postgres 38233, cloud-api 40516, edge 40522, rcc 40465, teacher 40548,
  parent 40558, all 127.0.0.1, started 13:28–13:29 CT), cloud 49 / edge 47 table counts identical to P2-092/P2-090b,
  demo still at 0017 (no `release_reservation_exactly_one_party`, no `guardian_user_id`), 5/5 URLs 200. :3004 not listening.
