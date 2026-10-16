# TASK-P2-076 — Guardian arrival contracts (RG-016 Option A, ADR-012)

**Owner:** RG Architect. **For:** RG Backend, RG Teacher (via RG Coordinator).
**Authorization:** Chandra approved Option A of `docs/architecture/RG016_GUARDIAN_ARRIVAL_PROPOSAL.md` as written (~9:30 PM CT 2026-10-15; overrides earlier reject). Local synthetic only (D02). Contracts/docs/evidence only — no product code, no push. RG-016 and SEC-004 stay **open**.
**Branch:** `task/P2-076-guardian-arrival-contracts` off main `3d079ac`. Tip: see `git log -1` (reported to Coordinator).

## Route
`POST /v1/visits/{visitId}/guardian-arrival` (yaml path `/visits/{visitId}/guardian-arrival`), operationId `confirmGuardianArrival`, header `X-School-Id`.
- Body `GuardianArrivalRequest`: `{ studentId: uuid, guardianUserId: uuid }`, `additionalProperties: false`.
- Roles: `pickup_staff` | `enhanced_verifier` at the visit's school (= `QR_VALIDATE_ROLES`). All others 403 `ROLE_DENIED` (incl. `rcc_operator`, `school_admin`, `exception_operator`, `classroom_staff`, guardian, delegate, device_adapter). Multi-role actors confirm through these roles; server stamps `actorRole`.
- Server derives school, session, `visit_student`, active `guardian_student_relationship`; clients send no school/session/party/source.
- 200 `GuardianArrivalResponse`: `visitParty {id, visitId, studentId, guardianUserId, delegationId: null, recordedAt, actorId, actorRole, source?: 'checkpoint_confirm'}`, `created` (false on idempotent repeat), and const-false `grantsPickupAuthority`, `confirmsHandoff`, `clearsHolds`, `authorizesExit`, `marksCollected`.

## Codes (check order: role → school → visit/session → student link → disassociation → guardian link → restriction → existing row)
| Status | Code | When | New? |
|---|---|---|---|
| 403 | ROLE_DENIED | not pickup_staff/enhanced_verifier | existing |
| 403 | CROSS_SCHOOL_DENIED | visit/student/guardian at another school | existing |
| 404 | NOT_FOUND | unknown visit/student | existing |
| 409 | SESSION_CLOSED | session closed | existing |
| 409 | INVALID_TRANSITION | visit terminal (stale) | existing |
| 409 | VISIT_MISMATCH | no visit_student row, or no active guardian relationship | existing |
| 409 | VISIT_DISASSOCIATED | visit disassociated (no re-link) | existing |
| 409 | PICKUP_RESTRICTED | restriction_ref / no pickup permission; no restrictionDetail (E1) | **new** |
| 409 | VISIT_PARTY_CONFLICT | different party already recorded; existing row kept | **new** |
| 200 | — | same guardian again: existing row, nothing written | — |
| 400/413/422 | VALIDATION / PAYLOAD_TOO_LARGE / VALIDATION | malformed / >1 MiB / bad or extra fields | existing |
Nothing is written on any error.

## Backend
- Implement the guardian `visit_party` write (guardian_user_id set, delegation_id null), audit every successful write (actor, role, visit, student, guardian, time). Recommended additive columns `source` (`qr_validate`|`checkpoint_confirm`) and `actor_role`; `source` is optional in the response until added.
- Enhanced reserve/commit: a guardian row satisfies (c1) only; every other precondition unchanged; commit re-checks in-transaction. Handoff preconditions unchanged (holds still block).
- No QR bypass: delegates remain QR validate only. Do not change `recordDelegateVisitParty` overwrite behavior (Q3 open). Event `visit.party_recorded` deferred.

## Teacher
- Checkpoint UI can later call this route: "Confirm guardian present" on Enhanced visit cards, listing linked active guardians (name only); confirmed state "verification still required before handoff"; restricted → "See office" with no detail. Holds stay visible and unaffected. No ParentView "I'm here" write.

## Still open for Chandra (not settled by the approval)
- Q1 in-person identity check practice.
- Q2 which permissions / `restriction_ref` values count as restricted pickup.
- Q3 should QR validate stop overwriting a guardian row (return VISIT_PARTY_CONFLICT)?
- Q4 who may correct a mistaken confirmation.

## Follow-up (FYI, not done here)
- **P2-xxx (proposed):** Parent P2-069 needs a contracts addition for a **school timezone on the delegate pass** so QR expiry isn't computed in device timezone only. Not implemented in P2-076.

## Evidence
`npm test -w @rideguard/contracts` → passed=140 failed=0 (6 new P2-076 checks, 11 fixtures `fixtures/responses/guardian-arrival*.json`). Files: openapi.yaml, validate-schemas.mjs, DECISIONS.md (ADR-012), ARCHITECTURE_STATUS.md, RG016_GUARDIAN_ARRIVAL_PROPOSAL.md (status Accepted), RG016_SESSION_CLOSE_AND_RESOLUTIONS.md.
