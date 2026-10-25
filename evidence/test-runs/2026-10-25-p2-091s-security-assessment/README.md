# P2-091s — independent security / privacy / abuse assessment of RideGuard main

- **Reviewed commit:** `1fe60307cffed700e5d4f5e8ea7873e88c8fbc0c` (`1fe6030`). Services, domain and database are identical at `784f641`. Only contracts and docs differ, so every result also holds at 784f641.
- **Item 11 recheck:** main `c1ff2c8` (Backend P2-099), checked in a throwaway detached worktree that has since been removed.
- **Author:** RG Security. Synthetic data only, with no production claims. Drivers: sql.js, PGlite, and a private throwaway TCP PostgreSQL 18.4 on `127.0.0.1:55880`. Port 5432 and the database `rideguard_cloud` were never contacted (see `pg-guard.jsonl` and `pg-teardown.log`).
- **Ordering:** everything ran one job at a time (`run-all.sh`, then the item-9 and item-11 probes).
- **Shared-box note:** other agents' full cloud-api suites (backend-p2094 and p2094b worktrees) were running on the same box at the same time.

## Build
`build-all.log`: 11/11 builds exit 0.

## Probe results at 1fe6030 (tests pass/total)
| Probe | sql.js | PGlite | pg :55880 |
|---|---|---|---|
| p2091s (new: items 3-8, races) | 26/26 | 26/26 | **24/26** (R2 x2 and R2 x3 fail: 1 + 7 × 500 from QR validate, see NF-9) |
| p2091s-nf9 (new: item 9) | 10/10 | 10/10 | **8/10** (R3/R4 arrival vs QR: 1 + 7 × 500, see NF-9) |
| p2088s4 | 10/10 | 10/10 | 10/10 |
| p2088s3 | 9/9 | 9/9 | 9/9 |
| p2088s2 | 8/8 | 8/8 | 8/8 |
| p2088s | 12/12 | 12/12 | 13/13 |
| p2086s | 21/21 | 21/21 | 21/21 |
| p2084s-release | 11/11 | 11/11 | 11/11 |
| p2084s | 6/6 | 6/6 | 6/6 |
| p2083s | 14/14 | 14/14 | 14/14 |
| p2082s | 17/17 | 17/17 | 17/17 |
| p2081s | 12/12 | 12/12 | 12/12 |
| p2079s | 19/19 (+1 pg-only skip) | 19/19 (+1 skip) | 20/20 |
| pre-0018 (NF-6) | `probe-pre0018-sqljs.log`: fail-closed (guardian reserve gives 500, writes 0→0) | | |

## Suites at 1fe6030
- `tsc-cloud-api.log`: exit 0.
- `npm-test-sqljs.log`: 817/819.
- `npm-test-pglite.log`: 803/806.
- All five failing files were **SIGKILLed**, or in one case hit a reservation-TTL timeout after 136 s, while other agents' suites saturated memory.
- Re-run one file at a time: `npm-test-rerun-failed-files.log` shows 28/28 (sql.js files) and 36/36 (PGlite files). This was environmental, not a product regression.
- teacher-web 137/137; parent-web 33/33; contracts passed=169 failed=0.

## Item 11 at c1ff2c8 (Backend P2-099)
- `probe-p2099-recheck-{sqljs,pglite,pg}.log`: 8/8 on each driver.
- `c1ff2c8-backend-p2099-tests.log`: Backend's own P2-099 tests on sql.js, PGlite and pg, 23/23.
- `probe-p2099-recheck-prefix-1fe6030-sqljs.log`: the same probe on 1fe6030 for contrast, 6/8. Before the fix, lock returned 200 on a disassociated visit.
- `probe-p2091s-nf9-c1ff2c8-{sqljs,pglite,pg}.log`: item 9 behaviour is unchanged at c1ff2c8 (10/10, 10/10, and 8/10 with the same 500s).

## Race round counts (pg :55880)
- **p2091s:** R1 through R6 each ran 24 rounds x2 and 12 rounds x3, for 24 race tests in total (R1 guardian vs guardian, R2 guardian vs delegate, R3 commit vs handoff, R4 handoff vs handoff with stale version, R5 expired commit, R6a/b same-key commit). R7 stale epoch and R8 foreign replay ran as single checks.
- **nf9:** R1 and R3 ran 24 rounds x2; R2 and R4 ran 12 rounds x3.
- **p2088s4:** NR=24.
- **p2099-recheck:** L3 ran 24 sequential rounds, L4 24 rounds x2, L5 12 rounds x3.

## Files
- `probe-*.test.mts`: probes. p2079s–p2088s4 are ported, p2091s, p2091s-nf9 and p2099-recheck are new.
- `probe-db.mts`: guarded DB opener.
- `pg-env.sh`: reads the password from a private temp file. No secret is stored here.
- `run-all.sh` and `run-probes.sh`: the sequential runners.
- `pg-preconnect-guard.log`, `pg-guard.jsonl`, `pg-teardown.log`.
- Every log starts with its `# reviewed=<hash>` header.
