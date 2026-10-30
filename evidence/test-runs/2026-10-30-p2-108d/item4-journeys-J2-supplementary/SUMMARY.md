# TASK-P2-091 e2e journey run

- Commit under test: `66775d3804332016236a825d12a803d1216e9502` (worktree HEAD `66775d3804332016236a825d12a803d1216e9502`)
- DB driver: pg (cloud-api /health persistence=pg)
- PostgreSQL: PostgreSQL 18.4 on x86_64-pc-linux-gnu on 127.0.0.1:55480
- cloud-api: http://127.0.0.1:4185 (AUTH_MODE=signed-synthetic, real HTTP)
- Teacher web: not started
- Started: 10/30/2026, 14:13:12 CDT; ended: 10/30/2026, 14:13:16 CDT
- Command: `bash tests/e2e-journeys/p2-091/run-p2091.sh 66775d3 J2,J2S`
- Setup: ok
- DB isolation: one fresh DB per journey (all unique): rg_qa_p2091_j2_mvvco2vc, rg_qa_p2091_j2s_mvvco451

## Totals

| passed | failed | skipped | not-run | total |
|---|---|---|---|---|
| 30 | 0 | 0 | 0 | 30 |

## passed (30)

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

## failed (0)

_none_

## skipped (0)

_none_

## not-run (0)

_none_

## Per journey

- J2: db `rg_qa_p2091_j2_mvvco2vc`, API log `logs/api-J2.txt`, 10/30/2026, 14:13:12 CDT → 10/30/2026, 14:13:14 CDT
- J2S: db `rg_qa_p2091_j2s_mvvco451`, API log `logs/api-J2S.txt`, 10/30/2026, 14:13:14 CDT → 10/30/2026, 14:13:16 CDT

## Evidence

- `results.json` (machine-readable, all steps)
- `http-bodies.jsonl` (every request/response; tokens redacted)
- `logs/api-*.txt` (cloud-api stdout/stderr per journey)
- `logs/migrate.txt` (real infra/tcp-postgres/migrate.mjs output per journey DB; strict, nothing swallowed)
- `logs/teacher-web.txt`, `logs/browser-J1B.txt`, `screens/J1B-*.png`, `logs/browser-J2B.txt`, `screens/J2B-*.png` (Teacher UI journeys)
