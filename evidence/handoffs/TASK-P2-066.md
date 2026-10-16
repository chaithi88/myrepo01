# TASK-P2-066 — strict calendar school dates (422 VALIDATION, never 500)

- **Base:** main `86ee2ca24f6c7b8671392647984845944b234cb5` (rebased last; started on `86e6093`, then `7ef8ff7`, `c4b502d`). Impl: `05763e7bec7ac0644133088001801d52d7928ffa`. Branch `task/P2-065-066-session-validation`. Local only.
- Source: Security note in `TASK-P2-058s-security-recheck.md` (session create `2027-09-32` → 500 on pg).
- No migration, schema, seed, contracts or new code. RG-016 / SEC-004 open. No guardian-arrival work, no QR bypass.

## Change
New `services/cloud-api/src/util/schoolDate.ts`: `isValidSchoolDate` (YYYY-MM-DD shape + real calendar day via UTC round-trip; non-strings false) and `assertSchoolDate` → 422 `VALIDATION`. No existing date-specific code was found, so `VALIDATION` is used.

## Routes taking a client school date (checked)
| Route | Before | Now |
|---|---|---|
| POST /v1/sessions `schoolDate` | no check → sql.js stored junk, pg 500 | 422 VALIDATION before the DB (`sessionService.createSession`) |
| POST /v1/delegations `schoolDate` | no check → same bug | 422 VALIDATION after the authz check, before the DB (`delegationService.createDelegation`) |
| GET /v1/delegations?schoolDate= | raw into SQL → pg 500 | 422 VALIDATION (`listDelegations`) |
| GET /v1/pickup-plan-change-requests?schoolDate= | shape regex only → 2026-02-30 reached SQL | strict → 422 VALIDATION |
| GET /v1/pickup-plans/:studentId, GET change-requests, POST change-requests, GET /v1/parent/today (`resolveSchoolDate` / guardianService) | shape regex; invalid shape falls back to today | strict check, same fallback (impossible dates now fall back to today instead of reaching SQL). Fallback semantics unchanged |
| Server-read dates (authorizationProtocol, claimPresentation, snapshot) | not client input | unchanged |

## Tests
`test/session-date-validation-p2-066.test.ts`: 23 per driver + 1 unit (47 total). It covers 11 bad strings (2026-02-30, 2026-13-01, 2026-00-10, 2026-04-31, 2027-09-32, 2025-02-29, malformed, ISO date-time, empty, …), 3 non-strings, a leap-day control, delegation create/list and the change-request list.

| Run | sql.js | PGlite | throwaway TCP pg 18.4 |
|---|---|---|---|
| New test pre-fix on `86e6093` | 21 fail | 21 fail (42 of 47 total) | 21 fail / 24; 18 of them were HTTP **500** |
| New test post-fix | 23/23 (+1 unit) | 23/23 | 24/24, no 500 |
| Full cloud-api `npm test` (`CLOUD_DB_DRIVER` unset for sql.js) | 591/591 | 591/591 | n/a |
| `tsc --noEmit` | exit 0 | | |

The full runs ran at `597ce80` (on `c4b502d`). The final rebase onto `86ee2ca24f6c7b8671392647984845944b234cb5` changed nothing under services/, packages/ or database/ (UI/docs only, verified with `git diff`), so the cloud-api tree under test is byte-identical.
pg: initdb/pg_ctl at 127.0.0.1:55963, QA harness guard, DBs `rg_be_p2066_*` (`pg-guard.jsonl.txt`, credentials masked). Stopped and deleted (`pg-teardown.txt`). Something else was listening on 5432; it was never targeted.

Evidence `evidence/test-runs/2026-10-15-p2-066/`: prefix-new-tests-86e6093.txt, npm-test-{sqljs,pglite}.txt, tsc-cloud-api.txt, pg-date-{prefix-86e6093,tip}.txt, pg-date.test.mts, probe-db.mts, pg-guard.jsonl.txt, pg-teardown.txt.
