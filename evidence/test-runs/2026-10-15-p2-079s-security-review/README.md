# P2-079s security review — Option A guardian arrival (test runs)

Reviewed main: **`ff6dec7061aff80ea50b868fdef00fdf5c01ff9b`** (board tip after P2-078/078b merge `ffad2dd`; contains Backend `6bdb430` (P2-077/077b, merge `fececc5`) and Teacher `81c2cfd` (P2-078/078b)). Every log starts with `# reviewed=<hash>`.
Synthetic/local only. No G1. No product code changed. RG-016 and SEC-004 NOT closed.

## Drivers
| Driver | How |
|---|---|
| sql.js | in-process (`PROBE_DRIVER=sqljs`) |
| PGlite | `pgliteMemory` (`PROBE_DRIVER=pglite`) |
| TCP Postgres | throwaway `initdb`/`pg_ctl` (embedded-postgres binaries) on **127.0.0.1:55873**, temp dir in /tmp, random password in a 0600 file outside the repo (never logged, deleted at teardown). Per-file DB `rg_sec_p2079s_<rand>` via QA `tests/acceptance/tcp-pg-harness.ts`, dropped after. |

Guard: `pg-env.sh` PRECONNECT-GUARD (`pg-preconnect-guard.log`); `probe-db.mts` refuses 5432/rideguard_cloud before import; harness guard → `pg-guard.jsonl` (password masked); probe asserts `inet_server_port()!=5432`. Teardown `pg-teardown.log`. The pre-existing demo listener on 5432 was never connected to.

## Files
- `probe-p2079s.test.mts` — new: C1–C7 abuse cases (20 tests; C6 race pg-only, 12 rounds).
- `probe-p2061s.test.mts`, `probe-p2058s-d1-regress.test.mts` — copied from P2-061s, root path only changed; re-run on sql.js + PGlite.
- Logs: `probe-p2079s-{sqljs,pglite,pg}.log`, `probe-p2061s-{sqljs,pglite}.log`, `probe-p2058s-d1-regress-{sqljs,pglite}.log`, `npm-test-{sqljs,pglite}.log` (655/655 each), `teacher-web-test.log` (99/99 + tsc 0), `tsc-cloud-api.log` (0), `npm-audit.log`.

## Re-run
`cd services/cloud-api && PROBE_DRIVER=sqljs node --import tsx --test ../../evidence/test-runs/2026-10-15-p2-079s-security-review/probe-p2079s.test.mts`
pg: start a throwaway instance on 55873, write `/tmp/p2079s-pgdir` (+`.pw`), `source pg-env.sh`, `PROBE_DRIVER=pg PROBE_ROUNDS=12 ...`.

## Known probe strictness (not product failures)
- `probe-p2058s-d1-regress` item5 fails exactly as on P2-058s/P2-061s (upper-case / trailing-space form of a *valid* staff uuid accepted and canonicalised). Pre-existing, unchanged.
- C1b and C5 are documentation tests (they record behaviour, they don't assert PASS/FAIL); see handoff F-1/F-2.
