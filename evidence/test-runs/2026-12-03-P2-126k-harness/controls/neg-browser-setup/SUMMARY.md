# TASK-P2-091 e2e journey run

- Commit under test: `d19d222266572378c16db4451591f2d8b2b4ce43` (worktree HEAD `d19d222266572378c16db4451591f2d8b2b4ce43`)
- DB driver: pg (cloud-api /health persistence=pg)
- PostgreSQL: PostgreSQL 18.4 on x86_64-pc-linux-gnu on 127.0.0.1:55480
- cloud-api: http://127.0.0.1:4185 (AUTH_MODE=signed-synthetic, real HTTP)
- Teacher web: http://localhost:3185 (next dev, NEXT_PUBLIC_API_BASE_URL=http://127.0.0.1:4185); browser null
- Started: 12/03/2026, 19:47:27 CST; ended: 12/03/2026, 19:47:33 CST
- Command: `bash tests/e2e-journeys/p2-091/run-p2091.sh d19d222266572378c16db4451591f2d8b2b4ce43 J1B,J2B,J6`
- Setup: ok
- DB isolation: one fresh DB per journey (all unique): rg_qa_p2091_j1b_mx8bq1fk, rg_qa_p2091_j2b_mx8bq49s, rg_qa_p2091_j6_mx8bq4vb

## Totals

| passed | failed | skipped | not-run | total |
|---|---|---|---|---|
| 8 | 0 | 0 | 22 | 30 |

## passed (8)

| step | title | note |
|---|---|---|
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

## skipped (0)

_none_

## not-run (22)

| step | title | note |
|---|---|---|
| J1B.00 | Fixtures: Jordan ready_for_pickup; ACTIVE authorized_driver row; seeded driver verification KEPT (recorded before any party -> not current under P2-101; a current one is recorded via the API after commit in J1B.08) | journey setup failed: P2-091 BROWSER SETUP FAILED: RG_QA_HEADED=1 but display :99 is not live (no X socket at /tmp/.X11-unix/X99) |
| J1B.01 | UI: sign in as seeded Oak pickup_staff actor -> /pickup, select the Enhanced session; guardian arrival + guardian pickup panels shown, no denial banners | journey setup failed: P2-091 BROWSER SETUP FAILED: RG_QA_HEADED=1 but display :99 is not live (no X socket at /tmp/.X11-unix/X99) |
| J1B.02 | UI guardian LIST: linked active guardian Avery listed by NAME (no guardian id in visible text), confirmable; pickup panel arrival not yet recorded, Reserve disabled | journey setup failed: P2-091 BROWSER SETUP FAILED: RG_QA_HEADED=1 but display :99 is not live (no X socket at /tmp/.X11-unix/X99) |
| J1B.03 | UI CONFIRM ARRIVAL -> confirmed banner; API: visit party guardian recorded; pickup panel arrival "guardian recorded", ONLY Reserve enabled; dismissal unchanged (arrival grants nothing) | journey setup failed: P2-091 BROWSER SETUP FAILED: RG_QA_HEADED=1 but display :99 is not live (no X socket at /tmp/.X11-unix/X99) |
| J1B.04 | UI RESERVE -> reserve done; Commit enabled, Authorize/Physical disabled; partyType guardian only (no guardian id); API: reservation uncommitted, guardian party; dismissal unchanged | journey setup failed: P2-091 BROWSER SETUP FAILED: RG_QA_HEADED=1 but display :99 is not live (no X socket at /tmp/.X11-unix/X99) |
| J1B.05 | UI COMMIT -> commit done; API: reservation committed (releaseCommitId); dismissal STILL ready_for_pickup (commit != authorize) | journey setup failed: P2-091 BROWSER SETUP FAILED: RG_QA_HEADED=1 but display :99 is not live (no X socket at /tmp/.X11-unix/X99) |
| J1B.06 | UI READY-CARD opened from Jordan's ready card: split dialog; "Authorize release" enabled, "Confirm physical handoff" DISABLED before authorize | journey setup failed: P2-091 BROWSER SETUP FAILED: RG_QA_HEADED=1 but display :99 is not live (no X socket at /tmp/.X11-unix/X99) |
| J1B.07 | UI NEGATIVE: Authorize with NO CURRENT driver verification (only the seeded pre-party one) -> refused in the ready-card; Physical STAYS disabled; API: dismissal unchanged (server 403 DRIVER_VERIFICATION_REQUIRED, nothing written) | journey setup failed: P2-091 BROWSER SETUP FAILED: RG_QA_HEADED=1 but display :99 is not live (no X socket at /tmp/.X11-unix/X99) |
| J1B.08 | UI NEGATIVE: driver verification recorded (API) but authorized_driver row INACTIVE -> Authorize refused; Physical STAYS disabled; dismissal unchanged (403 AUTHORIZATION_INVALID); row restored | journey setup failed: P2-091 BROWSER SETUP FAILED: RG_QA_HEADED=1 but display :99 is not live (no X socket at /tmp/.X11-unix/X99) |
| J1B.09 | UI AUTHORIZE (separate action) -> API release_authorized with releaseCommitId = committed id (available via board API); NOT handed_over; Physical now ENABLED | journey setup failed: P2-091 BROWSER SETUP FAILED: RG_QA_HEADED=1 but display :99 is not live (no X socket at /tmp/.X11-unix/X99) |
| J1B.10 | UI CONFIRM PHYSICAL HANDOFF (separate action) -> API handed_over | journey setup failed: P2-091 BROWSER SETUP FAILED: RG_QA_HEADED=1 but display :99 is not live (no X socket at /tmp/.X11-unix/X99) |
| J1B.11 | Cross-surface after UI flow: Parent Today handed_over/completed; Teacher list = snapshot = RCC (state, version, releaseCommitId) | journey setup failed: P2-091 BROWSER SETUP FAILED: RG_QA_HEADED=1 but display :99 is not live (no X socket at /tmp/.X11-unix/X99) |
| J2B.00 | API: Avery creates a delegation for Jordan; delegate claim approve-access + mint presentation (the delegate pass token); Jordan ready_for_pickup | journey setup failed: P2-091 BROWSER SETUP FAILED: RG_QA_HEADED=1 but display :99 is not live (no X socket at /tmp/.X11-unix/X99) |
| J2B.01 | UI verifier (enhanced_verifier): /pickup Enhanced session; field EMPTY (no seed prefill); operator types the delegate token; field holds exactly that token | journey setup failed: P2-091 BROWSER SETUP FAILED: RG_QA_HEADED=1 but display :99 is not live (no X socket at /tmp/.X11-unix/X99) |
| J2B.02 | UI Validate -> valid: true, consumed: false, delegationId shown; API: delegation still active, not consumed (validate is read-only) | journey setup failed: P2-091 BROWSER SETUP FAILED: RG_QA_HEADED=1 but display :99 is not live (no X socket at /tmp/.X11-unix/X99) |
| J2B.03 | UI pickup staff (new browser context): type token, Validate, Reserve release, Commit consumption -> API delegation consumed with releaseCommitId; dismissal NOT handed_over | journey setup failed: P2-091 BROWSER SETUP FAILED: RG_QA_HEADED=1 but display :99 is not live (no X socket at /tmp/.X11-unix/X99) |
| J2B.04 | UI split ready-card (Continue to physical): Authorize enabled, Physical DISABLED before authorize | journey setup failed: P2-091 BROWSER SETUP FAILED: RG_QA_HEADED=1 but display :99 is not live (no X socket at /tmp/.X11-unix/X99) |
| J2B.05 | UI NEGATIVE: Authorize with only the seeded (pre-party) verification -> refused (browser saw 403 DRIVER_VERIFICATION_REQUIRED); Physical STAYS disabled; dismissal unchanged | journey setup failed: P2-091 BROWSER SETUP FAILED: RG_QA_HEADED=1 but display :99 is not live (no X socket at /tmp/.X11-unix/X99) |
| J2B.06 | UI verifier (enhanced_verifier page from J2B.01/02): "Record driver verification" AFTER the commit -> "Driver verified"; a new verification row exists on the visit | journey setup failed: P2-091 BROWSER SETUP FAILED: RG_QA_HEADED=1 but display :99 is not live (no X socket at /tmp/.X11-unix/X99) |
| J2B.07 | UI Authorize (retry in the same ready-card) -> API release_authorized with releaseCommitId = delegate consumption commit; Physical enabled | journey setup failed: P2-091 BROWSER SETUP FAILED: RG_QA_HEADED=1 but display :99 is not live (no X socket at /tmp/.X11-unix/X99) |
| J2B.08 | UI Confirm physical handoff -> API handed_over; delegation stays consumed | journey setup failed: P2-091 BROWSER SETUP FAILED: RG_QA_HEADED=1 but display :99 is not live (no X socket at /tmp/.X11-unix/X99) |
| J2B.09 | Cross-surface: Parent Today handed_over/completed; Teacher list = snapshot = RCC (state, version, releaseCommitId) | journey setup failed: P2-091 BROWSER SETUP FAILED: RG_QA_HEADED=1 but display :99 is not live (no X socket at /tmp/.X11-unix/X99) |

## Per journey

- J1B: db `rg_qa_p2091_j1b_mx8bq1fk`, API log `logs/api-J1B.txt`, 12/03/2026, 19:47:27 CST → 12/03/2026, 19:47:30 CST, setup error: P2-091 BROWSER SETUP FAILED: RG_QA_HEADED=1 but display :99 is not live (no X socket at /tmp/.X11-unix/X99)
- J2B: db `rg_qa_p2091_j2b_mx8bq49s`, API log `logs/api-J2B.txt`, 12/03/2026, 19:47:30 CST → 12/03/2026, 19:47:31 CST, setup error: P2-091 BROWSER SETUP FAILED: RG_QA_HEADED=1 but display :99 is not live (no X socket at /tmp/.X11-unix/X99)
- J6: db `rg_qa_p2091_j6_mx8bq4vb`, API log `logs/api-J6.txt`, 12/03/2026, 19:47:31 CST → 12/03/2026, 19:47:32 CST

## Evidence

- `results.json` (machine-readable, all steps)
- `http-bodies.jsonl` (every request/response; tokens redacted)
- `logs/api-*.txt` (cloud-api stdout/stderr per journey)
- `logs/migrate.txt` (real infra/tcp-postgres/migrate.mjs output per journey DB; strict, nothing swallowed)
- `logs/teacher-web.txt`, `logs/browser-J1B.txt`, `screens/J1B-*.png`, `logs/browser-J2B.txt`, `screens/J2B-*.png` (Teacher UI journeys)
