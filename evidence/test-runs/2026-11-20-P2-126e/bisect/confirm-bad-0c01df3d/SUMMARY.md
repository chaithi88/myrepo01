# TASK-P2-091 e2e journey run

- Commit under test: `0c01df3d594ef855c6ac921113e14cfd16b4b88d` (worktree HEAD `0c01df3d594ef855c6ac921113e14cfd16b4b88d`)
- DB driver: pg (cloud-api /health persistence=pg)
- PostgreSQL: PostgreSQL 18.4 on x86_64-pc-linux-gnu on 127.0.0.1:55480
- cloud-api: http://127.0.0.1:4185 (AUTH_MODE=signed-synthetic, real HTTP)
- Teacher web: http://localhost:3185 (next dev, NEXT_PUBLIC_API_BASE_URL=http://127.0.0.1:4185); browser {"channel":"chrome","version":"156.0.8078.47","display":":12","headless":false,"teacherBase":"http://localhost:3185"}
- Started: 11/20/2026, 03:03:18 CST; ended: 11/20/2026, 03:03:48 CST
- Command: `bash tests/e2e-journeys/p2-091/run-p2091.sh 0c01df3d594ef855c6ac921113e14cfd16b4b88d J5,J5R,J1B,J2B`
- Setup: ok
- DB isolation: one fresh DB per journey (all unique): rg_qa_p2091_j1b_mwor4m78, rg_qa_p2091_j2b_mwor4tgg, rg_qa_p2091_j5_mwor588k, rg_qa_p2091_j5r_mwor58v3

## Totals

| passed | failed | skipped | not-run | total |
|---|---|---|---|---|
| 20 | 4 | 2 | 14 | 40 |

## passed (20)

| step | title | note |
|---|---|---|
| J1B.00 | Fixtures: Jordan ready_for_pickup; ACTIVE authorized_driver row; seeded driver verification KEPT (recorded before any party -> not current under P2-101; a current one is recorded via the API after commit in J1B.08) | OpenAPI authorizeHandoff P2-097b preconditions; TASK-P2-101 NF-10 + open item 4 |
| J1B.01 | UI: sign in as seeded Oak pickup_staff actor -> /pickup, select the Enhanced session; guardian arrival + guardian pickup panels shown, no denial banners | TASK-P2-093 handoff (panels on /pickup in ENHANCED_SECURITY for pickup_staff; others see a denial banner); specs/08 |
| J1B.02 | UI guardian LIST: linked active guardian Avery listed by NAME (no guardian id in visible text), confirmable; pickup panel arrival not yet recorded, Reserve disabled | OpenAPI listVisitStudentGuardians (names only, confirmable); TASK-P2-093 (each step enabled only by the server-confirmed previous result); P2-097 D7 |
| J1B.03 | UI CONFIRM ARRIVAL -> confirmed banner; API: visit party guardian recorded; pickup panel arrival "guardian recorded", ONLY Reserve enabled; dismissal unchanged (arrival grants nothing) | OpenAPI confirmGuardianArrival; Proposal §2 (arrival grants no authority); TASK-P2-093 step gating; specs/08 |
| J1B.04 | UI RESERVE -> reserve done; Commit enabled, Authorize/Physical disabled; partyType guardian only (no guardian id); API: reservation uncommitted, guardian party; dismissal unchanged | Proposal §5; TASK-P2-088c; TASK-P2-093/P2-097 D7 (partyType only); specs/08 |
| J1B.05 | UI COMMIT -> commit done; API: reservation committed (releaseCommitId); dismissal STILL ready_for_pickup (commit != authorize) | Proposal §6; specs/08 ("release commit pending" distinct); TASK-P2-093 step model |
| J1B.06 | UI READY-CARD opened from Jordan's ready card: split dialog; "Authorize release" enabled, "Confirm physical handoff" DISABLED before authorize | P2-097 Part 2 (e) + specs/05 l.24/ADR-008 (separate authorize and physical actions); TASK-P2-093b handoff (physical enabled only on server release_authorized with releaseCommitId) |
| J1B.07 | UI NEGATIVE: Authorize with NO CURRENT driver verification (only the seeded pre-party one) -> refused in the ready-card; Physical STAYS disabled; API: dismissal unchanged (server 403 DRIVER_VERIFICATION_REQUIRED, nothing written) | OpenAPI authorizeHandoff P2-097b "Driver verification (Enhanced, both party types)"; TASK-P2-101 NF-10; TASK-P2-093b (refusals show copy; physical gated on server state) |
| J2B.00 | API: Avery creates a delegation for Jordan; delegate claim approve-access + mint presentation (the delegate pass token); Jordan ready_for_pickup | specs/09 delegation + delegate pass; OpenAPI createDelegation / approveClaimAccess / mintPresentation |
| J2B.01 | UI verifier (enhanced_verifier): /pickup Enhanced session; field EMPTY (no seed prefill); operator types the delegate token; field holds exactly that token | TASK-P2-093c handoff (no seed-token prefill; typed token survives remount); specs/05 operator-assisted token entry |
| J2B.02 | UI Validate -> valid: true, consumed: false, delegationId shown; API: delegation still active, not consumed (validate is read-only) | specs/05 (validate != consume); OpenAPI validateQrPresentation |
| J2B.03 | UI pickup staff (new browser context): type token, Validate, Reserve release, Commit consumption -> API delegation consumed with releaseCommitId; dismissal NOT handed_over | specs/05 (consume != physical); OpenAPI reserve/commit; specs/09 |
| J2B.04 | UI split ready-card (Continue to physical): Authorize enabled, Physical DISABLED before authorize | P2-097 (e); specs/05 l.24/ADR-008; TASK-P2-093b |
| J2B.05 | UI NEGATIVE: Authorize with only the seeded (pre-party) verification -> refused (browser saw 403 DRIVER_VERIFICATION_REQUIRED); Physical STAYS disabled; dismissal unchanged | TASK-P2-101 NF-10 (only a verification recorded at/after the committed party, naming it, counts; else 403 DRIVER_VERIFICATION_REQUIRED); OpenAPI authorizeHandoff P2-097b; TASK-P2-093b |
| J5.01 | ARRIVAL (guardian Avery) -> 200 | Proposal §2 |
| J5.02 | AUTHORIZATION: reserve (guardian) -> 200 | Proposal §5 |
| J5.03 | COMMIT -> 200 releaseCommitId | Proposal §6 |
| J5R.01 | ARRIVAL (guardian Avery) -> 200 | Proposal §2 |
| J5R.02 | AUTHORIZATION: reserve (guardian) -> 200 | Proposal §5 |
| J5R.03 | COMMIT -> 200 releaseCommitId | Proposal §6 |

## failed (4)

| step | title | error | classification |
|---|---|---|---|
| J1B.08 | UI NEGATIVE: driver verification recorded (API) but authorized_driver row INACTIVE -> Authorize refused; Physical STAYS disabled; dismissal unchanged (403 AUTHORIZATION_INVALID); row restored | driver-verifications: expected 201, got 422 {"code":"DRIVER_PERSON_MISMATCH","message":"driverPersonId must match the recorded pickup person on this visit","requestId":"req_mwor4teh_hmweqs"} | unclassified |
| J2B.06 | UI verifier (enhanced_verifier page from J2B.01/02): "Record driver verification" AFTER the commit -> "Driver verified"; a new verification row exists on the visit | locator.waitFor: Timeout 15000ms exceeded. \| Call log: \|   - waiting for getByRole('region', { name: 'Enhanced verifier panel' }).getByRole('button', { name: /^Driver verified$/ }) to be visible \|  | unclassified |
| J5.04 | Driver verification AFTER the commit (product endpoint) -> 201 | expected 201, got 422 {"code":"DRIVER_PERSON_MISMATCH","message":"driverPersonId must match the recorded pickup person on this visit","requestId":"req_mwor58ub_rsgk68"} | unclassified |
| J5R.04 | Driver verification AFTER the commit (product endpoint) -> 201 | expected 201, got 422 {"code":"DRIVER_PERSON_MISMATCH","message":"driverPersonId must match the recorded pickup person on this visit","requestId":"req_mwor59hm_9sie0v"} | unclassified |

## skipped (2)

| step | title | note |
|---|---|---|
| J5.10 | Handoff refusal writes a refusal audit row | Q-C (refusal audit rows) is open for Chandra |
| J5.11 | Restricted creator reads/revokes own delegation by id | OPEN-A (awaiting Chandra Q2/Q3) |

## not-run (14)

| step | title | note |
|---|---|---|
| J1B.09 | UI AUTHORIZE (separate action) -> API release_authorized with releaseCommitId = committed id (available via board API); NOT handed_over; Physical now ENABLED | depends on failed step J1B.08 |
| J1B.10 | UI CONFIRM PHYSICAL HANDOFF (separate action) -> API handed_over | depends on failed step J1B.08 |
| J1B.11 | Cross-surface after UI flow: Parent Today handed_over/completed; Teacher list = snapshot = RCC (state, version, releaseCommitId) | depends on failed step J1B.08 |
| J2B.07 | UI Authorize (retry in the same ready-card) -> API release_authorized with releaseCommitId = delegate consumption commit; Physical enabled | depends on failed step J2B.06 |
| J2B.08 | UI Confirm physical handoff -> API handed_over; delegation stays consumed | depends on failed step J2B.06 |
| J2B.09 | Cross-surface: Parent Today handed_over/completed; Teacher list = snapshot = RCC (state, version, releaseCommitId) | depends on failed step J2B.06 |
| J5.05 | Restriction added after commit (DB fixture: Avery->Jordan gets the seeded restriction shape) | depends on failed step J5.04 |
| J5.06 | HANDOFF after restriction -> 403 AUTHORIZATION_INVALID; dismissal unchanged | depends on failed step J5.04 |
| J5.07 | History preserved: committed reservation not voided; reserve/commit audit rows still present (none removed) | depends on failed step J5.04 |
| J5.08 | Parent Today omits the now-restricted child for Avery (no restriction detail) | depends on failed step J5.04 |
| J5.09 | Teacher and RCC reads agree: Jordan still ready_for_pickup (not released) | depends on failed step J5.04 |
| J5R.05 | Concurrent: handoff HTTP and restriction write fired together -> outcome is 200 release_authorized or 403 AUTHORIZATION_INVALID, never 5xx | depends on failed step J5R.04 |
| J5R.06 | Post-race state matches the response on Teacher and RCC reads | depends on failed step J5R.04 |
| J5R.07 | Fail-closed after race: with the restriction in place a further handoff is refused and no new authorization can be reserved | depends on failed step J5R.04 |

## Per journey

- J1B: db `rg_qa_p2091_j1b_mwor4m78`, API log `logs/api-J1B.txt`, 11/20/2026, 03:03:18 CST → 11/20/2026, 03:03:27 CST
- J2B: db `rg_qa_p2091_j2b_mwor4tgg`, API log `logs/api-J2B.txt`, 11/20/2026, 03:03:27 CST → 11/20/2026, 03:03:46 CST
- J5: db `rg_qa_p2091_j5_mwor588k`, API log `logs/api-J5.txt`, 11/20/2026, 03:03:46 CST → 11/20/2026, 03:03:47 CST
- J5R: db `rg_qa_p2091_j5r_mwor58v3`, API log `logs/api-J5R.txt`, 11/20/2026, 03:03:47 CST → 11/20/2026, 03:03:48 CST

## Evidence

- `results.json` (machine-readable, all steps)
- `http-bodies.jsonl` (every request/response; tokens redacted)
- `logs/api-*.txt` (cloud-api stdout/stderr per journey)
- `logs/migrate.txt` (real infra/tcp-postgres/migrate.mjs output per journey DB; strict, nothing swallowed)
- `logs/teacher-web.txt`, `logs/browser-J1B.txt`, `screens/J1B-*.png`, `logs/browser-J2B.txt`, `screens/J2B-*.png` (Teacher UI journeys)
