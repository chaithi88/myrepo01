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
