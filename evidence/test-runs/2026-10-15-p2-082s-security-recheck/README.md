# P2-082s security re-check — N-1/N-2 restricted delegation creator (test runs)

Reviewed main: **`4c8cfa655f2d5a5b1d5567f706c79de90a765db9`** (board tip after merge `aed02a8` of Backend `04e16ea`; aed02a8→4c8cfa6 is board files only). Every log starts with `# reviewed=<hash>`.
Synthetic/local only. No G1. No product code changed. RG-016 and SEC-004 NOT closed.

## Drivers
sql.js and PGlite (`pgliteMemory`). TCP Postgres not run: pure read-predicate change, no concurrency aspect. Demo 5432 / `rideguard_cloud` never connected to.

## Files
- `probe-p2082s.test.mts` — new, 17 tests: unknown-guardian shape baseline; N-1 restricted/expired/unlinked creator × reserve/commit with a real QR-validate delegate visit_party row (full snapshots, same body shape, no leak, delegation + visit_party rows unchanged); eligible control; lift restores; N-2 expired+active and active+restricted in both insert orders; NOTE probes for the three unchanged functions.
- `probe-p2081s.test.mts`, `probe-p2079s.test.mts`, `probe-db.mts` — copied from P2-081s, root path only changed.
- Logs: probe-p2082s 17/17, probe-p2081s 12/12, probe-p2079s 19/19 (each driver); npm-test 691/691 (each driver); teacher-web 99/99; tsc exit 0; migration-and-diff-check (no migration, F-2 code untouched, SEC-004 diff 0).

## Re-run
`cd services/cloud-api && PROBE_DRIVER=sqljs node --import tsx --test ../../evidence/test-runs/2026-10-15-p2-082s-security-recheck/probe-p2082s.test.mts`
