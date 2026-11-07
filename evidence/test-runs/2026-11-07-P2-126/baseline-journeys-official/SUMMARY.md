# TASK-P2-091 e2e journey run

- Commit under test: `8b9363ee` (worktree HEAD `8b9363ee4e4882c8c7c9fe883b3400c02bcccb1b`)
- DB driver: pg (cloud-api /health persistence=pg)
- PostgreSQL: PostgreSQL 18.4 on x86_64-pc-linux-gnu on 127.0.0.1:55480
- cloud-api: http://127.0.0.1:45580 (AUTH_MODE=signed-synthetic, real HTTP)
- Teacher web: not started
- Started: 11/07/2026, 16:54:53 CST; ended: 11/07/2026, 16:54:58 CST
- Command: `node --import tsx tests/e2e-journeys/p2-091/main.ts --sha 8b9363ee --out evidence/test-runs/2026-11-07-P2-126/baseline-journeys-official --journeys J2,J2S,J3,J4,J6`
- Setup: ok
- DB isolation: one fresh DB per journey (all unique): rg_qa_p2091_j2_mw703yoy, rg_qa_p2091_j2s_mw703zlp, rg_qa_p2091_j3_mw7040fg, rg_qa_p2091_j4_mw70414t, rg_qa_p2091_j6_mw7041zn

## Totals

| passed | failed | skipped | not-run | total |
|---|---|---|---|---|
| 66 | 0 | 1 | 0 | 67 |

## passed (66)

| step | title | note |
|---|---|---|
| J2.01 | Parent creates delegation (guardian Avery) -> 201 active with claim link | specs/09 parent delegation; OpenAPI createDelegation |
| J2.02 | Delegation DTO date formats match OpenAPI (schoolDate=date; windowStart/windowEnd/createdAt=date-time) | OpenAPI Delegation schema formats |
| J2.03 | Delegate claim resolves (public) -> eligible; presentation issued after approve-access | specs/09 Delegate web claim; OpenAPI getClaim |
| J2.04 | Teacher-side QR validate (enhanced_verifier) -> 200 valid, NOT consumed | specs/05 validate is read-only; OpenAPI validateQrPresentation |
| J2.05 | AUTHORIZATION: reserve on visit route -> 200 partyType delegate with this delegationId | TASK-P2-088c party-neutral reserve; Proposal §5 |
| J2.06 | COMMIT: -> 200 delegationState consumed; delegation now consumed | specs/05 consumption at commit; Proposal §6 |
| J2.06R | NEGATIVE (verification for the wrong authorization context): after commit, a verification on this visit with authorizationRevision != the committed delegate reservation revision; handoff naming it -> 403 DRIVER_VERIFICATION_REQUIRED, nothing written | TASK-P2-101 NF-10 ("for a delegate party verification.authorization_revision = the committed reservation's revision ... Otherwise 403 DRIVER_VERIFICATION_REQUIRED"); TASK-P2-091s NF-10 (a); specs/03:41; specs/13 INV-04 |
| J2.07 | Teacher verification AFTER the commit (enhanced_verifier, product endpoint, authorizationRevision from validate) -> 201 | specs/05; OpenAPI recordDriverVerification; TASK-P2-101 NF-10 order (commit party, then verify, then handoff) |
| J2.08 | HANDOFF (electronic) with delegationId -> 200 release_authorized | OpenAPI authorizeHandoff P2-086a R-1 (committed delegate consumption for student+visit is sufficient) |
| J2.09 | PHYSICAL HANDOFF -> 200 handed_over | OpenAPI confirmPhysicalHandoff |
| J2.10 | Parent reads: delegation consumed (list) + Today handed_over | specs/09 ParentView |
| J2.11 | Delegate surface: claim outcome consumed; consumed QR no longer validates | specs/05 single-use QR; specs/09 Delegate web |
| J2.12 | Teacher + RCC reads agree with Parent (state, version, releaseCommitId) | specs/13 cross-surface consistency |
| J2S.00 | Stage Riley: RCC visit -> batch lock/stage -> Teacher acknowledge -> ready_for_pickup | specs/03 Standard/Enhanced staging states; OpenAPI createVisit/batches/acknowledge-staging/ready |
| J2S.00b | Teacher (classroom_staff) cannot record a driver verification -> 403 ROLE_DENIED | specs/18 role matrix (enhanced_verifier only) |
| J2S.01 | Parent creates delegation (guardian Avery) -> 201 active with claim link | specs/09 parent delegation; OpenAPI createDelegation |
| J2S.02 | Delegation DTO date formats match OpenAPI (schoolDate=date; windowStart/windowEnd/createdAt=date-time) | OpenAPI Delegation schema formats |
| J2S.03 | Delegate claim resolves (public) -> eligible; presentation issued after approve-access | specs/09 Delegate web claim; OpenAPI getClaim |
| J2S.04 | Teacher-side QR validate (enhanced_verifier) -> 200 valid, NOT consumed | specs/05 validate is read-only; OpenAPI validateQrPresentation |
| J2S.05 | AUTHORIZATION: reserve on visit route -> 200 partyType delegate with this delegationId | TASK-P2-088c party-neutral reserve; Proposal §5 |
| J2S.06 | COMMIT: -> 200 delegationState consumed; delegation now consumed | specs/05 consumption at commit; Proposal §6 |
| J2S.06R | NEGATIVE (verification for the wrong authorization context): after commit, a verification on this visit with authorizationRevision != the committed delegate reservation revision; handoff naming it -> 403 DRIVER_VERIFICATION_REQUIRED, nothing written | TASK-P2-101 NF-10 ("for a delegate party verification.authorization_revision = the committed reservation's revision ... Otherwise 403 DRIVER_VERIFICATION_REQUIRED"); TASK-P2-091s NF-10 (a); specs/03:41; specs/13 INV-04 |
| J2S.07 | Teacher verification AFTER the commit (enhanced_verifier, product endpoint, authorizationRevision from validate) -> 201 | specs/05; OpenAPI recordDriverVerification; TASK-P2-101 NF-10 order (commit party, then verify, then handoff) |
| J2S.07b | NEGATIVE (no active authorized_driver row for Riley): verified + committed delegate handoff -> 403 AUTHORIZATION_INVALID, nothing written | OpenAPI authorizeHandoff P2-097b "Authorized-driver row (Enhanced, as built)": "requires an active authorized_driver row for the dismissal's student at this school ... Missing -> 403 AUTHORIZATION_INVALID" |
| J2S.07c | Fixture: create an ACTIVE authorized_driver row for Riley (no API writes it) | OpenAPI authorizeHandoff P2-097b ("no API writes it (seed only)") — documented harness fixture |
| J2S.08 | HANDOFF (electronic) with delegationId -> 200 release_authorized | OpenAPI authorizeHandoff P2-086a R-1 (committed delegate consumption for student+visit is sufficient) |
| J2S.09 | PHYSICAL HANDOFF -> 200 handed_over | OpenAPI confirmPhysicalHandoff |
| J2S.10 | Parent reads: delegation consumed (list) + Today handed_over | specs/09 ParentView |
| J2S.11 | Delegate surface: claim outcome consumed; consumed QR no longer validates | specs/05 single-use QR; specs/09 Delegate web |
| J2S.12 | Teacher + RCC reads agree with Parent (state, version, releaseCommitId) | specs/13 cross-surface consistency |
| J3.01 | BEFORE reads: guardian plan detail + Parent Today pickup method + staff queue | OpenAPI getPickupPlan; specs/09 |
| J3.02 | Create bus change request -> 201 pending_school_review; response plan unchanged | OpenAPI createPickupPlanChangeRequest (bus -> pending_school_review, live plan not mutated) |
| J3.03 | During pending: plan detail still equals BEFORE; request listed for guardian and staff | OpenAPI listPickupPlanChangeRequests / listSchoolPickupPlanChangeRequests |
| J3.04 | Boundaries: rcc_operator cancel 403 ROLE_DENIED; other (restricted) guardian 403 NOT_REQUEST_OWNER/RELATIONSHIP_REQUIRED/PERMISSION_DENIED or 409 PICKUP_RESTRICTED; Pine admin-school 404 | OpenAPI cancel "Who" + 403/404 descriptions |
| J3.05 | Stale expectedVersion -> 409 STALE_VERSION, nothing written | OpenAPI cancel concurrency (CAS on version) |
| J3.06 | Guardian cancels own pending request -> 200 cancelled; plan in response = BEFORE; reason kept, cancelReason stored, decidedBy = guardian | OpenAPI cancel transitions + audit fields |
| J3.07 | Idempotency: same key + same body -> 200 replay; same key + different body -> 409 IDEMPOTENCY_CONFLICT | OpenAPI cancel ("Same Idempotency-Key + same body replays 200"; reuse with different body IDEMPOTENCY_CONFLICT) |
| J3.08 | Terminal: cancel again -> 409 ALREADY_DECIDED; admin decide(approve) after cancel -> 409 ALREADY_DECIDED, plan not applied | OpenAPI cancel/decide (first writer wins) |
| J3.09 | AFTER reads: plan detail identical to BEFORE (planId, method, version, window); Parent Today method unchanged; staff history shows cancelled | OpenAPI cancel ("Live pickup_plan.method is unchanged ... never applied"); specs/09 |
| J3.10 | Change-request DTO createdAt/decidedAt are ISO date-time | OpenAPI PickupPlanChangeRequest (createdAt/decidedAt format date-time, UTC) |
| J4.01 | school_admin creates + starts a Standard session (next CT day) -> 201 draft, then started | OpenAPI createSession/startSession |
| J4.02 | RCC opens an exception on that session (no owner) -> 201 open, secondaryReviewerRequired | OpenAPI createException; P2-059a |
| J4.03 | eligible-owners lists only school_admin/exception_operator holders (not pickup-only, not userOakRcc) | P2-059a eligible owners |
| J4.04 | Owner -> pickup_staff user -> 422 OWNER_NOT_ELIGIBLE; userOakRcc -> 422 OWNER_NOT_ELIGIBLE; case unchanged | P2-059a (OWNER_NOT_ELIGIBLE; userOakRcc not eligible) |
| J4.05 | Owner route by rcc_operator -> 403 ROLE_DENIED (owner change is admin/exception_operator only) | P2-059a owner route roles |
| J4.06 | school_admin grants exception_operator to the verifier via POST /v1/memberships (throwaway DB) -> 200; eligible-owners now lists them | OpenAPI createMembership (VERSION_REQUIRED pattern); P2-059a |
| J4.07 | Admin assigns owner = exception_operator -> 200 (grants nothing); same owner again -> 409 OWNER_UNCHANGED | P2-059a (grantsRoles/grantsReleaseAuthority false; OWNER_UNCHANGED) |
| J4.08 | Secondary review: proposal (owner/exception_operator) 201 authorizesResolution false; self-approval 403 SELF_APPROVAL_FORBIDDEN; classroom_staff 403 ROLE_DENIED | OpenAPI resolution-proposals / secondary-approvals (B1) |
| J4.09 | Independent approval by school_admin -> 201 valid; secondary-review approvedForCurrentRevision true, authorizesResolution false | OpenAPI secondary-approvals/secondary-review |
| J4.10 | Ownership change invalidates the approval (row kept, valid false) | P2-059a "Any ownership change invalidates ... approvals ... stay in history as invalidated" |
| J4.11 | Close refusals: rcc_operator 403 ROLE_DENIED; no expectedVersion 409 VERSION_REQUIRED; no ack 409 ACKNOWLEDGEMENT_INCOMPLETE; session unchanged | OpenAPI closeSession (role, version, acknowledgements) |
| J4.12 | Close with acknowledgement -> 200 closed; immutable report; case stays open; holds not cleared | OpenAPI closeSession (acknowledgement effects; result) |
| J4.13 | After close: owner change 409 SESSION_CLOSED; second close 409 ALREADY_CLOSED | P2-059a SESSION_CLOSED; OpenAPI closeSession ALREADY_CLOSED |
| J4.14 | Reopen: rcc 403 ROLE_DENIED; admin 200 reopened with consts (no replay/restore/handoff change; report unchanged) | OpenAPI reopenSession consts |
| J4.15 | Reopen again -> 409 NOT_CLOSED; second close -> 200 with a NEW closureReportId | OpenAPI reopen NOT_CLOSED; close of reopened session inserts another report |
| J4.16 | Enhanced session with a ready student cannot close -> 409 DISPOSITION_INCOMPLETE\|RECONCILIATION_INCOMPLETE; unchanged | OpenAPI closeSession preconditions |
| J4.17 | Cross-school: Pine RCC with X-School-Id Oak -> 403 CROSS_SCHOOL_DENIED; with Pine header on Oak session snapshot -> 404; Oak visit reserve -> 404 NOT_FOUND | specs/12 tenant isolation; AMB-3/P2-088c cross-school reserve 404 |
| J4.18 | Role boundaries: guardian snapshot 403; classroom_staff reserve 403 ROLE_DENIED; guardian handoff 403; pickup_staff audit-events 403 | specs/18 role matrix; OpenAPI ROLE_DENIED |
| J6.01 | school_admin creates + starts a STANDARD session (next CT day) | OpenAPI createSession/startSession |
| J6.02 | Stage Jordan (visit -> batch lock/stage -> Teacher acknowledge -> ready_for_pickup) | specs/03; OpenAPI createVisit/batches/acknowledge-staging/ready |
| J6.03 | Stage Riley on a second visit (for association check) | specs/03 |
| J6.04 | Handoff Jordan under Riley's visit -> 409 NOT_ASSOCIATED, nothing written | OpenAPI authorizeHandoff P2-086a R-2 |
| J6.05 | HANDOFF (Standard, eligible recorded guardian, no verification/reservation) -> 200 release_authorized | OpenAPI authorizeHandoff (Standard current recorded-party checks, no mandatory ID/QR); specs/03 |
| J6.06 | PHYSICAL HANDOFF -> 200 handed_over | OpenAPI confirmPhysicalHandoff |
| J6.07 | Consistent reads: Parent Today (schoolDate) handed_over; Teacher list/snapshot = RCC snapshot; Riley still ready | specs/08/09/07/13 |
| J6.08 | Standard session exposes no Enhanced reservation: reserve-release on Standard -> 409 MODE_NOT_ENHANCED | OpenAPI reserveVisitRelease 409 MODE_NOT_ENHANCED; Proposal scope (Enhanced only) |

## failed (0)

_none_

## skipped (1)

| step | title | note |
|---|---|---|
| J4.19 | Pickup-only actor retains a HELD student | OPEN-RETAIN-HELD (awaiting Chandra) |

## not-run (0)

_none_

## Per journey

- J2: db `rg_qa_p2091_j2_mw703yoy`, API log `logs/api-J2.txt`, 11/07/2026, 16:54:53 CST → 11/07/2026, 16:54:54 CST
- J2S: db `rg_qa_p2091_j2s_mw703zlp`, API log `logs/api-J2S.txt`, 11/07/2026, 16:54:54 CST → 11/07/2026, 16:54:55 CST
- J3: db `rg_qa_p2091_j3_mw7040fg`, API log `logs/api-J3.txt`, 11/07/2026, 16:54:55 CST → 11/07/2026, 16:54:56 CST
- J4: db `rg_qa_p2091_j4_mw70414t`, API log `logs/api-J4.txt`, 11/07/2026, 16:54:56 CST → 11/07/2026, 16:54:57 CST
- J6: db `rg_qa_p2091_j6_mw7041zn`, API log `logs/api-J6.txt`, 11/07/2026, 16:54:57 CST → 11/07/2026, 16:54:58 CST

## Evidence

- `results.json` (machine-readable, all steps)
- `http-bodies.jsonl` (every request/response; tokens redacted)
- `logs/api-*.txt` (cloud-api stdout/stderr per journey)
- `logs/migrate.txt` (real infra/tcp-postgres/migrate.mjs output per journey DB; strict, nothing swallowed)
- `logs/teacher-web.txt`, `logs/browser-J1B.txt`, `screens/J1B-*.png`, `logs/browser-J2B.txt`, `screens/J2B-*.png` (Teacher UI journeys)
