# TASK-P2-127t: teacher-web driver verification sends the recorded person (RG Teacher)

Branch `task/P2-127t-teacher-driver-person`, worktree `/workspace/rideguard-wt-teacher-p2127t`. Local only, no push, not merged. Synthetic data only. All times are America/Chicago (CST, UTC-6), 2026-11-20.

**Base.** The task said to branch from `c2cc4f8e`. Local main was already `23f16cb2` at 03:12, so I branched from `c2cc4f8e` as told. Coordinator's steering at 03:19 said main had moved to `7142e4f3`, so the branch was **rebased onto `7142e4f3`** (local only). `c2cc4f8e..7142e4f3` changes nothing in `apps/teacher-web` or `packages/contracts`. Commits: `ced6a949` (driver person fix) and `79b01e0a` (P2-120f revision rule). This handoff and the evidence are in the tip commit.

## Cause

`EnhancedVerifierPanel.runRecordDriverVerification` posted `driverPersonId: 'delegate-pat-synthetic'` (from `5b6c0a6b`). Since Backend P2-123b (`0c01df3d`), `pickupPersonBinding.assertDriverPersonBound` compares `driverPersonId` with `pickupPersonId(visit_party)`:
- the guardian user id when the party is a guardian, or
- the **delegation id** when the party is a delegate (`services/cloud-api/src/services/pickupPersonBinding.ts` L8-13 and L28-31, read only).

Any other value gets 422 `DRIVER_PERSON_MISMATCH`. The panel never reached "Driver verified", so QA J2B.06 timed out after 15 s.

## Contract (confirms QA's proposal)

- `packages/contracts/openapi/openapi.yaml`, `recordDriverVerification` (P2-120a item 12 / NF-14 and P2-120c as built): "`driverPersonId` is a **server-resolved** pickup-person identity bound to a recorded party on this visit: **guardian user id** or **actual delegation id**". `DriverVerificationRequest.driverPersonId` says the same.
- `ValidateQrResult` has `delegationId` as a uuid, and it is a non-null string when `valid: true`. A QR-validated delegate is what the server records as `visit_party.delegation_id` (party prose under reserve: "a QR-validated delegate").
- Architect P2-120e (`docs/architecture/P2-120e_CONSUMED_VERIFICATION_RULING.md`, Facts 1): binding resolves "guardian user id, or the **actual delegation id**", and `person_ref` stores that id. Commit-then-verify on a consumed grant is accepted while the commit is live (P2-123e). That is the J2B.06 order.
- **Confirmed:** QA's proposal is right. For a delegate, `driverPersonId = validateResult.delegationId`.

## Guardian party

Per the contract, a guardian party's `driverPersonId` would be the guardian user id (`EligibleGuardian.guardianUserId`). The panel's driver step only runs after a valid QR validate, which is always a delegate party. So this panel never posts for a guardian, and I added no guardian write path.

**Gap, existing before this task:** teacher-web has no UI that records a driver verification for an Enhanced **guardian** pickup. The guardian live suite's step 4 gets 403 `DRIVER_VERIFICATION_REQUIRED`, and QA's J1B fixture verifies through the API. Adding one would be new scope (which actor, which id source, and how it relates to PF-2 guardian-on-foot, still pending Chandra). It is for Coordinator and Chandra to decide.

## Fix (apps/teacher-web only)

- **New `src/lib/driverVerification.ts`:**
  - `buildDriverVerificationRequest` returns `driverPersonId = delegationId`. It fails closed with `DRIVER_PERSON_MISSING_COPY` when the result is not valid or the id is missing. Nothing is posted and there is no placeholder or fallback.
  - `runDriverVerificationStep` always clears busy in `finally`. It sets "Driver verified" only after a 201. On 422, 403 or a network error it shows a visible error and leaves verified false.
  - `knownAuthorizationRevision` returns only an integer from 1 to 2147483647, otherwise `undefined`.
- **`EnhancedVerifierPanel.tsx`:**
  - Uses the step runner, and the placeholder is removed.
  - **P2-120f (Security):** the driver request leaves `authorizationRevision` out when it is unknown (never null, never 1). Reserve needs the field (`ReserveReleaseRequest.required`), so when it is unknown reserve now fails closed with `RESERVE_REVISION_UNKNOWN_COPY` instead of sending `?? 1`.
- **`enhanced-verification.ts`:** adds error text for `DRIVER_PERSON_MISMATCH` ("Driver not verified — not the recorded pickup person on this visit. Nothing recorded.") and `AUTHORIZATION_INVALID`.
- **`api.ts`:** `authorizationRevision` on `recordDriverVerification` is now optional, matching the contract.
- **Tests:**
  - New `test/driver-verification-p2127t.test.ts` (14 tests): the recorded id is sent; missing id fails closed and posts nothing; the revision is absent when unknown and sent unchanged when known; 422 `DRIVER_PERSON_MISMATCH`, 403 `AUTHORIZATION_INVALID` and 403 `ROLE_DENIED` show an error and clear busy; a network error does the same; wire-level 422 through fetch; source checks for no placeholder and no defaulted revision.
  - `enhanced-verification.test.ts` client test now uses a delegation id.
  - `integration-live.test.ts`: the Enhanced driver step no longer hides refusals behind `console.log`. It asserts 201 with `driverPersonId = delegationId` and adds a 422 `DRIVER_PERSON_MISMATCH` negative check.
  - `seed-guard.test.ts`: the regex now accepts the Node 24 spec-reporter `ℹ pass 0` as well as TAP `# pass 0`. That test was red on the baseline for an environment reason only (Node is now v24.22.1).
- No change to server, contract, roles, auth, QA harness or oracle.

**Tests fail against the old code** (`red-against-old.txt`, `red-against-old-revision.txt`):
- With the `c2cc4f8e` panel, `enhanced-verification` and `api`: 4 of 11 fail. With the helper also removed, the file fails to import.
- With the first-commit panel (reserve still `?? 1`), the P2-120f source test fails, 1 of 14.

## Commands and counts (`apps/teacher-web`)

| What | Command | Result | CT |
|---|---|---|---|
| Baseline typecheck / lint (`c2cc4f8e`) | `npm run typecheck`, `npm run lint` (lint = tsc) | exit 0 / 0 | 03:13 |
| Baseline unit (`c2cc4f8e`) | `npm test` | 285 tests: 284 pass, **1 fail** (seed-guard reporter regex, environment only), 0 skip | 03:13 |
| After typecheck / lint (tip on `7142e4f3`) | same | exit 0 / 0 | 03:20 |
| After unit (tip) | `npm test` | **299/299 pass**, 0 fail, 0 skip, 55 suites | 03:20 |
| Live Standard + Enhanced | `NEXT_PUBLIC_API_BASE_URL=http://127.0.0.1:4497 npm run test:integration` | 15 tests: 9 pass, **6 fail**, 0 skip. **Same 6 as baseline** (`baseline-live.txt`, old test file, fresh DB) | 03:16 (first commit), 03:22 (tip) |
| Live guardian | `NEXT_PUBLIC_API_BASE_URL=http://127.0.0.1:4498 npm run test:integration:guardian` | 21 tests: 16 pass, **5 fail**, 0 skip. **Same 5 as baseline** | 03:16 / 03:22 |

**Live setup.** QA's `tests/acceptance/p2-085/throwaway-pg.sh` was used (run only), with `infra/tcp-postgres` PostgreSQL 18.4 binaries:
- Throwaway PG on `127.0.0.1:55493`, root `/tmp/p2127t-pg`, a fresh DB per run (`p2127t_*`).
- Temp cloud-api on 4497, 4498, 4499 and 4500 with `AUTH_MODE=signed-synthetic` and signed mint JWTs.
- Servers were killed and PG was stopped and removed afterwards.
- Demo ports 5432, 4000, 3002, 3003 and 5173 were not listening before or after and were never touched (`ports-before.txt`, `ports-after.txt`).

**Live suite drift (existing before this task, not caused by P2-127t):** these failures appear on the baseline too.
- 409 `SESSION_DATE_ACTIVE` on a second session start for the same school date (P2-120a).
- 403 `AUTHORIZATION_INVALID` on Standard authorize (C1 per-person checks).
- Enhanced guardian authorize needs a driver verification (see the guardian gap above).

Because of that drift, the live Enhanced test stops at session start before it reaches the driver step. **J2B below is the end-to-end proof.** Updating the live suite to current server rules is a separate teacher-web task if Coordinator wants it.

## J2B journey (QA harness `tests/e2e-journeys/p2-091/run-p2091.sh`, run only)

Each run gets a fresh scratch worktree of the SHA, a throwaway PG on 55480 (unique `RG_QA_PG_ROOT`, other `RG_QA_PG_*` unset) and `AUTH_MODE=signed-synthetic`. Wrapper: `run-j2b.sh.txt`.

| Run | SHA | Journeys | Passed / failed / skipped / not-run | J2B.06 | Exit | CT |
|---|---|---|---|---|---|---|
| Baseline | `c2cc4f8e` | J2B | 6 / **1** / 0 / 3 | **FAILED** (timeout, no "Driver verified") | **1** | 03:17:47 – 03:18:30 |
| Baseline | `7142e4f3` | J2B | 6 / **1** / 0 / 3 | **FAILED** | **1** | 03:20:49 – 03:21:33 |
| Fix | `79b01e0a` | J1, J1B, J2, J2B, J5, J5R | **67 / 0 / 3 / 0** | **passed** (J2B 10/10; J2B.07–.09 passed) | **0** | 03:20:14 – 03:20:49 |

- **Fail-loud check:** the baseline runs exit 1, report FAILED and not-run, and do not skip silently. Self-tests exit 0. Demo PIDs were unchanged on every run.
- **The 3 skips** are QA-declared skips for open Chandra items: J1.15 and J5.10 (Q-C) and J5.11 (OPEN-A).
- **Screenshot:** `j2b-fix/screens/J2B-06-driver-verified.png` shows the "Driver verified" chip and button.
- An earlier fix run (03:19) was interrupted by the steering message. Its scratch worktree was removed and pruned, its PG had not started, and its partial evidence was discarded.

## Hygiene

- Evidence is in `evidence/test-runs/2026-11-20-p2-127t-teacher/`. Logs are saved as `.txt`, and `.jsonl` HTTP bodies are saved as `.jsonl.txt`.
- **Secret scan** looked for JWT/`eyJ`, Bearer, DB URLs with userinfo, passwords and the HMAC default.
  - The positive control hit the seed logs (4 seed Bearer JWTs each); those were redacted to `<redacted-jwt>`.
  - The rescan has 0 token hits. The only remaining matches are throwaway `pw` file paths in `/tmp`; those files were deleted when PG was removed.
- QA's redaction step also ran inside the harness.
- Server code, `database/`, `infra/` source, contracts, roles and QA files were not edited.

## Gaps for Coordinator

1. **Guardian Enhanced driver verification has no teacher-web UI** (existing before this task). This needs a scope or decision ruling.
2. **Teacher-web live suites have drifted from current server rules** (6 and 5 failures, the same on baseline). Needs a refresh task.
3. **Nothing new on the server or contract side.** The contract matches the server for the delegate case.
