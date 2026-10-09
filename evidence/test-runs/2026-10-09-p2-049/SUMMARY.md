# P2-049 — parent-enhanced (T17–T29) on real TCP PostgreSQL

- Task: P2-049 (RG QA). Local only, no push, no merge. Synthetic data, signed-synthetic auth.
- Branch: `task/P2-049-t24-t29-tcp-pg`, worktree `/workspace/rideguard-wt-qa-p2049`
- **Tested product commit (branch base, main):** `1a47a2fa0fb973ba5f721c5a0eae8805c52a6732`
- `git rev-parse HEAD` at suite time: `1a47a2fa0fb973ba5f721c5a0eae8805c52a6732` (logs/head-at-*.txt). The only working-tree changes during the runs were the QA test files below (no product code changed).
- Run date: 2026-10-09, ~14:35–14:40 CT.
- G1 not expanded. RG-016 and SEC-004 stay open. userOakRcc not elevated. Shared demo untouched.

## Result

| Run | Driver | Tests | Pass | Fail | Skip | Log |
|---|---|---:|---:|---:|---:|---|
| Baseline before change | sql.js | 24 | 24 | 0 | 0 | logs/00-baseline-sqljs-pre-change.log |
| **FINAL parent-enhanced** | **pg (TCP 127.0.0.1:55449)** | **24** | **24** | **0** | **0** | logs/08-tcp-pg-parent-enhanced-FINAL.log |
| First pg run (pre-closeHarness tweak) | pg (TCP) | 24 | 24 | 0 | 0 | logs/01-tcp-pg-parent-enhanced.log |
| Kept-DB run (t17-t23 + t24-t29) | pg (TCP) | 16 | 16 | 0 | 0 | logs/04-tcp-pg-keepdb-backend-state.log |
| sql.js regression after change | sql.js | 24 | 24 | 0 | 0 | logs/06-sqljs-regression-parent-enhanced.log |
| sql.js regression, other helper consumers (t01, t08, priority-failures, hold-retain, ab-pd-12) | sql.js | 20 | 20 | 0 | 0 | logs/07-sqljs-regression-other-helper-consumers.log |
| Bonus (not in P2-049 scope): same 5 files on TCP pg | pg (TCP) | 20 | 20 | 0 | 0 | logs/09-tcp-pg-bonus-other-helper-consumers.log |
| Guard self-test | — | 10 cases | 10 | 0 | 0 | logs/02-guard-selftest.log |
| Negative: suite with CLOUD_DB_DRIVER=pglite | refused | 9 | 0 | 0 (9 cancelled, before-hook failed, exit 1) | 0 | logs/03-negative-pglite-suite-refused.log |

logs/01a-tcp-pg-first-attempt-guard-instanceof-bug.log: the first pg attempt, where my own guard wrongly failed closed (`instanceof PgStore` is false because tsx loads pg-store.ts twice). No tests ran. Fixed by checking the class name plus the live pg.Pool host/port.

Per-test outcomes are identical on pg and sql.js (same test list, same outcome: diff of the two spec outputs is empty).

### T24–T29 on TCP Postgres (FINAL run)

| ID | Test | Result | Touches the DB? |
|---|---|---|---|
| T24 | durable releaseCommit survives post-commit signal timeout; revoke cannot cancel | PASS | No: in-memory protocol model + domain state machine |
| T24 | SimulatedSignalController expired command does not forge cancel | PASS | No: device simulator |
| T25 | protocol: epoch bump mid-reservation → stale denied; no dual consume | PASS | No: in-memory protocol model |
| T25 | API inject: bump edge_controller_epoch → reserve old epoch STALE_EPOCH | PASS | **Yes**: inserts delegation + qr_presentation and updates edge_controller_epoch on Postgres; reserve-release reads them through PgStore |
| T26 | offline SimulatedSignalController rejects dispatch | PASS | No: device simulator |
| T27 | disconnect/reconnect + epoch bump does not replay stale command | PASS | No: device simulator |
| T28 | Enhanced authorize_release denied when authorizationValid=false | PASS | No: domain state machine |
| T28 | API validate without Authorization → 401 | PASS | API on the pg-backed app; rejected at auth before data access |
| T29 | expired staff JWT cannot validate / reserve / commit | PASS | **Yes** for setup: delegation and presentation inserted on Postgres; all 3 calls 401 INVALID_TOKEN at auth |

T24–T29: **10/10 PASS** on TCP pg. Only 3 of the 10 exercise the API, and only T25-API (plus the T29 fixture) actually reads or writes Postgres data. T24, T26, T27, the T25 protocol test, and the T28 domain test never touch the DB on either driver. Running them on pg proves they are driver-independent, not that Postgres was exercised. The heavier DB-backed coverage in this suite is T17–T23 and the priority/happy-path tests (validate, reserve, commit, revoke, renew, claim mint). Those also passed on TCP pg: 14/14 non-T24-29 tests.

### Remaining 14 tests (FINAL run, TCP pg): all PASS
AB-PD-01 ×2, AB-PD-07, AB-PD-03/T17, AB-PD-10, AB-PD-06/T19–T20, happy path validate→reserve→commit, mint without approve → ACCESS_NOT_APPROVED, T17, T18, T19, T20, T21, T22, T23.

Failures: **none**. Skips: **none**. No product bug found on the TCP pg path for this suite, so there are no RG Backend items.

## Disposable Postgres instance
- Binaries: PostgreSQL **18.4** (embedded-postgres native build, the same binaries DevOps uses for infra/tcp-postgres). Copied with `cp -a` from `/workspace/rideguard-wt-devops-p2032/infra/tcp-postgres/node_modules/@embedded-postgres/linux-x64/native` (read only; not the demo's p2038 copy) to `/tmp/p2049-pg/native`.
- `initdb -D /tmp/p2049-pg/cluster -U rg_qa_p2049 -A scram-sha-256 -E UTF8 --no-locale` (throwaway password in a 0600 pwfile, since destroyed; not recorded here).
- `pg_ctl start -o "-p 55449 -h 127.0.0.1 -k /tmp/p2049-pg/sock"`, owned by uid box, postmaster pid 2436367.
- A fresh database `rg_qa_p2049_<16 hex>` per harness open (one per test file). Product schema applied (database/schema.sql + 0002…0014), then product seedSyntheticFixture, then dropped at close (except the kept-DB run, used for logs/05).
- Stopped with `pg_ctl -m fast stop`, and `/tmp/p2049-pg` removed. Logs kept in pg-instance/. The only ERROR lines in postgres.log are from my post-run inspection queries (uuid LIKE and a non-existent release_commit table), not from the tests.
- Demo: 5432 postmaster pid 1596321 (started Oct 7 21:20) still listening, never connected to. No create, drop, or restart on it. Ports 4000/4100/3002/5173 not touched.

## Guard proof (FINAL run, first file; all 3 files in logs/pg-guard-final.jsonl)
```json
{
  "requestedDriver": "pg",
  "resolvedDriver": "pg",
  "storeClass": "PgStore",
  "poolHost": "127.0.0.1",
  "poolPort": 55449,
  "urlHost": "127.0.0.1",
  "urlPort": 55449,
  "url": "postgresql://rg_qa_p2049:***@127.0.0.1:55449/rg_qa_p2049_bae7341d1f6646a7",
  "version": "PostgreSQL 18.4 on x86_64-pc-linux-gnu, compiled by gcc (Ubuntu 7.5.0-3ubuntu1~18.04) 7.5.0, 64-bit",
  "inet_server_addr": "127.0.0.1/32",
  "inet_server_port": 55449,
  "current_database": "rg_qa_p2049_bae7341d1f6646a7",
  "seededTenants": 1
}
```
- driver: `db.driver === 'pg'`, store class PgStore, and the pg.Pool connectionString host/port is 127.0.0.1:55449.
- TCP: `inet_server_addr()` = 127.0.0.1/32 (NULL would mean a unix socket), `inet_server_port()` = 55449, `current_database()` = the fresh disposable database, and `version()` contains PostgreSQL.
- These refusals throw before any socket is opened: port 5432, no explicit port, database rideguard_cloud, non-loopback host, and `?host=` override. The harness also refuses CLOUD_DB_DRIVER=pglite and unknown values, and pg without RG_QA_PG_ADMIN_URL. CLOUD_DATABASE_URL is ignored by the harness.
- Backend state on pg (logs/05-tcp-pg-backend-state.txt): T25/T29 delegation rows eeee0025… and eeee0029… are present and active, edge_controller_epoch is restored to 1, T21 delegation is consumed, release_reservation=3 and idempotency_record=11 in the t17-t23 DB, and uuid columns are real Postgres types (`uuid ~~ unknown` error on LIKE).

## Changes (tests/ only; oracles unchanged)
- `tests/acceptance/tcp-pg-harness.ts` (new): product TCP path, which applies the DevOps `prepareSqlForTcp`/`listAdditiveMigrations` migration, runs `openCloudDb({driver:'pg'})` → PgStore, seeds the product fixture, and enforces the guards.
- `tests/acceptance/helpers.ts`: `openHarness()` selects sqljs (default, unchanged) or pg. `Harness.db` is now `DbClient`. `closeHarness` awaits close, drops the disposable DB, and tolerates an undefined harness after a guard refusal.
- `tests/acceptance/tcp-pg-guard-selftest.ts` (new, not `*.test.ts`): 10-case guard proof.
- No test file under parent-enhanced/ changed. No assertion changed. No product code changed.

## Residuals / not claimed
- T24/T26/T27 (and parts of T25/T28) are simulator/protocol tests. A pg pass does not add Postgres evidence for them (see table).
- This is a single-process run per file. It is not multi-connection race evidence (T21 "concurrent" is sequential second-commit).
- Simulated stage only. G1 not expanded. RG-016 and SEC-004 open.
