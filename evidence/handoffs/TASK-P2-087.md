# TASK-P2-087 — APPROVED: Enhanced guardian reserve/commit (no delegation)

- **Base:** authored on main `03c8cdc`. Branch `task/P2-087-guardian-reserve-proposal` tip `84a334e`. Merged docs-only onto main after P2-086 board `0b689d5`. Local only: no remotes, nothing pushed. Synthetic only.
- **Proposal write approval:** Chandra approved writing this proposal 2026-10-16 9:12 AM CT, as reported by Coordinator.
- **Decision:** Chandra APPROVED D1–D9 as recommended, Oct 16 2026 9:37 AM CT. Implementation DEFERRED until the current wave passes QA P2-085 and the demo refresh (tracked as P2-088).
- **Scope:** docs/architecture + this handoff only. No OpenAPI, product, migration, test or fixture change.
- **Doc:** `docs/architecture/ENHANCED_GUARDIAN_RESERVE_COMMIT_PROPOSAL.md` (status APPROVED D1-D9; implement deferred).

## Sources
main: `authorizationProtocolService.ts` (reserveRelease, commitConsumption, assertVisitFamilyMatch), `register.ts` reserve/commit routes, `roles.ts` RELEASE_COMMIT_ROLES, `database/schema.sql` (release_reservation, visit_party, delegation, audit_event), migrations 0004/0016/0017, OpenAPI reserve/commit/handoff, P2-076/076b/077 docs, P2-086a codes.
P2-086 / P2-086s are now on main (merged before this board commit). NF-1/NF-2 quoted from Security P2-086s evidence.

## Recommendation (approved as D1–D9)
Party-neutral reserve/commit routes keyed by visit+student (R-A), with the party taken from the recorded `visit_party` row; `release_reservation.delegation_id` nullable + `guardian_user_id` with XOR + `visit_party_id`, and a partial unique index on committed (session, student, visit) (S-A); reuse existing codes; recheck eligibility at reserve, commit and handoff (NF-2); bind consumption to the recorded party on all routes (NF-1).

## Decisions (Chandra APPROVED as recommended)
D1 allow guardian-only path; D2 route shape R-A; D3 NF-2 handoff recheck; D4 NF-1 on existing delegation routes; D5 party-mismatch reuse VISIT_MISMATCH; D6 schema S-A; D7 party type only (no guardian ID); D8 audit log only; D9 keep reservation + audit (no auto-void).

## Tests
packages/contracts `npm test`: 160/160 before and after (no contract change).

## Open / unchanged
C1, R-3 wording, Q1–Q4, Q2, RF-5/OPEN-A, P2-086a OPEN-2/3. Implementation = P2-088 (blocked until wave complete). RG-016 and SEC-004 stay open.
