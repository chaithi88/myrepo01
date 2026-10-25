# Engineering handoff

Task ID and requirement IDs: **TASK-P2-094**.
- Part 1: the delegate-pass America/Chicago hard-code becomes school.timezone.
- Part 2: verify on main and add tests where coverage is missing (session dates, 500-character caps, owner rules, disassociated visits, snapshot restore, migrations incl. 0018).
- Also: RG-016 PRD-009.2 (close 409 DISPOSITION_INCOMPLETE details), the Parent P2-095 parentStatus item, and Architect rulings R1/R2/R4.
- **RG-016 and SEC-004 stay OPEN.**

Author: RG Backend. Reviewers: RG Architect, RG Coordinator, RG QA, RG DevOps.
Branch: `task/P2-094-delegate-pass-tz` (local only; not pushed or merged).
- **Base: `main` @ `f720621`** (includes P2-094b `/v1/me` memberships[].timezone, the 0b03ebd lockfile fix, P2-099, and Architect P2-097d; contracts 188/188).
- Last code commit: `0a775c8`. Tip: the commit that adds this revision (branch HEAD).
- Earlier bases: `1fe6030` (original), then `2220ad7`, then `489bd1c` (that rebase finished at tip `ca5a465`), then `f720621` (Coordinator).
- Pre-rebase tips are kept as local branches `backup/P2-094-pre-rebase-bb555b8`, `backup/P2-094-pre-rebase2-ea74187` and `backup/P2-094-pre-rebase3-ca5a465`.
- **Rebase onto f720621:** no conflicts. `register.ts` keeps P2-094b's `readMembershipSchoolTimezone` and `/v1/me` `memberships[0].timezone` unchanged; my only register.ts change is passing `err.details` to `errorBody` (PRD-009.2). `meTimezone.ts` is identical to main.
- **authMode:** not added server-side. Architect ruled it is dropped from MeResponse `required`; that contract change is the Architect's and is not in this branch.
- Plain `npm ci` at the root: exit 0 (`npm-ci-f720621.txt`).

Contracts read: P2-097 `4d01ad4` / `ffa0f88` / `3e45faa`, and P2-097d `1cb1ea7`, all now in main; `openapi.yaml` Delegation / DelegatePassSnapshot / DispositionIncompleteError / ErrorBody; D9 (no auto-void).

## Commits on f720621 (oldest first)
| SHA | What |
|---|---|
| cb8fcd7 | Part 1: windowLabel/timezone from school.timezone (Intl, DST-aware abbreviation; invalid zone → null and a UTC label); `DelegatePassSnapshot.timezone` on resolve/approve-access/mint/renew; ISO times (util/dbTime.ts) |
| 0f847ac | Invalid/denied snapshots send null schoolDate/windowStart/windowEnd/timezone (**Coordinator decision via Architect, not Chandra**) |
| 28bb8ef | Defect: Delegation DTO schoolDate/windowStart/windowEnd/createdAt were driver-dependent (on PGlite/pg, a wrong-day schoolDate and non-ISO times) |
| 121504b | RG-016 PRD-009.2: the 409 DISPOSITION_INCOMPLETE `details` lists every non-terminal row. The message is generic. HELD_STAFF_REQUIRED is checked only after completeness. Nothing is written |
| 89a27ec | Part 2: automated disposable test for the P2-071 snapshot-restore hardening |
| 6318cf9 | Defect: PgliteStore can reopen an existing on-disk store (schema.sql "already exists" skipped), plus the migrations discovery/execution test |
| f76d496 | Test flake fix (whole-time match) |
| 41ea6da | Test-only: `test/helpers/testDrivers.ts`. With RG_TEST_TCP_PG=1, the verification files also run on TCP pg |
| d65c8bc | Parent P2-095 parentStatus item: tests only, no code change |
| 9685657 | First handoff and evidence |
| 11fdf70 | **Architect R2**: code-unit ordering |
| a2ce06a | **Architect R1**: denied/invalid nulls validated against the schema (test only) |
| 0a775c8 | **Architect R4**: unknown dismissal state on close → 500 |

- **Dropped in the rebase:** my 0018 edit (old d108c53). P2-099's 0018 (`c8def5f`, on main) is the single change; it added no test.
- **Merge commits dropped:** 5fea3d7, ec48200 and 1cb1ea7, all of which are in main.
- **Kept:** `test/migrations-discovery-p2-094.test.ts`, because it still adds coverage beyond P2-099's `migration-0018-idempotent-p2-099.test.ts`: PGlite/paths.mjs discovery parity, SQLITE_ADDITIVE_COLUMNS, PGlite on-disk reopen, and the product runner `migrate.mjs` on fresh, re-run and pre-0018 DBs.
- **Conflicts:** none, in either rebase.

## Part 2 verification (on main behaviour; three drivers)
| Item | Result | Test file(s) |
|---|---|---|
| Invalid session dates | PASS (sql.js, PGlite, pg) | test/session-date-validation-p2-066.test.ts |
| 500-character caps on reasonForRemainingOpen / nextFollowUp | PASS (3) | test/close-ack-cap-p2-065.test.ts (also session-close-resolution-p2-042, b1-a2-fixes-p2-042d) |
| OWNER_NOT_ELIGIBLE | PASS (3) | eligible-owners-p2-048f, owner-reserve-rules-p2-059b, disassoc-owner-p2-048b |
| OWNER_NOT_STAFF | PASS (3) | deactivated-owner-reviewer-p2-050e, owner-reserve-rules-p2-059b |
| OWNER_UNCHANGED / ALREADY_RESOLVED / SESSION_CLOSED | PASS (3) | owner-reserve-rules-p2-059b (SESSION_CLOSED also guardian-arrival-p2-077, visit-student-guardians-p2-077b on sql.js/PGlite) |
| VISIT_DISASSOCIATED | PASS (3) | disassoc-owner-p2-048b, owner-reserve-rules-p2-059b (+ p2-042d/042f/077/077b on sql.js/PGlite) |
| NOT_ASSOCIATED | PASS (3) | security-fixes-p2-086 |
| Snapshot backup/restore hardening (P2-071) | PASS 8/8; this check was manual before | infra/tcp-postgres/snapshot-restore-test.mjs (`npm run snapshot-restore-test`, disposable port 55095) |
| Migration discovery + execution incl. 0018 | **FAIL on 1fe6030**: 0018 is now fixed on main by P2-099; the PGlite reopen is fixed here (6318cf9). Now PASS on all 3 | test/migrations-discovery-p2-094.test.ts |
| Delegation DTO times (found while verifying) | **FAIL on PGlite/pg → fixed** (28bb8ef) | test/delegation-dto-time-p2-094.test.ts |
| parentStatus after a guardian pickup (P2-095) | Matches contract; no defect | test/delegation-parent-status-p2-094.test.ts |

## Architect rulings (P2-097d @1cb1ea7, in main)
- **R1, nulls on denied and invalid passes:** behaviour kept (null schoolDate/windowStart/windowEnd/timezone on both). The actual invalid bodies (4 routes × 2 tokens) and the denied body now validate against `DelegatePassSnapshot` from main. Denied with `""` dates is rejected. Test: `delegate-pass-invalid-null-p2-094.test.ts`, via the helper `test/helpers/contractSchema.ts`.
- **R2, sort order:** `remainingStudentsFor` sorts in code with `displayName.toLowerCase()` compared by UTF-16 code units (plain `<`/`>`), then studentId the same way. There is no localeCompare, no Intl.Collator, and no SQL ORDER BY.
  - New test `disposition-order-r2-p2-094.test.ts` uses Émile, zoë, Zack, ångström, Bob, eve and an Ömer/ömer tie. It asserts the localeCompare order would differ.
  - The test copy of the contract order rule in `disposition-incomplete-details-rg016-p2-094.test.ts` was updated to match.
  - Pre-fix: 1 fail per driver (`prefix-r2-order-sqljs-pglite.txt`).
- **R3, migration 0018 (Coordinator decision (a)):** keep the fixed 0018 in place; no 0019. Coordinator's reasoning:
  - The demo is at 0017 and never applied the old 0018 (DevOps confirmed); only disposable scratch DBs did.
  - There is no migration ledger or checksum runner. `migrate.mjs` re-runs every file and relies on idempotency, which the fixed 0018 has (DevOps dry run, exit 0 twice).
  - The demo will get the fixed 0018 directly.
  - A 0019 would duplicate object definitions for no benefit.
- **R4, unknown dismissal states:** `closeSessionInTransaction` checks every student_dismissal row first. A state outside the 5 non-terminal + 4 terminal values throws a plain Error, which:
  - gets a generic `500 INTERNAL "Unexpected server error"` with no details and no ids/state in the body;
  - is logged by the route error handler with the dismissal id and state;
  - happens inside the transaction, so the session is not closed and nothing is written (audit, idempotency and outbox unchanged; the replay is not cached);
  - leaves the row neither filtered nor relabelled;
  - takes precedence over DISPOSITION_INCOMPLETE.

  `student_dismissal.state` is plain TEXT with no CHECK (schema.sql:383, and the sqlite schema), so the test injects the state directly on all three drivers: `disposition-unknown-state-r4-p2-094.test.ts`. Pre-fix: 2 fail per driver (`prefix-r4-unknown-state-sqljs-pglite.txt`).
  - **No DB CHECK constraint added:** Coordinator deferred it (not for tonight) because of demo-data risk. It is open for Coordinator and DevOps.
- **R5, parentStatus:** unchanged, as the contract says.

## Parent P2-095 item: parentStatus 'completed' on an active grant
- **Derivation:** parentStatus comes from the grant's own `state` only: `services/cloud-api/src/services/delegationService.ts:57-72` `mapParentDelegationStatus` (`case 'active': case 'consumed': return 'completed'` at :63-65), used in `toDto` at :93 and the revoke path at :377. No dismissal, visit or release input is involved.
- **Contract:** `packages/contracts/openapi/openapi.yaml:4528-4537` Delegation.parentStatus reads: "Parent-facing chip mapping (P2-020a): pending_* / proposed → pending; **active / consumed → completed**; revoked → revoked; expired → expired; other → failed. Domain `state` remains authoritative for protocol." The enum is `[pending, failed, expired, revoked, completed]`, with **no `active` value**.
- **P2-095's evidence:** guardian-pickup-live.json shows `parentStatus: completed` already at the `ready_for_pickup` stage, before any handoff. So the value is the contract mapping for `active`, not a result of the pickup. `state` stays `active`, and Parent's chip uses `state` (delegationChips.ts), so it shows "Active".
- **Decision:** behaviour is contract-intended, so I did not change it, and the grant row is untouched (D9).
- **Tests (12/12 on 3 drivers; also 12/12 against the 1fe6030 src, so there is no pre-fix failure):**
  - contract text and mapping
  - a guardian Enhanced pickup with no delegation (arrival → reserve → commit → handoff → confirm, handed_over) leaves the grant `state` active, parentStatus unchanged, consumptionReleaseCommitId null and version unchanged, and the `SELECT *` row byte-identical
  - the delegate-consumed grant reads consumed/completed with its commit id
  - every listed parentStatus equals map(state)
- **Architect ruling R5:** unchanged, as the contract says. Parent keeps keying on `state`.

## Pre-fix failures (recorded)
- `prefix-p2094-tests-1fe6030-sqljs-pglite.txt`, `prefix-invalid-null-sqljs-pglite.txt`: tz and null-snapshot tests fail on main (Chicago label/" CT" suffix, no timezone field, "" instead of null).
- `prefix-delegation-dto-sqljs-pglite.txt`: 2 pass, 2 fail (PGlite schoolDate "Mon Nov 30" for 2026-12-01; non-ISO times).
- `prefix-disposition-incomplete-details-sqljs-pglite.txt`: 8 fail (tests 2, 3, 4 and 7 on each driver).
- `prefix-migrate-mjs-fresh-55094.txt`: migrate.mjs exit 1, "constraint release_reservation_exactly_one_party already exists" on a fresh DB and on re-run.
- `prefix-migrations-3drivers-55094.txt`: 6 pass, 2 fail (PGlite reopen "relation tenant already exists"; pg migrate.mjs).
- `prefix-tcp-pg-55094-new-tests-1fe6030.txt`: TCP pg against the 1fe6030 src gives 27 tests, 7 pass, 20 fail (tz 11, null 2, DTO 2, PRD-009.2 4, migrate.mjs 1).
- `prefix-delegation-parent-status-1fe6030-3drivers.txt`: 12/12 pass (no defect).
- `prefix-r2-order-sqljs-pglite.txt`: R2 1 fail per driver. `prefix-r4-unknown-state-sqljs-pglite.txt`: R4 2 fail per driver.
- `prefix-migrate-mjs-fresh-55094.txt`: the original 0018 failure on main 1fe6030, which P2-099 has now fixed on main.

## Per-driver counts at the code tip 0a775c8 (base f720621; low concurrency, `--test-concurrency=2`)
| Run | Tests | Pass | Fail | Skipped | Evidence |
|---|---|---|---|---|---|
| Full sql.js (CLOUD_DB_DRIVER unset) | 922 | 921 | 0 | 1 | full-sqljs-f720621-5d3e184.txt |
| Full PGlite | 922 | 921 | 0 | 1 | full-pglite-f720621-5d3e184.txt |
| Focused TCP pg on 127.0.0.1:55294 (16 files: 8 P2-094 + 7 verification + P2-094b me-timezone on its default sqljs/pglite) | 318 | 317 | 0 | 1 | tcp-pg-55294-focused-f720621-5d3e184.txt |
| P2-094b `me-timezone-p2-094b.test.ts` on TCP pg (RG_P2094B_DRIVERS=pg) | 9 | 9 | 0 | 0 | tcp-pg-55294-me-timezone-094b-f720621-5d3e184.txt |
- The 1 skip is P2-094b's own `NULL school.timezone -> null` case on sql.js (sql.js schema keeps NOT NULL); P2-094b's evidence shows the same skip. It is not a P2-094 test.
- Guard log `tcp-pg-55294-guard.jsonl`: 16 guarded opens, all `PgStore` on 127.0.0.1:55294, none on 5432 or rideguard_cloud.
- tsc (cloud-api): exit 0 (`tsc-cloud-api-f720621-5d3e184.txt`). Contracts `npm test`: **188 passed / 0 failed** (`contracts-test-f720621-5d3e184.txt`).
- Previous base 489bd1c at code tip 2704ae0: sql.js 906/906, PGlite 906/906, focused pg 302/302 (`*-2704ae0.txt`, port 55194).
- Earlier (pre-rebase, base 1fe6030) counts and files are kept for history: 62b880e had 883/883 on each driver and 995/995 with the pg legs; see SUMMARY.txt.
- Acceptance suite (tests/acceptance) on TCP pg: not run (QA-owned).

## TCP pg (throwaway)
- First run: embedded postgres 18.4 on 127.0.0.1:55094 (`/tmp/pg-p2094`), torn down 15:04 CDT (`pg-teardown.txt`). The teardown `rm` also named `/tmp/pg-p2095` by mistake; no process or evidence referenced it, so it most likely did not exist.
- Re-run: same binaries on **127.0.0.1:55194** (`/tmp/pg-p2094r`). It never used 5432 or rideguard_cloud. A fresh `rg_p2094_*` DB was created per open and dropped on close, and passwords are redacted. Torn down afterwards, deleting only `/tmp/pg-p2094r` (`pg-teardown-55194.txt`).
- f720621 re-run: same binaries on **127.0.0.1:55294** (`/tmp/pg-p2094s`). Torn down 15:22 CDT: no `rg_p2094*` DBs left, server stopped, only `/tmp/pg-p2094s` removed, port free (`pg-teardown-55294.txt`).

## Architect questions
- All answered by the P2-097d rulings above (R1, R2, R4, R5) and Coordinator's R3.
- Still open for Coordinator/DevOps: the deferred CHECK on `student_dismissal.state`.

## DevOps findings (not fixed; outside my lease)
- `infra/pglite/paths.mjs` MIGRATION_FILES lists only 0002 (0003-0018 missing).
- `infra/pglite/migrate.mjs` does not skip schema.sql "already exists" on existing dirs.
- Pre-0018 sql.js NOT NULL caveat (NF-6) is unchanged.
- No CHECK on `student_dismissal.state` (deferred by Coordinator; R4 guard covers it in code).

## Client null-impact audit (no client files edited)
- `apps/delegate-web/src/api/cloudClaimClient.ts:74,76,77` coalesce null → '', so nothing breaks (same as before). `:87` has `timezone ?? null`.
- `apps/delegate-web/src/api/types.ts:33-36` are typed string, which is OK given the coalescing. The `:47` comment is stale.
- `DelegatePassView.tsx:125` `resolveSchoolTimeZone(null)` falls back to the device zone (`dateDisplay.ts:10-18`). That contradicts the 9b2f228 "no device-time fallback" amendment and is **P2-095's** fix.
- parent-web only reads `outcome` (test/live-smoke-p2-020.ts:56). packages/api-client and teacher-web/mobile don't consume the claim snapshot.
- RCC `apps/rcc/src/lib/serverCodes.ts:33` maps DISPOSITION_INCOMPLETE to generic text and ignores `details` (additive, no break). RCC display of the list is still pending, so **RG-016 / PRD-009.2 stay open**.
- `tests/e2e/specs/p2-045-rcc-closure.spec.ts:231` is unaffected.

## Unchanged by design
- Close role stays school_admin. No role widening.
- C (refusal audit) and OPEN-A by-id delegation read authorization are untouched; 28bb8ef is serialization only.
- No seed --force/--reset. Synthetic data only. Migrations are additive with schema.sql/sqlite parity (no new columns).
- Demo and ports 4000/4100/3002/3003/5173/5432 untouched.

## Remainder / ETA
- Acceptance suite on TCP pg (QA-owned harness): about 30 min if requested.
- The `student_dismissal.state` CHECK, if Coordinator/DevOps later want it: about 30 min plus a demo-data check.
- Everything else in the brief, including R1-R5, is done.

## Evidence
`evidence/test-runs/2026-10-25-p2-094/*.txt` (pre-fix, baseline, full per-driver, TCP pg, snapshot-restore, tsc, contracts, pg teardown) and `SUMMARY.txt`.
