# P2-088s security review: Enhanced guardian reserve/commit (Backend P2-088 + P2-088a + round 2)

Reviewed: **`e4899f60c1a343ac5f277027a5f295f1eb156136`** (branch `task/P2-088-guardian-reserve-commit`, base `8b69f24`, NOT merged). Coordinator retargeted the review from `a32397a` to `e4899f6` (same branch, adds 4392e38 Q-B revision 0 / Q-F replay:true and b30b61a tests). Every log starts with `# reviewed=<hash>`.
Side note on `a32397a`: only a trial run of the new probe on sql.js was done there (not kept as evidence); the code diff a32397a..e4899f6 is limited to register.ts:1468-1510 (replay:true) and authorizationProtocolService.ts:948 (revision 0).
Proposal status line (docs/architecture/ENHANCED_GUARDIAN_RESERVE_COMMIT_PROPOSAL.md:3): "APPROVED D1-D9 as recommended by Chandra, Oct 16 2026 9:37 AM CT; implementation is DEFERRED until the current wave passes QA P2-085 and the demo refresh." (Approval as recorded in the doc; Security did not verify it with Chandra.)

Synthetic/local only. No product code changed. No G1. RG-016 and SEC-004 NOT closed. All runs sequential (one driver, one file at a time, `--test-concurrency=1`): sql.js, then PGlite, then TCP pg.
TCP pg: throwaway Postgres 18 (embedded binaries) on **127.0.0.1:55876**, temp cluster under /tmp, random password in a 0600 file outside the repo (never logged, deleted), DB `rg_sec_p2088s_<rand>` per probe file via QA `tests/acceptance/tcp-pg-harness.ts`. Guards: `pg-preconnect-guard.log`, `probe-db.mts`, `pg-guard.jsonl` (9 entries, all poolPort 55876, password masked), probe `inet_server_port()!=5432`. Teardown `pg-teardown.log`. Port 5432 / rideguard_cloud never connected to; demo untouched.

## Files
- `probe-p2088s.test.mts` (new): I1 guardian path + D7/D8 + binding, I1b Q-B revision, I2 NF-1, I3 NF-2 x3, I4 restricted shape + timing, I4b check order/roles, I5 cross-school, I6 0018 XOR/unique raw inserts, I7 Q-F replays, I8 cancel, I9 races (12 rounds; also run on sql.js/PGlite with PROBE_RACES=1). sqljs 13/13, pglite 13/13, **pg 12/13 (I9 fails: guardian double commit, NF-4)**.
- `probe-pre0018-sqljs.mts` + `.log`: sql.js file built with the 8b69f24 code/schema/seed (temp `git archive`, deleted), then opened by the reviewed code.
- Reused from P2-086s (path/DB prefix/port changed): p2086s 21/21, p2084s-release 11/11, p2084s 6/6, p2083s 14/14, p2082s 17/17, p2081s 12/12, p2079s 19/19 (20/20 pg), each on sqljs, pglite, pg. **probe-p2081s adapted**: guardian-party cases now use the party-neutral routes, because D4 makes the delegation route refuse a guardian visit_party (that refusal is asserted in p2088s I2).
- `run-probes.sh` sequential runner. `npm-test-sqljs.log` 805/805, `npm-test-pglite.log` 805/805, `tsc-cloud-api.log` exit 0, `teacher-web-test.log` 137/137, `parent-web-test.log` 33/33, `contracts-test.log` 160/160.

## Re-run
`cd services/cloud-api && PROBE_DRIVER=sqljs node --import tsx --test --test-concurrency=1 ../../evidence/test-runs/2026-10-16-p2-088s-security-review/probe-p2088s.test.mts` (pg: start a throwaway instance on 55876, write /tmp/p2088s-pgdir + .pw, `source pg-env.sh`, `PROBE_DRIVER=pg PROBE_ROUNDS=12`).
