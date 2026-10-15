# TASK-P2-059c — error codes (Architect, chosen; contract commit follows)

Local synthetic only. Verified against cloud-api on main 3b391d8 and OpenAPI. No existing date code exists, so DELEGATION_DATE_MISMATCH is the only new code.

| Code | HTTP | Route(s) | Condition |
|---|---|---|---|
| VISIT_REQUIRED | 422 | POST /delegations/{id}/reserve-release | visitId missing or null (P2-059a, unchanged) |
| VISIT_MISMATCH | 409 | reserve-release, commit-consumption (also existing handoff use) | school/session/visit_student/dismissal-visit check fails, OR family match fails: the visit isn't proven to be a party of a guardian with an active guardian_student_relationship to the student or of an active delegation for that student. No vehicle-based match. |
| DELEGATION_DATE_MISMATCH | 409 (NEW) | reserve-release, commit-consumption | delegation.school_date != dismissal_session.school_date. 409, not 422: stored state of two resources, like VISIT_SESSION_MISMATCH. Rejection writes nothing. |
| RESERVATION_VISIT_MISSING | 409 | commit-consumption | reservation has no visit_id (P2-059a, unchanged) |
| VISIT_DISASSOCIATED | 409 | handoff, confirm-physical-handoff, reserve-release, commit-consumption, batch create/stage/authorize-exit | visit has a recorded disassociation (unchanged) |
| SECONDARY_APPROVAL_STALE | 409 | POST /exceptions/{id}/resolve | approvals invalidated by ANY ownership change, including the first assignment (valid=false, invalidatedAt set) |
| OWNER_NOT_ELIGIBLE | 422 | POST /exceptions/{id}/owner | owner not an active school_admin/exception_operator at the school (unchanged) |
| OWNER_NOT_STAFF | 422 | POST /exceptions (ownerUserId) | existing owner-at-create code, eligibility same rule (unchanged) |
| ALREADY_RESOLVED / SESSION_CLOSED / OWNER_UNCHANGED | 409 | POST /exceptions/{id}/owner | unchanged from P2-059a |
| (none: 200 []) | 200 | GET /exceptions/{id}/eligible-owners | case resolved, or its session status is `closed` (reopened is not closed) returns an empty list, not 409 |
| VALIDATION | 422 | every request `reason` (owner assign, hold, retain, create/resolve exception, reopen session, memberships, delegation revoke, invitation decide, pickup-plan change create/decide/cancel, visit resolve) and retain `safeDisposition` | value longer than 500 characters (500 is accepted) |
| VERSION_CONFLICT | 409 | dismissal transitions (acknowledge-staging, ready, hold, retain, handoff, confirm-physical-handoff), batch transitions | stale expectedVersion detected in the pre-check, before the transaction |
| STALE_VERSION | 409 | same routes | in-transaction compare-and-swap lost; state still allows the command |
| INVALID_TRANSITION | 409 | same routes | in-transaction re-read shows a state the command can't run from |
| RESPONSIBLE_STAFF_INVALID | 422 | POST /dismissals/{id}/retain (and hold) | named staff not active staff at the school (NOT CROSS_SCHOOL_DENIED) |

Recommendation (docs only, no server change): clients treat VERSION_CONFLICT and STALE_VERSION identically (refetch and retry); a future change should merge VERSION_CONFLICT into STALE_VERSION. Keep INVALID_TRANSITION separate.
