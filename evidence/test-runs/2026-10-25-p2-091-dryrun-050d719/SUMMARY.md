# TASK-P2-091 e2e journey run

- Commit under test: `050d7192bd964cebdbfabaf831e46e14d5fb4017` (worktree HEAD `050d7192bd964cebdbfabaf831e46e14d5fb4017`)
- DB driver: pg (cloud-api /health persistence=pg)
- PostgreSQL: PostgreSQL 18.4 on x86_64-pc-linux-gnu on 127.0.0.1:55480
- cloud-api: http://127.0.0.1:4185 (AUTH_MODE=signed-synthetic, real HTTP)
- Teacher web: http://localhost:3185 (next dev, NEXT_PUBLIC_API_BASE_URL=http://127.0.0.1:4185); browser {"channel":"chrome","version":"155.0.8059.84","display":":12","headless":false,"teacherBase":"http://localhost:3185"}
- Started: 10/25/2026, 15:58:44 CDT; ended: 10/25/2026, 15:59:14 CDT
- Command: `bash tests/e2e-journeys/p2-091/run-p2091.sh 050d719`
- Setup: ok
- DB isolation: one fresh DB per journey (all unique): rg_qa_p2091_j1_mvob8j67, rg_qa_p2091_j1b_mvob8k0q, rg_qa_p2091_j2_mvob8quy, rg_qa_p2091_j2b_mvob8rnx, rg_qa_p2091_j2s_mvob8vkt, rg_qa_p2091_j3_mvob8ww0, rg_qa_p2091_j4_mvob8y17, rg_qa_p2091_j4d_mvob8yw9, rg_qa_p2091_j5_mvob901l, rg_qa_p2091_j5r_mvob917y, rg_qa_p2091_j6_mvob92dp, rg_qa_p2091_j7_mvob93ng, rg_qa_p2091_j8_mvob94dq

## Totals

| passed | failed | skipped | not-run | total |
|---|---|---|---|---|
| 135 | 3 | 5 | 0 | 143 |

## passed (135)

| step | title | note |
|---|---|---|
| J1.00 | Precondition: Enhanced session, Jordan ready_for_pickup on the seeded visit; fixture: ACTIVE authorized_driver row for Jordan; the SEEDED driver verification is kept (recorded at seed time, before any party; P2-101 makes it stale) | specs/03 dismissal states; seed fixture; OpenAPI authorizeHandoff P2-097b "Authorized-driver row (Enhanced, as built)" (seed-only row); TASK-P2-101 open item 4 (seeded verification predates any party) |
| J1.01 | ARRIVAL: pickup_staff confirms guardian arrival -> 200 visitParty, grants no authority | Proposal §2; OpenAPI confirmGuardianArrival (grantsPickupAuthority/confirmsHandoff/marksCollected false) |
| J1.02 | AUTHORIZATION: reserve on the visit route -> 200 partyType guardian, delegationId null, not committed | Proposal §5; TASK-P2-088c; OpenAPI reserveVisitRelease |
| J1.03 | COMMIT: commit-consumption -> 200 releaseCommitId, delegationState null, no delegation consumed | Proposal §6 (guardian commit consumes no delegation); OpenAPI commitReservation |
| J1.04 | Commit replay (same key) -> 200 replay true, same releaseCommitId; new key -> 409 ALREADY_CONSUMED | Proposal §7 (idempotent replay; second commit loses with ALREADY_CONSUMED) |
| J1.05 | NEGATIVE (no current driver verification): committed guardian; the only verification on the visit is the seeded one recorded BEFORE the party; handoff w/o verificationId -> 403 DRIVER_VERIFICATION_REQUIRED, nothing written | OpenAPI authorizeHandoff P2-097b "Driver verification (Enhanced, both party types)" (403 DRIVER_VERIFICATION_REQUIRED, guardian path too); TASK-P2-101 NF-10 (only a verification recorded at/after the committed party counts); specs/03:41, specs/13 INV-04 |
| J1.05S | NEGATIVE (stale verification named): handoff with verificationId = the SEEDED verification (on this visit, recorded before the committed party) -> 403 DRIVER_VERIFICATION_REQUIRED, nothing written | TASK-P2-101 NF-10 ("verification.recorded_at >= visit_party.recorded_at ... Otherwise 403 DRIVER_VERIFICATION_REQUIRED"); TASK-P2-091s NF-10 (c); specs/03:41 (changed authorization invalidates the old verification context), specs/13 INV-04 |
| J1.06 | Staff driver verification on the visit AFTER the commit (enhanced_verifier, product endpoint) -> 201 | specs/05 Enhanced staff verification; OpenAPI recordDriverVerification ("Only enhanced_verifier can record one", P2-097b) |
| J1.07 | NEGATIVE (no active authorized_driver row): fixture sets Jordan's rows inactive; verified+committed handoff -> 403 AUTHORIZATION_INVALID, nothing written; row restored | OpenAPI authorizeHandoff P2-097b "Authorized-driver row (Enhanced, as built)": "requires an active authorized_driver row for the dismissal's student at this school ... Missing -> 403 AUTHORIZATION_INVALID" |
| J1.08 | HANDOFF (electronic authorize): -> 200 release_authorized with releaseCommitId = commit (separate from physical) | OpenAPI authorizeHandoff P2-086a R-1 + P2-097b preconditions satisfied; specs/03 release_authorized |
| J1.09 | PHYSICAL HANDOFF: confirm-physical-handoff -> 200 handed_over | OpenAPI confirmPhysicalHandoff; specs/03 handed_over distinct from release_authorized |
| J1.10 | Parent surface read (GET /v1/parent/today as Avery): Jordan handed_over / completed | specs/09 ParentView Today reflects authoritative dismissal state |
| J1.11 | Teacher surface reads (classroom_staff: dismissals list + snapshot): handed_over, same releaseCommitId | specs/08 TeacherView reads authoritative dismissal; OpenAPI listDismissals/getSessionSnapshot |
| J1.12 | RCC surface read (rcc_operator snapshot + visits): handed_over, same version/releaseCommitId | specs/07 RCC reads the same session truth |
| J1.13 | Cross-surface consistency: Teacher list = Teacher snapshot = RCC snapshot (state, version, releaseCommitId) and Parent state | specs/13 cross-surface consistency; specs/08/09/07 |
| J1.14 | Audit: guardian_arrival_confirm, release.reserve, release.commit recorded for this flow | Proposal §8 audit rows for arrival/reserve/commit |
| J1B.00 | Fixtures: Jordan ready_for_pickup; ACTIVE authorized_driver row; seeded driver verification KEPT (recorded before any party -> not current under P2-101; a current one is recorded via the API after commit in J1B.08) | OpenAPI authorizeHandoff P2-097b preconditions; TASK-P2-101 NF-10 + open item 4 |
| J1B.01 | UI: sign in as seeded Oak pickup_staff actor -> /pickup, select the Enhanced session; guardian arrival + guardian pickup panels shown, no denial banners | TASK-P2-093 handoff (panels on /pickup in ENHANCED_SECURITY for pickup_staff; others see a denial banner); specs/08 |
| J1B.02 | UI guardian LIST: linked active guardian Avery listed by NAME (no guardian id in visible text), confirmable; pickup panel arrival not yet recorded, Reserve disabled | OpenAPI listVisitStudentGuardians (names only, confirmable); TASK-P2-093 (each step enabled only by the server-confirmed previous result); P2-097 D7 |
| J1B.03 | UI CONFIRM ARRIVAL -> confirmed banner; API: visit party guardian recorded; pickup panel arrival "guardian recorded", ONLY Reserve enabled; dismissal unchanged (arrival grants nothing) | OpenAPI confirmGuardianArrival; Proposal §2 (arrival grants no authority); TASK-P2-093 step gating; specs/08 |
| J1B.04 | UI RESERVE -> reserve done; Commit enabled, Authorize/Physical disabled; partyType guardian only (no guardian id); API: reservation uncommitted, guardian party; dismissal unchanged | Proposal §5; TASK-P2-088c; TASK-P2-093/P2-097 D7 (partyType only); specs/08 |
| J1B.05 | UI COMMIT -> commit done; API: reservation committed (releaseCommitId); dismissal STILL ready_for_pickup (commit != authorize) | Proposal §6; specs/08 ("release commit pending" distinct); TASK-P2-093 step model |
| J1B.06 | UI READY-CARD opened from Jordan's ready card: split dialog; "Authorize release" enabled, "Confirm physical handoff" DISABLED before authorize | P2-097 Part 2 (e) + specs/05 l.24/ADR-008 (separate authorize and physical actions); TASK-P2-093b handoff (physical enabled only on server release_authorized with releaseCommitId) |
| J1B.07 | UI NEGATIVE: Authorize with NO CURRENT driver verification (only the seeded pre-party one) -> refused in the ready-card; Physical STAYS disabled; API: dismissal unchanged (server 403 DRIVER_VERIFICATION_REQUIRED, nothing written) | OpenAPI authorizeHandoff P2-097b "Driver verification (Enhanced, both party types)"; TASK-P2-101 NF-10; TASK-P2-093b (refusals show copy; physical gated on server state) |
| J1B.08 | UI NEGATIVE: driver verification recorded (API) but authorized_driver row INACTIVE -> Authorize refused; Physical STAYS disabled; dismissal unchanged (403 AUTHORIZATION_INVALID); row restored | OpenAPI authorizeHandoff P2-097b "Authorized-driver row (Enhanced, as built)"; recordDriverVerification |
| J1B.09 | UI AUTHORIZE (separate action) -> API release_authorized with releaseCommitId = committed id (available via board API); NOT handed_over; Physical now ENABLED | OpenAPI authorizeHandoff P2-086a R-1 + P2-097b; specs/03 release_authorized != handed_over; P2-097 (e); TASK-P2-093b gate |
| J1B.10 | UI CONFIRM PHYSICAL HANDOFF (separate action) -> API handed_over | OpenAPI confirmPhysicalHandoff; specs/03 handed_over; specs/08 ("confirms the actual handoff") |
| J1B.11 | Cross-surface after UI flow: Parent Today handed_over/completed; Teacher list = snapshot = RCC (state, version, releaseCommitId) | specs/13 cross-surface consistency; specs/07/08/09 |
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
| J2B.00 | API: Avery creates a delegation for Jordan; delegate claim approve-access + mint presentation (the delegate pass token); Jordan ready_for_pickup | specs/09 delegation + delegate pass; OpenAPI createDelegation / approveClaimAccess / mintPresentation |
| J2B.01 | UI verifier (enhanced_verifier): /pickup Enhanced session; field EMPTY (no seed prefill); operator types the delegate token; field holds exactly that token | TASK-P2-093c handoff (no seed-token prefill; typed token survives remount); specs/05 operator-assisted token entry |
| J2B.02 | UI Validate -> valid: true, consumed: false, delegationId shown; API: delegation still active, not consumed (validate is read-only) | specs/05 (validate != consume); OpenAPI validateQrPresentation |
| J2B.03 | UI pickup staff (new browser context): type token, Validate, Reserve release, Commit consumption -> API delegation consumed with releaseCommitId; dismissal NOT handed_over | specs/05 (consume != physical); OpenAPI reserve/commit; specs/09 |
| J2B.04 | UI split ready-card (Continue to physical): Authorize enabled, Physical DISABLED before authorize | P2-097 (e); specs/05 l.24/ADR-008; TASK-P2-093b |
| J2B.05 | UI NEGATIVE: Authorize with only the seeded (pre-party) verification -> refused (browser saw 403 DRIVER_VERIFICATION_REQUIRED); Physical STAYS disabled; dismissal unchanged | TASK-P2-101 NF-10 (only a verification recorded at/after the committed party, naming it, counts; else 403 DRIVER_VERIFICATION_REQUIRED); OpenAPI authorizeHandoff P2-097b; TASK-P2-093b |
| J2B.06 | UI verifier (enhanced_verifier page from J2B.01/02): "Record driver verification" AFTER the commit -> "Driver verified"; a new verification row exists on the visit | TASK-P2-101 NF-10 order + open item 4 (EnhancedVerifierPanel records one after QR validate); OpenAPI recordDriverVerification (enhanced_verifier only) |
| J2B.07 | UI Authorize (retry in the same ready-card) -> API release_authorized with releaseCommitId = delegate consumption commit; Physical enabled | OpenAPI authorizeHandoff P2-086a R-1 + P2-097b; TASK-P2-101 NF-10; specs/03 |
| J2B.08 | UI Confirm physical handoff -> API handed_over; delegation stays consumed | OpenAPI confirmPhysicalHandoff; specs/03/05 |
| J2B.09 | Cross-surface: Parent Today handed_over/completed; Teacher list = snapshot = RCC (state, version, releaseCommitId) | specs/13 cross-surface consistency; specs/07/08/09 |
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
| J5.02 | AUTHORIZATION: reserve (guardian) -> 200 | Proposal §5 |
| J5.03 | COMMIT -> 200 releaseCommitId | Proposal §6 |
| J5.04 | Driver verification AFTER the commit (product endpoint) -> 201 | specs/05; TASK-P2-101 NF-10 order (commit party, then verify, then handoff) |
| J5.05 | Restriction added after commit (DB fixture: Avery->Jordan gets the seeded restriction shape) | fixture (no product API for restrictions) |
| J5.06 | HANDOFF after restriction -> 403 AUTHORIZATION_INVALID; dismissal unchanged | OpenAPI authorizeHandoff D3/NF-2 |
| J5.07 | History preserved: committed reservation not voided; reserve/commit audit rows still present (none removed) | Proposal D9a; specs/12 audit append-only |
| J5.08 | Parent Today omits the now-restricted child for Avery (no restriction detail) | P2-083a RF-1 |
| J5.09 | Teacher and RCC reads agree: Jordan still ready_for_pickup (not released) | specs/13 consistency; specs/12 fail-closed |
| J5R.01 | ARRIVAL (guardian Avery) -> 200 | Proposal §2 |
| J5R.02 | AUTHORIZATION: reserve (guardian) -> 200 | Proposal §5 |
| J5R.03 | COMMIT -> 200 releaseCommitId | Proposal §6 |
| J5R.04 | Driver verification AFTER the commit (product endpoint) -> 201 | specs/05; TASK-P2-101 NF-10 order (commit party, then verify, then handoff) |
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
| J8.01 | Setup: stage Riley to ready_for_pickup; Avery delegates Riley; delegate QR validate on Riley's visit -> 200 valid (delegate party recorded) | specs/09; OpenAPI createVisit/batches/ready, createDelegation, validateQrPresentation |
| J8.02 | Delegation route reserve-release with Idempotency-Key K -> 200 reservation | OpenAPI reserveDelegationRelease ("Idempotent on Idempotency-Key"; ReserveReleaseRequest) |
| J8.03 | Same key K + same body -> 200 replay:true, same reservationId; no new reservation row | OpenAPI reserveDelegationRelease / commitReservation: "Same Idempotency-Key + same body replays (replay:true)"; ReserveReleaseResponse.replay |
| J8.04 | Same key K + DIFFERENT body (ttlMs) -> 409 IDEMPOTENCY_KEY_REUSE; nothing written | OpenAPI: "same key + different body is 409 IDEMPOTENCY_KEY_REUSE"; TASK-P2-101 NF-11 |
| J8.05 | Delegation route commit-consumption {reservationId} with Idempotency-Key C -> 200 releaseCommitId; same key C + same body -> 200 same releaseCommitId (lost-ack replay) | OpenAPI commitDelegationConsumption ("Lost-ack: same Idempotency-Key returns one releaseCommitId"; CommitConsumptionRequest required [reservationId]) |
| J8.05b | Delegation route commit: same key C + DIFFERENT body (another reservationId) -> 409 IDEMPOTENCY_KEY_REUSE, no foreign ids, nothing written | TASK-P2-101 NF-11 ("replay requires the same delegation and reservation; otherwise 409 IDEMPOTENCY_KEY_REUSE, no foreign ids"); OpenAPI idempotency rule (same key + different body -> 409 IDEMPOTENCY_KEY_REUSE) |
| J8.06 | VISIT_PARTY_CONFLICT (pending): guardian arrival (Avery) + guardian reserve for Jordan (pending); Avery delegates Jordan; delegate QR validate on the visit -> 409 VISIT_PARTY_CONFLICT; party row, reservation rows, dismissal and delegation unchanged | TASK-P2-101 NF-9 ("pending (unexpired) or committed reservation ... 409 VISIT_PARTY_CONFLICT, nothing written"); guardian-arrival contract (frozen code VISIT_PARTY_CONFLICT) |
| J8.07 | Party-neutral commit of the guardian reservation reusing raw Idempotency-Key C (used for the delegation-route commit in J8.05) -> never a replay of the delegate commit: either 200 with a NEW releaseCommitId for Jordan's reservation, or 409 IDEMPOTENCY_KEY_REUS | OpenAPI commitReservation idempotency ("same key + different body 409 IDEMPOTENCY_KEY_REUSE"; CommitReservationRequest empty body); TASK-P2-091s NF-11 (no foreign ids on replay); key scoping across reservations is not contracted -> invariant only |
| J8.08 | VISIT_PARTY_CONFLICT (committed): delegate QR validate again after the guardian commit -> 409 VISIT_PARTY_CONFLICT; party row and dismissal unchanged; delegation still active | TASK-P2-101 NF-9 (committed reservation owns the party row); guardian-arrival contract |

## failed (3)

| step | title | error | classification |
|---|---|---|---|
| J3.10 | Change-request DTO createdAt/decidedAt are ISO date-time | create.createdAt=Sun Oct 25 2026 15:59:03 GMT-0500 (Central Daylight Time); cancel.decidedAt=Sun Oct 25 2026 15:59:03 GMT-0500 (Central Daylight Time); cancel.createdAt=Sun Oct 25 2026 15:59:03 GMT-0500 (Central Daylight Time) | PRODUCT FINDING PF-1 (owner Backend, P2-103, medium): on pg, PickupPlanChangeRequest.createdAt/decidedAt are not ISO-8601 |
| J7.02 | stageBatch {expectedVersion} WITHOUT studentIds -> 422 VALIDATION; batch state/version unchanged | stageBatch without studentIds -> 500 {"code":"INTERNAL","message":"Unexpected server error","requestId":"req_mvob94co_pbjvzk"} (want 422 VALIDATION) | PRODUCT FINDING PF-3 (owner Backend, P2-103, low): stageBatch without studentIds returns 500 INTERNAL instead of 422 VALIDATION (P2-097g contract 11e0899); nothing is written |
| J7.03 | stageBatch {expectedVersion, studentIds: []} -> 422 VALIDATION (minItems 1); batch state/version unchanged | batch changed {"state":"locked","version":2} -> {"state":"staging","version":3} | PRODUCT FINDING PF-3 (owner Backend, P2-103, low): stageBatch with studentIds [] is not 422 VALIDATION (P2-097g contract 11e0899 minItems 1; documented server gap: 200 with a write) |

## skipped (5)

| step | title | note |
|---|---|---|
| J1.15 | Handoff refusals (J1.05/J1.07) write an audit row | Q-C (refusal audit rows) is open for Chandra |
| J4.19 | Pickup-only actor retains a HELD student | OPEN-RETAIN-HELD (awaiting Chandra) |
| J5.10 | Handoff refusal writes a refusal audit row | Q-C (refusal audit rows) is open for Chandra |
| J5.11 | Restricted creator reads/revokes own delegation by id | OPEN-A (awaiting Chandra Q2/Q3) |
| J8.09 | Handoff naming a verification recorded for a DIFFERENT (replaced) party -> 403 DRIVER_VERIFICATION_REQUIRED | Q3 (bare guardian-arrival -> QR replace of an unbound party row) is OPEN for Chandra; the wrong-party state is only reachable through it. Stale/wrong-context refusals are covered by J1.05S, J2.06R, J2S.06R, J2B.05 |

## not-run (0)

_none_

## Per journey

- J1: db `rg_qa_p2091_j1_mvob8j67`, API log `logs/api-J1.txt`, 10/25/2026, 15:58:44 CDT → 10/25/2026, 15:58:45 CDT
- J1B: db `rg_qa_p2091_j1b_mvob8k0q`, API log `logs/api-J1B.txt`, 10/25/2026, 15:58:45 CDT → 10/25/2026, 15:58:54 CDT
- J2: db `rg_qa_p2091_j2_mvob8quy`, API log `logs/api-J2.txt`, 10/25/2026, 15:58:54 CDT → 10/25/2026, 15:58:55 CDT
- J2B: db `rg_qa_p2091_j2b_mvob8rnx`, API log `logs/api-J2B.txt`, 10/25/2026, 15:58:55 CDT → 10/25/2026, 15:59:00 CDT
- J2S: db `rg_qa_p2091_j2s_mvob8vkt`, API log `logs/api-J2S.txt`, 10/25/2026, 15:59:00 CDT → 10/25/2026, 15:59:02 CDT
- J3: db `rg_qa_p2091_j3_mvob8ww0`, API log `logs/api-J3.txt`, 10/25/2026, 15:59:02 CDT → 10/25/2026, 15:59:03 CDT
- J4: db `rg_qa_p2091_j4_mvob8y17`, API log `logs/api-J4.txt`, 10/25/2026, 15:59:03 CDT → 10/25/2026, 15:59:05 CDT
- J4D: db `rg_qa_p2091_j4d_mvob8yw9`, API log `logs/api-J4D.txt`, 10/25/2026, 15:59:05 CDT → 10/25/2026, 15:59:06 CDT
- J5: db `rg_qa_p2091_j5_mvob901l`, API log `logs/api-J5.txt`, 10/25/2026, 15:59:06 CDT → 10/25/2026, 15:59:08 CDT
- J5R: db `rg_qa_p2091_j5r_mvob917y`, API log `logs/api-J5R.txt`, 10/25/2026, 15:59:08 CDT → 10/25/2026, 15:59:09 CDT
- J6: db `rg_qa_p2091_j6_mvob92dp`, API log `logs/api-J6.txt`, 10/25/2026, 15:59:09 CDT → 10/25/2026, 15:59:11 CDT
- J7: db `rg_qa_p2091_j7_mvob93ng`, API log `logs/api-J7.txt`, 10/25/2026, 15:59:11 CDT → 10/25/2026, 15:59:12 CDT
- J8: db `rg_qa_p2091_j8_mvob94dq`, API log `logs/api-J8.txt`, 10/25/2026, 15:59:12 CDT → 10/25/2026, 15:59:13 CDT

## Evidence

- `results.json` (machine-readable, all steps)
- `http-bodies.jsonl` (every request/response; tokens redacted)
- `logs/api-*.txt` (cloud-api stdout/stderr per journey)
- `logs/migrate.txt` (real infra/tcp-postgres/migrate.mjs output per journey DB; strict, nothing swallowed)
- `logs/teacher-web.txt`, `logs/browser-J1B.txt`, `screens/J1B-*.png`, `logs/browser-J2B.txt`, `screens/J2B-*.png` (Teacher UI journeys)

## Classification of failures
All 3 failures are product findings (no harness bugs remain). Owner: Backend P2-103, which is not in 050d719.
- J3.10, PF-1 (medium): on pg, PickupPlanChangeRequest createdAt/decidedAt are not ISO-8601.
- J7.02, PF-3 (low): stageBatch without studentIds returns 500 INTERNAL instead of 422 VALIDATION (P2-097g contract 11e0899). Nothing is written.
- J7.03, PF-3 (low): stageBatch with studentIds [] returns 200 and moves the batch locked v2 -> staging v3, instead of 422 VALIDATION (minItems 1).
J2.02 and J2S.02 (PF-1 delegation dates) now PASS. Once P2-103 is in, J3.10, J7.02 and J7.03 should pass with no harness change. See `evidence/handoffs/TASK-P2-091.md`.

## Delta vs the bb8cf15 dry run (119 passed / 4 failed / 4 skipped / 0 not-run, 127 steps)
- Now 135 / 3 / 5 / 0 (143 steps), so 16 more steps. New steps: J1.05S, J2.06R, J2S.06R, J2B.05, J2B.06 (J2B renumbered .04–.09), J7.03, and J8 (10 steps; J8.09 skipped for Q3).
- J2.02 and J2S.02 went from failed to passed. J3.10 and J7.02 still fail; J7.02 now requires exactly 422 VALIDATION.
- P2-101 fixture order (commit -> verify -> handoff) is used in J1, J1B, J2, J2S, J2B and J5/J5R. No DB fixture touches driver_verification any more.

## Evidence integrity and secret scan
- Logs are `.txt`; this dir has 0 `*.log` files.
- `evidence-check.sh scan` = **CLEAN**. After `git add`, `evidence-check.sh git` = MATCH (no ignored or untracked entries; disk == `git ls-files`). Full output: `EVIDENCE-CHECK.txt`.
- Demo PIDs unchanged (`demo-pids-before.txt` == `demo-pids-after.txt`).
