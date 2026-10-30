# P2-106s security final-tip recheck — evidence (product code b474535)

Product tree under review: **b474535**. Branch `task/P2-106s-security-final-recheck` carries evidence-only commits on top
(`git diff --stat b474535 HEAD -- . ':!evidence'` is empty), so `# reviewed=<hash>` headers that show an evidence commit
(7ea7f3f, b675e85, e41cd82, ...) all test the b474535 product code.

## Environment
- Drivers: sqljs, pglite, pg (TCP 127.0.0.1:55882, private cluster under /tmp/pg-p2106s, embedded-postgres 18.4).
- pg binaries: QA's binaries are not present on the box; a private /tmp copy of the identical embedded-postgres 18.4 native dir from
  rideguard-wt-devops-p2089 was used (deviation, documented). Source sha256 manifest before == after (1037 entries, see pg-teardown.log).
- One database per probe file (rg_sec_p2106s_<rand>), dropped after each file; guard log pg-guard.jsonl: 37 entries, all 55882, none 5432 / rideguard_cloud.
- Teardown: 0 leftover databases, cluster stopped, port free, /tmp dir + pw removed (pg-teardown.log).
- Sequential: --test-concurrency=1, one probe file at a time; pg races 24 rounds x2 and 12 rounds x3.
- Probe porting: PORTING.md (only expectation change: p2099-recheck L2 empty studentIds -> 422/VALIDATION per P2-103; the
  disassociation property is exercised by staging [Jordan] -> 409/VISIT_DISASSOCIATED).

## Probe counts (pass/fail)
| probe | sqljs | pglite | pg |
|---|---|---|---|
| p2079s | 19/0 | 19/0 | 20/0 |
| p2081s | 12/0 | 12/0 | 12/0 |
| p2082s | 17/0 | 17/0 | 17/0 |
| p2083s | 14/0 | 14/0 | 14/0 |
| p2084s | 6/0 | 6/0 | 6/0 |
| p2084s-release | 11/0 | 11/0 | 11/0 |
| p2086s | 21/0 | 21/0 | 21/0 |
| p2088s | 12/0 | 12/0 | 13/0 |
| p2088s2 | 8/0 | 8/0 | 8/0 |
| p2088s3 | 9/0 | 9/0 | 9/0 |
| p2088s4 | 10/0 | 10/0 | 10/0 |
| p2091s | 26/0 | 26/0 | 26/0 |
| p2091s-nf9 | 10/0 | 10/0 | 10/0 |
| p2099-recheck | 8/0 | 8/0 | 8/0 |
| p2101s | 14/0 | 14/0 | 14/0 |
| p2101s-nf10 | 8/0 | 8/0 | 8/0 |
| p2101s-nf11 | 5/0 | 5/0 | 5/0 |
| **regression subtotal** | **210/0** | **210/0** | **212/0** (pg adds T0 port/db guard tests) |
| p2106s-tokens (asserts NF-13/NF-15 reproduce) | 5/0 | 5/0 | 5/0 |
| p2106s-inv (NF-12/NF-13/NF-16) | 26/2 | 26/2 | 24/4 (run2 24/4; narrowC1 25/3) |
| p2106s-inv @75b8c78 prefix (pre-fix reproduction) | 28/0 | 28/0 | 28/0 |
| p2106s-nf16 (asserts NO defect) | 3/0 | 3/0 | 1/2 |

The p2106s-inv failures are exactly NF-16: X1, X2 (forced interleavings, all drivers) and C1/C3 (natural races, pg only:
duplicate relationship rows / 23505 -> 500). NF-12's expiry tests E1-E7 + X3 pass on all drivers, incl. 4 TZ variants.
C2 is reported "ok" because its assertion only checks 5xx/bad; its metric relationshipWithDeniedInvite=11-13/24 on pg is the
NF-16 defect (nf16 A asserts it and fails: 10/24).

## Full regression (after teardown, sequential)
| suite | result |
|---|---|
| cloud-api tsc --noEmit | exit 0 |
| cloud-api npm test, sql.js | 1046 tests: 1045 pass, 0 fail, 1 skipped |
| cloud-api npm test, PGlite | 1046 tests: 1045 pass, 0 fail, 1 skipped |
| teacher-web | 270/270 |
| parent-web | 67/68 — known non-security failure "P2-095: both dateDisplay copies ... stay in sync" |
| contracts | passed=198 failed=0 |
