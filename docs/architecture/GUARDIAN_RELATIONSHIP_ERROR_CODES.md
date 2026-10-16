# Guardian relationship error codes (TASK-P2-084a)

**Status:** contract decision (Architect), local synthetic. Not an ADR. RG-016 / SEC-004 open.

| Code | HTTP | Meaning | Status |
|---|---|---|---|
| `RELATIONSHIP_REQUIRED` | 403 | Guardian has no eligible link to the student: no active row, all rows expired, or (on reads) restricted — indistinguishable by design | **Canonical** for every guardian route |
| `RELATIONSHIP_DENIED` | 403 | Same meaning | **Deprecated alias.** Backend still emits it on `getPickupPlan`, `listPickupPlanChangeRequests`, `createPickupPlanChangeRequest` until aligned. Clients must treat it exactly like `RELATIONSHIP_REQUIRED`. Never used in new contracts or examples. |
| `PICKUP_RESTRICTED` | 409 | Restricted guardian on a write (plan-change create, guardian cancel, delegation create) | Unchanged (P2-083a) |
| `PERMISSION_DENIED` | 403 | Linked, but the needed permission is on no active row | Unchanged |

Restricted = any active row with non-empty `restriction_ref` (current implementation definition; Q2 OPEN).

## Why RELATIONSHIP_REQUIRED
- Already the contract code on `cancelPickupPlanChangeRequest` (P2-029, `PICKUP_PLAN_CHANGE_SEMANTICS.md`), and what Backend returns for `createDelegation`, `listPickupPlans?studentId` and guardian cancel (Backend already translates DENIED → REQUIRED there).
- Security evidence (SEC-012) cites it for cross-family delegation denial.
- `RELATIONSHIP_DENIED` entered the contract only in P2-083a and is emitted from one helper (`requireActiveRelationship`), so aligning it is a two-line Backend change; the reverse would touch three code sites, a frozen P2-029 contract and more tests.
- Reuses an existing code; no new code invented.
