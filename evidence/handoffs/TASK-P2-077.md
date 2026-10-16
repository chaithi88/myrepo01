# TASK-P2-077 — Guardian arrival (RG-016 Option A, ADR-012)

- **Base:** main `8f653439a9babc10ca979939c4475e38dd89c8a6` (P2-076 at `6a75120`, P2-076b at `7515762`). The work started on `a6110a4` and was rebased; a temporary merge of `33809f1` was dropped in the rebase.
- **Impl:** `6104a91` (P2-077). P2-077b follows as a separate commit (see TASK-P2-077b.md). Branch `task/P2-077-guardian-arrival`. Local only; not pushed.
- RG-016 and SEC-004 stay open. Synthetic only.

## Route
`POST /v1/visits/:visitId/guardian-arrival` (`confirmGuardianArrival`), `services/cloud-api/src/services/guardianArrivalService.ts`, registered in `routes/register.ts`.
- Roles: `pickup_staff` | `enhanced_verifier` (= QR_VALIDATE_ROLES); everything else is 403 `ROLE_DENIED`. A multi-role actor gets `actorRole` stamped with pickup_staff first, then enhanced_verifier.
- Body `{studentId, guardianUserId}`; any extra key (schoolId, sessionId, source, delegationId, restrictionDetail…), a missing field or a non-uuid → 422 `VALIDATION`.
- Check order follows the contract: role → school (visit, student, guardian) → visit/session → visit_student (+ dismissal not bound to another visit) → disassociation → active guardian relationship → restriction → existing row.
- Success: one guardian `visit_party` row (`delegation_id` NULL, `actor_id`, `actor_role`, `source='checkpoint_confirm'`, `recorded_at`) plus one `audit_event` (`guardian_arrival_confirm`, entity `visit_party`, after_state = visit/student/guardian/role/source, no detail). Both are in one transaction. Response = contract `GuardianArrivalResponse`, with the five flags constant false.
- Idempotent: the same guardian again → 200 `created:false`, existing row, nothing written. A different guardian or a delegate row → 409 `VISIT_PARTY_CONFLICT`, row kept. The in-transaction re-check and the unique-index race both map to the same outcomes.
- Restricted → 409 `PICKUP_RESTRICTED`, generic message, no restriction data.
- Arrival does not touch dismissals, holds, reservations, handoff or exit. The Enhanced family match (`assertVisitFamilyMatch`, c1) already accepts a guardian row with an active relationship; it is unchanged.
- **QR overwrite unchanged:** `recordDelegateVisitParty` is untouched. The only change in authorizationProtocolService.ts is `export` on `assertVisitStudentLink`. A test proves QR validate still replaces a guardian-arrival row with the delegate (Q3 open).
- No GPS/geofence/hardware, no QR bypass, no Idempotency-Key (the contract has none), no outbox event (deferred by the contract).

## Codes used (all from the contract)
ROLE_DENIED 403, CROSS_SCHOOL_DENIED 403, NOT_FOUND 404, SESSION_CLOSED 409, INVALID_TRANSITION 409 (exited/cancelled/pickup_resolved), VISIT_MISMATCH 409, VISIT_DISASSOCIATED 409, PICKUP_RESTRICTED 409 (new), VISIT_PARTY_CONFLICT 409 (new), VALIDATION 422. Global 400/413 are unchanged.

## Interpretations / contract notes
- "Restricted" = a non-empty `restriction_ref` on an active relationship. The contract also says "or lacks pickup permission", but no pickup-permission value exists in the synthetic model (perms are view_today / request_plan_change / create_delegation). Using permissions would block every guardian, so they are not used. Q2 is open; listed for Architect.
- Guardian "at another school" = the guardian has relationships only at other schools. An unknown or unlinked guardian → 409 VISIT_MISMATCH (the contract gives 404 only for visit/student).
- No conflicts with the contract.

## Migration (additive) `database/migrations/0017_p2_077_visit_party_source.sql`
```sql
ALTER TABLE visit_party ADD COLUMN IF NOT EXISTS actor_role TEXT;
ALTER TABLE visit_party ADD COLUMN IF NOT EXISTS source TEXT;
```
Parity: `database/schema.sql`, `database/sqlite/schema.sqlite.sql`, `sqlite-additive-columns.ts` (0017 entries), and the PGlite migration list. `actor_role` is needed because `visitParty.actorRole` is required by the contract; `source` is the contract's recommended optional column. QR-written rows leave both NULL. Not applied to the demo.

## Tests
`test/guardian-arrival-p2-077.test.ts`, 21 per driver (42):
- success
- enhanced_verifier and multi-role
- 7 role denies
- idempotent
- restricted (no detail)
- conflict (guardian, delegate)
- unlinked/expired/unknown guardian
- no visit_student
- cross-school (visit, student, guardian)
- closed session, terminal visits, disassociated
- validation (404/422)
- holds kept and handoff refused
- family-match unlock (reserve VISIT_MISMATCH → 200)
- QR overwrite regression

Each error case asserts nothing written (visit_party, audit, outbox, idempotency, dismissals, reservations).

| Run | sql.js | PGlite |
|---|---|---|
| New test pre-fix on base `a6110a4` (impl/migration/schema stashed) | 21 fail / 21 | 21 fail / 21 (42/42; the route did not exist) |
| Full cloud-api `npm test` on the final tip | see TASK-P2-077b.md | |

The QR regression test also fails pre-fix only because it calls the new route first; the overwrite itself is also covered by the existing P2-059b test, which still passes.
Apps: no RCC/teacher/parent code references visit_party or this route, so their unit tests are not affected and were not run.
Evidence: `evidence/test-runs/2026-10-15-p2-077/` (prefix + intermediate full runs on the pre-rebase branch; the final runs are in `-p2-077b/`).
