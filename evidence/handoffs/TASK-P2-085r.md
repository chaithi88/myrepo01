# TASK-P2-085r — RCC: NOT_ASSOCIATED (P2-086 R-2) mapping + real-API expectations

Base: main 696b45c. Branch: task/P2-085r-rcc-not-associated. Local only, no push. No server code changed.

## Cause
P2-086 (R-2) runs the association check before VISIT_DISASSOCIATED at POST /v1/dismissals/{id}/handoff
(server: 409 NOT_ASSOCIATED "Student is not associated with the active visit", dismissalService.ts).
Two realapi/p2048c tests set up visits without a visit_student row, so they now got NOT_ASSOCIATED.

## Changes (apps/rcc + evidence only)
- src/lib/serverCodes.ts: added NOT_ASSOCIATED copy; added to NON_CONFLICT_409 (a refusal, not a version conflict). VISIT_DISASSOCIATED copy kept unchanged.
- realapi/p2048c.realapi.test.ts: VISIT_DISASSOCIATED and normal-handoff tests now insert visit_student so they still test what they say; new real-API test: visit not carrying the student -> 409 NOT_ASSOCIATED, not a HandoffVisitDisassociatedError, mapped message, dismissal unchanged.
- src/lib/p2085rNotAssociated.test.ts: unit tests for the mapping.

Message: `NOT_ASSOCIATED: This student is not associated with that visit in this session, so the handoff was refused. Nothing changed. Refresh to see the current state.` (server message appended in parentheses).

## Results
tsc clean; RCC build green; vitest 219/219 (24 files); real-API 40/40 (p2044 12, p2048c 10, p2048h 11, p2070b 7).
Logs: evidence/test-runs/2026-10-16-p2-085r-rcc-not-associated/.
Unchanged: no ports 4000/5173, no guardian-arrival UI, userOakRcc untouched, RG-016 and SEC-004 open.
