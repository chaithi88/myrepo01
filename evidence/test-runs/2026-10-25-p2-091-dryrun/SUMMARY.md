# TASK-P2-091 e2e journey run

- Commit under test: `bb8cf15f6833144037621264b6784adee8751c56` (worktree HEAD `bb8cf15f6833144037621264b6784adee8751c56`)
- DB driver: pg (cloud-api /health persistence=pg)
- PostgreSQL: PostgreSQL 18.4 on x86_64-pc-linux-gnu on 127.0.0.1:55480
- cloud-api: http://127.0.0.1:4185 (AUTH_MODE=signed-synthetic, real HTTP)
- Teacher web: http://localhost:3185 (next dev, NEXT_PUBLIC_API_BASE_URL=http://127.0.0.1:4185); browser {"channel":"chrome","version":"155.0.8059.84","display":":12","headless":false,"teacherBase":"http://localhost:3185"}
- Started: 10/25/2026, 15:28:36 CDT; ended: 10/25/2026, 15:29:05 CDT
- Command: `bash tests/e2e-journeys/p2-091/run-p2091.sh bb8cf15`
- Setup: ok
- DB isolation: one fresh DB per journey (all unique): rg_qa_p2091_j1_mvoa5rt1, rg_qa_p2091_j1b_mvoa5t4q, rg_qa_p2091_j2_mvoa604s, rg_qa_p2091_j2b_mvoa61ck, rg_qa_p2091_j2s_mvoa64x8, rg_qa_p2091_j3_mvoa667g, rg_qa_p2091_j4_mvoa67d8, rg_qa_p2091_j4d_mvoa68ng, rg_qa_p2091_j5_mvoa69ss, rg_qa_p2091_j5r_mvoa6ayb, rg_qa_p2091_j6_mvoa6c43, rg_qa_p2091_j7_mvoa6czl

## Totals

| passed | failed | skipped | not-run | total |
|---|---|---|---|---|
| 119 | 4 | 4 | 0 | 127 |

## passed (119)

| step | title | note |
|---|---|---|
| J1.00 | Precondition: Enhanced session, Jordan ready_for_pickup on the seeded visit; fixture: ACTIVE authorized_driver row for Jordan; NO driver verification on the visit (seed row removed) | specs/03 dismissal states; seed fixture; OpenAPI authorizeHandoff P2-097b "Authorized-driver row (Enhanced, as built)" (seed-only row) |
| J1.01 | ARRIVAL: pickup_staff confirms guardian arrival -> 200 visitParty, grants no authority | Proposal §2; OpenAPI confirmGuardianArrival (grantsPickupAuthority/confirmsHandoff/marksCollected false) |
| J1.02 | AUTHORIZATION: reserve on the visit route -> 200 partyType guardian, delegationId null, not committed | Proposal §5; TASK-P2-088c; OpenAPI reserveVisitRelease |
| J1.03 | COMMIT: commit-consumption -> 200 releaseCommitId, delegationState null, no delegation consumed | Proposal §6 (guardian commit consumes no delegation); OpenAPI commitReservation |
| J1.04 | Commit replay (same key) -> 200 replay true, same releaseCommitId; new key -> 409 ALREADY_CONSUMED | Proposal §7 (idempotent replay; second commit loses with ALREADY_CONSUMED) |
| J1.05 | NEGATIVE (no driver verification): committed guardian, NO verification on the visit, handoff w/o verificationId -> 403 DRIVER_VERIFICATION_REQUIRED, nothing written | OpenAPI authorizeHandoff P2-097b "Driver verification (Enhanced, both party types)": "Before the AUTHORIZATION_INVALID checks, Enhanced requires a recorded driver verification on visitId ... Otherwise 403 DRIVER_VERIFICATION_REQUIRED ... This applies to the gu |
| J1.06 | Staff driver verification on the visit (enhanced_verifier) -> 201 | specs/05 Enhanced staff verification; OpenAPI recordDriverVerification ("Only enhanced_verifier can record one", P2-097b) |
| J1.07 | NEGATIVE (no active authorized_driver row): fixture sets Jordan's rows inactive; verified+committed handoff -> 403 AUTHORIZATION_INVALID, nothing written; row restored | OpenAPI authorizeHandoff P2-097b "Authorized-driver row (Enhanced, as built)": "requires an active authorized_driver row for the dismissal's student at this school ... Missing -> 403 AUTHORIZATION_INVALID" |
| J1.08 | HANDOFF (electronic authorize): -> 200 release_authorized with releaseCommitId = commit (separate from physical) | OpenAPI authorizeHandoff P2-086a R-1 + P2-097b preconditions satisfied; specs/03 release_authorized |
| J1.09 | PHYSICAL HANDOFF: confirm-physical-handoff -> 200 handed_over | OpenAPI confirmPhysicalHandoff; specs/03 handed_over distinct from release_authorized |
| J1.10 | Parent surface read (GET /v1/parent/today as Avery): Jordan handed_over / completed | specs/09 ParentView Today reflects authoritative dismissal state |
| J1.11 | Teacher surface reads (classroom_staff: dismissals list + snapshot): handed_over, same releaseCommitId | specs/08 TeacherView reads authoritative dismissal; OpenAPI listDismissals/getSessionSnapshot |
| J1.12 | RCC surface read (rcc_operator snapshot + visits): handed_over, same version/releaseCommitId | specs/07 RCC reads the same session truth |
| J1.13 | Cross-surface consistency: Teacher list = Teacher snapshot = RCC snapshot (state, version, releaseCommitId) and Parent state | specs/13 cross-surface consistency; specs/08/09/07 |
| J1.14 | Audit: guardian_arrival_confirm, release.reserve, release.commit recorded for this flow | Proposal §8 audit rows for arrival/reserve/commit |
| J1B.00 | Fixtures: Jordan ready_for_pickup; ACTIVE authorized_driver row; NO driver verification on the visit (seeded rows removed, recorded later via API) | OpenAPI authorizeHandoff P2-097b preconditions ("Driver verification (Enhanced, both party types)", "Authorized-driver row (Enhanced, as built)") |
| J1B.01 | UI: sign in as seeded Oak pickup_staff actor -> /pickup, select the Enhanced session; guardian arrival + guardian pickup panels shown, no denial banners | TASK-P2-093 handoff (panels on /pickup in ENHANCED_SECURITY for pickup_staff; others see a denial banner); specs/08 |
| J1B.02 | UI guardian LIST: linked active guardian Avery listed by NAME (no guardian id in visible text), confirmable; pickup panel arrival not yet recorded, Reserve disabled | OpenAPI listVisitStudentGuardians (names only, confirmable); TASK-P2-093 (each step enabled only by the server-confirmed previous result); P2-097 D7 |
| J1B.03 | UI CONFIRM ARRIVAL -> confirmed banner; API: visit party guardian recorded; pickup panel arrival "guardian recorded", ONLY Reserve enabled; dismissal unchanged (arrival grants nothing) | OpenAPI confirmGuardianArrival; Proposal §2 (arrival grants no authority); TASK-P2-093 step gating; specs/08 |
| J1B.04 | UI RESERVE -> reserve done; Commit enabled, Authorize/Physical disabled; partyType guardian only (no guardian id); API: reservation uncommitted, guardian party; dismissal unchanged | Proposal §5; TASK-P2-088c; TASK-P2-093/P2-097 D7 (partyType only); specs/08 |
| J1B.05 | UI COMMIT -> commit done; API: reservation committed (releaseCommitId); dismissal STILL ready_for_pickup (commit != authorize) | Proposal §6; specs/08 ("release commit pending" distinct); TASK-P2-093 step model |
| J1B.06 | UI READY-CARD opened from Jordan's ready card: split dialog; "Authorize release" enabled, "Confirm physical handoff" DISABLED before authorize | P2-097 Part 2 (e) + specs/05 l.24/ADR-008 (separate authorize and physical actions); TASK-P2-093b handoff (physical enabled only on server release_authorized with releaseCommitId) |
| J1B.07 | UI NEGATIVE: Authorize with NO driver verification on the visit -> refused in the ready-card; Physical STAYS disabled; API: dismissal unchanged (server 403 DRIVER_VERIFICATION_REQUIRED, nothing written) | OpenAPI authorizeHandoff P2-097b "Driver verification (Enhanced, both party types)"; TASK-P2-093b (refusals show copy; physical gated on server state) |
| J1B.08 | UI NEGATIVE: driver verification recorded (API) but authorized_driver row INACTIVE -> Authorize refused; Physical STAYS disabled; dismissal unchanged (403 AUTHORIZATION_INVALID); row restored | OpenAPI authorizeHandoff P2-097b "Authorized-driver row (Enhanced, as built)"; recordDriverVerification |
| J1B.09 | UI AUTHORIZE (separate action) -> API release_authorized with releaseCommitId = committed id (available via board API); NOT handed_over; Physical now ENABLED | OpenAPI authorizeHandoff P2-086a R-1 + P2-097b; specs/03 release_authorized != handed_over; P2-097 (e); TASK-P2-093b gate |
| J1B.10 | UI CONFIRM PHYSICAL HANDOFF (separate action) -> API handed_over | OpenAPI confirmPhysicalHandoff; specs/03 handed_over; specs/08 ("confirms the actual handoff") |
| J1B.11 | Cross-surface after UI flow: Parent Today handed_over/completed; Teacher list = snapshot = RCC (state, version, releaseCommitId) | specs/13 cross-surface consistency; specs/07/08/09 |
| J2.01 | Parent creates delegation (guardian Avery) -> 201 active with claim link | specs/09 parent delegation; OpenAPI createDelegation |
| J2.03 | Delegate claim resolves (public) -> eligible; presentation issued after approve-access | specs/09 Delegate web claim; OpenAPI getClaim |
| J2.04 | Teacher-side QR validate (enhanced_verifier) -> 200 valid, NOT consumed | specs/05 validate is read-only; OpenAPI validateQrPresentation |
| J2.05 | Teacher verification (enhanced_verifier) -> 201 | specs/05; OpenAPI recordDriverVerification |
| J2.06 | AUTHORIZATION: reserve on visit route -> 200 partyType delegate with this delegationId | TASK-P2-088c party-neutral reserve; Proposal §5 |
| J2.07 | COMMIT: -> 200 delegationState consumed; delegation now consumed | specs/05 consumption at commit; Proposal §6 |
| J2.08 | HANDOFF (electronic) with delegationId -> 200 release_authorized | OpenAPI authorizeHandoff P2-086a R-1 (committed delegate consumption for student+visit is sufficient) |
| J2.09 | PHYSICAL HANDOFF -> 200 handed_over | OpenAPI confirmPhysicalHandoff |
| J2.10 | Parent reads: delegation consumed (list) + Today handed_over | specs/09 ParentView |
| J2.11 | Delegate surface: claim outcome consumed; consumed QR no longer validates | specs/05 single-use QR; specs/09 Delegate web |
| J2.12 | Teacher + RCC reads agree with Parent (state, version, releaseCommitId) | specs/13 cross-surface consistency |
| J2B.00 | API: Avery creates a delegation for Jordan; delegate claim approve-access + mint presentation (the delegate pass token); Jordan ready_for_pickup | specs/09 delegation + delegate pass; OpenAPI createDelegation / approveClaimAccess / mintPresentation |
| J2B.01 | UI verifier (enhanced_verifier): /pickup Enhanced session; field EMPTY (no seed prefill); operator types the delegate token; field holds exactly that token | TASK-P2-093c handoff (no seed-token prefill; typed token survives remount); specs/05 operator-assisted token entry |
| J2B.02 | UI Validate -> valid: true, consumed: false, delegationId shown; API: delegation still active, not consumed (validate is read-only) | specs/05 (validate != consume); OpenAPI validateQrPresentation |
| J2B.03 | UI pickup staff (new browser context): type token, Validate, Reserve release, Commit consumption -> API delegation consumed with releaseCommitId; dismissal NOT handed_over | specs/05 (consume != physical); OpenAPI reserve/commit; specs/09 |
| J2B.04 | UI split ready-card (Continue to physical): Authorize enabled, Physical DISABLED before authorize | P2-097 (e); specs/05 l.24/ADR-008; TASK-P2-093b |
| J2B.05 | UI Authorize -> API release_authorized with releaseCommitId = delegate consumption commit; Physical enabled | OpenAPI authorizeHandoff P2-086a R-1 + P2-097b; specs/03 |
| J2B.06 | UI Confirm physical handoff -> API handed_over; delegation stays consumed | OpenAPI confirmPhysicalHandoff; specs/03/05 |
| J2B.07 | Cross-surface: Parent Today handed_over/completed; Teacher list = snapshot = RCC (state, version, releaseCommitId) | specs/13 cross-surface consistency; specs/07/08/09 |
| J2S.00 | Stage Riley: RCC visit -> batch lock/stage -> Teacher acknowledge -> ready_for_pickup | specs/03 Standard/Enhanced staging states; OpenAPI createVisit/batches/acknowledge-staging/ready |
| J2S.00b | Teacher (classroom_staff) cannot record a driver verification -> 403 ROLE_DENIED | specs/18 role matrix (enhanced_verifier only) |
| J2S.01 | Parent creates delegation (guardian Avery) -> 201 active with claim link | specs/09 parent delegation; OpenAPI createDelegation |
| J2S.03 | Delegate claim resolves (public) -> eligible; presentation issued after approve-access | specs/09 Delegate web claim; OpenAPI getClaim |
| J2S.04 | Teacher-side QR validate (enhanced_verifier) -> 200 valid, NOT consumed | specs/05 validate is read-only; OpenAPI validateQrPresentation |
| J2S.05 | Teacher verification (enhanced_verifier) -> 201 | specs/05; OpenAPI recordDriverVerification |
| J2S.06 | AUTHORIZATION: reserve on visit route -> 200 partyType delegate with this delegationId | TASK-P2-088c party-neutral reserve; Proposal §5 |
| J2S.07 | COMMIT: -> 200 delegationState consumed; delegation now consumed | specs/05 consumption at commit; Proposal §6 |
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
| J4D.01 | RCC creates a queued visit (Riley, vehicle) and a forming batch holding it -> 201/201 | OpenAPI createVisit / createBatch |
| J4D.02 | Fixture: record a disassociation for the batched visit (DB; the public resolve route refuses a batched visit with 409 INVALID_TRANSITION, so this state predates the record exactly as in the P2-099 test) | TASK-P2-099 Part 2 ("a forming batch with a disassociated visit ... predates the record"); OpenAPI resolveVisit P2-041b (what a disassociation record is) |
| J4D.03 | LOCK the batch -> 409 VISIT_DISASSOCIATED; batch state/version, batch_visit and audit unchanged | TASK-P2-099 Part 2 (lockBatch disassociation check; "Refusal writes nothing"); OpenAPI P2-041e batching rule |
| J4D.04 | Same Idempotency-Key retry -> still 409 VISIT_DISASSOCIATED, nothing written | TASK-P2-099 Part 2 ("same-key retry still 409") |
| J4D.05 | Stale expectedVersion on the same batch -> still 409 VISIT_DISASSOCIATED (disassociation check precedes version/transition) | TASK-P2-099 Part 2 order: scoped lookup -> disassociation -> session/version/transition |
| J4D.06 | Public-API disassociation: un-queued (detected/needs_resolution, specs 03 l.5) visit -> resolve unknown:true -> 200 disassociated:true; createBatch with it -> 409 VISIT_DISASSOCIATED, visit state unchanged | OpenAPI resolveVisit P2-041b; createBatch P2-041e ("not batchable: 409 VISIT_DISASSOCIATED ... The visit state is not changed") |
| J5.01 | ARRIVAL (guardian Avery) -> 200 | Proposal §2 |
| J5.02 | Verification -> 201 | specs/05 |
| J5.03 | AUTHORIZATION: reserve (guardian) -> 200 | Proposal §5 |
| J5.04 | COMMIT -> 200 releaseCommitId | Proposal §6 |
| J5.05 | Restriction added after commit (DB fixture: Avery->Jordan gets the seeded restriction shape) | fixture (no product API for restrictions) |
| J5.06 | HANDOFF after restriction -> 403 AUTHORIZATION_INVALID; dismissal unchanged | OpenAPI authorizeHandoff D3/NF-2 |
| J5.07 | History preserved: committed reservation not voided; reserve/commit audit rows still present (none removed) | Proposal D9a; specs/12 audit append-only |
| J5.08 | Parent Today omits the now-restricted child for Avery (no restriction detail) | P2-083a RF-1 |
| J5.09 | Teacher and RCC reads agree: Jordan still ready_for_pickup (not released) | specs/13 consistency; specs/12 fail-closed |
| J5R.01 | ARRIVAL (guardian Avery) -> 200 | Proposal §2 |
| J5R.02 | Verification -> 201 | specs/05 |
| J5R.03 | AUTHORIZATION: reserve (guardian) -> 200 | Proposal §5 |
| J5R.04 | COMMIT -> 200 releaseCommitId | Proposal §6 |
| J5R.05 | Concurrent: handoff HTTP and restriction write fired together -> outcome is 200 release_authorized or 403 AUTHORIZATION_INVALID, never 5xx | OpenAPI authorizeHandoff D3/NF-2; specs/12 fail-closed |
| J5R.06 | Post-race state matches the response on Teacher and RCC reads | specs/13 consistency |
| J5R.07 | Fail-closed after race: with the restriction in place a further handoff is refused and no new authorization can be reserved | OpenAPI authorizeHandoff; Proposal §5 (restricted guardian cannot reserve) |
| J6.01 | school_admin creates + starts a STANDARD session (next CT day) | OpenAPI createSession/startSession |
| J6.02 | Stage Jordan (visit -> batch lock/stage -> Teacher acknowledge -> ready_for_pickup) | specs/03; OpenAPI createVisit/batches/acknowledge-staging/ready |
| J6.03 | Stage Riley on a second visit (for association check) | specs/03 |
| J6.04 | Handoff Jordan under Riley's visit -> 409 NOT_ASSOCIATED, nothing written | OpenAPI authorizeHandoff P2-086a R-2 |
| J6.05 | HANDOFF (Standard, association only, no verification/reservation) -> 200 release_authorized | OpenAPI authorizeHandoff (Standard association only); specs/03 |
| J6.06 | PHYSICAL HANDOFF -> 200 handed_over | OpenAPI confirmPhysicalHandoff |
| J6.07 | Consistent reads: Parent Today (schoolDate) handed_over; Teacher list/snapshot = RCC snapshot; Riley still ready | specs/08/09/07/13 |
| J6.08 | Standard session exposes no Enhanced reservation: reserve-release on Standard -> 409 MODE_NOT_ENHANCED | OpenAPI reserveVisitRelease 409 MODE_NOT_ENHANCED; Proposal scope (Enhanced only) |
| J7.01 | RCC: visit (Riley) -> createBatch -> lockBatch -> 200 locked | OpenAPI createVisit/createBatch/lockBatch |

## failed (4)

| step | title | error | classification |
|---|---|---|---|
| J2.02 | Delegation DTO date formats match OpenAPI (schoolDate=date; windowStart/windowEnd/createdAt=date-time) | non-contract formats: schoolDate=Sun Oct 25; windowStart=Sun Oct 25 2026 14:58:48 GMT-0500 (Central Daylight Time); windowEnd=Sun Oct 25 2026 19:28:48 GMT-0500 (Central Daylight Time); createdAt=Sun Oct 25 2026 15:28:48 GMT-0500 (Central Daylight Time) | PRODUCT FINDING PF-1 (owner Backend, medium): on pg, Delegation schoolDate/windowStart/windowEnd/createdAt are not ISO-8601 (spec 13 / OpenAPI date & date-time formats) |
| J2S.02 | Delegation DTO date formats match OpenAPI (schoolDate=date; windowStart/windowEnd/createdAt=date-time) | non-contract formats: schoolDate=Sun Oct 25; windowStart=Sun Oct 25 2026 14:58:54 GMT-0500 (Central Daylight Time); windowEnd=Sun Oct 25 2026 19:28:54 GMT-0500 (Central Daylight Time); createdAt=Sun Oct 25 2026 15:28:54 GMT-0500 (Central Daylight Time) | PRODUCT FINDING PF-1 (owner Backend, medium): on pg, Delegation date/time fields are not ISO-8601 |
| J3.10 | Change-request DTO createdAt/decidedAt are ISO date-time | create.createdAt=Sun Oct 25 2026 15:28:56 GMT-0500 (Central Daylight Time); cancel.decidedAt=Sun Oct 25 2026 15:28:56 GMT-0500 (Central Daylight Time); cancel.createdAt=Sun Oct 25 2026 15:28:56 GMT-0500 (Central Daylight Time) | PRODUCT FINDING PF-1 (owner Backend, medium): on pg, PickupPlanChangeRequest.createdAt/decidedAt are not ISO-8601 |
| J7.02 | stageBatch {expectedVersion} WITHOUT studentIds -> 4xx with an error code (contract: studentIds required); batch state/version unchanged | stageBatch without studentIds -> 500 {"code":"INTERNAL","message":"Unexpected server error","requestId":"req_mvoa6e2j_b7p0zi"} | PRODUCT FINDING PF-3 (owner Backend, low): stageBatch without studentIds returns 500 INTERNAL instead of a 4xx (OpenAPI StageBatchRequest required [studentIds]); nothing is written |

## skipped (4)

| step | title | note |
|---|---|---|
| J1.15 | Handoff refusals (J1.05/J1.07) write an audit row | Q-C (refusal audit rows) is open for Chandra |
| J4.19 | Pickup-only actor retains a HELD student | OPEN-RETAIN-HELD (awaiting Chandra) |
| J5.10 | Handoff refusal writes a refusal audit row | Q-C (refusal audit rows) is open for Chandra |
| J5.11 | Restricted creator reads/revokes own delegation by id | OPEN-A (awaiting Chandra Q2/Q3) |

## not-run (0)

_none_

## Per journey

- J1: db `rg_qa_p2091_j1_mvoa5rt1`, API log `logs/api-J1.txt`, 10/25/2026, 15:28:36 CDT → 10/25/2026, 15:28:37 CDT
- J1B: db `rg_qa_p2091_j1b_mvoa5t4q`, API log `logs/api-J1B.txt`, 10/25/2026, 15:28:37 CDT → 10/25/2026, 15:28:47 CDT
- J2: db `rg_qa_p2091_j2_mvoa604s`, API log `logs/api-J2.txt`, 10/25/2026, 15:28:47 CDT → 10/25/2026, 15:28:48 CDT
- J2B: db `rg_qa_p2091_j2b_mvoa61ck`, API log `logs/api-J2B.txt`, 10/25/2026, 15:28:48 CDT → 10/25/2026, 15:28:53 CDT
- J2S: db `rg_qa_p2091_j2s_mvoa64x8`, API log `logs/api-J2S.txt`, 10/25/2026, 15:28:53 CDT → 10/25/2026, 15:28:54 CDT
- J3: db `rg_qa_p2091_j3_mvoa667g`, API log `logs/api-J3.txt`, 10/25/2026, 15:28:54 CDT → 10/25/2026, 15:28:56 CDT
- J4: db `rg_qa_p2091_j4_mvoa67d8`, API log `logs/api-J4.txt`, 10/25/2026, 15:28:56 CDT → 10/25/2026, 15:28:58 CDT
- J4D: db `rg_qa_p2091_j4d_mvoa68ng`, API log `logs/api-J4D.txt`, 10/25/2026, 15:28:58 CDT → 10/25/2026, 15:28:59 CDT
- J5: db `rg_qa_p2091_j5_mvoa69ss`, API log `logs/api-J5.txt`, 10/25/2026, 15:28:59 CDT → 10/25/2026, 15:29:01 CDT
- J5R: db `rg_qa_p2091_j5r_mvoa6ayb`, API log `logs/api-J5R.txt`, 10/25/2026, 15:29:01 CDT → 10/25/2026, 15:29:02 CDT
- J6: db `rg_qa_p2091_j6_mvoa6c43`, API log `logs/api-J6.txt`, 10/25/2026, 15:29:02 CDT → 10/25/2026, 15:29:03 CDT
- J7: db `rg_qa_p2091_j7_mvoa6czl`, API log `logs/api-J7.txt`, 10/25/2026, 15:29:03 CDT → 10/25/2026, 15:29:05 CDT

## Evidence

- `results.json` (machine-readable, all steps)
- `http-bodies.jsonl` (every request/response; tokens redacted)
- `logs/api-*.txt` (cloud-api stdout/stderr per journey)
- `logs/migrate.txt` (real infra/tcp-postgres/migrate.mjs output per journey DB; strict, nothing swallowed)
- `logs/teacher-web.txt`, `logs/browser-J1B.txt`, `screens/J1B-*.png`, `logs/browser-J2B.txt`, `screens/J2B-*.png` (Teacher UI journeys)

## Classification of failures
All 4 failures are product findings (no harness bugs remain): J2.02, J2S.02 and J3.10 are PF-1 (Backend, medium: non-ISO date/time on pg); J7.02 is PF-3 (Backend, low: stageBatch without studentIds returns 500). See `evidence/handoffs/TASK-P2-091.md`.

## Evidence integrity and secret scan
- Logs are written as `.txt` (root `.gitignore` `*.log` would drop them); `*.log` files in this dir: 0.
- `tests/e2e-journeys/p2-091/evidence-check.sh scan` = **CLEAN** (JWT, Bearer, conn-string with password, password=, `pres_` tokens, claim/opaque token values).
- After `git add`: `git status --ignored --short` shows no ignored/untracked entries, and the disk file list == `git ls-files` (`evidence-check.sh git` = MATCH). Full output: `EVIDENCE-CHECK.txt`.
- Demo PIDs unchanged (`demo-pids-before.txt` == `demo-pids-after.txt`).
