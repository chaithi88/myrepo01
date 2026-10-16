# P2-084s security re-check — RF-4 + final restricted-guardian regression + release-path review

Reviewed: **`d4f4b38847324e5f6254566415a5c9ba89d7f86a`** (main; includes P2-084 RF-4 merge 211c64f, P2-084a, P2-084b). Every log starts with `# reviewed=<hash>`.
Synthetic/local only. No G1. No product code changed. RG-016 and SEC-004 NOT closed. Drivers: sql.js and PGlite in-memory only, run strictly sequentially (`--test-concurrency=1`, one driver/suite at a time). Demo 5432 / rideguard_cloud never touched (no TCP pg used).

## Files (d4f4b38)
- `probe-p2084s.test.mts` — RF-4: lists, ?studentId, multi-row orders, shape vs never-linked, no-write snapshots, control/lift, NOTE by-id read. 6/6 per driver.
- `probe-p2084s-release.test.mts` — Coordinator items 1–3 (Standard authorize-release, Enhanced reserve/commit bypass, delegate pass outcome). 11/11 per driver (tests record observed behaviour; RESULT lines are the findings).
- `probe-p2083s/p2082s/p2081s/p2079s.test.mts`, `probe-db.mts` — copied from P2-083s; root path changed; P2-083s plan-read expectation updated to `403/RELATIONSHIP_REQUIRED` (P2-084b). 14/14, 17/17, 12/12, 19/19 per driver.
- `npm-test-sqljs.log` 723/723, `npm-test-pglite.log` 723/723 (sequential), `tsc-cloud-api.log` exit 0, `teacher-web-test.log` 99/99, `parent-web-test.log` 33/33, `contracts-test.log` 155/155, `parent-delegate-authz.log` 8/8, `migration-and-diff-check.log`.
- `side-note-2175aa9/` — earlier run on 2175aa9 before scope change (same probe results; a parallel PGlite run was SIGKILLed by host OOM, file kept with note). Not the reported result.

## Re-run
`cd services/cloud-api && PROBE_DRIVER=sqljs node --import tsx --test --test-concurrency=1 ../../evidence/test-runs/2026-10-16-p2-084s-security-recheck/probe-p2084s.test.mts`
