# TASK-P2-088c — Contracts for the Enhanced guardian reserve/commit path (P2-087 D1–D9)

- **Base:** latest main `8b69f24`. Branch `task/P2-088c-guardian-reserve-contracts`. Local only: no remotes, nothing pushed. Synthetic only. Contracts/docs/handoff only; no product code.
- **Approval:** Chandra approved D1–D9 as recommended, 2026-10-16 9:37 AM CT, **as reported by Coordinator** (also recorded in the proposal Status line on main, commit `9283466`).
- **Backend read, not merged:** `task/P2-088-guardian-reserve-commit` tip `a32397a` (`evidence/handoffs/TASK-P2-088.md`, `authorizationProtocolService.ts` `reserveVisitRelease` / `commitReservation`, `register.ts` routes) via `git show`.
- **Proposal §8 not edited** (per Coordinator). OpenAPI is neutral on refusal auditing (no route description mentions auditing).
- RG-016 and SEC-004 stay open. Standard unchanged (C1 open).

## OpenAPI changes
| Route (yaml path; served under /v1) | operationId | Role | Codes |
|---|---|---|---|
| `POST /visits/{visitId}/students/{studentId}/reserve-release` | `reserveVisitRelease` | `pickup_staff` | 400 `IDEMPOTENCY_KEY_MISSING`/malformed; 403 `CROSS_SCHOOL_DENIED`,`ROLE_DENIED`; 404 `NOT_FOUND`; 409 `MODE_NOT_ENHANCED`,`STALE_EPOCH`,`VISIT_SESSION_MISMATCH`,`VISIT_DISASSOCIATED`,`VISIT_MISMATCH`,`DELEGATION_DATE_MISMATCH` (delegate only, after VISIT_MISMATCH),`GRANT_REVOKED`,`ALREADY_CONSUMED`,`IDEMPOTENCY_KEY_REUSE`; 422 `VALIDATION` |
| `POST /release-reservations/{reservationId}/commit-consumption` | `commitReservation` | `pickup_staff` | 400; 403; 404 `RESERVATION_UNKNOWN`; 409 `MODE_NOT_ENHANCED`,`RESERVATION_EXPIRED`,`ALREADY_CONSUMED`,`RESERVATION_VISIT_MISSING`,`VISIT_SESSION_MISMATCH`,`VISIT_DISASSOCIATED`,`VISIT_MISMATCH`,`DELEGATION_DATE_MISMATCH`,`GRANT_REVOKED`,`VERSION_CONFLICT`,`IDEMPOTENCY_KEY_REUSE`; 422 `VALIDATION` |
| `reserveDelegationRelease`, `commitDelegationConsumption` (existing) | — | unchanged | 409 `VISIT_MISMATCH` now also covers D4/NF-1 (recorded visit_party delegate ≠ this delegation) |
| `authorizeHandoff` (existing) | — | unchanged | committed consumption of either party type; D3/NF-2 recheck → 403 `AUTHORIZATION_INVALID` |
All codes already exist in cloud-api (`MODE_NOT_ENHANCED`, `STALE_EPOCH`, `RESERVATION_EXPIRED`, `GRANT_REVOKED` are existing protocol decision codes). No new codes. New schemas: `ReserveVisitReleaseRequest` (no party field), `ReserveVisitReleaseResponse`, `CommitReservationRequest` (`{}`), `CommitReservationResponse` — `partyType` only, never `guardianUserId` (D7); `delegationState` null for a guardian.

## Answers to TASK-P2-088 A–F
- **A (OpenAPI):** routes, schemas and codes added in this task (table above).
- **B (guardian `authorizationRevision`):** ignored for a guardian party; Backend stores 0. Contract says "Ignored for a guardian party (stored 0)". Backend currently stores the sent value (`revision = requestRevision ?? 0`, a32397a `authorizationProtocolService.ts:948`) → **Backend fix:** always store 0 for a guardian.
- **C (refusal audits): DISCREPANCY for Chandra — not resolved here.**
  - Proposal says refusals are audited:
    - `docs/architecture/ENHANCED_GUARDIAN_RESERVE_COMMIT_PROPOSAL.md:84` — "`release.reserve` (entity `release_reservation`, outcome ok/refused+code), `release.commit` (outcome, `release_commit_id`), `release.commit_refused`, and handoff `release.authorize` refusals due to NF-2 recheck."
    - same file `:80` — after-commit restriction "…the committed reservation remains (no auto-void) and is recorded in audit."
    - same file `:102` — D9 "(a) leave committed reservation, audit only".
  - Existing "refusal writes nothing" rule:
    - `packages/contracts/openapi/openapi.yaml:947` (authorizeHandoff R-1, P2-086a) "Nothing is written; no delegation is consumed here."; `:997` (authorizeHandoff 409 NOT_ASSOCIATED) "Nothing is written."
    - `packages/contracts/openapi/openapi.yaml:1235` (guardian-arrival 409) "Nothing is written on any 409."
    - `packages/contracts/openapi/openapi.yaml:2425` and `:2432` (reserveDelegationRelease) "A rejection writes nothing."
    - `services/cloud-api/src/services/authorizationProtocolService.ts:684` (main) "Rejection writes nothing (no consume, no releaseCommitId, reservation/grant unchanged)."
    - Backend a32397a `authorizationProtocolService.ts:884` "any refusal writes nothing." and `:1001` "Any refusal writes nothing."
    - Tests enforcing it by counting `audit_event`: `tests/acceptance/p2-085/handoff-r1-r2.test.ts:55`, `services/cloud-api/test/security-fixes-p2-086.test.ts:40`.
  - **Interim:** as Backend built it — success audits only (`release.reserve`, `release.commit`), no refusal rows. OpenAPI stays neutral. §8 not edited.
- **D (pre-0018 sql.js file):** a sql.js file created before 0018 keeps `delegation_id NOT NULL`; a guardian reserve there fails closed (constraint error, nothing written). Acceptable for local synthetic. The proposal's "rebuild-table pattern used before" (§4, S-A row) does not exist in the codebase. **The demo needs a freshly migrated (0018) database** before the guardian path can be shown.
- **E (code order):** confirmed — `DELEGATION_DATE_MISMATCH` (delegate party only) is checked after the party is resolved, i.e. after `VISIT_MISMATCH`, unlike the delegation route. Documented on the new route.
- **F (replay):** an idempotent replay must return `replay: true` (existing convention: main `authorizationProtocolService.ts:502` and `:617`, `services/cloud-api/src/services/idempotency.ts:43`). Backend's route-level replay (`beginIdempotent` → stored body) returns the original `replay: false` → **Backend fix**.

## Backend fixes needed (P2-088)
1. Replay: on a route-level Idempotency-Key replay of `reserveVisitRelease` / `commitReservation`, return `replay: true` (e.g. set `replay` on the stored body when replaying). Service-level reserve replay already returns true.
2. Guardian party: store `authorization_revision = 0` regardless of the request value.
3. No change for C until Chandra decides.

## Other items for Chandra (could change D1–D9 behaviour)
1. **C above** (refusal audits vs nothing-written) — D8/D9/§8 wording.
2. **D4 changes existing delegation-route behaviour:** two QA acceptance tests now fail by design (`tests/acceptance/p2-080/guardian-arrival-qa.test.ts` C4; `tests/acceptance/parent-enhanced/t17-t23-protocol.test.ts` T21) because a guardian arrival no longer lets staff reserve on a delegation (that was NF-1). QA owns the update; confirm D4 intent.
3. **§6 code list was incomplete:** Backend also returns `MODE_NOT_ENHANCED`, `STALE_EPOCH`, `RESERVATION_EXPIRED`, `VALIDATION` (422) and 404 for non-uuid ids on the new routes. These are existing codes; I published them as built. No decision needed unless Chandra objects.
4. **Q3/F-2 interaction:** a QR overwrite of a guardian visit_party row (still allowed, Q3 open) invalidates an open guardian reservation at commit (409 `VISIT_MISMATCH`). Consistent with §7; flagged because Q3 is undecided.
Still separate and open: Q1–Q4, Q2, C1, R-3 wording / P2-083a OPEN-2, OPEN-A, P2-086a OPEN-2/3.

## Files
- `packages/contracts/openapi/openapi.yaml`
- `packages/contracts/scripts/validate-schemas.mjs` (P2-088c block, 5 tests)
- 17 fixtures in `packages/contracts/fixtures/responses/` (`reserve-visit-release*`, `commit-reservation*`, `guardian-reserve-commit.*.error.json`)
- `docs/architecture/ARCHITECTURE_STATUS.md`

## Tests
packages/contracts `npm test`: before 160/0; after 165/0 (+5 P2-088c).

## QA P2-088q ambiguities
Sources: `task/P2-088q-qa` `evidence/handoffs/TASK-P2-088q.md` (QA tested Backend `3487425`); Backend latest `e4899f6` (includes Q-B revision 0 and Q-F replay:true fixes) read via `git show`. All three fail closed and write nothing. Decisions stay inside approved D1–D9; no behaviour widening. Proposal not edited.

| # | Observed | Decision | Rationale (one line) | Backend change |
|---|---|---|---|---|
| AMB-1 | 2nd reserve on a consumed grant via `/delegations/{id}/reserve-release` → 409 `VISIT_MISMATCH` | **Keep `VISIT_MISMATCH`** | Visit binding + recorded-party match (`assertEnhancedVisitBinding`, e4899f6 `authorizationProtocolService.ts:540`) runs before the grant decision (`decideReserve`, `:549`), matching the documented order on main (`openapi.yaml` reserveDelegationRelease "…`VISIT_MISMATCH` ((a), (b), then (c)), then the existing protocol decisions (mode, epoch, grant state)") and the P2-086a pattern (association before authorization); a consumed delegation is no longer an active recorded party. | None — OpenAPI documents current behaviour. |
| AMB-2 | Guardian reservation committed via `/delegations/{id}/commit-consumption` → 409 `DELEGATION_MISMATCH` | **Keep `DELEGATION_MISMATCH`, document it** | Not in OpenAPI or `packages/domain`, but an existing cloud-api code since P2-004 (`1c03f3c`; main `authorizationProtocolService.ts:638` "Reservation does not belong to delegation") for exactly this case (reservation's `delegation_id` ≠ path; a guardian reservation has null); switching to `VISIT_MISMATCH` would change long-standing delegate-vs-delegate behaviour and conflate it with family/visit binding. | None — OpenAPI now lists it on `commitDelegationConsumption` 409. |
| AMB-3 | Other-school session/visit on the new reserve route → 404 `NOT_FOUND` "Session not found" | **Keep 404 `NOT_FOUND`** | Established convention: school-scoped lookups return opaque 404 for another school's resource (delegation reserve `loadDelegation` → 404 `NOT_FOUND`; guardian-arrival 404 "unknown visit or student"); 403 `CROSS_SCHOOL_DENIED` is only the membership check on `X-School-Id`, which still runs first. No change to existence-disclosure behaviour, so nothing to flag. | None — OpenAPI documents it. |

### Differences from proposal §6 (not edited; for the record)
- `ENHANCED_GUARDIAN_RESERVE_COMMIT_PROPOSAL.md:69` "already committed for (session, student, visit) | 409 `ALREADY_CONSUMED`" — still true on the party-neutral routes and for a second commit; on the delegation **reserve** route a consumed grant surfaces earlier as `VISIT_MISMATCH` (AMB-1).
- §6 has no row for a cross-route commit; `DELEGATION_MISMATCH` (AMB-2) is an existing code, not a new one, so "Only possible new code: `PARTY_MISMATCH` (D5)" still holds.
- `:72` "role | 403 `ROLE_DENIED` / `CROSS_SCHOOL_DENIED`" — correct for actor role/membership; a resource in another school is 404 `NOT_FOUND` (AMB-3).

### Other QA finding (not an ambiguity; Backend)
- QA Q1 fails on PGlite/TCP pg: the party-neutral reserve returns `expiresAt` as a JS `Date.toString()` instead of ISO 8601 (contract `format: date-time`); sql.js and the delegation route are ISO. Backend should normalise to ISO on the new route's response/replay builder (e4899f6 `authorizationProtocolService.ts:868` in `visitReserveResponse`, `expiresAt: String(r.expires_at)`). Not changed here.

### Tests
packages/contracts: before 165/0; after 169/0 (+4). The worktree's shared `node_modules` symlink target (`/workspace/rideguard/node_modules`) is missing after the box restart; validation was run from a temp copy at `/tmp/p2088c-val` with `node_modules` linked read-only to `/workspace/rideguard-wt-qa-p2088q/node_modules`. No worktree or shared environment changed.
