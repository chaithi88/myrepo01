# TASK-P2-123h-remainder-backend — deferred Backend-owned date-independence sweep

TEST-ONLY. Recorded: 2026-11-23 CST (America/Chicago UTC-6).
Worktree: `/workspace/rideguard-wt-backend-P2-123h-rem`
Branch: `task/P2-123h-date-independence-remainder`
Base / recorded local main tip: `a6827d116e667073938c09a97bc19da819d5619a` (Merge P2-123k-b, 2026-11-20 04:21:19 CST). P2-123h-partial is already in this main.
Worktree created 20:28:42 CST; `npm ci` 20:28:42–20:29:07 CST EXIT 0, lockfile unchanged (1078 packages).

The old P2-123h worktree `/workspace/rideguard-wt-backend-P2-123h` and branch tip `9bceb26779c321ebb0ddca166878730e8e6f539e` were left untouched.

No product, seed, migrations, contracts, tests/state-machine, QA acceptance, edge, or Security test edits. No assertion weakened or removed. Local only; synthetic data only. No push or merge. Demo ports 4000/4100/3002/3003/5173/5432 and 55480 were closed; `rideguard_cloud` not used. No throwaway TCP pg was started for this remainder (files already run sql.js + PGlite, or `TEST_DRIVERS` / env defaults without `RG_TEST_TCP_PG`). A pre-existing `/tmp/pg-p2125s5-kb` postgres (20:34 CST, not started by this worktree) was left running.

Test-only commit: `bac6ef8a23f0b322f4cbdb7987204153096a9239` (2026-11-23 20:45:15 CST).
Evidence commit: `7beb52ac1da0eb842165a435ea9d892e56a20697` (2026-11-23; SHA appendix follows).

================================================================================
Pattern
================================================================================

Copied into each edited test (do not add a shared product helper; `seed.ts` unchanged):

```
function schoolDateOffset(days: number): string {
  const [y, m, d] = SEED_SCHOOL_DATE.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}
```

UTC date-only math so DST cannot skip or duplicate a day. Offsets start at 1 (or `dateSeq`/`day` after increment from 0) so they never equal `SEED_SCHOOL_DATE`. Relative spacing and same-date pairs are preserved. Tied `windowStart` / `observedAt` / `receivedAt` instants are retied to the derived schoolDate (`${date}T21:00:00.000Z` etc.). Far-future 2099 window/QR ends are kept.

Today's seed (`computeSeedSchoolDate()` at 20:36:13 CST) is `2026-11-23`. None of the replaced literals equals today, so this sweep is preventive: those dates will 409 `SESSION_DATE_ACTIVE` when the seed lands on them.

================================================================================
Files changed (old → new)
================================================================================

Nearest-expiring / collision-prone session and schoolDate literals:

| File | Old | New |
|---|---|---|
| past-owner-approval-p2-048d.test.ts | `2026-11-30` | `schoolDateOffset(1)` |
| deactivated-owner-reviewer-p2-050e.test.ts | `2026-12-01` | `schoolDateOffset(1)` (`DEACTIVATED_AT` `2026-10-09T12:00:00.000Z` kept — historical deactivation stamp) |
| delegation-create-atomic-p2-110.test.ts | `2026-12-01` + `2026-12-01T21:00:00.000Z` | `schoolDateOffset(1)` + `${schoolDateOffset(1)}T21:00:00.000Z` (2099 window end kept) |
| delegation-claim-token-cleanup-p2-105b.test.ts | same as 110 | same as 110 |
| delegation-claim-token-idempotency-p2-105b.test.ts | same as 110 | same as 110 |
| pg-iso-dto-p2-103.test.ts | same as 110 | same as 110 |
| delegation-dto-time-p2-094.test.ts | `2026-12-01` + matching windowStart | `schoolDateOffset(1)` + `${schoolDate}T21:00:00.000Z` (2099 end kept) |
| hold-staff-id-p2-061b.test.ts | `2027-11-03` | `schoolDateOffset(1)` |
| disposition-order-r2-p2-094.test.ts | `2026-11-10` | `schoolDateOffset(1)` |
| disposition-incomplete-details-rg016-p2-094.test.ts | `2026-11-09` | `schoolDateOffset(1)` |
| api.test.ts | `2026-09-17`..`23` (7 consecutive) + `2026-09-23T21:00:00.000Z` | `schoolDateOffset(1)`..`(7)`; observedAt retied to offset(7) |
| pglite-store-w1-022.test.ts | `2026-09-19`..`21` | `schoolDateOffset(1)`..`(3)` |
| role-gates-w1-023.test.ts | `2026-10-10`..`17` (daily spacing) | `schoolDateOffset(1)`..`(8)` |
| observations-w1-006.test.ts | `2026-09-24`..`30` sessions + tied observedAt/receivedAt; Enhanced session `2026-10-01` | `schoolDateOffset(1)`..`(7)`; Enhanced `schoolDateOffset(8)` |
| classroom-assignment-p2-030a.test.ts | `2026-10-21`..`25` | `schoolDateOffset(1)`..`(5)` |
| live-freshness-w1-017.test.ts | `2026-09-28`..`10-01` | `schoolDateOffset(1)`..`(4)` |
| media-url-sec010-p2-027.test.ts | `2026-10-02`..`04` + observedAt `T21:00Z` | `schoolDateOffset(1)`..`(3)`; observedAt retied |
| rcc-gaps-w1-012.test.ts | `2026-09-22`..`26` | `schoolDateOffset(1)`..`(5)` |
| sse-live-read-roles-p2-021b.test.ts | `2026-10-10`..`15` | `schoolDateOffset(1)`..`(6)` |
| security-fixes-p2-086.test.ts | `2026-11-02`, `2026-11-03` | `schoolDateOffset(1)`, `(2)` |
| guardian-arrival-p2-077.test.ts | STANDARD session `'2026-12-20'` | `schoolDateOffset(1)` (Enhanced already `SEED_SCHOOL_DATE`) |
| invitation-import-iso-p2-104.test.ts | `2027-05-17` | `schoolDateOffset(1)` |
| authorization-protocol-p2-004.test.ts | INSERT `'2026-12-03'` STANDARD session | `schoolDateOffset(1)` |
| qr-validate-visit-binding-p2-112b.test.ts | `session('2027-03-04')`, `session('2027-03-05')` | `schoolDateOffset(1)`, `(2)` |
| qr-validate-visitid-case-p2-112c.test.ts | `session('2027-03-06')` | `schoolDateOffset(1)` |
| guardian-reserve-commit-p2-088.test.ts | `'2026-12-01'`, `'2026-12-02'`, `'2026-11-05'` | `schoolDateOffset(1)`, `(2)`, `(3)` |
| delegate-pass-invalid-null-p2-094.test.ts | `2026-10-15` + `T22:00`/`T22:40` | `schoolDateOffset(1)` + retied instants |
| session-recovery-p2-123d.test.ts | draft default `2026-12-01`; per-test `2026-12-02`..`06` (same-date pairs stay same offset); race `` `2027-01-${i+1}` `` (12 dates) | `schoolDateOffset(1)`..`(6)`; race `schoolDateOffset(7 + i)` → offsets 7..18 (non-overlapping band, shared DB) |
| nf19-residual-p2-123k.test.ts | change-request body `'2026-11-20'` | `SEED_SCHOOL_DATE` (403 `RELATIONSHIP_REQUIRED` path; not a session create; assertion unchanged) |

Month templates (`dateSeq`/`day`/`dateN` incremented from 0 before use → first value is 1):

| File | Old template | New |
|---|---|---|
| close-ack-cap-p2-065.test.ts | `` `2027-12-${day}` `` | `schoolDateOffset(day)` |
| dismissal-hold-detail-p2-050b.test.ts | `` `2027-04-${dateSeq}` `` | `schoolDateOffset(dateSeq)` |
| dismissal-row-count-p2-058.test.ts | `` `2027-08-${dateSeq}` `` | `schoolDateOffset(dateSeq)` |
| eligible-owners-p2-048f.test.ts | `` `2027-04-${dateSeq}` `` | `schoolDateOffset(dateSeq)` |
| exception-rowcount-p2-061.test.ts | `` `2027-10-${dateSeq}` `` | `schoolDateOffset(dateSeq)` |
| lock-batch-disassociated-p2-099.test.ts | `` `2027-03-${dateSeq}` `` | `schoolDateOffset(dateSeq)` |
| retain-staff-audit-txn-p2-050d.test.ts | `` `2027-05-${dateSeq}` `` | `schoolDateOffset(dateSeq)` |
| security-fixes-p2-056.test.ts | `` `2027-05-${dateSeq}` `` | `schoolDateOffset(dateSeq)` |
| session-rowcount-p2-073.test.ts | `` `2028-01-${day}` `` | `schoolDateOffset(day)` |
| stage-batch-validation-p2-103.test.ts | `` `2027-04-${dateSeq}` `` | `schoolDateOffset(dateSeq)` |
| visit-resolve-atomicity-p2-042f.test.ts | `` `2027-01-${dateSeq}` `` | `schoolDateOffset(dateSeq)` |
| nf24-idempotent-p2-123k.test.ts | `` `2028-08-${dateN}` `` | `schoolDateOffset(dateN)` |

Comment-only KEEP files in this tip (dates unchanged): `session-date-validation-p2-066.test.ts`, `delegate-pass-timezone-p2-094.test.ts`, `c10-forbidden-payload-p2-123k.test.ts`, `qr-validate-student-visit-p2-111.test.ts` (already used `SEED_SCHOOL_DATE` for the session insert; 2099 QR comment added).

Total: 45 files under `services/cloud-api/test` (41 date-derived edits + 4 comment-only KEEP). Helper imported per file; no shared helper module added.

================================================================================
Files / dates kept deliberately (and why)
================================================================================

- session-date-validation-p2-066: invalid/format/boundary `BAD_DATES`; leap-day control `2028-02-29` POST /v1/sessions 201; `isValidSchoolDate` month-end/leap checks `2026-01-31` / `2028-02-29` / `2026-12-31`. Not derived. When the seed is `2028-02-29`, the leap-day create would share the seed date (documented; left unchanged).
- delegate-pass-timezone-p2-094: timezone- and DST-fixed instants including `2026-10-15`, `2026-11-01`, `2026-11-02`, `2027-03-14` spring-forward. Must not be derived from the seed.
- Relationship / invitation `effective_from` / `accepted_at` such as `2026-01-01T` / `2026-09-01T` / `2026-02-01T` (077, 123d, 004, observations, timezone, and other already-unedited files): not session schoolDates.
- Far-future window/QR ends `2099-12-01` / `2099-01-01T`.
- Sentinels `2000-01-01` / `2000-01-01T` (088 expired delegation school_date and reservation `expires_at`) and `2001-01-01T` (112b/112c expired QR).
- c10-forbidden-payload-p2-123k `'2028-07-01'`: legal audit payload field, not a POST /v1/sessions schoolDate.
- disassoc-owner-p2-048b already uses `SEED_SCHOOL_DATE` (closes the seeded session first); left as-is, not modified in this tip.
- event-payloads-p2-042b / pg-path-fixes-p2-042g already converted in P2-123h-partial (in main); not retouched.
- session-close-resolution-p2-042 / b1-a2-fixes-p2-042d / disposition-unknown-state-r4-p2-094 already converted in P2-123g/f; not retouched.

================================================================================
Non-Backend files spotted (routing only; not edited)
================================================================================

- tests/acceptance/t01-standard-single-child.test.ts `2026-09-17`
- tests/acceptance/p2-045/disassociation-bypass.test.ts `2026-12-20`
- tests/acceptance/p2-045/pg-path-cases (already QA-fixed in P2-123g)
- tests/acceptance/priority-failures.test.ts `2026-10-05`, `2026-10-06`
- tests/security/ab-pd-12-csrf-delegation.test.ts `2099-01-01`
- services/edge/test/http-server.test.ts and signed-token-smoke.ts `2026-09-17`
- tests/state-machine (domain-owned)

Do not touch locked QA worktree `task/P2-123h-qa`. P2-123j leftovers were not deleted.

================================================================================
Clock-proof (computeSeedSchoolDate only)
================================================================================

Script: `evidence/test-runs/2026-11-23-P2-123h-remainder-backend/clock-proof.ts`
Output: `clock-robustness.json`
Ran 2026-11-23 20:36:13 CST. No product change, no system clock change. Imports `computeSeedSchoolDate` and applies the same UTC date-only offset helper to a simulated `now`.

- `ranAtSeed`: `2026-11-23`
- `allNewNeverCollide`: true (offsets 1..31 never equal the seed; derived dates distinct)
- `anyOldCollides`: true (301 of 307 simulated seeds hit at least one replaced literal)
- `yearWrapAndLeapDerivedNeverCollide`: true — seed `2026-12-31` → offset(1) `2027-01-01`; seed `2028-02-28` → `2028-02-29`; seed `2028-02-29` → `2028-03-01`; seed `2028-03-01` → `2028-03-02`
- KEEP leap-day: when seed is `2028-02-29`, the 066 control equals the seed; derived offset(1) is `2028-03-01` and does not collide
- Also simulated DST spring-forward `2027-03-14`; derived offsets still unique and not equal to the seed

================================================================================
Verification
================================================================================

Domain and device-adapters `dist` were built first (`npm run build -w @rideguard/domain` and `-w @rideguard/device-adapters`, 20:37:47–20:37:49 CST EXIT 0) so tests can load `@rideguard/domain`. Dist is not committed.

Modified files, drivers they already run on, chunks of 3, 20:38:00–20:38:59 CST: **748 tests, 748 pass, 0 fail, 0 skip, EXIT 0** (15 chunks). Default-`openCloudDb` files were also run with `CLOUD_DB_DRIVER=pglite` 20:39:40–20:39:50 CST: **63 tests, 63 pass, 0 fail, EXIT 0**. No `RG_TEST_TCP_PG`. `CLOUD_DB_DRIVER` unset after the pglite pass.

Owned tsc (`npm run typecheck`) EXIT 0: domain 20:40:53–20:40:54 CST; device-adapters 20:40:54–20:40:56 CST; cloud-api 20:40:56 CST.

`packages/contracts` `npm test` 20:40:56–20:40:57 CST: **passed=258 failed=0**. No contract edits.

Domain 20:40:57 CST: **25/25/0 EXIT 0**.
device-adapters 20:40:58 CST: **19/19/0 EXIT 0**.

Official full default sql.js + PGlite `services/cloud-api/test/*.test.ts` (93 files, chunks of 3, 31 chunks) 20:40:53–20:43:06 CST: **1560 tests, 1559 pass, 0 fail, 1 skip, SUITE_EXIT 0**. The skip is the pre-existing `me-timezone-p2-094b` sql.js `NOT NULL` schema skip (unchanged). Envelope with domain + device-adapters: **1604 tests, 1603 pass, 0 fail, 1 skip**.

Logs: `evidence/test-runs/2026-11-23-P2-123h-remainder-backend/`.
