# Engineering handoff

Task ID and requirement IDs: **TASK-P2-094**. Part 1: the delegate-pass America/Chicago hard-code becomes school.timezone. Part 2: verify on main and add tests where coverage is missing (session dates, 500-character caps, owner rules, disassociated visits, snapshot restore, migrations incl. 0018). Also RG-016 PRD-009.2 (close 409 DISPOSITION_INCOMPLETE details) and the Parent P2-095 parentStatus item. **RG-016 and SEC-004 stay OPEN.**
Author: RG Backend. Reviewers: RG Architect, RG Coordinator, RG QA, RG DevOps (migration and infra notes).
Branch: `task/P2-094-delegate-pass-tz` (local only; not pushed or merged). Base: `main` @ `1fe6030`. Last src/migration commit: `8334dfb`. Tip: the commit that adds this file (branch HEAD).
Contracts read: P2-097 `4d01ad4` → `ffa0f88` → **`3e45faa`** (task/P2-097-architect-completion; frozen PRD-009.2 DispositionIncompleteError and fixtures), `openapi.yaml` Delegation / DelegatePassSnapshot / ErrorBody, D9 (no auto-void).
Note: `main` has since moved to `909bdee`. I did not merge or rebase it (out of scope).

## Commits (oldest first)
| SHA | What |
|---|---|
| c89388f | Part 1: windowLabel/timezone from school.timezone (Intl, DST-aware abbreviation; invalid zone → null and a UTC label); `DelegatePassSnapshot.timezone` on resolve/approve-access/mint/renew; ISO times (util/dbTime.ts) |
| c02af7e | Invalid/denied snapshots send null schoolDate/windowStart/windowEnd/timezone (**Coordinator decision via Architect, not Chandra**) |
| 5fea3d7 | Merge ffa0f88 (contract) |
| 03072f7 | Defect: Delegation DTO schoolDate/windowStart/windowEnd/createdAt were driver-dependent (on PGlite/pg, `String(Date)` gave a wrong-day schoolDate and non-ISO times) |
| ec48200 | Merge 3e45faa (PRD-009.2 schema and fixtures). No services/ conflicts |
| f2fcc4e | RG-016 PRD-009.2: the 409 DISPOSITION_INCOMPLETE `details {remainingCount, remainingStudents[{studentId, displayName, dismissalId, state}]}` lists every non-terminal row before throwing. Order is lower-cased localeCompare, then studentId. The message is generic. HELD_STAFF_REQUIRED is checked only after completeness. Nothing is written on the 409 |
| 2309357 | Part 2: automated disposable test for the P2-071 snapshot-restore hardening (`infra/tcp-postgres/snapshot-restore-test.mjs`) |
| d108c53 | Defect: 0018 ADD CONSTRAINT guarded by a pg_constraint check (idempotent). Before this, `infra/tcp-postgres/migrate.mjs` failed on fresh DBs and on re-runs |
| 8334dfb | Defect: PgliteStore can reopen an existing on-disk store (schema.sql "already exists" is skipped), plus a migrations discovery/execution test |
| 50eeac3 | Test flake fix: "12:03 PM" contains "2:03 PM", so the assertion now matches the whole time |
| 0c4d1d9 | Test-only: `test/helpers/testDrivers.ts`. With RG_TEST_TCP_PG=1, the Part 2 verification files also run on TCP pg |
| 62b880e | Parent P2-095 item: parentStatus pinned by tests on 3 drivers. **No code change** (behaviour matches the contract) |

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
| Migration discovery + execution incl. 0018 | **FAIL on main → fixed** (d108c53, 8334dfb); now PASS on all 3 | test/migrations-discovery-p2-094.test.ts |
| Delegation DTO times (found while verifying) | **FAIL on PGlite/pg → fixed** (03072f7) | test/delegation-dto-time-p2-094.test.ts |
| parentStatus after a guardian pickup (P2-095) | Matches contract; no defect | test/delegation-parent-status-p2-094.test.ts |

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
- **Architect question A5:** should an `active` grant map to something other than `completed`, e.g. a new `active` enum value or `pending`? Changing it would be a contract change (P2-020a). Parent should keep keying on `state`.

## Pre-fix failures (recorded)
- `prefix-p2094-tests-1fe6030-sqljs-pglite.txt`, `prefix-invalid-null-sqljs-pglite.txt`: tz and null-snapshot tests fail on main (Chicago label/" CT" suffix, no timezone field, "" instead of null).
- `prefix-delegation-dto-sqljs-pglite.txt`: 2 pass, 2 fail (PGlite schoolDate "Mon Nov 30" for 2026-12-01; non-ISO times).
- `prefix-disposition-incomplete-details-sqljs-pglite.txt`: 8 fail (tests 2, 3, 4 and 7 on each driver).
- `prefix-migrate-mjs-fresh-55094.txt`: migrate.mjs exit 1, "constraint release_reservation_exactly_one_party already exists" on a fresh DB and on re-run.
- `prefix-migrations-3drivers-55094.txt`: 6 pass, 2 fail (PGlite reopen "relation tenant already exists"; pg migrate.mjs).
- `prefix-tcp-pg-55094-new-tests-1fe6030.txt`: TCP pg against the 1fe6030 src gives 27 tests, 7 pass, 20 fail (tz 11, null 2, DTO 2, PRD-009.2 4, migrate.mjs 1).
- `prefix-delegation-parent-status-1fe6030-3drivers.txt`: 12/12 pass (no defect).

## Per-driver counts at tip (62b880e)
- **sql.js: 883/883** (`full-sqljs-62b880e-c4.txt`).
- **PGlite: 883/883** (`full-pglite-62b880e-c4.txt`).
- **Full suite plus the TCP pg legs of every multi-driver file: 995/995** (`full-with-tcp-pg-55094-62b880e.txt`).
- The first default-concurrency runs at 62b880e each had 2 file-level SIGKILLs from the shared box's OOM killer (dmesg). Those files reran 53/53 on both drivers (`rerun-oom-killed-files-62b880e.txt`).
- Focused pg run: `tcp-pg-55094-new-and-verification.txt` 294/294; parentStatus 12/12 on 3 drivers.
- Baseline main 1fe6030: sql.js 825/825. The PGlite baseline (794/797) ran under load while the tree was changing and is marked UNRELIABLE.
- tsc (cloud-api, src only): exit 0. Test files are not in tsconfig `include`; they are checked at runtime by tsx.
- Contracts `npm test`: 177 passed / 0 failed, incl. the P2-097p4 fixture rules.
- Acceptance suite (tests/acceptance) on TCP pg: not run (QA-owned; see Remainder).
- Full table: `evidence/test-runs/2026-10-25-p2-094/SUMMARY.txt`.

## TCP pg (throwaway)
- Embedded postgres 18.4 from the worktree `infra/tcp-postgres/node_modules`, cluster `/tmp/pg-p2094`, 127.0.0.1:**55094**. It never used 5432 or rideguard_cloud.
- A fresh `rg_p2094_*` DB is created per open and dropped on close. Passwords are redacted from evidence.
- It was torn down at 15:04 CDT: leftover `rg_p2094_migr_fresh` dropped, `pg_ctl stop`, `/tmp/pg-p2094` removed, port 55094 confirmed free (`pg-teardown.txt`).
- The teardown `rm` also named `/tmp/pg-p2095` by mistake. No process or evidence referenced it, so it most likely did not exist.

## Architect questions
1. **A1:** DelegatePassSnapshot allOf allows null dates only for `outcome: invalid`, but `denied` snapshots also send null (c02af7e). Should the contract be widened, or should denied keep its values?
2. **A2:** the PRD-009.2 ordering uses `String.prototype.localeCompare` with no pinned locale/collation (the server's ICU default). Pin `'en'` / `{sensitivity:'base'}`?
3. **A3:** I edited merged migration 0018 for idempotency (same final schema; `NOT VALID` plus `VALIDATE` kept). Accept, or prefer a new 0019? Also flagged to DevOps.
4. **A4:** a non-terminal dismissal state outside the contract enum (should not exist) would still be listed, because completeness wins. Contract validation would then fail; it is noted, not handled.
5. **A5:** parentStatus `active → completed` (see above).

## DevOps findings (not fixed; outside my lease)
- `infra/pglite/paths.mjs` MIGRATION_FILES lists only 0002 (0003-0018 missing).
- `infra/pglite/migrate.mjs` does not skip schema.sql "already exists" on existing dirs.
- Pre-0018 sql.js NOT NULL caveat (NF-6) is unchanged.

## Client null-impact audit (no client files edited)
- `apps/delegate-web/src/api/cloudClaimClient.ts:74,76,77` coalesce null → '', so nothing breaks (same as before). `:87` has `timezone ?? null`.
- `apps/delegate-web/src/api/types.ts:33-36` are typed string, which is OK given the coalescing. The `:47` comment is stale.
- `DelegatePassView.tsx:125` `resolveSchoolTimeZone(null)` falls back to the device zone (`dateDisplay.ts:10-18`). That contradicts the 9b2f228 "no device-time fallback" amendment and is **P2-095's** fix.
- parent-web only reads `outcome` (test/live-smoke-p2-020.ts:56). packages/api-client and teacher-web/mobile don't consume the claim snapshot.
- RCC `apps/rcc/src/lib/serverCodes.ts:33` maps DISPOSITION_INCOMPLETE to generic text and ignores `details` (additive, no break). RCC display of the list is still pending, so **RG-016 / PRD-009.2 stay open**.
- `tests/e2e/specs/p2-045-rcc-closure.spec.ts:231` is unaffected.

## Unchanged by design
- Close role stays school_admin. No role widening.
- C (refusal audit) and OPEN-A by-id delegation read authorization are untouched; 03072f7 is serialization only.
- No seed --force/--reset. Synthetic data only. Migrations are additive with schema.sql/sqlite parity (no new columns).
- Demo and ports 4000/4100/3002/3003/5173/5432 untouched.

## Remainder / ETA
- Acceptance suite on TCP pg (QA-owned harness): about 30 min if requested.
- The Architect answers A1-A5 may need follow-up commits: about 30-60 min each once decided.
- Everything else in the brief is done.

## Evidence
`evidence/test-runs/2026-10-25-p2-094/*.txt` (pre-fix, baseline, full per-driver, TCP pg, snapshot-restore, tsc, contracts, pg teardown) and `SUMMARY.txt`.
