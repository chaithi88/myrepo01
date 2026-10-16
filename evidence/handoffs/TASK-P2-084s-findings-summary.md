# RideGuard restricted-guardian and release-path findings — summary for Chandra (P2-084s)

All results are from main **d4f4b38** (d4f4b38847324e5f6254566415a5c9ba89d7f86a), synthetic local data, sql.js and PGlite. Logs: `evidence/test-runs/2026-10-16-p2-084s-security-recheck/`. Nothing here is a production claim. **RG-016 and SEC-004 are NOT closed.**

| ID | What it was (plain language) | Severity | Workflow | Fix (task, commit, file:line) | Regression evidence on d4f4b38 | Status |
|----|------------------------------|----------|----------|-------------------------------|-------------------------------|--------|
| F-1 | A guardian restricted *after* staff confirmed their arrival could still unlock the Enhanced release. | Medium | Enhanced reserve/commit (guardian) | P2-081, tip 359459e (main b4fc7d1); authorizationProtocolService.ts:167 (guardianEligibility on visit_party guardian) | probe-p2081s-{sqljs,pglite}.log 12/12 | Fixed and verified **at reserve/commit only** — see R-1 |
| N-1 | (found in P2-081s) A delegate whose creating guardian was later restricted could still unlock the Enhanced release. | Medium | Enhanced reserve/commit (QR delegate) | P2-082, tip 04e16ea (main 4c8cfa6); authorizationProtocolService.ts:187 | probe-p2082s-*.log 17/17 | Fixed and verified **at reserve/commit only** — see R-1 |
| N-2 | Creator with one expired and one active link was wrongly treated as ineligible. | Low | Same | P2-082 (04e16ea); guardianEligibility guardianService.ts:~845-874 (all rows) | probe-p2082s-*.log | Fixed and verified |
| RF-1 | A restricted guardian could see their internal restriction reference in their relationships list. | Medium (privacy) | Parent app relationships / Today | P2-083, 05eea7a / tip 019955a; guardianService.ts:200-226 | probe-p2083s-*.log 14/14 | Fixed and verified |
| RF-2 | A restricted guardian could request or cancel pickup-plan changes; reads leaked differently from no-link. | Low–Medium | Pickup-plan changes | P2-083; requireActiveRelationship guardianService.ts:156-191, pickupPlanService.ts:220; reads now 403 RELATIONSHIP_REQUIRED (P2-084b a3e6aab) | probe-p2083s-*.log | Fixed and verified |
| RF-3 | A restricted guardian could create new delegations. | Low–Medium | Delegation create | P2-083; delegationService.ts:167-195 | probe-p2083s-*.log | Fixed and verified |
| RF-4 | Pickup-plan and delegation lists still showed a child to restricted or expired-link guardians. | Medium (privacy) | Parent app lists | P2-084, 75731c9 (merge 211c64f); guardianService.ts:880-897, pickupPlanService.ts:381-388, delegationService.ts:206-225 | probe-p2084s-*.log 6/6 | Fixed and verified |
| F-2 | Staff QR validation overwrites a guardian's recorded arrival row. | Low | Arrival / QR checkpoint | — | (unchanged) | **Parked** on Q3 |
| R-1 | **New.** The Enhanced staff handoff does not require the reserve/commit step at all. A verifier recording any person plus pickup staff can release the child, including a restricted guardian (F-1 case) or a restricted creator's delegate (N-1 case). | **High** | Enhanced handoff | — (dismissalService.ts:413-435) | probe-p2084s-release E1-E3 | **Open (code defect)** |
| R-2 | **New.** If a dismissal has no visit yet, the handoff accepts any visit at the school — even one that doesn't carry the child or is in another session. Both modes. | **High** | Standard + Enhanced handoff | — (dismissalService.ts:447 forces associatedWithVisit) | probe-p2084s-release S3, S4, E5 | **Open (code defect)** |
| R-3 | **New.** After a creator is restricted, the delegate's pass still says "eligible" and the staff QR check still says "valid". Nothing about the restriction leaks, but it misleads the staff member at the release point; in Standard that can lead to a release. | Medium | Delegate pass / staff QR check | — (claimPresentationService.ts:152-176; authorizationProtocolService.ts:419-443) | probe-p2084s-release D1 | **Open (code defect)** |
| C1 | **New.** In Standard mode the server never checks restriction or delegation at handoff; only staff stop a restricted guardian or delegate. | Medium | Standard handoff | — (dismissalService.ts:413) | probe-p2084s-release S1, S2, D1 | **Open — design gap, needs your decision** |
| RF-5 | A restricted creator can still read and revoke their own delegation by id. | Low | Delegation by id | — (delegationService.ts:231-249, :337) | probe-p2084s NOTE | Open (tied to Q2/Q3) |

Test counts on d4f4b38: cloud-api 723/723 sql.js and 723/723 PGlite; tsc clean; Teacher 99/99; parent-web 33/33; contracts 155/155; security model test 8/8. No migrations changed.

## Your open decisions
1. C1 — In Standard mode, should "current eligibility" (spec 18) include a per-person restriction or restricted-creator delegate the server already knows about, or does it stay staff procedure only?
2. Q1 in-person ID practice; Q2 which restriction values count; Q3 QR overwrite of a guardian row (F-2); Q4 who corrects a mistaken arrival.
3. Whether a restricted guardian's existing delegations should be voided, and whether they can still read/revoke them by id (RF-5).
4. What a delegate's pass should say after the creator is restricted (must not reveal the restriction).
5. Earlier items still with you: case-owner roles, Enhanced visit-ID requirement, owner change on resolved/closed, reason length cap, former-owner approval.

**RG-016 and SEC-004 are NOT closed.**
