# P2-058s security re-check — test runs

Reviewed commit: `9d518a9536a2a6a44b51a104374074a557c1c2d8` (main, P2-058 merge). Every log here starts with a
`# reviewed=<hash> driver=<d> started=<ts>` header. Logs from the earlier interrupted run were NOT reused
(no hash header); everything was re-run on 2026-10-15 CT. Synthetic/local only. No G1. RG-016 and SEC-004 NOT closed.

## Drivers
| Driver | How | Scope run |
|---|---|---|
| sql.js | in-process (`openCloudDb({driver:'sqljs'})`) | full cloud-api `npm test`, focused P2-058 test, P2-058s probe, 4 regression probes, tsc |
| PGlite | in-process (`CLOUD_DB_DRIVER=pglite`, `pgliteMemory`) | same as sql.js |
| TCP Postgres 18.4 | throwaway `initdb`/`pg_ctl` instance (embedded-postgres binaries from `infra/tcp-postgres`), `127.0.0.1:55871`, temp dir under `/tmp`, per-file DB `rg_sec_p2058s_<uuid>` created and dropped by QA's `tests/acceptance/tcp-pg-harness.ts` | P2-058s probe + 4 regression probes. Full cloud-api suite NOT RUN on pg (see below) |

## Port / database guard (pg)
1. `pg-env.sh` prints a `PRECONNECT-GUARD` line (host, port, db; not 5432; not rideguard_cloud) and exits non-zero otherwise.
2. `probe-db.mts` refuses empty port / 5432 / `rideguard_cloud` before importing the harness.
3. QA harness `guardAdminUrl` refuses 5432, `rideguard_cloud`, non-loopback, unix sockets before connecting; after
   open it checks `PgStore`, `inet_server_port()==55871`, `current_database()==rg_sec_p2058s_*` — one JSONL line per
   probe file in `pg-guard.jsonl` (password masked `***`).
4. Instance stopped and its directory + password file deleted: `pg-teardown.log`. Nothing listened on 5432 during the run;
   the demo `rideguard_cloud` was never targeted.
The password was random, kept in a 0600 file outside the repo, never logged, and destroyed at teardown.

## Re-run
```bash
cd <worktree> && npm ci && npm run build -w @rideguard/domain -w @rideguard/device-adapters
./run-sqljs-pglite.sh                      # edit W/S/O paths; writes npm-test-*, focused-*, probe-*-{sqljs,pglite}, tsc
# pg: start a throwaway cluster on a non-5432 port, write its password to a 0600 file, adapt pg-env.sh, then
source pg-env.sh && cd services/cloud-api && PROBE_DRIVER=pg PROBE_ROUNDS=12 node --import tsx --test <probe>.test.mts
```
Probes take `PROBE_ROOT` (default: this worktree's `services/cloud-api`), `PROBE_DRIVER`, `PROBE_ROUNDS` (12).

## Probe fixes made in this run (probe code only)
- `probe-p2058s` item 2: the committed-bump race passed `c.fnRe` (undefined) instead of `a.fnRe`; the wrapper threw → 500.
  That was the probe, not product (server log: `TypeError ... reading 'test'` at the probe wrapper).
- `probe-p2058s`: session dates now real calendar days (sql.js accepted `2027-09-32`; Postgres rejects it).
- `probe-p2058s` item 2 "batch stage (per-student CAS)": a bump committed before the tx is legitimately absorbed
  because `stageBatch` reads the dismissal version inside the tx; only the in-tx bump can force 0 rows (that one → 409).

## Why the full suite was not run on TCP pg
cloud-api tests open their own stores hard-coded to sql.js/PGlite (e.g. `openCloudDb({driver:'sqljs'})`), and the
pg driver needs one shared `CLOUD_DATABASE_URL` with no per-file isolation. Running it on pg would need test-harness
changes, which are out of scope for a read-only re-check. The pg coverage is the 5 probe files through QA's harness.

## Files
probes: `probe-db.mts`, `probe-p2058s.test.mts`, `probe-p20{42f,54s,55s,57s}-regress.test.mts`
logs: `npm-test-{sqljs,pglite}.log` (482/482 each), `focused-p2058-{sqljs,pglite}.log` (36/36), `tsc-cloud-api.log` (exit 0),
`probe-*-{sqljs,pglite,pg}.log`, `pg-new2-lost-update-detail.log` (from `probe-p2057s-regress-dbg.test.mts`, DBG=1), `pg-guard.jsonl`, `pg-teardown.log`
