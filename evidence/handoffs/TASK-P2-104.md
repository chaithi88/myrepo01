# TASK-P2-104: invitation expiry on pg/PGlite + ISO-8601 DTO timestamps

Owner: Backend. Branch `task/P2-104-invitation-expiry-iso`, base `main` 75b8c78. Local only, not pushed or merged.

| | SHA |
|---|---|
| base | 75b8c78 |
| impl (a) expiry | d6c089d |
| impl (b) invitation/import ISO | 6cd9ab1 |
| impl (c) session schoolDate + ISO tests | 43ce5e5 |
| tip | evidence commit on top of 43ce5e5 |

While this task ran, main moved to 9b6b6e5 (RCC P2-096f, QA P2-091/P2-103q, DevOps P2-092d, Architect P2-097i). None of those touch `services/cloud-api`, and `git merge-tree main HEAD` is clean. The `openapi.yaml` change on main doesn't affect Invitation, ImportJob or schoolDate.

## Finding: expired invitation tokens were accepted on pg and PGlite

`guardianService.ts` compared `String(invite.expires_at) <= new Date().toISOString()` at `acceptInvitation` (:525) and `decideInvitation` (:608). On pg and PGlite, `expires_at` is TIMESTAMPTZ and is read as a JS `Date`. `String(Date)` is `"Sun Oct 25 2026 … GMT-0500"`, and as text `"S…"` sorts after `"2…"`, so the check never fired. sql.js stores ISO text, so the check worked there.

SEC-013's lazy expire (`expireOpenInvitations`) runs first and uses a typed SQL comparison, so it hid most of this:

| Case (accept / approve / deny) | sql.js | PGlite (pre) | TCP pg (pre) | all drivers (post) |
|---|---|---|---|---|
| control, expires +1 h | 200 | 200 | 200 | 200 |
| expired 1 h before request | 409 INVITATION_EXPIRED | 409 **INVITATION_NOT_OPEN** | 409 **INVITATION_NOT_OPEN** | 409 INVITATION_EXPIRED |
| expires after lazy expire, before check | 409 INVITATION_EXPIRED | **200 accepted** | **200 accepted** | 409 INVITATION_EXPIRED, no writes |
| boundary `expires_at == now` (frozen clock) | 409 INVITATION_EXPIRED | **200 accepted** | **200 accepted** | 409 INVITATION_EXPIRED, no writes |
| boundary +1 ms | 200 | 200 | 200 | 200 |

When an expired token got through:
- accept wrote `accepted_at`
- approve set the invitation **active** and inserted a `guardian_student_relationship`
- deny set it to denied

In practice the window is narrow (from the lazy expire to the check, or exactly at the expiry instant), but it is a real bypass of the expiry check on both Postgres drivers. The P2-014 test "expired invitation cannot be accepted or approved" accepts either `INVITATION_EXPIRED` or `INVITATION_NOT_OPEN` and runs on sql.js only, which hid the difference. It was left unchanged and passes. QA may want to tighten it to `INVITATION_EXPIRED` now that every driver returns that code.

## Fix (a): restores the intended check only
- `src/util/dbTime.ts`: new `isAtOrPast(value, nowMs = Date.now())` that parses a `Date` or text to an instant and returns `ms <= now`.
  - An unparseable value counts as expired (fail closed). That can't happen with the current schema; it is a safety net only.
- `guardianService.ts` :525 and :608 now read `invite.expires_at && isAtOrPast(invite.expires_at)`. The guard, the `<=` semantics, the messages, the codes and the position in the check order are all unchanged.
  - The order is still: 404, then 403s, then 409 CONSUMED (accept), then 409 EXPIRED, then 409 NOT_OPEN, then VERSION_CONFLICT (decide).
- The lazy expire SQL is untouched. It already compares typed timestamps on pg, and on sqlite it compares ISO text against ISO text.
- Verified: an expired request writes nothing new. Invitation state and version, `accepted_at`, `decided_at`/`decided_by`, relationship count, `idempotency_record` count and `audit_event` count are all unchanged from before the request. The only state change is the existing SEC-013 lazy expire (state becomes expired, version+1), which runs before the request's own checks; that behaviour is unchanged.

## Fix (b): ISO-8601 via dbTime
- `guardianService.mapInvitationRows`: `createdAt` uses `isoTs`; `expiresAt` and `acceptedAt` use `isoTsOrNull`. This covers create, list (guardian and school), accept, approve and deny.
- `importService.mapJob`: `createdAt` uses `isoTs`; `validatedAt` and `committedAt` use `isoTsOrNull`. This covers create, get and commit.

## Session schoolDate (QA O-3): DONE
It was trivial and matches the contract (`CreateSessionRequest.schoolDate` is `format: date`). `sessionService.toSessionDto` and the snapshot's `session.schoolDate` now go through `schoolDateOnly`, which gives YYYY-MM-DD with no day shift. Before the fix, pg and PGlite returned `"2027-05-17T00:00:00.000Z"`. The test covers create, list and snapshot; P2-066 still passes on all 3 drivers.

## Contract drift (reported only; no contract change, per the brief)
- The `Invitation` schema has `additionalProperties: false` but does not list `expiresAt`, `acceptedAt` or `acceptToken`, which the server returns. A full-body `contractErrors('Invitation')` check would therefore fail, so the tests assert formats with a regex. Architect should add those fields: `expiresAt` and `acceptedAt` as `date-time` nullable, and `acceptToken` on create only.
- `ImportJob` has no component schema; the 200 response is a description only.

## Tests (new)
- `test/invitation-expiry-p2-104.test.ts`: 15 cases per driver (accept, approve and deny, each × control / expired / backstop / boundary-equal / boundary +1 ms).
  - The backstop case uses a db proxy that moves `expires_at` into the past right after the lazy-expire UPDATE.
  - The boundary cases use `mock.timers` with Date frozen at T.
- `test/invitation-import-iso-p2-104.test.ts`: 3 cases per driver (invitation ISO, import-job ISO, session schoolDate).
- Both use `TEST_DRIVERS`: sql.js and PGlite by default; `RG_TEST_TCP_PG=1` adds TCP pg.

## Results
Pre-fix and post-fix numbers are in `evidence/test-runs/2026-10-25-p2-104/SUMMARY.txt`.
- Pre-fix new tests: sql.js 18/18, PGlite 6/18, pg 6/18.
- Post-fix:
  - new tests: 54/54 across the 3 drivers
  - full sql.js and full PGlite: 1045 pass / 0 fail / 1 skip each
  - focused pg: P2-066 70/70; P2-088 timestamp-iso and guardian-reserve-commit 27/27
  - tsc: 0
  - contracts: 197/0
- The other guardian, invitation and import files are sql.js-only, so they ran in both full suites but not on pg.

## Files touched
`services/cloud-api/src/util/dbTime.ts`, `src/services/guardianService.ts`, `src/services/importService.ts`, `src/services/sessionService.ts`, `src/services/snapshotService.ts`, plus the two new test files and this evidence. No authorization, contract, migration, seed or client changes.

## Hygiene
Throwaway pg at 127.0.0.1:55304 in `/tmp/pg-p2104` (scram auth, random password, redacted from evidence). It has been stopped and the directory removed; the port is free and there are 0 password hits in the evidence. See `teardown.txt`, including the note on the no-op DROP step. Demo ports and `rideguard_cloud` were not touched.
