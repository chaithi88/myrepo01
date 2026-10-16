# P2-086s security re-check — R-1 / R-2 / R-3 / OPEN-1 (Backend P2-086)

Reviewed: **`7b5e387fc8373c6c29d0dc66b1e6a0e32c0e5ebf`** (task/P2-086-security-fixes rebased tip, base main 03c8cdc; per Coordinator). Every log starts with `# reviewed=<hash>`.
Synthetic/local only. No product code changed. No G1. RG-016 and SEC-004 NOT closed. All runs sequential (`--test-concurrency=1`, one driver/suite at a time).
Drivers: sql.js + PGlite in-memory; throwaway TCP Postgres 18 (embedded binaries) on **127.0.0.1:55875**, temp cluster under /tmp, random password in a 0600 file outside the repo (never logged, deleted), per-probe-file DB `rg_sec_p2086s_<rand>` via QA `tests/acceptance/tcp-pg-harness.ts`. Guards: `pg-preconnect-guard.log`, `probe-db.mts` refuses 5432/rideguard_cloud before import, harness `pg-guard.jsonl` (password masked; every entry port 55875), probe asserts `inet_server_port()!=5432`. Teardown `pg-teardown.log`. The demo listener on 5432 was never connected to.

## Files
- `probe-p2086s.test.mts` — new: R-1 (R1-a..j incl. pg races), R-2 (Standard+Enhanced), R-3 (restricted/expired/unlinked creator: pass, mint, staff QR validate), R3-x, OPEN-1, OPEN-1b. 21/21 on sqljs, pglite, pg.
- `probe-p2084s-release` 11/11, `probe-p2084s` 6/6, `probe-p2083s` 14/14, `probe-p2082s` 17/17, `probe-p2081s` 12/12, `probe-p2079s` 19/19 (20/20 on pg: pg-only case) — each on sqljs, pglite, pg. Copied from P2-084s; root path and DB prefix changed. **probe-p2082s N-2 restricted cases adapted**: R-3 now stops a not-eligible creator at QR validate (valid:false GRANT_NOT_ACTIVE, no visit_party), earlier than the reserve 409 the probe used to reach; reserve still asserted 409 VISIT_MISMATCH, no write.
- `npm-test-sqljs.log` 757/757, `npm-test-pglite.log` 757/757, `tsc-cloud-api.log` exit 0, `teacher-web-test.log` 99/99, `parent-web-test.log` 33/33, `contracts-test.log` 160/160.
- No migration in 03c8cdc..7b5e387fc8373c6c29d0dc66b1e6a0e32c0e5ebf (`git diff --stat 03c8cdc 7b5e387fc8373c6c29d0dc66b1e6a0e32c0e5ebf -- database` empty).

## Re-run
`cd services/cloud-api && PROBE_DRIVER=sqljs node --import tsx --test --test-concurrency=1 ../../evidence/test-runs/2026-10-16-p2-086s-security-recheck/probe-p2086s.test.mts` (pg: start a throwaway instance on 55875, write /tmp/p2086s-pgdir + .pw, `source pg-env.sh`, `PROBE_DRIVER=pg`).
