# TASK-P2-087 — PROPOSAL: Enhanced guardian reserve/commit (no delegation)

- **Base:** latest main `03c8cdc`. Branch `task/P2-087-guardian-reserve-proposal`. Local only: no remotes, nothing pushed. Synthetic only.
- **Approval:** Chandra approved writing this proposal 2026-10-16 9:12 AM CT, as reported by Coordinator.
- **Scope:** docs/architecture + this handoff only. No OpenAPI, product, migration, test or fixture change.
- **Doc:** `docs/architecture/ENHANCED_GUARDIAN_RESERVE_COMMIT_PROPOSAL.md` (status PROPOSED). ARCHITECTURE_STATUS gets a one-line PROPOSED note.

## Sources
main: `authorizationProtocolService.ts` (reserveRelease, commitConsumption, assertVisitFamilyMatch), `register.ts` reserve/commit routes, `roles.ts` RELEASE_COMMIT_ROLES, `database/schema.sql` (release_reservation, visit_party, delegation, audit_event), migrations 0004/0016/0017, OpenAPI reserve/commit/handoff, P2-076/076b/077 docs, P2-086a codes.
Not on main (read via `git show`): Backend P2-086 `7b5e387` (`findCommittedConsumption`), Security P2-086s `c057b0f` (`TASK-P2-086s-security-recheck.md`, `TASK-P2-086s-findings-update.md`) — NF-1/NF-2 quoted verbatim from there. No NF-1/NF-2 exists under `docs/security/findings` on main.

## Recommendation (summary)
Party-neutral reserve/commit routes keyed by visit+student (R-A), with the party taken from the recorded `visit_party` row; `release_reservation.delegation_id` nullable + `guardian_user_id` with XOR + `visit_party_id`, and a partial unique index on committed (session, student, visit) (S-A); reuse existing codes; recheck eligibility at reserve, commit and handoff (NF-2); bind consumption to the recorded party on all routes (NF-1).

## Decisions for Chandra
D1 allow guardian-only path; D2 route shape; D3 NF-2 handoff recheck; D4 NF-1 on existing delegation routes; D5 party-mismatch code; D6 schema; D7 response identity; D8 events; D9 after-commit cleanup. Options and recommendations in the doc.

## Tests
packages/contracts `npm test`: 160/0 before and after (no contract change).

## Open / unchanged
C1, R-3 wording, Q1–Q4, Q2, RF-5/OPEN-A, P2-086a OPEN-2/3. RG-016 and SEC-004 stay open.
