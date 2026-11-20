# P2-125s4 suites — recorded 2026-11-20 03:54 CST (sequential, no pg env; sql.js default + PGlite in-memory)
| suite | fixed 23f16cb2 | control 86c7b76f |
|---|---|---|
| cloud-api sql.js | 1504 tests, 1495 pass, 8 fail | 1486 tests, 1476 pass, 9 fail (8 same + 1 SSE timing flake live-freshness-w1-017 "expected >=2 snapshots, got 1"; passes on fixed) |
| cloud-api PGlite | 1504 / 1495 / 8 fail | 1486 / 1477 / 8 fail — identical failing-test list |
| typechecks cloud-api/rcc/teacher-web/parent-web | 0 errors | (not rerun) |
| rcc tests | 337/338: realapi/p2044 fails with CloudApiError "An active session already exists for this school date" (SESSION_DATE_ACTIVE); pre-existing in P2-125s3 | — |
| teacher-web tap | live-cloud-api tests fail (no live API; P2-085v "unreachable fails, never skips"); identical list to P2-125s3 | — |
| parent-web, contracts | pass | — |

The 8 cloud-api failures (both drivers, fixed AND control, identical "test at" list):
- test/event-payloads-p2-042b.test.ts x6 (3 tests x 2 blocks): session.closed close -> 409 SESSION_DATE_ACTIVE (root); session.reopened -> 422 expectedVersion (cascade: no close); validator strict -> undefined payload (cascade: no captured event).
- test/pg-path-fixes-p2-042g.test.ts x2: close -> 409 SESSION_DATE_ACTIVE.
All 8 root in 409 SESSION_DATE_ACTIVE (seed school date == today); Backend P2-123h owns. Not caused by P2-123j (+18 tests, all pass).
