# P2-083s security re-check — RF-1/RF-2/RF-3 restricted guardian routes (test runs)

Reviewed: **`019955acc3db1f8082febaac9cb9fcfe9df7bac2`** (Backend branch `task/P2-083-restricted-guardian-routes` tip, base 1418569; not yet on main at review time). Every log starts with `# reviewed=<hash>`.
Synthetic/local only. No G1. No product code changed. RG-016 and SEC-004 NOT closed. Drivers: sql.js and PGlite in-memory only; demo 5432 / rideguard_cloud never touched (no TCP pg needed: read-predicate change, no concurrency aspect).

## Files
- `probe-p2083s.test.mts` — new, 14 tests/driver (RF-1, RF-2, RF-3, controls, NOTE probes). Logs probe-p2083s-{sqljs,pglite}.log: 14/14.
- `probe-p2082s/p2081s/p2079s.test.mts`, `probe-db.mts` — copied from P2-082s, root path only changed. 17/17, 12/12, 19/19 each driver.
- npm-test-{sqljs,pglite}.log 711/711 each; tsc-cloud-api.log exit 0; teacher-web-test.log 99/99; parent-web-test.log 33/33; migration-and-diff-check.log.

## Re-run
`cd services/cloud-api && PROBE_DRIVER=sqljs node --import tsx --test ../../evidence/test-runs/2026-10-15-p2-083s-security-recheck/probe-p2083s.test.mts`
