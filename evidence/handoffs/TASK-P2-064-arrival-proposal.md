# TASK-P2-064 — Guardian arrival decision proposal

- Branch: `task/P2-064-arrival-proposal` (local only, not pushed)
- Base: main `86e6093`
- Proposal commit: `d3bf0c1`
- Doc: `docs/architecture/RG016_GUARDIAN_ARRIVAL_PROPOSAL.md`
- Scope: docs/evidence only. No OpenAPI, schema, contracts or product code changes. RG-016 and SEC-004 stay open.

## Summary
Recommends Option A, a staff-confirmed checkpoint. On-site `pickup_staff` or `enhanced_verifier` at the visit's school confirm a linked guardian is present for a student on a visit. The server re-derives school, session, visit_student, active guardian relationship, disassociation and restriction, then writes a guardian `visit_party` row (existing table). The row only satisfies the P2-059c family-match (c1) input: no authority, no reserve/commit, no handoff, no hold bypass. Parent self-report never writes `visit_party`. Delegates keep the QR validate path, with no QR bypass. Proposed new codes: `PICKUP_RESTRICTED` and `VISIT_PARTY_CONFLICT`; everything else reuses existing codes. 14 acceptance criteria, Oak worked example (Avery Quinn / Jordan Quinn / Oak Enhanced Verifier), 4 open questions.

## Decision ask (Chandra)
Approve Option A / approve with edits / reject (blank in doc §8).
