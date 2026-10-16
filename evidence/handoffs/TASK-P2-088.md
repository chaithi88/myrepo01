# TASK-P2-088 — Enhanced guardian reserve/commit path (P2-087 D1–D9) + P2-088a cancel fix

- **Owner:** RG Backend. **Branch:** `task/P2-088-guardian-reserve-commit` (worktree `/workspace/rideguard-wt-backend-p2088`). Local only — no push, no merge.
- **Base:** main `8b69f24` (verified; "Merge P2-089 demo refresh evidence").
- **Commits:** impl `ea95b85` (P2-088) → `2e34006` (P2-088a, separate) → tests `3a89150` → this handoff/evidence (tip = commit containing this file).
- **Scope:** local synthetic, Enhanced only. Standard unchanged (C1 open). RG-016 and SEC-004 stay open. Demo (:4000/:4100/:3002/:3003/:5173/:5432) not touched; no seed --force/--reset; no role changes.

## Approval record (what I can see)
Coordinator reports Chandra approved D1–D9 at 9:37 AM CT on Oct 16 after QA P2-085b and P2-089. In the repo:
- `docs/architecture/ENHANCED_GUARDIAN_RESERVE_COMMIT_PROPOSAL.md` Status line: "APPROVED D1-D9 as recommended by Chandra, Oct 16 2026 9:37 AM CT; implementation is DEFERRED until the current wave passes QA P2-085 and the demo refresh."
- `docs/delivery/tasks.csv` rows OPEN-1 / P2-087 / NF-1 / NF-2 record the same approval; the P2-088 row still reads `blocked_until_wave_complete` (not updated in this branch; Coordinator owns the board). I did not verify the QA P2-085b / P2-089 completion beyond P2-089 being merged at 8b69f24.

**Numbering note:** the doc's "Decisions for Chandra" list is D1 path allowed, D2 routes, D3 NF-2 recheck, D4 NF-1, D5 code, D6 schema, D7 response identity, D8 events, D9 after-commit cleanup. Coordinator's brief labels differ (e.g. "D2 migration", "D6 partyType", "D7 audit only", "D8 no auto-void"). I implemented the doc's numbering; all nine are the recommended option (a), so the substance is the same.

## What changed
| Decision | Implementation |
|---|---|
| D1 (a) guardian-only Enhanced path | Guardian arrival → reserve → commit → handoff now works with no delegation. |
| D2 (a) R-A routes | `POST /v1/visits/:visitId/students/:studentId/reserve-release` (body `{sessionId, edgeEpoch, authorizationRevision?}`, additional fields → 422 VALIDATION) and `POST /v1/release-reservations/:reservationId/commit-consumption` (body `{}`). `pickup_staff` only, Idempotency-Key required. Party = recorded `visit_party` row, never client-chosen. |
| D3 (a) NF-2 | `findCommittedConsumption` (handoff) covers both party types and re-runs `guardianEligibility` for the committed party (guardian, or delegation creator). Not eligible → 403 AUTHORIZATION_INVALID, nothing written. |
| D4 (a) NF-1 | Delegation routes: reserve and commit (in-tx) require `visit_party.delegation_id = :delegationId` (recorded QR delegate). A guardian row or another delegation's row → 409 VISIT_MISMATCH. Reservations made there now bind `visit_party_id`. |
| D5 (a) | Reuses 409 VISIT_MISMATCH; no PARTY_MISMATCH. |
| D6 (a) S-A | Migration `0018_p2_088_release_reservation_party.sql` (below). |
| D7 (a) | Responses carry `partyType` (+ `delegationId` or null); `guardianUserId` is never echoed. |
| D8 (a) | `audit_event` rows `release.reserve` / `release.commit` on success; no outbox event. |
| D9 (a) | After-commit restriction: committed reservation (and consumed delegation) left as is; the handoff is refused. |
| Invariant 3 | One committed consumption per (session, student, visit): pre-check plus partial unique index. The losing commit → 409 ALREADY_CONSUMED (also on the delegation route; this covers R1-j), and the grant is not consumed. |

Commit re-checks inside the transaction: Enhanced mode, expiry (409 RESERVATION_EXPIRED), already committed (409 ALREADY_CONSUMED), RESERVATION_VISIT_MISSING, visit scope/session, VISIT_DISASSOCIATED, student link, and that the recorded party is still the reservation's party. It checks both the `visit_party_id` and the party identity, because the Q3 QR overwrite updates the row in place. Delegate party commits use the same version-guarded consume (CAS) as the delegation route. Unknown or non-UUID reservation → 404 RESERVATION_UNKNOWN; non-UUID visit → 404 NOT_FOUND.

**P2-088a:** `POST /v1/pickup-plan-change-requests/{id}/cancel` with a non-UUID id → 404 NOT_FOUND. OpenAPI types the param as `format: uuid` and lists 404 "Unknown id", with no 422 for the path. It returned 500 INTERNAL on PG drivers (pglite pre-fix evidence). The check sits where the lookup was, so role and body errors keep their order.

**Unchanged:** P2-086 R-1/R-2/R-3 fail-closed (on main; the P2-086 tests pass, and OPEN-1 test 9 was updated to the D4 behaviour). Standard per-person checks (C1). By-id delegation read and revoke (OPEN-A; D4 doesn't cover it). QR overwrite of a guardian row (Q3; a test asserts it still overwrites). No voiding of existing delegations. No bypass, no delegate-without-QR: delegates still need a QR validate to become the recorded party.

## Migration 0018 (additive, no data rewrite)
- `release_reservation.delegation_id` DROP NOT NULL; ADD `guardian_user_id UUID NULL → app_user`, ADD `visit_party_id UUID NULL → visit_party`.
- Partial unique index `release_reservation_one_commit_per_visit_student (session_id, student_id, visit_id) WHERE release_commit_id IS NOT NULL`.
- `CHECK release_reservation_exactly_one_party` (XOR), added `NOT VALID` then `VALIDATE`, and placed last so the "already exists" re-apply rule is safe. Legacy rows satisfy it.
- Parity: `database/schema.sql` and `database/sqlite/schema.sqlite.sql` have the final shape. `sqlite-additive-columns.ts` has entries for both new columns. `pglite-store.ts` migration list includes 0018. The TCP harness auto-lists migrations.
- **Caveat:** an existing pre-0018 sql.js file keeps `delegation_id NOT NULL` (SQLite can't drop NOT NULL without a table rebuild, which the additive helper never does). On such a file a guardian-path reserve fails closed with a constraint error and writes nothing. The demo file was not touched.

## Tests (evidence/test-runs/2026-10-16-p2-088/)
| Run | Result |
|---|---|
| cloud-api full, sql.js (CLOUD_DB_DRIVER unset) | **801/801** (`npm-test-sqljs.txt`) |
| cloud-api full, PGlite (CLOUD_DB_DRIVER=pglite) | **801/801** (`npm-test-pglite.txt`) |
| New P2-088 tests on throwaway TCP pg 127.0.0.1:55088 | **22/22**, guard OK (`new-tests-tcp-pg-55088.txt`) |
| tsc cloud-api | exit 0 |
| contracts | 160/160 |
| Pre-fix: new tests vs base src 8b69f24 | **43/44 fail** (routes/columns missing). P2-088a passes on sql.js pre-fix but **fails on PGlite with 500 INTERNAL** (`prefix-new-tests-base-8b69f24.txt`) |
| tests/acceptance (QA-owned), sql.js and TCP pg | 138/141; the 3 failures are below |

Throwaway pg: embedded binaries, temp cluster `/tmp/pg-p2088`, random password file, port 55088 (never 5432, never rideguard_cloud). Stopped and removed afterwards; port free (`pg-teardown.txt`). The rest of the cloud-api suite pins sql.js/PGlite per file, so only the new P2-088 file and the acceptance suites ran on TCP pg.

New file `services/cloud-api/test/guardian-reserve-commit-p2-088.test.ts` (22 cases × driver) covers:
- D1/D2 guardian and delegate positives, idempotent replay
- no party, other student, other session, unknown or non-UUID visit, Standard mode, stale epoch, client-chosen party field and bad body → 422, roles
- unknown reservation, double commit, second reservation, reserve after commit, expiry
- restricted before commit, Q3 overwrite before commit, other visit
- D3/D9 guardian and creator after commit
- D4 NF-1 reserve, NF-1 commit after re-QR, D4 control, cross-route commit
- D6 schema XOR and index, D7/D8, P2-088a

Existing tests changed to the approved behaviour, each one asserting the NF-1 hole or a second commit on one visit:
- `authorization-protocol-p2-004` (fresh session and visit for commit-before-revoke)
- `guardian-arrival-p2-077` #20
- `owner-reserve-rules-p2-059b` c1 case
- `parent-apis-p2-020a` expired (now also accepts VISIT_MISMATCH)
- `restricted-family-match-p2-081` (guardian cases use the new routes)
- `security-fixes-p2-086` OPEN-1 #9

**QA-owned acceptance tests that now fail by design (D4). Not edited; for QA:**
1. `tests/acceptance/p2-080/guardian-arrival-qa.test.ts` C4 (sqljs + pglite): expects a delegation-route reserve to return 200 after guardian arrival. That is NF-1, and now returns 409 VISIT_MISMATCH. The guardian should use the visit route.
2. `tests/acceptance/parent-enhanced/t17-t23-protocol.test.ts` T21: the comment says the second reserve relies on a guardian row to reach ALREADY_CONSUMED. Now 409 VISIT_MISMATCH.
Both pass at base 8b69f24 (`acceptance-p2080-t17t23-at-base-8b69f24.txt`).

## Round 2 — Architect answers (Oct 16, 11:04 AM CT, relayed by RG Backend)
New commits: impl `4392e38`, tests `b30b61a`, evidence (tip = commit containing this section).
- **A (OpenAPI):** Architect will add it later. Contracts were not touched (160/160).
- **B (resolved):** guardian reservation rows always store `authorization_revision = 0`, and the request value is ignored. Test "Q-B" sends 7 and checks the row holds 0.
- **C (OPEN, for Chandra; not resolved):** Architect withdrew the answer. The proposal §8 (line 84) asks for refusal audit rows (`release.commit_refused`, refused reserve outcomes, NF-2 handoff refusals). That conflicts with the frozen rule that a refusal writes nothing (P2-086a/P2-081; enforced by snapshot tests). The code is unchanged: successes are audited (`release.reserve`, `release.commit`) and refusals write no rows.
- **D (accepted):** a pre-0018 sql.js file keeps `delegation_id NOT NULL`, so a guardian-path reserve fails closed there (constraint error, nothing written). Architect accepted this for local synthetic work. No rebuild migration. **The demo refresh needs a freshly migrated database (fresh sql.js file / fresh pg schema with 0018 applied)** before the guardian path can work there.
- **E (confirmed, verified):** on the party-neutral reserve route, `resolveRecordedParty` (VISIT_MISMATCH) runs before `assertDelegationDate`. The date check runs only when the recorded party is a delegate (and on commit, only on the delegate branch). Test "Q-E" covers three cases: no party plus a wrong-date delegation → VISIT_MISMATCH; recorded wrong-date delegate → DELEGATION_DATE_MISMATCH; guardian in a session with a different date → 200.
- **F (fixed):** a same-key replay of `reserve-release` or `commit-consumption` on the party-neutral routes returns the stored body with `replay:true` (route-level `beginIdempotent` replay, idempotency.ts:43; same convention as authorizationProtocolService reserve/commit replay). The first response stays `replay:false`. The test asserts both, on reserve and on commit.

| Re-run (sequential) | Result |
|---|---|
| cloud-api full, sql.js (CLOUD_DB_DRIVER unset; `env-check-r2.txt`) | **805/805** (`npm-test-sqljs-r2.txt`) |
| cloud-api full, PGlite | **805/805** (`npm-test-pglite-r2.txt`) |
| P2-088 file on throwaway TCP pg 127.0.0.1:55089 | **24/24**, guard OK; torn down, port free (`new-tests-tcp-pg-55089-r2.txt`, `pg-teardown-r2.txt`) |
| tsc | exit 0 · contracts 160/160 |

QA acceptance (C4 in p2-080, T21 in t17-t23) still fail by design under D4. They were not re-run this round and are QA-owned.

## Round 3 — Security P2-088s fixes (review of e4899f6; evidence c955877 on task/P2-088s-security-recheck, read only)
New commits: impl `fb239bc` (NF-4/5/7), impl `bedaa07` (NF-4 row lock), tests `8fc4c8a`, evidence (tip = commit containing this section).
- **NF-4 (medium) fixed.** Both commit paths (`commitReservation` and the delegation-route `commitConsumption`):
  - First lock the reservation row with a portable no-op `UPDATE ... SET expires_at = expires_at`. On pg this is a row lock; sql.js and PGlite are single-writer.
  - Then write the commit with `UPDATE ... SET release_commit_id = ? WHERE id = ? AND release_commit_id IS NULL` and require exactly one changed row.
  - The loser gets **409 ALREADY_CONSUMED**. I chose it because contract d795e9f lists ALREADY_CONSUMED (not STALE_VERSION) for commit-consumption, and it's the existing code for an already-committed reservation. The throw rolls back the whole transaction: no audit row, no delegation consumption.
  - Without the lock, a concurrent delegate-party loser got 409 VISIT_MISMATCH: it read the delegation after it was consumed (the prior R1-j low). With the lock the loser always reads the committed row first.
- **NF-5 (low) fixed.** The reserve idempotency key on the party-neutral route is stored namespaced as `p2088:<actor>:<student>:<visit>:<key>`, and the replay lookup also matches student and visit. The same key from another actor, or for another student or visit, doesn't replay. The unique (school_id, idempotency_key) constraint stays, and namespaced values can't collide with raw delegation-route keys. Route-level `beginIdempotent` was already actor+route+target scoped.
- **NF-7 (low) fixed.** `release_reservation` has no version column, so `state_version` is the reservation's lifecycle version after the write: 1 for `release.reserve` (row inserted) and 2 for `release.commit` (the guarded commit UPDATE). Delegate commits also record the delegation's new version (`delegationVersion`) in after_state. Adding a real version column would be a schema change; I didn't make one.
- **NF-6 (low) documented only.** On a pre-0018 sql.js file (built from 8b69f24), a guardian-path reserve returns **500 INTERNAL**: the NOT NULL constraint error is not mapped. It fails closed (0 rows written), and such a file has no XOR CHECK. Accepted for local synthetic (Q-D). The demo refresh needs a freshly migrated database.
- **C (refusal audits): still OPEN for Chandra.** No refusal auditing was added.

**Race results** (new `test/release-commit-race-p2-088.test.ts`, 25 rounds each; two concurrent commits of one reservation per round):
| Driver | Guardian reservation | Delegate reservation (party-neutral route) |
|---|---|---|
| TCP pg 127.0.0.1:55090, two separate PgStore pools | 25/25 exactly one 200 + one 409 ALREADY_CONSUMED, one commit id, one release.commit audit row | 25/25 same; delegation consumed once with the winner's id |
| PGlite / sql.js (single connection, concurrent injects) | 25/25 | 25/25 |
| **Pre-fix at e4899f6, TCP pg** | **FAIL**: round 2 had two 200s with different commit ids | **FAIL**: loser 409 VISIT_MISMATCH |
Pre-fix at e4899f6 (`prefix-r3-tests-e4899f6.txt`): sql.js and PGlite race pass (single connection), while NF-5 and NF-7 fail on all drivers. On pg all 4 tests fail.

| Run (sequential) | Result |
|---|---|
| cloud-api full, sql.js (CLOUD_DB_DRIVER unset; `env-check-r3.txt`) | **813/813** |
| cloud-api full, PGlite | **813/813** |
| P2-088 file + race file on throwaway TCP pg :55090 | **28/28**, guard OK; torn down, port free (`tcp-pg-55090-r3.txt`, `pg-teardown-r3.txt`) |
| tsc | exit 0 · contracts 160/160 (not touched) |

## Round 4 — Security P2-088s2 low findings (passes on 79dcd0e; evidence fbcfa9e, read only)
New commits: impl `a5e654e` (NF-5 delegation route + NF-8), impl `d37824b` (delegation-route replay:true), tests `dd30905`, evidence (tip = commit containing this section).
- **NF-5 (delegation route) fixed.** `reserveRelease` stores the key namespaced as `p2088d:<actor>:<student>:<visit>:<key>`, and the replay lookup also matches delegation and student. The same key for another visit or by another actor doesn't replay (probe S7 case; new test). The legacy delegation-route commit lookup by reserve key no longer matches namespaced rows; route-level idempotency covers commit replays.
- **NF-8 fixed, on all four reserve/commit routes** (both party-neutral and both delegation routes). The issue was shared: `completeIdempotent` ran after the transaction.
  - New `completeIdempotentOrReplay` inserts with `ON CONFLICT DO NOTHING`. If another request already stored a record with the same hash, it returns that stored body with `replay:true`. A different hash gets 409 IDEMPOTENCY_KEY_REUSE. Never a 500.
  - Both reserve services also catch a unique violation on the reservation insert and replay the winner's row.
  - The delegation routes' route-level replay now returns `replay:true` too, the same convention as the neutral routes (Q-F, d795e9f). Before, it returned the stored `replay:false`.
- No refusal auditing (C still OPEN for Chandra).

**Same-key race (25 rounds per route, TCP pg, two separate PgStore pools):**
| Route | Reserve outcomes | Then same-key concurrent commit |
|---|---|---|
| party-neutral | 24× `200:false + 200:true`, 1× `200:true + 200:true` (the loser's replay record was stored first, so the winner also returned the stored body); exactly one reservation every round; no 5xx | 25× `200 + 409 ALREADY_CONSUMED`, one commit id |
| delegation | 25× `200:false + 200:true`; one reservation; no 5xx | 25× `200 + 409 ALREADY_CONSUMED` |
sql.js and PGlite (single connection): 25/25, no 5xx.
**Pre-fix at 79dcd0e** (`prefix-r4-tests-79dcd0e.txt`): TCP pg NF-8 **500 INTERNAL in round 0** on both routes. NF-5 delegation-route test fails on all drivers. NF-4, neutral NF-5 and NF-7 pass.

| Run (sequential) | Result |
|---|---|
| cloud-api full, sql.js (CLOUD_DB_DRIVER unset; `env-check-r4.txt`) | **819/819** |
| cloud-api full, PGlite | **819/819** |
| P2-088 file + race file on throwaway TCP pg :55091 | **31/31**; torn down, port free (`tcp-pg-55091-r4.txt`, `pg-teardown-r4.txt`) |
| tsc | exit 0 · contracts 160/160 (not touched) |

**Environment note:** around 11:40 CT the shared box was restored. `/workspace/rideguard` was recreated without node_modules, and my uncommitted round-4 edits were lost. All committed work through 79dcd0e was intact. I re-applied the edits and ran `npm ci` inside this worktree (it previously symlinked the main checkout's node_modules). I built `packages/domain` etc. locally (dist is gitignored). For pg I copied the embedded-postgres binaries to /tmp and recreated their lib symlinks, read-only from QA's install; the copy is now removed.

## Round 5 — QA P2-088q timestamp format (QA branch task/P2-088q-qa @ 67e2e84, read only; contract reference P2-088c @ ba2c85f)
New commits: impl `e89f97f`, tests `52a156b`, evidence (tip = commit containing this section).
- **Cause:** on PGlite and pg, TIMESTAMPTZ comes back as a JS Date. `visitReserveResponse` used `String(r.expires_at)`, which gives the locale form "Fri Oct 16 2026 … GMT-0500". It's stored that way in idempotency_record, so replays repeated it. Architect confirmed this source.
- **Fix:** new `isoTs()` (toISOString for a Date or parseable text). Applied to:
  - `expiresAt` in the party-neutral reserve response (first response and service replay);
  - the delegation route's service-level reserve replay, which had the same latent `String(existing.expires_at)`;
  - both expiry comparisons.

  The delegation routes' first responses already used `toISOString()`. Commit responses on both routes have no timestamp fields; in ba2c85f the only date-time in ReserveVisitReleaseResponse / CommitReservationResponse is `expiresAt`. Route-level replays return the stored body, which is now ISO.
- **Error codes unchanged.** AMB-1/2/3 keep VISIT_MISMATCH, DELEGATION_MISMATCH and 404 for another school's resource, per Architect / ba2c85f.
- **New test** `test/timestamp-iso-p2-088.test.ts`. Every `*At` field must match ISO `…T…Z` and round-trip via `Date.parse(...).toISOString()`. Covered: first response and same-key replay for reserve and commit on both routes, plus the stored idempotency bodies.
- **Pre-fix at 3487425** (`prefix-r5-format-3487425.txt`): on sql.js all 3 pass (sql.js stores ISO text). On PGlite 2 of 3 fail and on TCP pg 2 of 3 fail: `reserve.expiresAt not ISO: Fri Oct 16 2026 12:26:… GMT-0500` and the stored-body check. The delegation-route test passed pre-fix.

| Run (sequential) | Result |
|---|---|
| cloud-api full, sql.js (CLOUD_DB_DRIVER unset; `env-check-r5.txt`) | **825/825** |
| cloud-api full, PGlite | **825/825** |
| P2-088 + race + format files on throwaway TCP pg :55092 | **34/34**. NF-4 races 25/25 ×2; NF-8 same-key 25/25 ×2, no 5xx. Torn down, port free (`tcp-pg-55092-r5.txt`, `pg-teardown-r5.txt`) |
| tsc | exit 0 · contracts 160/160 (this branch's contracts, not touched) |

Environment: the pg binaries were missing again, so I ran `npm ci` in this worktree's `infra/tcp-postgres` (gitignored) and recreated the embedded-postgres lib symlinks there. Nothing was changed outside this worktree.

## Open questions for Architect (not invented; implemented minimally or left out)
- **Q-A (Architect to add later)** OpenAPI: §5 is a sketch "not applied to OpenAPI". Rollout §10 puts the contract task first. The new routes, schemas and codes are **not** in `packages/contracts/openapi/openapi.yaml`, and contracts weren't touched. Architect needs to publish them (including RESERVATION_EXPIRED, MODE_NOT_ENHANCED, STALE_EPOCH and 422 VALIDATION on the new routes, and 404 for non-UUID ids).
- **Q-B (resolved round 2 → always 0)** guardian `authorizationRevision`: the sketch has it optional with no meaning for guardians. It's stored as sent (0 if omitted) and not validated. For delegates on the new route it must match the grant if sent, and is taken from the grant if omitted.
- **Q-C (still OPEN, for Chandra; see round 2)** refusal audits: §8 lists `release.commit_refused`, refused reserve outcomes, and NF-2 handoff-refusal audits (D9 "audit only"). That conflicts with the P2-086a/P2-081 rule "nothing is written on any refusal", which existing snapshot tests enforce. **Not implemented**: only success audits are written. Decide whether refusals get a separate audit write.
- **Q-D (accepted round 2, no rebuild)** sql.js rebuild: the doc says the NOT NULL drop goes "via rebuild-table pattern used before". No such pattern exists in the codebase. Existing sql.js files aren't rebuilt (see caveat). Decide whether a rebuild step is wanted.
- **Q-E (confirmed round 2)** code order on the new reserve: DELEGATION_DATE_MISMATCH is checked after the party is resolved (it only applies to delegates). That's after VISIT_MISMATCH, unlike the delegation route.
- **Q-F (fixed round 2 → replay:true)** commit replay body: a route-level Idempotency-Key replay returns the stored original body (`replay:false`), like the other routes.
- Still open and separate: Q1–Q4, Q2 restriction values, C1, R-3 wording / P2-083a OPEN-2, OPEN-A.
