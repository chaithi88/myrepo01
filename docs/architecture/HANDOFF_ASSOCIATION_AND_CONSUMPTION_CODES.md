# Handoff association and consumption codes (TASK-P2-086a)

**Status:** contract code selection for Backend P2-086 (Security P2-084s R-1, R-2). Local synthetic. Not an ADR, not new product policy. RG-016 / SEC-004 open.

## Codes on `POST /dismissals/{dismissalId}/handoff` (authorizeHandoff)
| Code | HTTP | When | Source |
|---|---|---|---|
| `NOT_ASSOCIATED` | 409 | `visitId` not associated with the dismissal: visit in another session, no `visit_student` (visit, student), or dismissal bound to a different visit (A vs B) | domain guard `studentDismissal.ts` (spec 03:17); status fixed here |
| `VISIT_DISASSOCIATED` | 409 | visit has a recorded disassociation (P2-048a) | unchanged |
| `AUTHORIZATION_INVALID` | 403 | Enhanced: no committed consumption (`release_reservation.release_commit_id` set) for (student, visit), or `delegationId` is not the consumed delegation | domain guard; unchanged status |
| `NOT_FOUND` | 404 | dismissal or visit not in school | unchanged |

## How they differ
- **`NOT_ASSOCIATED`** — the *dismissal transition's* association guard: this visit is not the one this student's dismissal can be released to. Used on the handoff routes only.
- **`VISIT_MISMATCH`** — the *Enhanced authorization protocol and guardian arrival* code (reserve-release, commit-consumption, guardian-arrival; P2-059a/059c, Chandra-approved, frozen). Unchanged there. No longer used by authorizeHandoff.
- **`VISIT_DISASSOCIATED`** — the visit itself has been disassociated (a recorded event), regardless of which student.

## Rationale (one line each)
1. R-1 → `AUTHORIZATION_INVALID` 403: the existing domain code for "Enhanced lacks current per-student authorization", already asserted by acceptance/security tests; no new code; INVALID_TRANSITION would wrongly signal a state-machine state problem.
2. R-2 A/B → `NOT_ASSOCIATED`: one code for every association failure at handoff is simpler than splitting A/B (VISIT_MISMATCH) from null-visit cases; authorizeHandoff's contract never listed VISIT_MISMATCH, so nothing frozen changes; matches QA.
3. `NOT_ASSOCIATED` → 409: it depends on stored visit/dismissal state (sibling of VISIT_MISMATCH, VISIT_DISASSOCIATED, RESERVATION_VISIT_MISSING, all 409), not on who the actor is; cloud-api currently maps it to 403 (unreachable today), so moving it costs nothing.

Known asymmetry (accepted): a dismissal bound to visit A gets `VISIT_MISMATCH` at reserve/commit but `NOT_ASSOCIATED` at handoff — different route families, each internally consistent.
