# P2-051 — postgres-migrate-tcp.sh: retire into a wrapper around migrate.mjs

**Owner:** RG DevOps · **Date:** 2026-10-09 (CT) · **Base:** main `1a47a2fa0fb973ba5f721c5a0eae8805c52a6732` (verified to exist) · **Branch:** `task/P2-051-migrate-script` (local)

## Choice: retire (thin wrapper), not a second implementation

`infra/scripts/postgres-migrate-tcp.sh` called `psql` on a hard-coded `0001` + `0002`, so it silently missed `0003`…`0014`. This box has no `psql` (embedded-postgres ships `initdb`/`pg_ctl`/`postgres` only). `infra/tcp-postgres/migrate.mjs` already applies `database/schema.sql` (the target of `0001`'s `\i`) and globs every `NNNN_*.sql` from `0002` in lexical order.

Fixing the shell script would mean a second migrator (psql + `\i` handling + ordering) that can't run here and would drift again. So the script is now a thin `exec node infra/tcp-postgres/migrate.mjs`. The path is kept so existing references stay valid: `infra/README.md`, `infra/RUNBOOK-local-db.md`, `services/cloud-api/README.md`, and a comment in `services/cloud-api/src/db/pg-store.ts`. The last two are outside the P2-051 scope and were not edited; they are still correct.

### Changes to migrate.mjs (infra only)
1. **Honours `CLOUD_DATABASE_URL` / `EDGE_DATABASE_URL`.** Before, it printed these but always connected to `rideguard_cloud`/`rideguard_edge` from `paths.mjs`. Now, when either is set, only the URL(s) given are migrated. In that mode the embedded-cluster `pg_ctl status` check and the `data/.migrated` marker write are skipped. With neither set, the default behaviour is unchanged (both demo DBs on the embedded cluster).
2. **Refuses any argument** (exit 2). There is no `--reset` or `--force` on the migrate path, and the wrapper refuses arguments too.
3. **Strict on 0002+.** node-pg runs a file as one implicit transaction, so an "already exists" error rolls back the *whole* file. The old code logged that as an "idempotent skip", which could hide unapplied statements. Since every 0002–0014 statement is `IF NOT EXISTS`, such an error now fails the run. `database/schema.sql` (plain `CREATE TABLE`) is still skipped on an existing DB, by design; the migrations bring it forward (see the partial test).

No DROP, TRUNCATE, or reset was added. No product code was changed.

## Verification (scratch DBs on 127.0.0.1:5432 only)

Harness: `verify.mjs` (run with `P2051_TS=20261009143609`). It asserts every target name starts with `rideguard_p2051_scratch_` and refuses to run the wrapper without explicit scratch URLs. Raw output is in `verify-run-stdout.log`, `summary.json`, and the `0N-*.log` / `*.json` files.

| Step | Result |
|---|---|
| `--reset` passed to wrapper | exit 2, refused (`00-refuse-reset-flag.log`) |
| 1st run, empty `_cloud` + `_edge` | exit 0; applied schema.sql, 0002…0014 in order; **47 tables / 419 columns / 76 indexes** each; tenant rows 0 |
| Expected set (CREATE TABLE in schema.sql + 0001…0014) | 47 tables; missing [] extra [] |
| 2nd run | exit 0; 47/419/76; column + index diff vs 1st run: **none** |
| Partial: schema.sql + 0002 as of `9442825^` (pre-P2-002) | before 36 tables / 261 cols / 50 idx |
| → wrapper | exit 0; schema.sql skipped; 0002…0014 applied; **47/419/76, diff vs fresh: none** (all columns and indexes) |
| → wrapper again | exit 0, diff none |
| Scratch DBs dropped | `rideguard_p2051_scratch_20261009143609_{cloud,edge,partial}` dropped; none remain; databases after: postgres, rideguard_cloud, rideguard_edge, template0/1 |
| Demo DBs (READ ONLY txn, SELECT count per table) | identical before/after: cloud 48 tables / 421 cols / 72 rows; edge 43 tables / 369 cols / 0 rows |

An earlier attempt (`P2051_TS=20261009143604`) stopped on a harness bug: a `tenant` count on the empty DB. It failed after creating its scratch DBs and before any migrate. The `finally` block dropped those three DBs, and its partial logs were overwritten by the rerun. The demo was not touched.

Per-table column counts: `summary.json` → `firstRunColumnCountByTable`.

Demo processes were not stopped or restarted. Postgres pid 1596321 was still running throughout.

## Findings (not fixed here)
1. **CI `postgres-integration` job (`.github/workflows/ci.yml`) inlines psql for 0001 + 0002 only.** It has the same defect as the old script. Proposed fix (outside P2-051 scope): `(cd infra/tcp-postgres && npm ci) && ./infra/scripts/postgres-migrate-tcp.sh`.
2. **Demo `rideguard_edge` is missing the 0013/0014 tables** (`session_closure_report`, `exception_secondary_approval`, `visit_disassociation`, `exception_resolution_proposal`): 43 tables vs 47. P2-046 applied 0013/0014 to cloud only, as authorized, and edge uses `EDGE_DATA_DIR`, not this DB. This is harmless today. If wanted, the fix is an additive `EDGE_DATABASE_URL=…/rideguard_edge ./infra/scripts/postgres-migrate-tcp.sh` during the next authorized no-wipe refresh. **Not run.**
3. Demo `rideguard_cloud` has one extra table, `rg_lock_probe`, left by `locking-test.mjs`. It is not in the migration set. Informational.
4. Behaviour change to note: with only `CLOUD_DATABASE_URL` exported, `npm run migrate` now migrates only cloud. Before, it ignored the env and did both demo DBs.
