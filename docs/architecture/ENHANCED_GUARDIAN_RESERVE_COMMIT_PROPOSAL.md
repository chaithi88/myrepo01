# Enhanced guardian reserve/commit path (no delegation) — proposal

- **Status:** APPROVED D1-D9 as recommended by Chandra, Oct 16 2026 9:37 AM CT; implementation is DEFERRED until the current wave passes QA P2-085 and the demo refresh. No OpenAPI, product, migration or test change in this docs commit.
- **Task:** TASK-P2-087 (Architect). Writing this proposal was approved by Chandra on 2026-10-16 at 9:12 AM CT, **as reported by Coordinator**.
- **Resolves (approved; implement deferred to P2-088):** P2-086a OPEN-1 / P2-086s OPEN-1. Also addresses Security NF-1 and NF-2.
- **Scope:** local synthetic, Enhanced only. Standard mode unchanged (C1 open). RG-016 and SEC-004 stay open.
- **Base read:** authored against main `03c8cdc`; P2-086/P2-086s later merged to main (`0b689d5` board). Proposal tip `84a334e` merged docs-only.

## 1. Problem (grounded)
- Reserve/commit exist only under a delegation: `POST /v1/delegations/:delegationId/reserve-release` and `/commit-consumption` (`register.ts` ~1381/1419), role `pickup_staff` (`RELEASE_COMMIT_ROLES`). `reserveRelease` loads the grant first → 404 without one.
- `release_reservation.delegation_id UUID NOT NULL` (`database/schema.sql`; migration 0004). Consumption is recorded on `delegation.state='consumed'` + `consumption_release_commit_id`; `release_reservation.release_commit_id` is unique where set.
- Guardian arrival (P2-076/077, ADR-012 Option A) writes `visit_party(guardian_user_id, …)` with an XOR check against `delegation_id` and a unique `(visit_id, student_id)`. Family match (c1) accepts an eligible guardian row (`assertVisitFamilyMatch`, `guardianEligibility`).
- P2-086 R-1 fix: Enhanced handoff requires `findCommittedConsumption` — a reservation with `release_commit_id` joined to a **consumed delegation**. A delegation-less guardian therefore cannot complete an Enhanced handoff (P2-086s OPEN-1: arrival 200 → reserve 404 → commit 404 RESERVATION_UNKNOWN → handoff 403 AUTHORIZATION_INVALID).
- The RG-016 proposal intended this path (`RG016_GUARDIAN_ARRIVAL_PROPOSAL.md` :9, :86, :88, :94–97, :113).

### Security findings (quoted exactly from `evidence/handoffs/TASK-P2-086s-security-recheck.md`, branch `task/P2-086s-security-recheck` @ `c057b0f`)
> **NF-1 (medium) — guardian arrival lets staff consume an unrelated delegate's grant.** OPEN-1b: guardian G arrives (c1 satisfied), then reserve + commit on an active delegation created by a different guardian, whose delegate never presented a QR → 200/200, handoff 200, that delegation becomes `consumed`. The family match (`authorizationProtocolService.ts:164-190`) is satisfied by any eligible party for the student, not by the party tied to the delegation being consumed. Effect: a delegate's one-time grant is spent, and the release is attributed to that delegation. This is also the only way a delegation-less guardian "gets through" today (Backend handoff TASK-P2-086.md OPEN-1). Any fix depends on OPEN-1.

> **NF-2 (medium, may be by design) — restriction after commit isn't rechecked at handoff.** R3-x: delegate QR → reserve → commit, then creator restricted → verified handoff **200**. `findCommittedConsumption` (`dismissalService.ts:426-452`) doesn't re-run `guardianEligibility`. The window is commit→handoff. Whether commit is the final authority point is for Chandra/Architect.

## 2. Invariants (non-negotiable in every option)
1. Arrival alone never grants authority; a committed consumption is still required for Enhanced handoff.
2. The consumed party must be the **recorded visit_party party** (NF-1): guardian path binds to `visit_party.guardian_user_id`; delegate path binds to `visit_party.delegation_id` = the delegation being consumed.
3. One committed consumption per (session, student, visit) and per dismissal; no double commit.

> **Amendment note (P2-120a, Chandra decision 15, 2026-11-07, as recorded by Coordinator; annotated, original invariant 3 kept).** Enforcement is stricter as built (P2-115b) and now decided: at most one release per student per school date, across sessions; at most one active session per school+date. Original sentence retained for history.
4. No GPS, geofence or hardware signal; no QR bypass (delegates still need QR validate); Standard unchanged.
5. Fail closed; generic messages; no restriction detail.

## 3. Routes
| Option | Shape | Pros | Cons |
|---|---|---|---|
| **R-A (recommended)** | New party-neutral routes `POST /visits/{visitId}/students/{studentId}/reserve-release` and `POST /release-reservations/{reservationId}/commit-consumption`; party taken from the recorded `visit_party` row (guardian or delegate). Existing delegation routes stay and are constrained by invariant 2. | One path for both parties; party never client-chosen (closes NF-1 by construction); natural home for later delegate migration | Two ways to reserve for delegates during transition |
| R-B | Guardian-variant routes `POST /visits/{visitId}/guardian-reserve-release` + `/guardian-commit-consumption` | Smallest blast radius; delegate path untouched | Duplicated protocol logic; two code paths to keep in lockstep |
| R-C | Overload existing `/delegations/{id}/…` with a sentinel/guardian id | No new routes | Semantically wrong; 404 behavior and auditing get muddled. Not recommended |

Roles unchanged: `pickup_staff` (`RELEASE_COMMIT_ROLES`). Guardians never call these routes.

## 4. Schema
| Option | Change | Migration safety | Existing rows |
|---|---|---|---|
| **S-A (recommended)** | `release_reservation`: `delegation_id` → nullable; add `guardian_user_id UUID NULL REFERENCES app_user(id)`; add `visit_party_id UUID NULL REFERENCES visit_party(id)`; `CHECK ((delegation_id IS NOT NULL) <> (guardian_user_id IS NOT NULL))`; partial unique index on `(session_id, student_id, visit_id) WHERE release_commit_id IS NOT NULL`. Mirrors `visit_party_exactly_one_party`. | Additive migration 0018: `ALTER COLUMN DROP NOT NULL` + `ADD COLUMN` nullable + `ADD CONSTRAINT … NOT VALID` then `VALIDATE` (pg); sql.js/PGlite via rebuild-table pattern used before. No data rewrite. | All existing rows have `delegation_id` set, `guardian_user_id` null → satisfy XOR. `visit_party_id` backfill optional (null allowed for legacy). |
| S-B | New `release_party_ref(reservation_id PK/FK, party_kind, delegation_id, guardian_user_id, visit_party_id)` holding the party; `release_reservation.delegation_id` still has to become nullable (or be dropped) for guardian rows | Same nullability change as S-A plus a new table and a join in every reserve/commit/handoff query (larger refactor) | Backfill one ref row per existing reservation |
| S-C | Synthetic "self-delegation" row per guardian pickup | No schema change | Pollutes delegation semantics, audit and parent UI; consumes a fake grant. Not recommended |

Guardian consumption record: there is no grant row to mark consumed. Under S-A the consumption **is** the reservation's `release_commit_id` (+ the unique index). Optionally add a `release_commit` table later; not needed for this path.

## 5. Contract sketch (not applied to OpenAPI)
```yaml
# POST /visits/{visitId}/students/{studentId}/reserve-release   (R-A)
ReserveVisitReleaseRequest:   { sessionId, authorizationRevision?, edgeEpoch }   # additionalProperties: false
ReserveVisitReleaseResponse:  { reservationId, partyType: guardian|delegate, delegationId|null,
                                studentId, visitId, sessionId, edgeEpoch, expiresAt,
                                releaseCommitId|null, replay }        # guardianUserId not echoed (D7)
# POST /release-reservations/{reservationId}/commit-consumption
CommitReservationRequest:     { }                                     # Idempotency-Key header
CommitReservationResponse:    { releaseCommitId, reservationId, partyType, delegationId|null,
                                studentId, visitId, delegationState: consumed|null, replay,
                                staffAlertRecommended }
```
`AuthorizeHandoffRequest` unchanged; `delegationId` stays optional and must match when sent. Handoff finds a committed reservation for (session, student, visit) of **either** party type.

## 6. Error codes (reuse; one optional new)
| Case | Code |
|---|---|
| no/ineligible arriving party, party not linked, restricted guardian | 409 `VISIT_MISMATCH` (existing family-match code) |
| visit in another session | 409 `VISIT_SESSION_MISMATCH` |
| disassociated visit | 409 `VISIT_DISASSOCIATED` |
| reservation unknown | 404 `RESERVATION_UNKNOWN` |
| reservation without visit (legacy) | 409 `RESERVATION_VISIT_MISSING` |
| already committed for (session, student, visit) | 409 `ALREADY_CONSUMED` |
| delegate path: delegation not the recorded party (NF-1) | 409 `VISIT_MISMATCH` (recommended) or new 409 `PARTY_MISMATCH` (D5) |
| handoff without committed consumption / party no longer eligible (NF-2) | 403 `AUTHORIZATION_INVALID` |
| role | 403 `ROLE_DENIED` / `CROSS_SCHOOL_DENIED` |
| delegate dates | 409 `DELEGATION_DATE_MISMATCH` (delegate only) |
Only possible new code: `PARTY_MISMATCH` (D5).

## 7. Races
- **Delegate vs guardian concurrent reserve.** `visit_party` is unique per (visit, student), so only one party is recorded; reserve reads that row and binds `visit_party_id`. Two reservations may exist; **commit** is serialized by the partial unique index on committed (session, student, visit): the loser gets 409 `ALREADY_CONSUMED`, writes nothing, and a delegate grant is not consumed. Commit re-reads `visit_party` in-tx and requires `visit_party_id` still current.
- **visit_party conflict.** Guardian arrival after a delegate QR row (or vice versa) is 409 `VISIT_PARTY_CONFLICT` (P2-076). If Q3/F-2 lets QR overwrite a guardian row, any open guardian reservation becomes invalid at commit (party changed → `VISIT_MISMATCH`).
- **Double commit.** Idempotency-Key replay returns the original commit; a different key on a committed reservation → 409 `ALREADY_CONSUMED`. Also addresses the low R1-j pg mis-code (losing commit should be `ALREADY_CONSUMED`, not `VISIT_MISMATCH`).
- **Restriction mid-flow.** `guardianEligibility` is rechecked at reserve, in the commit tx, and (per D3) at handoff. Restricted before commit → commit 409 `VISIT_MISMATCH`, nothing written. Restricted after commit → handoff 403 `AUTHORIZATION_INVALID` if D3 = recheck; the committed reservation remains (no auto-void) and is recorded in audit.
- **Expiry.** Uncommitted reservations expire (TTL 30 s default); expired reservation cannot commit.

## 8. Audit
Insert `audit_event` (existing table) for: `release.reserve` (entity `release_reservation`, outcome ok/refused+code), `release.commit` (outcome, `release_commit_id`), `release.commit_refused`, and handoff `release.authorize` refusals due to NF-2 recheck. Fields: actor_id, actor_role, school, entity id, party type, `visit_party_id`, request_id, state_version. No restriction detail. Optional outbox event `release.committed` (no payload schema yet → D8).

## 9. NF-1 and NF-2
- **NF-1:** reserve and commit bind to the `visit_party` row: guardian path consumes only for `visit_party.guardian_user_id` (no delegation consumed); delegate path requires `visit_party.delegation_id = :delegationId`. A guardian arrival can no longer spend a delegate's grant. Applies to existing delegation routes too (D4).
- **NF-2:** handoff re-runs `guardianEligibility` for the committed party (guardian, or delegation creator) before release (D3).

## 10. Rollout (if accepted)
Contract task (OpenAPI + fixtures) → Backend (migration 0018, routes, handoff lookup over both party types, NF-1/NF-2) → QA acceptance → Security re-check. Synthetic only.

## Decisions for Chandra
1. **D1 — Allow a guardian-only Enhanced path at all?** (a) Yes, as designed; (b) No: Enhanced in-person guardians must use a delegation; (c) staff override only via exception flow. **Recommend (a)** — matches RG-016 proposal :86/:94–97.
2. **D2 — Route shape.** (a) R-A party-neutral; (b) R-B guardian variants; (c) R-C overload. **Recommend (a).**
3. **D3 — NF-2: is commit the final authority point?** (a) Recheck eligibility at handoff (refuse 403 if party now restricted/expired); (b) commit is final. **Recommend (a)** (fail closed; small cost).
4. **D4 — NF-1 on existing delegation routes.** (a) Require the consumed delegation to be the recorded visit_party delegate (QR-validated); (b) leave existing routes unchanged until R-A replaces them. **Recommend (a).**
5. **D5 — Code for party mismatch.** (a) reuse 409 `VISIT_MISMATCH`; (b) new 409 `PARTY_MISMATCH`. **Recommend (a)** (no new code; opaque).
6. **D6 — Schema.** (a) S-A nullable `delegation_id` + `guardian_user_id` XOR + `visit_party_id`; (b) S-B party-ref table; (c) S-C self-delegation. **Recommend (a).**
7. **D7 — Response identity.** (a) return `partyType` only; (b) also echo `guardianUserId`. **Recommend (a)** (staff already know who; less data).
8. **D8 — Events.** (a) audit only now; (b) also an outbox `release.committed` event with a new payload schema. **Recommend (a)**; revisit with RCC needs.
9. **D9 — After-commit restriction cleanup.** (a) leave committed reservation, audit only; (b) auto-void it. **Recommend (a)** (no silent state change; handoff refusal suffices with D3a).
P2-076-Q1–Q4, Q2 (restriction values), C1 and R-3 wording remain separate and open.
