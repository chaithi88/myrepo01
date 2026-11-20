# TASK-P2-127u: teacher-web live suites match current server rules (RG Teacher)

**Branch.** `task/P2-127u-teacher-live-suites` in worktree `/workspace/rideguard-wt-teacher-p2127u`.

**Base.** Local main `b1fca214` (Merge P2-127t). Main was checked and matched at 03:24 CST.

**Commits.** The code commit is `cfb4b45d` (test-only). The evidence and handoff commit is the tip.

**Scope.** Local only, no push, not merged. Synthetic data only. All times are America/Chicago (CST, UTC-6), 2026-11-20.

**Product code unchanged.** No product code changed: not in `src/`, not in the server, the contracts, roles/auth, `database/`, `infra/`, or QA files.

## Files

- `apps/teacher-web/test/integration-live.test.ts`
  - Dates now come from the seed.
  - The Standard flows use Riley and record an arrival before authorize.
- `apps/teacher-web/test/integration-guardian-pickup.test.ts`
  - Adds one new fixture step: a guardian driver verification.
- `apps/teacher-web/test/liveSchoolDate.ts` (new)
  - Returns the next unused school date.
- `apps/teacher-web/test/live-school-date-p2127u.test.ts` (new)
  - 3 unit tests for that helper.
- `apps/teacher-web/package.json`
  - Adds the new unit test file to `npm test`.

## Per-test cause and change

Baseline on `b1fca214`, run at 03:25 CST on fresh DBs, matched P2-127t: Standard + Enhanced 9/6, guardian 16/5.

| Suite | Test (failing at baseline) | Cause (server rule) | Change (fixture/setup only) |
|---|---|---|---|
| Standard + Enhanced | acknowledge → ready → handoff → physical for Standard session | 403 `AUTHORIZATION_INVALID`. Since P2-120a C1, a Standard authorize on a ready child needs an eligible **recorded party** (`rf5Eligibility.recordedPickupEligible`, `dismissalService.authorizeRelease`). Bob has no seeded guardian, so no party can be eligible. | Uses a seed-derived date. The student is Riley; Avery is Riley's roster guardian and is eligible. Avery's `guardian-arrival` is recorded before authorize, as in QA J6.05. |
| Standard + Enhanced | P2-093b: Standard ready-card one confirm | Same as the row above. | Same as the row above. |
| Standard + Enhanced | hold then retain (never collected) | 409 `SESSION_DATE_ACTIVE` (P2-120a: one active session per school date). The first test had left a `2026-09-17` session active. | `nextUnusedSchoolDate`: the latest session date the API reports (the seeded session is on the seed's Chicago "today"), plus 1 day, and never reused. |
| Standard + Enhanced | denial MODE_NOT_ENHANCED…; validate×2; reserve→commit; physical | Same 409 `SESSION_DATE_ACTIVE`, on the Standard denial session. | Seed-derived date. The P2-127t driver-verification checks now run end to end: a 422 `DRIVER_PERSON_MISMATCH` negative, then 201 with `driverPersonId` = `delegationId`, then authorize and physical (`handed_over`). |
| Standard + Enhanced | P2-093e: delegate handoff → neutral guardian panel view | **Cascade.** It needs the previous test's delegate handoff, so it saw state `ready_for_pickup`. | None needed. It passes once the previous test passes: `P2093E_LIVE` shows `handed_over`, `partyRecorded: "delegate"`, view `delegate`. |
| Standard + Enhanced | fresh visit: list → confirm Avery → arrivalConfirmed | 409 `SESSION_DATE_ACTIVE`. | Seed-derived date. |
| Guardian | 403 AUTHORIZATION_INVALID: authorize before commit | It got 403 `DRIVER_VERIFICATION_REQUIRED`. The Enhanced check order (P2-086a/P2-097b/P2-101) checks verification **before** authorization. Since P2-123b, the verification must be bound to the recorded person. No verification existed, so the "no commit" refusal could not be reached. | **New fixture step** before this test. As `enhanced_verifier`, it records a driver verification with `driverPersonId` = guardian user id (Avery), as QA J1.06 does with `verify(V, S, ACT.avery)`. It asserts 201, the echoed person, and that the dismissal is unchanged. The test's own assertion is unchanged: 403 `AUTHORIZATION_INVALID`, nothing recorded, version unchanged. |
| Guardian | step 4 (ready-card Authorize) | Same `DRIVER_VERIFICATION_REQUIRED`. | The same fixture now supplies the bound verification. Reserve and commit do not re-record the party, so it still counts. Asserts `release_authorized` with the committed `releaseCommitId`, and not handed over. |
| Guardian | N1 live: Pine with Oak X-School-Id → 403 CROSS_SCHOOL_DENIED | **Cascade.** It asserts the row stays `release_authorized`, which needs step 4. | None needed. |
| Guardian | N2 live: reload recovery | **Cascade** from step 4. | None needed. |
| Guardian | step 5 (ready-card physical) | **Cascade.** No authorized release yet. | None needed. |

### Assertions touched: none

`git diff b1fca214 cfb4b45d` removes only these lines in the two live suites:
- 5 date literals.
- 4 `studentBob` fixture lines in the two Standard flows.

No assertion was removed, loosened, or reworded. Every refusal check is still the same exact status and code, with the same "nothing recorded / version unchanged" follow-up:
- 403 / 409 / 422 refusals, `AUTHORIZATION_INVALID`, `NOT_ASSOCIATED`, `ALREADY_CONSUMED`, `VISIT_MISMATCH`, `PICKUP_RESTRICTED`.
- Cross-school 404 / `CROSS_SCHOOL_DENIED`.
- Role gates.

Only assertions were added:
- the arrival party is the guardian with no delegation;
- the verification returns 201 with the guardian echoed;
- the dismissal is unchanged after the verification.

## Server/contract gap (for Backend)

`recordDriverVerification` still **requires** `authorizationRevision`: 400 `INVALID_VERIFICATION` "authorizationRevision is required" (`services/cloud-api/src/services/verificationService.ts` L44-50).

The contract `openapi.yaml` P2-120f item 2 says the field is **optional**: (b) NEW ahead of Backend, with the server defaulting to the grant's revision and storing 0 for a guardian.

Seen in run `r1` (`r1-guardian.txt`). The guardian fixture therefore sends `authorizationRevision: 1`. That is contract-valid; item 4 says it is validated and ignored for a guardian. It is the same value QA J1 sends.

Impact on the P2-127t panel: the panel omits the field only when the validate result has no revision. The contract says a valid result always carries one, so J2B is unaffected. If that ever happened, today's server would return 400, and the panel shows that as an error rather than a guess. The gap closes once Backend implements P2-120f.

**No product defect found.**

## Commands and counts (`apps/teacher-web`)

| What | Command | Result | CST |
|---|---|---|---|
| Baseline unit (`b1fca214`) | `npm test` | 299/299 pass, 0 fail, 0 skip | 03:27 |
| Typecheck / lint (lint = tsc) | `npm run typecheck`, `npm run lint` | exit 0 / 0 | 03:27 |
| Unit | `npm test` | **302/302 pass**, 0 fail, 0 skip, 56 suites | 03:27 |
| Baseline live | `live.sh base` | Std+Enh 9 pass / 6 fail / 0 skip; guardian 16 / 5 / 0; exit 1 / 1 | 03:25 |
| Intermediate | `live.sh r1` | Std+Enh 15/0/0; guardian 16 / 6 / 0 (exposed the gap above) | 03:26 |
| **Final live (`cfb4b45d`)** | `live.sh final` | **Std+Enh 15/15**, 0 fail, 0 skip, exit 0. **Guardian 22/22**, 0 fail, 0 skip, exit 0 | 03:28 |
| Fail-loud / guards | `guard-failloud.txt` | See details below | 03:28:07–03:28:09 |
| QA regression | `run-p2091.sh cfb4b45d J1B,J2B,J6` | **30/0/0/0**, exit 0; J2B.06 passed; self-tests exit 0; demo PIDs unchanged | 03:28:49–03:29:22 |

**`live.sh` setup** (`live.sh.txt`):
- QA `throwaway-pg.sh` (run only) with `infra/tcp-postgres` PostgreSQL 18.4 on `127.0.0.1:55494`.
- A fresh DB per suite, migrated with `infra/tcp-postgres/migrate.mjs` and seeded with the cloud-api seed.
- Temp cloud-api on 4511 and 4512, `AUTH_MODE=signed-synthetic`, signed mint JWTs.
- Servers are killed and PG is removed afterwards.

**Fail-loud / guard results.** Both suites were run for each case:

| Case | Result | Exit |
|---|---|---|
| `NEXT_PUBLIC_API_BASE_URL` unset | P2-085u guard throws at load | 1 |
| `:4000` | refused as a demo port | 1 |
| `localhost:3002` | refused as a demo port | 1 |
| Unused port | P2-085v `/health` `ApiUnreachableError`; all tests cancelled, 0 pass | 1 |

There were 0 `SKIP` lines in any case.

## Hygiene

- **Demo.** Demo ports 5432, 4000, 3002, 3003 and 5173 were not listening before or after (`*-ports-*.txt`) and were never contacted. The guard cases refuse before any request.
- **Evidence.** In `evidence/test-runs/2026-11-20-p2-127u-teacher/`. Logs are `.txt`; HTTP bodies are `.jsonl.txt`.
- **Secret scan.**
  - Patterns: JWT, Bearer, userinfo DB URLs, HMAC default.
  - Seed Bearer JWTs were redacted to `<redacted-jwt>` as they were written.
  - The rescan's only hits are the redaction regex itself in `live.sh.txt`, which is the positive control.
  - Throwaway PG password files were deleted with their clusters.
- **Note.** The suites still need a freshly seeded DB per run: the guardian suite consumes Jordan's seeded Enhanced release. Dates no longer collide, even on reruns.
