# P2-081s security re-check — F-1 restricted family match (test runs)

Reviewed main: **`b4fc7d123bae66709b2fa4d88566458c7e41523b`** (board tip after merge `7893323` of Backend `359459e`; delta 7893323→b4fc7d1 is board files only). Every log starts with `# reviewed=<hash>`.
Synthetic/local only. No G1. No product code changed. RG-016 and SEC-004 NOT closed.

## Drivers
sql.js (in-process) and PGlite (`pgliteMemory`). **TCP Postgres not run**: the fix is a pure read-predicate change with no concurrency/locking aspect, so a throwaway pg instance was judged not cheap/needed. The demo listener on 5432 / `rideguard_cloud` was never connected to.

## Files
- `probe-p2081s.test.mts` — new, 12 tests: unknown-guardian shape baseline; restricted/expired/unlinked × reserve/commit (full-table snapshots incl. reservation, claim, audit, outbox, signal, idempotency, delegation, dismissal, visit); eligible control; restriction lifted → restored; dual relationship one restricted; NOTE whitespace restriction_ref; NOTE c2 restricted creator.
- `probe-p2079s.test.mts`, `probe-db.mts` — copied from P2-079s, root path only changed (19 tests; C6 race is pg-only and skipped).
- Logs: `probe-p2081s-{sqljs,pglite}.log` (12/12), `probe-p2079s-{sqljs,pglite}.log` (19/19), `npm-test-{sqljs,pglite}.log` (671/671), `teacher-web-test.log` (99/99, tsc 0), `tsc-cloud-api.log` (0), `migration-and-diff-check.log` (no migration change).

## Re-run
`cd services/cloud-api && PROBE_DRIVER=sqljs node --import tsx --test ../../evidence/test-runs/2026-10-15-p2-081s-security-recheck/probe-p2081s.test.mts`

Build note: a fresh worktree's root `npm run build` fails in services/edge until `npm run build -w @rideguard/api-client` is run first (build-order, not a product defect).
