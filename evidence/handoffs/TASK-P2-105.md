# TASK-P2-105: invitation acceptToken stored and replayed via idempotency (Security NF-13, MEDIUM)

Owner: Backend. Branch `task/P2-105-invitation-token-idempotency`, base `main` be5878a, which already contains Architect c395484 (P2-097j). This is prep only: local, not pushed or merged.

| | SHA (final, on main 6e95e91) | pre-rebase (be5878a) |
|---|---|---|
| base | **6e95e91** | be5878a |
| impl: fix + failing-first test | **31c8bf7** | 4fa255d |
| impl: cleanup script + test | **82ef7cb** | 7e1774a |
| evidence (pre-rebase runs) | aa0a49e | |
| evidence (rebased runs + corrected P2-014 pg) | commit on top of aa0a49e | |
| tip | named in `evidence/test-runs/2026-10-25-p2-105/REBASE-READY.txt` | |

## Final, rebased onto main 6e95e91
Main had not moved past 6e95e91 in `services/cloud-api` (checked Fri Oct 30 13:28 CT), so no further rebase was needed. Runs on 6e95e91 (`evidence/test-runs/2026-10-25-p2-105/rebased-6e95e91/`):

| | sql.js | PGlite | TCP pg |
|---|---|---|---|
| P2-105 new tests (fix 3 + cleanup 1) | 4/4 | 4/4 | 4/4 |
| main P2-014 guardian isolation | 15/15 | 15/15 | 15/15 |
| full suite | 1053 pass / 0 fail / 1 skip (1054) | 1053 pass / 0 fail / 1 skip (1054) | n/a (focused) |

tsc 0. Contracts 206/0. The first P2-014 pg attempt (`p2014-pg-attempt1-unmigrated-harness-error.txt`) failed in setup with `relation "tenant" does not exist` because the throwaway DB was never migrated: a harness issue, not a product result. The corrected run (`p2014-pg.txt`) uses a fresh per-file DB created by `tests/acceptance/p2-054/pg-file-db.ts` (schema.sql + migrations 0001-0018), seeded by the test itself; `verify` proves the file used that DB, and it was dropped afterwards.

## Finding (confirmed on all 3 drivers)
`POST /v1/invitations` handed its full 201 body to `completeIdempotent`, including the plaintext `acceptToken` (`register.ts:947-955`). That body was stored as `idempotency_record.response_body` (`idempotency.ts:67-77`). A same-key, same-body replay by the same school_admin returned the token again, including after the token had been used. This contradicted `InvitationDto` ("never stored").

## Fix (4fa255d): targeted strip
- New `guardianService.invitationIdempotencyBody(dto)` returns the DTO without `acceptToken`.
- The route now persists that stripped body. The first 201 is unchanged: it still sends the token once, and the token works.
- A replay keeps today's semantics: it returns the stored status (201) and the same invitation, with no `replay` flag, and now without `acceptToken`.
- `beginIdempotent`, request hashing and `IDEMPOTENCY_KEY_REUSE` are untouched. `completeIdempotent` stays generic.

## Tests: `test/invitation-token-idempotency-p2-105.test.ts` (sqljs, PGlite, pg)
1. The stored row has no `acceptToken` key, and the raw `response_body` contains neither the token nor its secret part.
2. A same-key replay before and after use returns 201 with the same invitationId and version, creates no new invitation, and carries no token.
3. The first 201 returns `inv_…`; `accept_token_hash = sha256(token)`; accept returns 200.
4. Same key with a different body returns 409 `IDEMPOTENCY_KEY_REUSE`. The `request_hash` equals sha256 of the original body and is unchanged, the stored body is unchanged, nothing is created, and the original body still replays.

| | sql.js | PGlite | TCP pg |
|---|---|---|---|
| pre-fix (be5878a) | 1/3 | 1/3 | 1/3 |
| post-fix | 3/3 | 3/3 | 3/3 |

On every driver, (1) and (2) failed pre-fix: the token was in the stored body and the replay returned it. (4) passed. The after-use replay is the same stored body, so it is covered by the same failure.

Post-fix: full sql.js and full PGlite are 1053 pass / 0 fail / 1 skip each. Focused pg: P2-104 54/54, P2-088 31/31. tsc 0. Contracts 204/0. See `evidence/test-runs/2026-10-25-p2-105/SUMMARY.txt`.

## Contract wording needed (Architect; I did not edit the contract)
c395484 is on main (be5878a). Its `Invitation.acceptToken` description says the token is returned in createInvitation's 201 "**including an `Idempotency-Key` replay of that create**". It also says the create body "is currently also kept in plaintext in the idempotency record". Both are wrong after this fix. Proposed wording:
- **Invitation.acceptToken:** "Returned **only** in the first 201 response of `createInvitation`. An `Idempotency-Key` replay of that create (same key and body) returns the same status (201) and the same invitation, without `acceptToken`. The token is shown once and is not recoverable from the API; if it is lost, issue a new invitation. The server stores only `guardian_invitation.accept_token_hash`; the token is not kept in the idempotency record."
- **createInvitation `201` description:** "Invitation created. The first response includes `acceptToken`. A same-key, same-body replay returns 201 with the stored invitation, without `acceptToken`, and with no `replay` flag. Same key with a different body is 409 `IDEMPOTENCY_KEY_REUSE`."
- **Fixture suggestion:** an `invitation.created-replay.json` with no `acceptToken`, which validates because the field is optional.

## Existing rows
- **Can plaintext rows exist?** Yes. Every create that went through `POST /v1/invitations` before this fix stored the token, and the route always requires an Idempotency-Key. That covers any DB where it ran: test DBs, sticky pg tenants, and the demo DB (`rideguard_cloud`) if an admin created an invitation through the API or UI. I only reasoned about the demo DB; I never queried it.
- **Exposure:** a row is readable through the API only by the same actor replaying the same key and body, and at the DB level by anyone with read access to that DB.
- **Roster-import invitations never had this exposure:** `importService` keeps only a hash of a token it never returns.
- **Seeds** insert `guardian_invitation` directly and write no idempotency rows.
- **Hashes are separate:** acceptance looks up `guardian_invitation.accept_token_hash` and never reads `idempotency_record`. Stripping the stored body therefore cannot break acceptance; the cleanup test proves the token still accepts after cleanup.

## Cleanup (7e1774a): standalone, not a migration, never auto-runs
- `src/db/cleanup/stripInvitationAcceptTokens.ts` plus the CLI `src/scripts/strip-invitation-accept-token.ts`.
- One idempotent UPDATE, only on `route = 'POST /v1/invitations'` and only on rows whose `response_body` has an `acceptToken` key. It removes only that key, with no DELETE and no other column or field:
  - **pg/PGlite (JSONB):** `SET response_body = response_body - 'acceptToken' WHERE route = ? AND response_body IS NOT NULL AND (response_body -> 'acceptToken') IS NOT NULL`
  - **sqlite (TEXT):** `SET response_body = json_remove(response_body, '$.acceptToken') WHERE route = ? AND response_body IS NOT NULL AND (CASE WHEN json_valid(response_body) THEN json_type(response_body, '$.acceptToken') END) IS NOT NULL`
- **Dry run is the default:** it prints `{matched, updated: 0}`. `--apply` performs the write. The CLI uses `CLOUD_DB_DRIVER`/`CLOUD_DATABASE_URL` with `migrate:false` and redacts the URL.
- Tested only through the function, on throwaway sqljs, PGlite and TCP pg (`test/invitation-token-cleanup-p2-105.test.ts`, 1 test per driver, all pass):
  - a legacy row written exactly as before the fix replays the token
  - the dry run matches 1 row and writes nothing
  - apply updates 1 row, removes only `acceptToken`, and leaves all other columns and fields unchanged; no rows are added or deleted
  - the control rows are untouched: a delegations row with an `acceptToken`-named field, and an invitation row without a token
  - a re-run matches and changes 0 rows
  - the replay still returns 201 with the same invitation and no token
  - a different body still gets 409 `IDEMPOTENCY_KEY_REUSE`
  - the token still accepts (200)
- **Not done:** I did not execute the CLI against any DB. It has never run against the demo DB or `rideguard_cloud`. Running it against a real DB needs the operator's approval: dry run first, then `--apply`.

## Other idempotent routes (listed, not fixed)
- **`POST /v1/delegations`: same issue.** `delegationService.createDelegation` returns `claimToken`, the plaintext one-time claim token ("hash stored"), plus `claimExpiresAt` (`delegationService.ts:102, 325-337`). `register.ts:1290-1298` stores that full 201 body via `completeIdempotent`, so a same-key replay returns `claimToken`. The contract `Delegation.claimToken` says "returned only on create (hash stored)".
  - Suggested follow-up: the same targeted strip, plus a cleanup on `route = 'POST /v1/delegations'` for `claimToken`. `claimExpiresAt` is not secret and can stay.
- **`POST /v1/qr-presentations/validate`:** the request body has `opaqueToken`, but only `request_hash` is stored: sha256 of the request JSON, not plaintext. The response has no token. This is low risk; note that the hash is of a body containing the token.
- **The remaining 37 `completeIdempotent`/`completeIdempotentOrReplay` routes** (sessions, visits, driver-verifications, batches, dismissals, invitation approve/deny/accept, pickup-plan change requests, delegation revoke/reserve/commit, release reservations, imports, exceptions, memberships): their bodies contain no token, secret or credential fields.
  - Invitation accept/approve/deny return the DTO without `acceptToken`.
  - Claim presentation mint and renew return `opaqueToken`, but those routes are not idempotency-backed.

## Files touched
- `services/cloud-api/src/routes/register.ts`
- `services/cloud-api/src/services/guardianService.ts`
- new `services/cloud-api/src/db/cleanup/stripInvitationAcceptTokens.ts`
- new `services/cloud-api/src/scripts/strip-invitation-accept-token.ts`
- new `services/cloud-api/test/invitation-token-idempotency-p2-105.test.ts`
- new `services/cloud-api/test/invitation-token-cleanup-p2-105.test.ts`
- this evidence

No contract, migration, seed or authorization changes.

## Hygiene
- The throwaway pg (127.0.0.1:55305, `/tmp/pg-p2105`) is stopped and its directory removed. The harness had already dropped its databases (0 left), the port is free, and the password appears 0 times in the evidence.
- The demo ports and `rideguard_cloud` were not touched.
