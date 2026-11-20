# TASK-P2-091 e2e journey run

- Commit under test: `1db6e61f5b77ec9e59fb00044ec397bf0c068eea` (worktree HEAD `1db6e61f5b77ec9e59fb00044ec397bf0c068eea`)
- DB driver: pg (cloud-api /health persistence=pg)
- PostgreSQL: PostgreSQL 18.4 on x86_64-pc-linux-gnu on 127.0.0.1:55480
- cloud-api: http://127.0.0.1:4185 (AUTH_MODE=signed-synthetic, real HTTP)
- Teacher web: not started
- Started: 11/20/2026, 02:58:46 CST; ended: 11/20/2026, 02:58:47 CST
- Command: `bash tests/e2e-journeys/p2-091/run-p2091.sh 1db6e61f5b77ec9e59fb00044ec397bf0c068eea J1`
- Setup: ok
- DB isolation: one fresh DB per journey (all unique): rg_qa_p2091_j1_mwoqysla

## Totals

| passed | failed | skipped | not-run | total |
|---|---|---|---|---|
| 16 | 0 | 1 | 0 | 17 |

## passed (16)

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

## failed (0)

_none_

## skipped (1)

| step | title | note |
|---|---|---|
| J1.15 | Handoff refusals (J1.05/J1.07) write an audit row | Q-C (refusal audit rows) is open for Chandra |

## not-run (0)

_none_

## Per journey

- J1: db `rg_qa_p2091_j1_mwoqysla`, API log `logs/api-J1.txt`, 11/20/2026, 02:58:46 CST → 11/20/2026, 02:58:47 CST

## Evidence

- `results.json` (machine-readable, all steps)
- `http-bodies.jsonl` (every request/response; tokens redacted)
- `logs/api-*.txt` (cloud-api stdout/stderr per journey)
- `logs/migrate.txt` (real infra/tcp-postgres/migrate.mjs output per journey DB; strict, nothing swallowed)
- `logs/teacher-web.txt`, `logs/browser-J1B.txt`, `screens/J1B-*.png`, `logs/browser-J2B.txt`, `screens/J2B-*.png` (Teacher UI journeys)
