# TASK-P2-103: Backend PF-1 (ISO date/time on pg) + PF-3 (stageBatch studentIds validation)

Owner: Backend. Date: Sun Oct 25 2026, ~3:55 PM CT. Local only: no push or merge, no GitHub/CloudAgent, no demo ports or `rideguard_cloud`. Synthetic data only.
Branch: `task/P2-103-pg-iso-batch-validation` (worktree `/workspace/rideguard-wt-backend-p2103`).

## SHAs
- **Base: main `f5e33e1`.** This is the merge of Architect P2-097g and P2-101's as-built contract. It contains Coordinator's P2-101 merge `050d719`, the stage contract **`11e0899`** (P2-097g) and `a6b0082` (P2-097h).
  - Rebase history: started from `51f7956`, moved to `8b22595` (no commits yet), then rebased onto `f5e33e1`. The rebase was clean. Backup: `backup/P2-103-pre-rebase-5cb99f2`.
- Impl PF-1: `f71de58`.
- Impl PF-3: `7d440cd`.
- Tip: the evidence commit on top of `7d440cd` (SHA reported in the final message and in `SUMMARY.txt`).
- **Stage contract used: `11e0899`, as merged on main `f5e33e1`.** packages/contracts is unchanged by this branch. Validation was done 3 ways:
  - the new test checks StageBatchRequest (valid passes; every refused body fails the schema, except case-only duplicates, see Q2);
  - every 422 body is checked against ErrorBody;
  - the contracts suite passes (197/0).

## PF-1: ISO-8601 date/time (QA P2-091 J2.02 / J2S.02 / J3.10)
Cause: pg and PGlite return `Date` objects for TIMESTAMPTZ and DATE columns, and `String(Date)` produces server-local text such as "Sun Oct 25 2026 … GMT-0500".

Fix: one shared helper, `src/util/dbTime.ts`, with `isoTs`, a new `isoTsOrNull`, and `schoolDateOnly`.
- `PickupPlan.windowStart` / `windowEnd` (`toPlanDto`) now use `isoTsOrNull`. `PickupPlan.schoolDate`: `planDateOnly` now delegates to `schoolDateOnly`; the export is kept.
- `PickupPlanChangeRequest.createdAt` uses `isoTs`; `decidedAt` uses `isoTsOrNull` (`toChangeDto`). `cancelledAt` was already `nowIso`.
- `Delegation`: `toDto` was already on `isoTs`/`schoolDateOnly` (P2-094, 5877e99; the dry run predates that). The remaining gap was `claimExpiresAt` on create, which echoed the raw request `windowEnd`. It now goes through `isoTs`. Revoke returns no timestamps.
- Regression test: `test/pg-iso-dto-p2-103.test.ts`.
  - Runs on sql.js, PGlite and, with `RG_TEST_TCP_PG=1`, TCP pg.
  - Walks every body: keys ending `At` / `windowStart` / `windowEnd` must be `YYYY-MM-DDTHH:MM:SS.sssZ`; keys ending `Date` must be `YYYY-MM-DD`.
  - Validates against the Delegation, PickupPlan, PickupPlanDetailResponse and PickupPlanChangeRequest schemas.
  - Covers: delegation create/list/by-id/revoke; plan list/detail; change-request pending (cutoff), decide/approve, cancel, applied, plus the guardian and school lists.

### DTO audit, other resources (same bug class, NOT fixed here; out of scope)
- **`guardianService.ts:525` and `:608` (invitation accept / decline): `String(invite.expires_at) <= new Date().toISOString()`.** `guardian_invitation.expires_at` is TIMESTAMPTZ (migration 0006). On pg/PGlite the left side is "Sun Oct …", and "S" sorts after "2", so **by code reading the INVITATION_EXPIRED check never fires on pg/PGlite and an expired accept token would be accepted.** sql.js stores ISO text, so tests there pass. This was not verified by a test in this task. **Recommend Security/Coordinator triage; it may be authorization-relevant.**
- `guardianService.ts:290-291`: invitation DTO `createdAt` / `expiresAt` use `String(...)` (non-ISO on pg).
- `importService.ts:506-508`: ImportJob `createdAt` / `validatedAt` / `committedAt` use `String(...)` (non-ISO on pg).
- `sessionService.ts:24`: `schoolDate: row.school_date` is raw. On pg it serializes a Date as a full timestamp (QA O-3).
- Already correct: `visitService.ts:759` (instanceof-Date guard). `claimPresentationService.ts:203` and `authorizationProtocolService.ts:505` use `new Date(String(x))`, which parses correctly.

## PF-3: stageBatch `studentIds` (QA P2-091 J7.02; Coordinator: defect fix; contract P2-097g `11e0899`)
- `batchService.assertStageStudentIds(body)`: `studentIds` must be an array, non-empty, with every element a uuid-shaped string (8-4-4-4-12 hex) and no duplicates, compared case-insensitively. Anything else throws 422 `VALIDATION` using the existing ErrorBody `{code, message, requestId}`; the message names `studentIds`.
- Route `POST /v1/batches/:batchId/stage`: the check is called after `resolveActor`, `requireRole(RCC_OPS_ROLES)` and `requireIdempotencyKey`, and before `beginIdempotent` and `stageBatch`. **No authorization changed or reordered.** The route-level gates are as before (register.ts:512).
- **Order, as implemented and tested** (matches the 11e0899 "Order of refusals" and Architect's refinement):
  1. 401 UNAUTHENTICATED.
  2. 400 SCHOOL_SCOPE_REQUIRED, then 403 CROSS_SCHOOL_DENIED (membership), then 403 ROLE_DENIED, then 400 IDEMPOTENCY_KEY_MISSING.
  3. **422 VALIDATION.**
  4. 404 BATCH_NOT_FOUND, then 409 VISIT_DISASSOCIATED, then 404 SESSION_NOT_FOUND.
  5. 409 version/state.
  6. Per-student 403 CROSS_SCHOOL_DENIED, or 409, inside the transaction (whole request rolled back).
  - Note: the steering text listed "per-student 403, then the 409s". The contract and the unchanged server put batch version/state 409 **before** the per-student 403, and the test asserts the contract order. See Q1.
- Every refusal writes nothing. The test snapshots the batch state/version, all dismissals of the session, and the counts of audit_event, signal_command, outbox_event and idempotency_record before and after each refusal. A same-key retry is refused the same way.
- Test `test/stage-batch-validation-p2-103.test.ts`: 22 cases per driver.
  - Control: 200.
  - 12 invalid bodies: missing, null, "ab", 7, object, [], ['not-a-uuid'], [123], [null], [valid, 'x'], [a, a], [A-lower, A-upper].
  - Schema agreement with StageBatchRequest.
  - 400 scope / 403 membership; 403 role; 400 key (each for valid and invalid bodies).
  - 422 before 404 (another school's batch and an unknown batch); 404 comes before the per-student 403.
  - 422 before 409 VISIT_DISASSOCIATED; the disassociation 409 comes before the per-student 403.
  - 422 before the version 409; the version 409 comes before the per-student 403.
  - Per-student 403 rolls back the whole request, including the mixed case [valid, foreign]; then a valid body stages.
- `createBatch`'s 400 VISITS_REQUIRED for an empty `visitIds` is unchanged (out of scope).

### Callers that send `studentIds: []` to stage
- Backend-owned tests, **updated** to send `[IDS.studentAlice]`. They still assert the same 409 VISIT_DISASSOCIATED, which comes before the per-student checks, so their intent is unchanged:
  - `test/visit-resolve-atomicity-p2-042f.test.ts:187, :257`
  - `test/lock-batch-disassociated-p2-099.test.ts:146`
  - `test/b1-a2-fixes-p2-042d.test.ts:506`
- **QA-owned, not edited, now FAILS:** `tests/acceptance/p2-045/disassociation-bypass.test.ts:143` "(3b) POST /batches/{id}/stage is still VISIT_DISASSOCIATED". It sends `[]` and now gets 422 `studentIds must name at least one student` instead of 409. Evidence: `40-acceptance-p2045-info.txt` (37/38). QA needs to send a real student id; the 409 is still returned for that.
- **RCC client, not edited:** `apps/rcc/src/App.tsx:163-167`. `onStage` builds `students` from `live.visits.filter(v => b.visitIds.includes(v.visitId)).flatMap(v => v.studentIds)` and passes it to `useLiveWorkspace.stageBatch` / `client.stageBatch`. This is `[]` when a batch's visits have no students (visits can be created with `studentIds: []`, e.g. e2e specs p2-057/p2-045 POST /v1/visits). It used to be 200 (staging nobody) and is now 422. The RCC owner should guard or disable Stage when the list is empty.
- Frozen Security probe evidence, not edited and historical: `evidence/test-runs/2026-10-09-p2-042fg-security-recheck/probe-p2042f.test.mts` (:207/:238/:538), the `probe-p2042f-regress.test.mts` copies in p2-054s/055s/057s/058s, and `evidence/test-runs/2026-10-25-p2-091s-security-assessment/probe-p2099-recheck.test.mts:53`. Re-running them would now get 422 where they expect 409.
- Other `studentIds: []` hits are not stage calls: POST /v1/visits in e2e p2-057/p2-045 and acceptance closure-matrix/disassociation-bypass:60, plus UI fixtures (teacher-web qr-token-field, rcc p2048cOwnerHandoff). Other stage callers send non-empty lists: acceptance t01/t08/hold-retain (8/8 pass, `41-…`), teacher-web, seed-standard-demo, display tests, P2-091 harness.

## Results (evidence/test-runs/2026-10-25-p2-103/)
Pre-fix (new tests only; `--test-concurrency=2`):

| run | sql.js | PGlite | TCP pg |
|---|---|---|---|
| PF-1 (4/driver), base f5e33e1 src | 4/4 pass | 1 pass / 3 fail | 1 pass / 3 fail |
| PF-3 (22/driver), base f5e33e1 src | 7 pass / 15 fail | 7 / 15 | 7 / 15 |
| Total f5e33e1 | 78 tests: 27 pass / 51 fail | | |
| Earlier, base 8b22595 (PF-3 had 20/driver then) | 72 tests: 15 pass / 57 fail | | |

Pre-fix PF-3 symptoms: missing/null gave 500 INTERNAL; [] gave 200 (with a write: batch locked → staging); "ab" gave 403 CROSS_SCHOOL_DENIED per character; duplicates and non-uuid were not rejected by a body check. Pre-fix PF-1: PGlite/pg plan windowStart/windowEnd and changeRequest.createdAt were in "Sun Oct 25 2026 … GMT-0500" form.

Post-fix (tip):
- New tests, 3 drivers: **78/78 pass** (`postfix-new-tests-3drivers.txt` and `20-pg-new-tests.txt`).
- Full sql.js: **1010 tests: 1009 pass / 0 fail / 1 skip** (`10-cloud-api-sqljs.txt`). The skip is the existing P2-094b sql.js NULL-timezone case.
- Full PGlite: **1010: 1009 / 0 / 1** (`11-cloud-api-pglite.txt`).
- Focused TCP pg (throwaway 127.0.0.1:55303, own initdb, scram, prefix `rg_p2103`):
  - new tests 78/78
  - P2-094 delegation DTO time + parentStatus 6/6
  - P2-094 delegate-pass 13/13
  - P2-099 lock/stage + 0018 11/11
  - P2-088 timestamp ISO 3/3
- tsc (services/cloud-api): 0 errors.
- contracts (packages/contracts `npm test`, at f5e33e1 with 11e0899): passed=197 failed=0.
- Teardown (`90-pg-teardown.txt`): dropped the rg_p2103 dbs (0 left), `pg_ctl stop -m fast`, removed only `/tmp/pg-p2103`, port 55303 free. No passwords in the evidence (checked).

## Questions for Architect / Coordinator
- Q1. Order wording: steering said "404 → per-student 403 → 409s". The contract (11e0899) and the server have batch 409 VISIT_DISASSOCIATED and 409 version/state **before** the per-student 403. I implemented and tested the contract order. Confirm it.
- Q2. Duplicates are compared case-insensitively (pg uuid equality treats `A…` and `a…` as the same student), which is stricter than JSON-Schema `uniqueItems`. Should the contract say so?
- Q3. uuid check: any 8-4-4-4-12 hex string (seeded ids aren't all valid v4). ajv `format: uuid` agrees for all the tested bodies.
- Q4. `expectedVersion` body validation was not added (out of scope); its behaviour is unchanged.
- Q5. SESSION_NOT_FOUND on stage isn't reachable through the API (batch.session_id is a FK), so there's no test for it.
- Q6. The guardian invitation expiry comparison on pg (DTO audit above) needs triage.
