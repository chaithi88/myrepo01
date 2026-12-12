# P2-131q — Backend c5 final verification — 2026-12-12 (CST)

Target `95074a29` (parents `47d4f4e0`, `c046bee9`: confirmed). Branch `task/P2-131q-qa-c5` from `95074a29`, evidence-only.

## Diff (`diff-verification.txt`)
`git diff --stat 47d4f4e0..95074a29`: 122 files, +13117/−3. Non-evidence files: `services/cloud-api/src/services/dismissalService.ts` (7 lines: early confirm-physical terminal guard `if (row.release_commit_id && … === body.releaseCommitId && row.visit_id)` → `if (row.visit_id)`), new `services/cloud-api/test/p2-131c5-confirm-physical-terminal.test.ts`. Claim confirmed: only services/cloud-api and evidence changed.

## Results (CST), all on 95074a29
| suite | window | passed/failed/skipped/not-run | exit |
|---|---|---|---|
| P2-131q pg pass, TCP pg 18.4 127.0.0.1:55683, scratch DB | 01:39:27–01:39:35 | **103/0/14/23** (140) | 0 |
| closed-port control :55686 | 01:39:42–01:39:43 | ECONNREFUSED, no fallback | 1 |
| sql.js pass (separate, explicit CLOUD_DB_DRIVER=sqljs) | 01:39:43 | **3/0/0/0**; unset and pg refused, exit 2 | 0 |
| contracts | 01:39:44–01:39:45 | **321/0** | 0 |
| canonical 11 files | 01:39:45–01:39:57 | **123/0/0/0** | 0 |
| official3 (headless, absolute evidence path) | 01:40:00–01:40:48 | **138/0/5/0** (143) | 0 |

## c5 cells (`c5-cells-independent-check.txt`)
| cell | expected | actual | status 409 | code | message | zero writes |
|---|---|---|---|---|---|---|
| Q131q-15.5.1-std-confirmPhysicalHandoff-cancelled | 409 INVALID_TRANSITION, "Visit is cancelled", zero writes | 409/INVALID_TRANSITION, message=Visit is cancelled, writes=none | yes | yes | yes | yes |
| Q131q-13.2.1-confirmPhysicalHandoff-cancelled | same | 409/INVALID_TRANSITION, message=Visit is cancelled, writes=none | yes | yes | yes | yes |

Fixture for both: mark-absent, cancel `all_students_non_car`, confirm-physical with any releaseCommitId (std: row=absent bound=true). No oracle changed.

## Failures
None. No QA fixture, product defect or new failure.

## Final P2-131q catalog status (pg pass on 95074a29)
140 catalog entries: 103 passed, 0 failed, 14 skipped (BLOCKED-ON-CONTRACT), 23 not-run. Plus the separate sql.js pass 3/0.

Not-run (23):
- Separate baseline suites (4): Q131q-H-03, Q131q-C-REG-OFFICIAL3, Q131q-C-REG-CANON121, Q131q-C-REG-RF5O2.
- Browser pass needed (1): Q131q-C-TV-01 (Teacher UI label check).
- Not reachable via product routes (9): Q131q-10.5.3d, Q131q-10.5.7, Q131q-10.5.12b, Q131q-11.2.5, Q131q-13.2.1-commitReservation-cancelled, Q131q-13.2.1-commitDelegationConsumption-cancelled, Q131q-15.5.1-std-window-confirmPhysicalHandoff (§17.5 :621), Q131q-15.5.1-std-window-exit; reasons in `catalog-status.txt`.
- Awaiting P2-131s notes flip (1): Q131q-13.2.5-matrix-notes.
- PGlite pass not-run, harness pg-only (6): Q131q-15.5.4-nf30-{mark-absent,dismiss-other-method,revert}-{upper,mixed}-pglite.
- Separate explicit sql.js pass (3): Q131q-15.5.4-nf30-{mark-absent,dismiss-other-method,revert}-sqljs — run there, 3/0.

BLOCKED-ON-CONTRACT (14, skipped): Q131q-BLK-Q4 (Q4 / PRD-009.1), QVC1, QA1 (= Q-VC2), QLBL1, QA2 (Q-A2 / Q-C4), QA3, QA15, QC10 (RCC reports Q-C10 closed as skipped, as reported by Coordinator; catalog still lists it), AUDIT, CUSTODY, OFFLINE, OLDQ (old P2-076-Q1/Q2/Q4), QRBYPASS, DELEGQR.

Open items:
1. RCC INVALID_TRANSITION classification: the contract calls the code a refusal with zero writes but does not say how the RCC UI classifies it; Architect confirmation requested (a10 review, `../2026-12-12-P2-131q-a9/a10/rcc-review/RCC-C4-REVIEW.md`).
2. VERSION_CONFLICT screen gap: no mounted-screen test drives VERSION_CONFLICT to the stale banner; classification-level coverage only.
