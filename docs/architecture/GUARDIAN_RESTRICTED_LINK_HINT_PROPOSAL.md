# Proposal: optional "See office" hint for restricted links on guardian-facing surfaces

- **Status:** PROPOSED. Not implemented. Not accepted. Needs Chandra.
- **Task:** P2-083a (Architect), following Backend P2-083 RF-1 (merged `2911034`).
- **Scope:** local synthetic, Standard/Enhanced. Contract design only.

## Current behavior (unchanged, normative)
Guardian-facing surfaces (`GET /relationships`, `GET /parent/today`) **omit** a student whose link is restricted. Current implementation definition (P2-083 `guardianEligibility`): a guardian is restricted for a student when any active `guardian_student_relationship` row has a non-empty `restriction_ref`. Which restriction values should count is OPEN (Q2). `restrictionRef` is null-only on `GuardianRelationship`. Plan reads return 403 `RELATIONSHIP_REQUIRED` (canonical since P2-084a; `RELATIONSHIP_DENIED` deprecated alias); writes return 409 `PICKUP_RESTRICTED`.

## Problem
Omission is fail-closed but silent: a guardian sees a child vanish with no cue to contact the school. The seed link name `synthetic-restricted-visibility` with `view_today` suggests some visibility may have been intended.

## Options (none chosen)
- **A. Keep omission** (status quo). No leak, no support cue.
- **B. Additive entry with opaque hint:** list the student with `status: restricted` (new enum value) or a separate `displayHint: "See office"`; no permissions, no ids beyond `studentId`/`studentDisplayName`, no restriction detail or ref. All actions still refused (409/403).
- **C. Aggregate cue only:** a response-level `officeContactSuggested: boolean`, without naming the student.

## Risks to weigh
- B reveals to a restricted party that the child is enrolled and linked (may be the very thing a custody restriction protects). Depends on Q2 (what a restriction forbids).
- Adding an enum value is breaking for strict clients (parent-web types `status` as a closed union).
- Must stay consistent with staff "See office" (P2-076b `EligibleGuardian`), which is staff-only.

## If accepted later
New contract task: schema change, positive/negative fixtures (no ref/detail), parent-web copy review, Security re-check. Until then the negative fixture `relationship-list.see-office-hint.invalid.json` keeps the hint out.
