# TASK-P2-093b: Teacher Enhanced ready-card split + N1 + N2

**Status:** DONE, committed locally on `task/P2-093b-teacher-ready-card-split`. Not pushed, not merged. Ready for Architect re-review of P2-097 Part 2 item (e), N1 and N2.

## SHAs
- Base `909bdee` (P2-093 merged). Review being answered: TASK-P2-097 Part 2 (`f03de38`).
- Implementation + tests `ff099e4`. Evidence/handoff: the commit that adds this file.
- Only `apps/teacher-web` and `evidence/` changed. `services/`, `database/`, `infra/` and `package-lock.json` are unchanged from 909bdee. No role changes. `GUARDIAN_PICKUP_EDGE_EPOCH = 1` left as is.

## (e) Enhanced ready-card split (`apps/teacher-web/src/app/pickup/page.tsx`)
- Old: one confirm in `HandoffConfirmDialog` ran `authorizeHandoff` and then `confirmPhysicalHandoff` (909bdee :131-207), in both modes.
- New, Enhanced only: `EnhancedReadyCardDialog` is one guided screen (specs/05 :24, ADR-008) with two separate buttons.
  - **"1. Authorize release"** calls `runEnhancedAuthorize`, which makes the authorize call only.
  - **"2. Confirm physical handoff"** calls `runEnhancedPhysical`, which makes the physical call only.
  - Step 2 is enabled only when the **live server row** is `release_authorized` with a `releaseCommitId`. The dialog re-reads the board row by id on every render, so the gate never relies on a remembered local authorize. That also covers reload.
  - Both steps are blocked by hold, stale/offline and busy.
  - Refusals use the P2-093 copy (`formatGuardianPickupRefusal`) and end with "Nothing was recorded."
  - A network error or 5xx is reported as an unknown outcome, never as "nothing recorded", and the retry reuses the same Idempotency-Key.
  - The local pre-checks ("authorize first", "not ready") say "Nothing was sent."
- Both entry points get the split: the ready list and `EnhancedVerifierPanel.onRequestPhysicalHandoff`. Both set `confirmFor`, which in Enhanced opens the split dialog.
- **Standard unchanged (user decision):** Standard still opens the byte-identical `HandoffConfirmDialog` (sha256 pinned) and runs `commitHandoff`. Its chain was moved verbatim into `runStandardReadyCardHandoff` (`src/lib/readyCardHandoff.ts`), with API and storage calls injected. Tests compare its call trace against a verbatim copy of the 909bdee chain in 8 scenarios: calls, args, keys, pending records, results and errors. The live check also passes: one Standard confirm gives `['authorize','confirmPhysical']` and ends `handed_over`.

## N1 (`guardianPickup.ts`, CROSS_SCHOOL_DENIED)
- New copy `GUARDIAN_PICKUP_NOT_MEMBER`: "Not a member of this school — you are not a member of the selected school (X-School-Id). Switch to a school you belong to. Nothing was recorded."
- Another school's records still get the opaque 404 "Not found or unavailable for this school. Nothing was recorded."
- Live: a Pine RCC request with `X-School-Id: Oak` got 403 CROSS_SCHOOL_DENIED and showed the new copy.

## N2 (`guardianPickup.ts` + `GuardianPickupPanel.tsx`, reload)
- `recoverGuardianStep(dismissal, visitId, localCommit?)` works from server state only:
  - `release_authorized` with a `releaseCommitId` on this visit → `'physical'`. The server sets that id on authorize only after matching a committed reservation for this student and visit (dismissalService authorize).
  - `handed_over` → `'done'`.
  - A different visit, a missing `releaseCommitId`, or a held local commit that doesn't match → no step.
  - Local state alone never yields a step.
- The `'physical'` case of `guardianStepEnabled` now uses it (the panel passes `visitId`). After a reload, reserve, commit and authorize show done from server state, and the panel shows a "Recovered from server" notice.
- Stale and held boards still block the recovered step.
- Live: after authorize, a fresh empty progress object (simulated reload) recovered `'physical'` from both `/v1/dismissals` and `/snapshot`. Only `physical` was enabled. The physical step then succeeded using the server `releaseCommitId` (→ `handed_over`, recovery reports `'done'`).

## Checks
| Check | Result |
|---|---|
| typecheck | pass |
| unit (`npm test`) | 236/236 (189 baseline + 47 new) |
| build (`next build`) | pass |
| live guardian suite, TCP PG, :4295, fresh DB 1 | 21/21 (was 17; 4 net new: ready-card physical-before-authorize sends nothing, server refuses early physical 409 RELEASE_COMMIT_MISMATCH, N1, N2 reload. Steps 4/5 now go through the ready-card helpers and assert one call each) |
| live integration-live, TCP PG, :4296, fresh DB 2 | 14/14 (13 + Standard-unchanged ready-card) |
| teardown | done (`cleanup.txt`) |

**DB used:** a throwaway TCP PostgreSQL 18.4. These are the embedded-postgres binaries from `infra/tcp-postgres`, which DevOps added for running Postgres without Docker. I ran `initdb` into `/tmp/p2093b-pg` on 127.0.0.1:55093, migrated with `infra/tcp-postgres/migrate.mjs`, and seeded with `CLOUD_DB_DRIVER=pg`. The API reported `persistence: "pg"`. There was no sql.js fallback. Docker is not installed on the box, and it wasn't needed.

## Unit test coverage (`test/ready-card-split.test.ts`, 47)
- No chaining: authorize-only and physical-only call traces. A source pin checks each step function never calls the other endpoint.
- Physical disabled until the server returns `release_authorized`, and not enabled without a `releaseCommitId`. Held, stale, offline and busy disable both buttons.
- Refusals at each step: 7 for authorize, 4 for physical, plus the 404 generic copy and network-unknown with key reuse.
- Standard unchanged: sha pin, 8 trace-equivalence scenarios, and source pins.
- N1 copy, and the 404 copy stays opaque.
- N2: reload recovery, done, local-only never, the mismatch cases, and stale/held still block.

## Gaps / notes
1. **Migration 0018 is not idempotent** (known, P2-099). `migrate.mjs` exits 1 on a fresh DB because `schema.sql` already has the constraint. I checked that the fresh schema already contains every 0018 object and that 0018 is the last migration, so nothing was left unapplied (`schema-check-db1.txt`). Not fixed: `database/` is Backend-owned.
2. **The same misleading CROSS_SCHOOL_DENIED copy remains in `enhanced-verification.ts:130` and `pickupSchoolScope.ts:76`** (QR/verifier panel: "belongs to another school"). They are outside N1's cited line, and the second is pinned by a P2-085t test. Recommend a follow-up to apply the same wording.
3. **Live suites share the seeded Jordan.** integration-live run right after the guardian suite on the same DB fails 13/14 with 409 ALREADY_CONSUMED (log kept). Each suite needs its own fresh DB, which is how they were run.
4. **`npm ci` fails on main**: package-lock.json has no `@rideguard/display` entry, because P2-098 added `apps/display/package.json` without a lock update. I used `npm install` and reverted the lock change; the lock is not part of this commit. Fix needs a lockfile-owner change.
5. No React render tests exist in teacher-web (node:test only). The dialog and page are covered by pure-function tests and source pins, plus live API runs. No browser click-through was done.
