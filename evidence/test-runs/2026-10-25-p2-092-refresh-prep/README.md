# TASK-P2-092: demo refresh prep (2026-10-25 CT, local synthetic, prep only)

The worktree is `/workspace/rideguard-wt-devops-p2092`, at main `1fe6030`, on branch `task/P2-092-refresh-prep`.
Nothing was applied to the demo. There were no migrations, restarts, seeds or deletes on `rideguard_cloud` or `rideguard_edge`.

| Step | Result | Files |
|---|---|---|
| 1 Tools | PGDG postgresql-client-18 18.6-1.pgdg13+2. `/usr/bin/{pg_dump,pg_restore,psql}` are pg_wrapper links to `/usr/lib/postgresql/18/bin`, version 18.6. The server is 18.4. | server-version.txt |
| 2 Backup | `/workspace/rideguard-backups/2026-10-25-p2-092/` (-Fc, 14:19 CT), with SHA256SUMS | backup-*.txt |
| 2 Restore | p2092_scratch_cloud matches live on all 49/49 tables; p2092_scratch_edge matches on 47/47 | restore-verify.txt, counts-restored-* |
| 3 0018 static | Additive. It contains no DROP of objects, DELETE, TRUNCATE, RENAME, ALTER TYPE or UPDATE. DROP NOT NULL is a relaxation. The new columns and FKs are nullable. | 0018-static-scan.txt |
| 3 0018 psql -1 on restored copy | Run 1 OK (VALIDATE passes, 0 rows). Run 2 fails "already exists", rolls back, no change. Counts preserved. | dryrun-0018-run*.txt, counts-dryrun-*.txt, dryrun-release_reservation-* |
| 3 0018 migrate.mjs on restored copy (p2092_scratch_cloud_runner) | Run 1 exit 0, applies 0018. Run 2 exits 1 on 0018 ("already exists", file rolled back). Counts equal live. | runner-migrate-run{1,2}.txt, counts-runner-after.txt |
| 3 0018 migrate.mjs on fresh empty DB (p2092_scratch_cloud_fresh) | Run 1 **and** run 2 exit 1 on 0018: schema.sql already creates `release_reservation_exactly_one_party`. The resulting schema is complete anyway (48 tables, constraint validated). This reproduces the Coordinator's P2-099 bug. | runner-fresh-run{1,2}.txt, runner-fresh-schema-after.txt |
| 3 XOR on non-empty | A legacy delegate row passes VALIDATE; a row with neither party is rejected (BEGIN…ROLLBACK) | dryrun-0018-xor-nonempty.txt |
| 3 Pending migrations | The live cloud schema equals a full migrate at 1fe6030 minus the 0018 objects. 0018 is the only newer migration. | schema-diff-live-vs-full-migrate-1fe6030.txt |
| 4 Edge | Edge uses the NDJSON journal only. It has no pg dependency or DATABASE_URL and no :5432 sockets. rideguard_edge has 0 connections and 0 rows in all 47 tables, and the journal is empty. | edge-*.txt, pg-stat-activity-after-probes.txt, last-writes-*.txt |
| 5 Read-only probes | 12 GETs, all 200 | probes/, actors-live-readonly.txt, health-before.txt |
| Final | PIDs unchanged on 5432/4000/4100/5173/3002/3003. Counts before = after. The live 0018 constraint is absent. | serving-after.txt, health-after.txt, counts-live-after-* |

Scratch DBs left in place (all created by P2-092; the p2089 ones are untouched):
- `p2092_scratch_cloud`: restored, then 0018 applied by the psql dry-run.
- `p2092_scratch_edge`: restored.
- `p2092_scratch_cloud_runner`: restored, then migrate.mjs run.
- `p2092_scratch_cloud_xor`: test was rolled back.
- `p2092_scratch_cloud_fresh`: fresh DB repro.
- `p2092_scratch_cloud_p2099`: **pristine restore at 0017**, kept for dry-running the P2-099 fix. Its counts match live 49/49.

`migrate.mjs` ran against scratch only, using `CLOUD_DATABASE_URL`. The demo's `data/.migrated` is unchanged (mtime 2026-10-16 11:41 CT). I symlinked the p2089 `infra/tcp-postgres/node_modules` temporarily and removed it afterwards.
