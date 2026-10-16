# TASK-P2-084s — Security re-check of RF-4 + final restricted-guardian regression + release-path review

- Reviewed hash: **d4f4b38847324e5f6254566415a5c9ba89d7f86a** (main; P2-084 merge 211c64f + P2-084a + P2-084b). Side note: an earlier pass on 2175aa9 gave identical RF-4 results (`evidence/test-runs/2026-10-16-p2-084s-security-recheck/side-note-2175aa9/`), not the reported result.
- Branch: `task/P2-084s-security-recheck` (worktree /workspace/rideguard-wt-security-p2084s). Not pushed.
- Commits: owned-path docs/test commit a67bb63 (AB-PD-01 → RELATIONSHIP_REQUIRED); evidence commit = this one.
- Synthetic/local only. No G1. No product code changed. sql.js + PGlite in-memory, sequential. Demo 5432 / rideguard_cloud untouched.
- **RG-016 and SEC-004 are NOT closed.** SEC-004.md unchanged.

## Results (both drivers identical)
| # | Item | Result | Evidence / refs |
|---|------|--------|-----------------|
| 1 | List endpoints filter (listPickupPlans, listDelegations, with/without ?studentId): restricted, expired-only, active+restricted (both orders) omitted; expired+active (both orders) shown; shape byte-identical to never-linked | **PASS** | pickupPlanService.ts:381-388, delegationService.ts:206-225, guardianService.ts:880-897 (eligibleStudentIds); probe-p2084s-{sqljs,pglite}.log tests 1-3 |
| 2 | ?studentId for restricted/expired child | **PASS** plans: 403 RELATIONSHIP_REQUIRED, body = never-linked (keys/code/message). Delegations: 200 `{"delegations":[]}` = never-linked (no 403 by design; opaque) | pickupPlanService.ts:383-385; delegationService.ts:216-224 |
| 3 | No writes (full before/after snapshots, 13 tables incl. relationship/plan/delegation) | **PASS** changed=[] on every call | probe-p2084s logs |
| 4 | Other any-row relationship reads | see list below; 1 low guardian-facing (by-id delegation) | grep in migration-and-diff-check / below |
| 5 | Controls: eligible sees plans+delegations; restrict hides; lift restores; delegation rows untouched | **PASS** [1,200,1,1]→[0,403,0,0]→[1,200,1,1] | probe-p2084s test 5 |
| 5 | Regression probes P2-083s 14/14, P2-082s 17/17 (N-1/N-2), P2-081s 12/12 (F-1), P2-079s 19/19 | **PASS** both drivers | probe-p20{83,82,81,79}s-*.log |
| 5 | cloud-api 723/723 sql.js, 723/723 PGlite (sequential); tsc exit 0; teacher-web 99/99; parent-web 33/33; contracts 155/155; tests/security/parent-delegate-authz 8/8 | **PASS** | npm-test-*.log etc. |
| 5 | Migrations additive | **PASS** none changed 4c272ce..d4f4b38 | migration-and-diff-check.log |
| — | RELATIONSHIP_DENIED leftovers | cloud-api emits none (only comment guardianService.ts:148). **Stale docs (Architect):** openapi.yaml:1844-1845 and :1885 "Backend emits it here until aligned"; GUARDIAN_RELATIONSHIP_ERROR_CODES.md:8 "Backend still emits it"; ARCHITECTURE_STATUS.md:46 "until Backend aligns". Owned docs fixed in a67bb63. | migration-and-diff-check.log |
| C1 | Standard authorize-release ignores restriction/delegation | **CONFIRMED — DESIGN GAP, medium** (see below) | probe-p2084s-release S1, S2, D1 |
| C2 | Enhanced release vs reserve/commit | **BYPASS — DEFECT, HIGH (R-1)**; plus association bypass **DEFECT, HIGH (R-2)** both modes | probe-p2084s-release E1-E3, E5, S3, S4 |
| C3 | Delegate pass/QR still "eligible/valid" after creator restricted | **DEFECT, medium (R-3)**; no leak | probe-p2084s-release D1 |

### Item 4 — remaining any-row relationship reads
- delegationService.ts:231-249 `getDelegation` (and `revokeDelegation` :337) creator-scoped, no eligibility: restricted/expired creator gets 200 with studentId (probe NOTE). **Low**, = Architect OPEN-A (Chandra Q2/Q3).
- guardianArrivalService.ts:165-169 cross-school school list from any row — staff route, only selects the error step. Info.
- guardianService.ts:415-420 invitation "existing active relationship" ignores restriction — staff/admin, intended. Info.
- importService.ts:455-460, 898-903 — staff import reconciliation, active rows only. Info.

### C1 — Standard authorize-release (dismissalService.ts:413)
`let authorizationValid = mode === 'STANDARD';` — Standard checks no person, restriction, visit_party or delegation. Probe: guardian arrived then restricted (S1), delegate of restricted creator with QR visit_party (S2), valid QR of restricted creator (D1) → handoff 200 and confirm-physical-handoff 200 (handed_over).
Spec basis that Standard is staff-verified for the person: PRD-002 (01:10) "Mandatory driver identity verification is not added to Standard."; 03:17 "Standard omits mandatory driver verification but still enforces student holds and association rules."; 08:16 "Pickup staff ... confirms the actual handoff under school procedure"; 13:15 INV-05; ADR-012 Non-goals "Standard unchanged".
Counter-basis: 18:23 "Standard still checks current eligibility and student holds but does not require verificationId."; 03:17 handoff requires "eligible under the approved school policy"; 03:51 "custody restriction ... create typed exceptions"; 03:22 restrictions resolved by school admin.
Classification: **DESIGN GAP** (no person identity in the Standard request; spec does not define whether "current eligibility" covers a per-person restriction or server-known restricted visit_party/delegation). Severity **medium** (custody outcome rests entirely on staff procedure). Not downgraded; no policy proposed — Chandra decision.

### C2 — Enhanced release vs reserve/commit
Guards: dismissalService.ts:413-435 (driverVerified = any driver_verification on the visit :424-427 or matching id :417-421; authorizationValid = any active `authorized_driver` row for the student :429-434); domain studentDismissal.ts:75-118 (hold, associated, ready, driverVerified, authorizationValid). **No read of release_reservation or delegation consumption anywhere in authorizeRelease/confirmPhysicalHandoff** (authorizationProtocolService.ts touches student_dismissal only to read visit_id :127). verificationService.ts:61 accepts any driverPersonId (not matched to authorized_driver).
- E1 no reserve, verification of arbitrary person → handoff 200 → handed_over; reservations 0→0. **Bypass.**
- E2 F-1 case (guardian arrived then restricted) → handoff 200. E3 N-1 case: reserve 409 VISIT_MISMATCH, but handoff 200; delegation stays active/unconsumed. **F-1 and N-1 fixes are bypassed at the handoff route.**
- Stale/released/other-visit reservation: irrelevant — reservations are never consulted. E4 verificationId from another visit → 403 DRIVER_VERIFICATION_REQUIRED (guard holds). E6 unknown/foreign visit → 404 VISIT_NOT_FOUND, no write (getVisitScoped school-scoped). No direct transition route other than /handoff.
- **R-1 DEFECT HIGH**: Enhanced handoff does not require a committed consumption (spec 05:17 "Serialize authorization consumption through the protocol below"; 18:23; DECISIONS.md:80; RG016 proposal :88 "a committed consumption where Enhanced applies"). Requires two staff roles acting (verifier + pickup staff), but the server lets them release a restricted guardian or restricted-creator delegate.
- **R-2 DEFECT HIGH**: dismissalService.ts:447 forces `associatedWithVisit: true`; when dismissal.visit_id is NULL (:403 only checks a non-null mismatch) the student is released to any visit at the school — one not carrying the student (S3, E5) or in another session (S4). Defeats domain NOT_ASSOCIATED guard (studentDismissal.ts:83-89; spec 03:17).

### C3 — delegate pass (claimPresentationService.ts:152-176; authorizationProtocolService.ts:419-443)
After creator restricted: GET /v1/claims/:token → outcome "eligible" (unchanged), staff QR validate → valid:true and writes delegate visit_party. No restriction detail leaked. Impact: misleads delegate and the staff member at the release point; Enhanced reserve still refuses (N-1) but R-1 lets handoff proceed; in Standard a valid QR followed by handoff releases (D1). **R-3 DEFECT medium.** Delegate-facing wording is a Chandra decision (must stay non-leaking).

## Open list
Code defects (Backend):
1. R-1 HIGH — Enhanced handoff not bound to reserve/commit (dismissalService.ts:413-435).
2. R-2 HIGH — association forced true (dismissalService.ts:447), both modes.
3. R-3 MEDIUM — QR validate / claim outcome ignore creator eligibility.
4. RF-5 LOW — getDelegation/revokeDelegation by id for restricted/expired creator (OPEN-A).
5. Doc LOW (Architect) — stale RELATIONSHIP_DENIED "still emits" text (openapi.yaml:1844, :1885; GUARDIAN_RELATIONSHIP_ERROR_CODES.md:8; ARCHITECTURE_STATUS.md:46).
6. Latent notes carried from earlier rechecks (detached async tx scope, pg VISIT_ALREADY_BATCHED 500, lock disassociation, unaudited plain resolve, obs d).
Chandra decisions: C1 Standard per-person eligibility; Q1 in-person ID practice; Q2 which restriction values count; Q3 QR overwrite of guardian row (F-2); Q4 correcting a mistaken arrival; restricted creator's own delegations by id / voiding; delegate-pass wording after restriction.

RG-016 and SEC-004 are **NOT closed**.
