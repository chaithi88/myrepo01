# P2-131q acceptance plan (Phase 1 — plan + scaffolds + baseline)

**Task:** P2-131q Phase 1 only (Coordinator, 2026-12-03 8:04 PM CT). Do **not** execute the wave against Backend's unmerged tip (`211b90bc` is held on a Security ruling; a cancel/discard + Q1/Q2 follow-up is coming).

**Contract baseline:** local main `d3c97391` (Merge P2-131a4b contracts). Authority: Chandra **t529u** (Thu 2026-12-03 6:49 PM CT, as reported by Coordinator) plus later Q1/Q2/Q3 approval (t529s2288, 7:47 PM CT) and P2-131a4b revert rulings (7:58 PM CT). Oracles are the contract (file:line), never implementation. Disposable synthetic fixtures only. Product routes only — no manual DB edits to force a close.

**Sources:** `evidence/handoffs/TASK-P2-131a-architect.md` §10.5 and §11.2; `docs/architecture/P2-131a_DISPOSITIONS_VISIT_EXIT_BATCH_CLOSE.md`; `docs/architecture/P2-131a3_RECONCILIATION_GAPS.md`; ADR-014 (`docs/architecture/DECISIONS.md`:240); `packages/contracts/openapi/openapi.yaml` (mark-absent ~5348, dismiss-other-method ~5450, revert ~5566, exitVisit ~5727, cancelVisit ~5808, discardBatch ~5944, begin-clearing ~6025, closeBatch ~6091).

## Pass criteria and reporting

- Every case is reported as exactly one of `passed`, `failed`, `skipped`, `not-run`.
- **passed:** assertions held on real TCP PostgreSQL (`CLOUD_DB_DRIVER=pg`).
- **failed:** assertion missed; the run exits non-zero. Oracles are not weakened.
- **skipped:** only declared BLOCKED-ON-CONTRACT cases, listed below with the verbatim question. Never a silent pass.
- **not-run:** routes/UI/migration not on main, or a suite executed outside this process (official3 / canonical 121 / closed-port). Reason must start with `awaiting P2-131…` / `awaiting 0020…` or name the external baseline suite.
- Phase 1 scaffold exit is 0 only when `failed=0` and every skip/not-run is declared. Wave execution (later) will require awaiting cases to run after the Coordinator's merged Backend SHA.
- official3 expected **138/0/5/0** exit 0 (headless, count-derived exit; declared skips J1.15, J4.19, J5.10, J5.11, J8.09). Canonical TCP pg **121/0/0/0** exit 0.
- Recording a disposition never releases a student, clears holds, resolves cases, or grants guardian authority (INV-DISP-1 / t529u). Revert never does those either (INV-REVERT-1).

## Case counts

Total **71** catalogued cases: **7** runnable on current main (4 of those are external baseline suites), **50** not-run awaiting a merge, **14** BLOCKED-ON-CONTRACT skips.

| Area | runnable | awaiting (not-run) | blocked (skip) | total |
|---|---:|---:|---:|---:|
| harness | 3 | 0 | 0 | 3 |
| regression-existing | 1 | 0 | 0 | 1 |
| chandra-t529u | 3 | 18 | 0 | 21 |
| §10.5 | 0 | 23 | 0 | 23 |
| §11.2 | 0 | 9 | 0 | 9 |
| BLOCKED-ON-CONTRACT | 0 | 0 | 14 | 14 |

No new official3 journeys are registered in this phase (adding them would change the 138/0/5/0 baseline). Browser cases are catalogued as journey-browser and will be added under `tests/e2e-journeys/` only when the routes exist and the addition is clean.

## Concurrency, cross-surface, reconciliation, holds, regressions

- **Concurrency:** `Q131q-C-CONC-01` (parallel record/revert/cancel/discard, one 200 + 409 STALE_VERSION/INVALID_TRANSITION) and `Q131q-10.5.7` (discard in-tx membership re-check). Stale probes: `Q131q-C-STALE-01`.
- **Cross-surface:** `Q131q-C-TV-01`, `Q131q-C-RCC-01`, `Q131q-C-PAR-01`, `Q131q-C-XSURF-01` — Teacher / RCC / Parent must match the server DismissalRow (state, otherMethod, visitId).
- **Reconciliation to close via product routes only:** `Q131q-C-EXIT-01`, `Q131q-C-BCLOSE-01`, `Q131q-C-SESS-01`, `Q131q-C-SESS-02`, `Q131q-C-RECON-01`, `Q131q-10.5.6`. Tests never raw-SQL the close.
- **Holds / restrictions:** `Q131q-C-HOLD-01`, `Q131q-C-REST-01`, `Q131q-11.2.4`, `Q131q-10.5.12a`.
- **Guardian + delegate regressions:** `Q131q-C-REG-OFFICIAL3` (official3), `Q131q-C-REG-CANON121` (canonical 121), `Q131q-C-REG-RF5O2` (J4/J5 + canonical priority/parent-enhanced).

## BLOCKED-ON-CONTRACT questions (verbatim)

These cases are skipped. Fail-closed defaults that the contract already ships are tested under the matching 10.5/11.2 case; this list does **not** invent a different answer.

### Q131q-BLK-Q4 — Q4 / PRD-009.1

- Oracle: P2-131a_…md:113-115,299; handoff :48
- Question (verbatim): Whether the classroom record is the "approved method-specific confirmation" (spec 08:19). Until then PRD-009.1 stays Not met / OPEN (design R4).

### Q131q-BLK-QVC1 — Q-VC1

- Oracle: P2-131a3_RECONCILIATION_GAPS.md:44
- Question (verbatim): May staff cancel a visit whose students are still `expected` because the pickup was *abandoned* (parent left, never arrived, vehicle gone)? That decides abandonment while a parent might still be on site, which is custody/policy authority nobody has granted. Fail-closed default (as contracted): not allowed. The only cancel reasons are the two server-verifiable ones. Staff must first record each student's disposition (absent, bus, walker, or the existing hold) and then cancel.

### Q131q-BLK-QA1 — Q-A1 (= Q-VC2)

- Oracle: P2-131a_…md:349; handoff :183
- Question (verbatim): Question for Chandra: what is the sanctioned route (retain, a defined hold-resolution workflow, or school_admin force-close with a closed reason)?  [Related:] Sanctioned terminal path for a pickup_resolved visit in a held batch, a batch mixing cancelled and live visits, or a visit with a held student? Default: none; session stays unclosable; details names it; no force-close.

### Q131q-BLK-QLBL1 — Q-LBL1

- Oracle: P2-131a3_RECONCILIATION_GAPS.md:57
- Question (verbatim): Q-LBL1 (OPEN): add a label to dismissal rows? Fail-closed default: no label; RCC keeps its client-side synthetic label (apps/rcc studentLabel) and the id. No schema change.

### Q131q-BLK-QA2 — Q-A2 / Q-C4

- Oracle: P2-131a_…md:350; handoff :184
- Question (verbatim): Question for Chandra: (a) admin must record a disposition [default]; (b) inactive students auto-excluded at close with audit; (c) an "excused" disposition?  [Also:] Close-blocking rows for students later deactivated, withdrawn, or (historically) unstaffed? Default: no override and no auto-exclude; the row stays and blocks close until a disposition is recorded.

### Q131q-BLK-QA3 — Q-A3

- Oracle: P2-131a_…md:351; handoff :185
- Question (verbatim): Question for Chandra: confirm this widening of decision 15, or keep the block on reserve/commit/handoff/confirm only?  [Also:] Should driver-verification, QR validate, presentation mint/renew, and guardian-arrival also return 409 STUDENT_UNAVAILABLE? Default (written as contract): yes; nothing written; no override.

### Q131q-BLK-QA15 — Q-A15

- Oracle: P2-131a_…md:398; handoff :262
- Question (verbatim): OPEN for Chandra: if a narrower reading is wanted (for example excluding expired or invalidated reservations, or QR-validate-only with no reserve), say so; until then the fail-closed default stands.

### Q131q-BLK-QC10 — Q-C10

- Oracle: P2-131a_…md:404-406; handoff :264,284
- Question (verbatim): Q-C10 pending. Whether reverts need any of those [dual control, second actor, notification to teacher or guardian, time window, visible "reverted-from" mark] is being asked of Chandra separately.

### Q131q-BLK-AUDIT — audit retention

- Oracle: P2-131a_…md:11,299; Coordinator brief
- Question (verbatim): Audit retention is untouched / undecided in this wave. Do not encode a retention period or purge rule.

### Q131q-BLK-CUSTODY — custody

- Oracle: P2-131a_…md:11,299; Coordinator brief
- Question (verbatim): Custody policy is untouched / out of scope (P2-131a out-of-scope includes new custody authority). Do not encode a custody rule.

### Q131q-BLK-OFFLINE — offline policy

- Oracle: P2-131a_…md:11,299; Coordinator brief
- Question (verbatim): Offline policy is untouched / undecided in this wave. Do not encode offline behaviour.

### Q131q-BLK-OLDQ — old Q1/Q2/Q4

- Oracle: P2-131a_…md:11,299; Coordinator brief
- Question (verbatim): Old Q1/Q2/Q4 remain listed as untouched in the contract out-of-scope line (Q1/Q2/Q3 were later approved in §9; Q4 / PRD-009.1 stays OPEN as Q131q-BLK-Q4). Do not re-litigate or invent answers beyond the approved §9 table and the still-OPEN Q4.

### Q131q-BLK-QRBYPASS — QR bypass

- Oracle: P2-131a_…md:11,299; Coordinator brief
- Question (verbatim): QR bypass is untouched / undecided in this wave. Do not encode a bypass rule.

### Q131q-BLK-DELEGQR — delegate-without-QR

- Oracle: P2-131a_…md:11,299; Coordinator brief
- Question (verbatim): Delegate-without-QR is untouched / undecided in this wave. Do not encode a delegate-without-QR rule.

## Traceability matrix

| Case id | Criterion | Layer | Oracle | Expected (status/code/audit/no-write) | Fixtures | Dependency | Exec |
|---|---|---|---|---|---|---|---|
| `Q131q-H-01` | Phase-1 harness integrity: CLOUD_DB_DRIVER=pg required | unit | tests/acceptance/tcp-pg-harness.ts:45-53 (existing refuse PGlite); this suite tightens to pg-only | If CLOUD_DB_DRIVER is unset, sqljs, or pglite, openP2131qHarness throws before any test and does not open sql.js/PGlite. | none (env only) | none (QA harness) | RUN (main) |
| `Q131q-H-02` | Phase-1 harness integrity: real TCP pg guard | api-tcp-pg | tests/acceptance/tcp-pg-harness.ts:16-21,182-216 | openTcpPgStore succeeds only on loopback TCP PostgreSQL; driver=pg; not 5432; not rideguard_cloud; version() contains PostgreSQL. | throwaway TCP pg (unique ROOT) | DevOps throwaway-pg.sh | RUN (main) |
| `Q131q-H-03` | Closed-port fail-loud (baseline control) | api-tcp-pg | tests/acceptance/tcp-pg-harness.ts:16-21; migrate.mjs fail-loud (no sql.js/PGlite fallback) | Unreachable RG_QA_PG_ADMIN_URL → non-zero exit, ECONNREFUSED or SETUP FAILED, no sql.js/PGlite fallback. | closed unused TCP port | none | RUN (main) |
| `Q131q-REG-01` | Chandra: existing session start still works (product routes only) | api-tcp-pg | existing session APIs (pre-P2-131); P2-131a §2.6 L197-202 (reuse close/reopen; no new session route) | POST /v1/sessions + /start on a seed-derived date returns 201/200. Honest fail if product regresses. | Oak synthetic; schoolDatesFromSeed | none (on main) | RUN (main) |
| `Q131q-C-TV-01` | TeacherView bus/walker/absent dispositions | journey-browser | P2-131a_DISPOSITIONS_VISIT_EXIT_BATCH_CLOSE.md:267-274 (§7 mapping); OpenAPI openapi.yaml:25 | Teacher UI shows server outcome labels for absent / bus / walker; never infers collected/released from a disposition; no undo control. | provisioned session + recorded dispositions | P2-131b/c + P2-131t Teacher | NOT-RUN (awaiting P2-131t Teacher merge (and P2-131b/c)) |
| `Q131q-C-RCC-01` | Matching RCC status for bus/walker/absent | api-tcp-pg | P2-131a_…md:267-274; ADR-014 DECISIONS.md:240-298 | RCC snapshot/list shows the same disposition tag as the dismissal row; otherMethod bus\|walker additive; retained otherMethod null. | same session as Teacher/Parent | P2-131b/c + RCC | NOT-RUN (awaiting RCC P2-131r follow-up / P2-131b/c merge) |
| `Q131q-C-PAR-01` | Matching Parent status for bus/walker/absent | api-tcp-pg | P2-131a_…md:267-274; ParentTodayChild.otherMethod (OpenAPI ~8190 region / contract §7) | GET /v1/parent/today: absent → broadStatus other / dismissalState absent; bus\|walker → dismissed_other_method + otherMethod; no leftover tag after revert. | guardian-linked child in session | P2-131b/c + Parent | NOT-RUN (awaiting Parent contract+app follow-up / P2-131b/c merge) |
| `Q131q-C-EXIT-01` | Visit-exit reconciling the dismissal session | api-tcp-pg | P2-131a_…md:161-171 §2.3; §8.6 L225-226; OpenAPI exitVisit ~5727 | POST /v1/visits/{visitId}/exit only from pickup_resolved, rcc_operator, physicalExitConfirmed true; 409 otherwise; nothing written on refusal; reconciling uses this route, not SQL. | pickup_resolved visit in authorized batch | P2-131c | NOT-RUN (awaiting P2-131b/c merge) |
| `Q131q-C-BCLOSE-01` | Batch-close reconciling the dismissal session | api-tcp-pg | P2-131a_…md:173-195 §2.4-2.5; OpenAPI begin-clearing ~6025, closeBatch ~6091 | begin-clearing then close; close refused while a member visit is not exited/cancelled; rcc_operator only. | batch whose visits are exited/cancelled | P2-131c | NOT-RUN (awaiting P2-131b/c merge) |
| `Q131q-C-SESS-01` | Integrated with EXISTING session close (no new close route) | api-tcp-pg | P2-131a_…md:197-202 §2.6; §8.7 L226-227 | school_admin close via existing route after dispositions → visit exit → begin-clearing → batch close. No SQL. Closure report lists every student. 409 DISPOSITION_INCOMPLETE while expected rows remain. | mixed car + absent + bus + walker session | P2-131b/c | NOT-RUN (awaiting P2-131b/c merge) |
| `Q131q-C-SESS-02` | Existing session reopen does not revert dispositions | api-tcp-pg | P2-131a_…md:201-202; §8.10 L229 | closed → reopened leaves dispositions, visits, batches unchanged; does not grant pickup; disposition routes available only for still-non-terminal rows (none after a legal close). | successfully closed session | P2-131b/c | NOT-RUN (awaiting P2-131b/c merge) |
| `Q131q-C-INV-01` | Recording a disposition never releases, clears holds, resolves cases, or grants guardian authority | api-tcp-pg | P2-131a_…md:133-134, §6 invariants; OpenAPI:25; t529u | After mark-absent / dismiss-other-method: no write to release_reservation, delegation, visit_party, driver_verification, exception_case, hold_*, guardian authority, signal_command. Hold columns unchanged. No release_commit_id written. | expected row ± an existing hold on a sibling; snapshot tables | P2-131b/c | NOT-RUN (awaiting P2-131b/c merge) |
| `Q131q-C-VEH-01` | No bus routing / vehicle identification / new custody authority | api-tcp-pg | P2-131a_…md:11 (out of scope); §2.2 L154; OpenAPI dismiss-other-method body allowlist ~5450 | Any vehicle/visit/batch/plate/lane/QR/reservation/commit/delegation/driver/guardian/receiving-staff key on dismiss-other-method → 422 VALIDATION, nothing written. | expected unbound row, matching plan | P2-131b/c | NOT-RUN (awaiting P2-131b/c merge) |
| `Q131q-C-SCOPE-01` | School isolation (CROSS_SCHOOL_DENIED) | api-tcp-pg | P2-131a_…md:212 §3.2 | X-School-Id for a school the actor has no membership in → 403 CROSS_SCHOOL_DENIED, nothing written (record, revert, exit, discard, cancel). | Oak actor + Pinecrest school header (or vice versa) | P2-131b/c | NOT-RUN (awaiting P2-131b/c merge) |
| `Q131q-C-IDEM-01` | Duplicate / idempotent replay (same key + body) | api-tcp-pg | P2-131a_…md:130, §8.9 L228 | Same actor+route+target+key+body → stored 200, no new audit, no new event, no write. Replay re-runs role/classroom checks first. | successful record then replay | P2-131b/c | NOT-RUN (awaiting P2-131b/c merge) |
| `Q131q-C-IDEM-02` | Duplicate key + different body | api-tcp-pg | P2-131a_…md:130, §8.9 L228 | 409 IDEMPOTENCY_KEY_REUSE, nothing written. | successful record then same key other body | P2-131b/c | NOT-RUN (awaiting P2-131b/c merge) |
| `Q131q-C-STALE-01` | Stale version | api-tcp-pg | P2-131a_…md:131,220 §3.10; STALE_VERSION / VERSION_CONFLICT | Pre-check stale expectedVersion → 409 VERSION_CONFLICT; lost CAS → 409 STALE_VERSION (or INVALID_TRANSITION if the row moved). Zero writes on the stale attempt. | two versions of the same dismissal | P2-131b/c | NOT-RUN (awaiting P2-131b/c merge) |
| `Q131q-C-CONC-01` | Concurrent transitions (parallel requests, version/stale) | api-tcp-pg | P2-131a_…md:131,223 §3.13 (lockStudentRelease + in-tx re-check + CAS) | Two parallel record/revert/cancel/discard with the same version: exactly one 200; the other 409 STALE_VERSION or INVALID_TRANSITION; no double-write; snapshot shows a single transition. | one expected row; parallel inject | P2-131b/c | NOT-RUN (awaiting P2-131b/c merge) |
| `Q131q-C-HOLD-01` | Holds remaining effective | api-tcp-pg | P2-131a_…md:221 §3.11; §8.4 L223; Q-A14 L382-384 | held → 409 INVALID_TRANSITION on record and on revert; hold_* unchanged; retain remains the exit. No new terminal path (Q-A1 default). | held student in active session | P2-131b/c | NOT-RUN (awaiting P2-131b/c merge) |
| `Q131q-C-REST-01` | Restrictions remaining effective | api-tcp-pg | existing restriction oracles (J5 / parent-enhanced); P2-131 must not lift them. Contract does not redefine restriction rules. | A restricted student still refuses the same pickup paths after a sibling disposition. Disposition does not resolve or bypass a restriction. | existing restriction fixture + disposition on another child | P2-131b/c + existing restriction product | NOT-RUN (awaiting P2-131b/c merge) |
| `Q131q-C-XSURF-01` | Consistent Teacher / Parent / RCC outcomes (cross-surface) | journey-browser | P2-131a_…md:267-274 §7; handoff §2 rules (show server outcome only) | After each successful record/revert, Teacher label, RCC tag, Parent today, and API DismissalRow agree on state + otherMethod + visitId. No client inference. | one session observed on three surfaces | P2-131b/c + Teacher + RCC + Parent | NOT-RUN (awaiting P2-131b/c + Teacher + RCC + Parent) |
| `Q131q-C-RECON-01` | Session reconciliation using product workflows with no manual DB edits | api-tcp-pg | P2-131a_…md:199-200, §8.7; P2-131a3_RECONCILIATION_GAPS.md; ADR-014 | Clean close order uses only product APIs. Tests never UPDATE/DELETE dismissal/visit/batch rows. Close query reads student_dismissal only (Q-A10a). | full mixed session | P2-131b/c | NOT-RUN (awaiting P2-131b/c merge) |
| `Q131q-C-REG-OFFICIAL3` | Existing guardian and delegate pickup regressions (official3) | official3 | existing official3 oracles (unchanged); run-p2091.sh count-derived exit, headless default | official3 138/0/5/0 exit 0 on current main (declared skips J1.15, J4.19, J5.10, J5.11, J8.09). Browser journeys actually run headless. | run-p2091.sh throwaway TCP 55480 | none (baseline on main) | RUN (main) |
| `Q131q-C-REG-CANON121` | Canonical TCP pg 121 regression | canonical-121 | existing 11-file canonical set; fail-loud migrate.mjs | 121/0/0/0 exit 0, CLOUD_DB_DRIVER=pg, ceiling 0019 unless a new migration has landed. | throwaway TCP pg unique port/ROOT | none (baseline on main) | RUN (main) |
| `Q131q-C-REG-RF5O2` | RF5 / O2 style restriction + retain regressions | official3 | j4-session-exceptions-permissions.ts / j5-restriction.ts oracles (official3); canonical priority-failures / parent-enhanced | Covered by official3 (J4/J5 including declared Chandra skips) and canonical 121. No new restriction policy is encoded here. | same as official3 + canonical | none (baseline) | RUN (main) |
| `Q131q-10.5.1a` | §10.5.1 check order: dismiss-other-method on ready_for_pickup (bound visit) is 409 INVALID_TRANSITION, not METHOD_MISMATCH | api-tcp-pg | handoff TASK-P2-131a-architect.md:232; P2-131a_…md:310-318 §10.1 (state before plan) | 409 INVALID_TRANSITION; code is not METHOD_MISMATCH; zero writes. | row state ready_for_pickup, visit bound, plan may or may not match | P2-131b/c | NOT-RUN (awaiting P2-131b/c merge) |
| `Q131q-10.5.1b` | §10.5.1 expected unbound row gets METHOD_MISMATCH only when the plan differs or is missing | api-tcp-pg | handoff :232; P2-131a_…md:297 Q3; OpenAPI dismiss-other-method ~5480-5501 | Matching live plan + expected unbound → 200 dismissed_other_method. Missing plan or method≠plan → 409 METHOD_MISMATCH, zero writes. Bound visit also METHOD_MISMATCH (10.5.13). | pickup_plan for (school, student, school_date) | P2-131b/c | NOT-RUN (awaiting P2-131b/c merge) |
| `Q131q-10.5.2a` | §10.5.2 mark-absent on expected bound to a queued visit succeeds and keeps visitId | api-tcp-pg | handoff :233; P2-131a_…md:320-328 §10.2 (ruling 2) | 200 state=absent; visitId unchanged (kept); version+1. | queued visit with expected student | P2-131b/c | NOT-RUN (awaiting P2-131b/c merge) |
| `Q131q-10.5.2b` | §10.5.2 sibling stays expected; visit continues; absent student STUDENT_UNAVAILABLE on reserve, both commits, handoff, confirm; exit/batch does not mark them handed_over | api-tcp-pg | handoff :233; P2-131a_…md:320-328, §8.5 L224 | Sibling remains expected; visit not cancelled. Absent student: 409 STUDENT_UNAVAILABLE on reserve, both commits, handoff, confirm-physical (also after close). Exit/batch close do not write handed_over for the absent student. | two-student queued visit (one marked absent) | P2-131b/c | NOT-RUN (awaiting P2-131b/c merge) |
| `Q131q-10.5.2c` | §10.5.2 after sibling also non-car, all_students_non_car cancel succeeds | api-tcp-pg | handoff :233; OpenAPI cancelVisit ~5808; P2-131a3 cancel reasons | Once every bound student is absent or dismissed_other_method, cancel with all_students_non_car → 200; visit cancelled; no always-blocker. | continuation of 10.5.2b | P2-131c | NOT-RUN (awaiting P2-131b/c merge) |
| `Q131q-10.5.3a` | §10.5.3 school_admin records at school scope with required reasonCode | api-tcp-pg | handoff :234; P2-131a_…md:289-294 Q1; OpenAPI mark-absent ~5348-5363 | school_admin + valid reasonCode → 200, school-scoped (unassigned classroom allowed). Audit actorRole + staffReasonCode. | unassigned-to-classroom student row; admin actor | P2-131b/c | NOT-RUN (awaiting P2-131b/c merge) |
| `Q131q-10.5.3b` | §10.5.3 classroom_staff may omit reasonCode | api-tcp-pg | handoff :234; P2-131a_…md:370-372 Q-A12 | assigned classroom_staff, body {expectedVersion} only → 200. If reasonCode present, must be in the enum else 422. | assigned teacher + expected row | P2-131b/c | NOT-RUN (awaiting P2-131b/c merge) |
| `Q131q-10.5.3c` | §10.5.3 rcc_operator is 403 ROLE_DENIED | api-tcp-pg | handoff :234; P2-131a_…md:213,294; §8.2 L218 | 403 ROLE_DENIED, nothing written, on mark-absent and dismiss-other-method. | RCC actor, valid body | P2-131b/c | NOT-RUN (awaiting P2-131b/c merge) |
| `Q131q-10.5.3d` | §10.5.3 unassigned teacher is 403 CLASSROOM_DENIED | api-tcp-pg | handoff :234; P2-131a_…md:218 §3.8 | 403 CLASSROOM_DENIED, nothing written (classroom_staff whose classroom is not the student's). | teacher assigned to a different classroom | P2-131b/c | NOT-RUN (awaiting P2-131b/c merge) |
| `Q131q-10.5.4a` | §10.5.4 revert happy path to expected; history + audit kept | api-tcp-pg | handoff :235; P2-131a_…md:296 Q2; OpenAPI revert ~5566; §13 L366-368 | POST /v1/dismissals/{dismissalId}/revert, school_admin, reasonCode recorded_in_error\|plan_changed, session active/reopened, source absent or bus/walker: 200 state=expected; visitId null (Q-A13); history is a new transition (not a deletion); one audit + one outbox. | absent or bus/walker row with no live binding and no Q-A15 artefacts | P2-131c | NOT-RUN (awaiting P2-131b/c merge) |
| `Q131q-10.5.4b` | §10.5.4 revert refused on closed session, wrong role, wrong state, stale version | api-tcp-pg | handoff :235; P2-131a_…md:202,296; §3 codes | closed session → 409 SESSION_CLOSED; classroom_staff/rcc/guardian → 403 ROLE_DENIED; expected/handed_over/etc → 409 INVALID_TRANSITION; stale version → 409 VERSION_CONFLICT/STALE_VERSION. Zero writes each. | one row per refusal | P2-131c | NOT-RUN (awaiting P2-131b/c merge) |
| `Q131q-10.5.4c` | §10.5.4 does not revive a cancelled visit; does not grant pickup; pre-existing commit blocks revert (Q-A4) | api-tcp-pg | handoff :235; P2-131a_…md:352 Q-A4; INV-REVERT-1 L400-402 | After cancel, visit remains cancelled; revert does not reopen it. Revert never grants pickup authority. Pre-existing commit → 409 INVALID_STATE + release_committed (or listed blocker); artefacts not deleted (Q-A4). | cancelled visit; separate row with an existing commit | P2-131c | NOT-RUN (awaiting P2-131b/c merge) |
| `Q131q-10.5.5` | §10.5.5 false_detection with one expected and one absent: 409 INVALID_STATE / student_not_expected, nothing written (no partial unbind) | api-tcp-pg | handoff :236; P2-131a_…md:337 §11 4.2 / Q-A10b | 409 INVALID_STATE, blocker student_not_expected; visit and both dismissal bindings unchanged. | queued visit, one expected + one absent sibling | P2-131c | NOT-RUN (awaiting P2-131b/c merge) |
| `Q131q-10.5.6` | §10.5.6 after successful false_detection unbind, session close is still DISPOSITION_INCOMPLETE while those students are expected, even if Visit.studentIds still lists them | api-tcp-pg | handoff :237; P2-131a_…md:336 §11 4.1 / Q-A10a | 409 DISPOSITION_INCOMPLETE (or equivalent close refusal). Close is driven by student_dismissal, not leftover Visit.studentIds / visit_student. | false_detection cancel leaving expected unbound rows | P2-131c | NOT-RUN (awaiting P2-131b/c merge) |
| `Q131q-10.5.7` | §10.5.7 discard: a member added between the pre-check and the write cannot be discarded (in-tx re-check) | api-tcp-pg | handoff :238; P2-131a_…md:338 §11 4.3 / Q-A11; OpenAPI discardBatch ~5944 | Concurrent add-member vs discard: discard refuses (does not drop the new member). In-tx membership re-read before CAS. Zero partial discard. | batch eligible to discard + parallel membership change | P2-131c | NOT-RUN (awaiting P2-131b/c merge) |
| `Q131q-10.5.8a` | §10.5.8 Q-A3 default: driver-verification returns 409 STUDENT_UNAVAILABLE and writes nothing | api-tcp-pg | handoff :239; P2-131a_…md:351 Q-A3 (fail-closed default that ships) | 409 STUDENT_UNAVAILABLE; no new driver_verification row. Tests the shipped default; does not invent a narrower rule. | absent or bus/walker student | P2-131b/c | NOT-RUN (awaiting P2-131b/c merge) |
| `Q131q-10.5.8b` | §10.5.8 Q-A3 default: QR validate / presentation mint / renew / guardian-arrival each 409 STUDENT_UNAVAILABLE, nothing written | api-tcp-pg | handoff :239; P2-131a_…md:351 | Each listed endpoint: 409 STUDENT_UNAVAILABLE, no visit_party / presentation / arrival write. | absent or bus/walker student | P2-131b/c | NOT-RUN (awaiting P2-131b/c merge) |
| `Q131q-10.5.9` | §10.5.9 rosterRowsProvisioned is 0 on a start replay (Q-A7) | api-tcp-pg | handoff :240; P2-131a_…md:355 Q-A7; §8.1 L216; OpenAPI session.started afterState | First start inserts one expected row per active student and reports the insert count. Replay or second start writes none and reports rosterRowsProvisioned=0 (not the roster size). | draft session ready to start, then replay start | P2-131b | NOT-RUN (awaiting P2-131b/c merge) |
| `Q131q-10.5.10` | §10.5.10 0020 applied twice is a no-op; CHECKs include other_method IS NULL OR visit_id IS NULL (Q-A5/Q-A6) | api-tcp-pg | handoff :241; P2-131a_…md:353-354,65-R3 (0020 specified, not written) | Idempotent 0020 (ADD COLUMN IF NOT EXISTS / guarded ADD CONSTRAINT). CHECK (other_method IS NULL OR visit_id IS NULL). Absent may keep visit_id (ruling 2). | fresh DB, migrate twice | 0020 from Backend/Architect (not on main) | NOT-RUN (awaiting 0020 migration (specified, not written on main; ceiling is still 0019)) |
| `Q131q-10.5.11` | §10.5.11 Matrix / S1: only granted role×route cells are 2xx; every explicit deny row is 403 ROLE_DENIED and writes nothing; school_admin allowed on two record routes and revert | api-tcp-pg | handoff :242; P2-131a_…md:356 Q-A8; access-matrix (specified-not-built until P2-131s) | Grant cells 2xx with required reasonCode for admin. Deny cells 403 ROLE_DENIED, zero writes. Labels stay specified-not-built until P2-131s flips them (execution of enforcement is a Security/Backend dependency). | one actor per catalogued role | P2-131b/c + P2-131s | NOT-RUN (awaiting P2-131s enforcement flip + P2-131b/c implementation (matrix labels specified-not-built)) |
| `Q131q-10.5.12a` | §10.5.12 Q-A1 fail-closed: no new terminal path for a held batch/visit | api-tcp-pg | handoff :243; P2-131a_…md:349 Q-A1 (default ships; question remains OPEN) | Session stays unclosable; RECONCILIATION_INCOMPLETE.details names the visit and batch; cancel keeps refusing student_held; exit keeps refusing a held/unresolved batch. No force-close. Tests the default only. | pickup_resolved visit in a held batch / visit with a held student | P2-131c | NOT-RUN (awaiting P2-131b/c merge) |
| `Q131q-10.5.12b` | §10.5.12 Q-A2 fail-closed: no close override for a deactivated student's provisioned row | api-tcp-pg | handoff :243; P2-131a_…md:350 Q-A2/Q-C4 (default ships; question remains OPEN) | Provisioned row stays and blocks close until a disposition is recorded (school_admin can record). No auto-exclude, no excused disposition, no close override. | provisioned row then student deactivated/withdrawn | P2-131b/c | NOT-RUN (awaiting P2-131b/c merge) |
| `Q131q-10.5.13` | §10.5.13 Q3 approved: plan mismatch / no plan / bound visit still 409 METHOD_MISMATCH; no admin override | api-tcp-pg | handoff :244; P2-131a_…md:297 Q3; OpenAPI ~5480-5501 | All three situations → 409 METHOD_MISMATCH. school_admin cannot override. Zero writes. (Overlaps 10.5.1b.) | mismatch plan; no plan; bound visit | P2-131b/c | NOT-RUN (awaiting P2-131b/c merge) |
| `Q131q-11.2.1` | §11.2.1 contract route under test is POST /v1/dismissals/{dismissalId}/revert | api-tcp-pg | handoff :278; P2-131a_…md:366-368; OpenAPI :5566-5574 | Only that path implements revertDismissalDisposition. No alternate path. OpenAPI omits /v1; cloud-api serves /v1/.... | school_admin + eligible row | P2-131c | NOT-RUN (awaiting P2-131b/c merge) |
| `Q131q-11.2.2` | §11.2.2 Q-A12: classroom body without reasonCode still 200; school_admin without it is 422; both roles accept the same enum when present; no second body type | api-tcp-pg | handoff :279; P2-131a_…md:370-372,410 | As stated. Unknown reasonCode → 422 VALIDATION. Same MarkAbsentRequest / DismissOtherMethodRequest schema. | teacher + admin against the same route | P2-131b/c | NOT-RUN (awaiting P2-131b/c merge) |
| `Q131q-11.2.3a` | §11.2.3 Q-A13: bound-to-live visit absent revert → 409 INVALID_STATE / visit_binding_live, zero writes, binding unchanged | api-tcp-pg | handoff :280; P2-131a_…md:376-380,411 | queued / detected / loading / assigned_to_batch / needs_resolution: 409 visit_binding_live; visit_id unchanged. | absent row with live visit_id | P2-131c | NOT-RUN (awaiting P2-131b/c merge) |
| `Q131q-11.2.3b` | §11.2.3 after all_students_non_car cancel, revert → 200, visitId null, visit remains cancelled; successful revert never sets visit_id | api-tcp-pg | handoff :280; P2-131a_…md:378-380,411 | 200 expected, visitId null, cancelled visit stays cancelled. Probe that revert never writes a non-null visit_id. | continuation after 10.5.2c | P2-131c | NOT-RUN (awaiting P2-131b/c merge) |
| `Q131q-11.2.4` | §11.2.4 Q-A14: held, retained, and handed_over revert → 409 INVALID_TRANSITION, zero writes, hold/retain unchanged | api-tcp-pg | handoff :281; P2-131a_…md:382-384,412 | Do not treat retained as a revert source just because state name is dismissed_other_method (other_method NULL, hold_disposition retained). | held / retained / handed_over rows | P2-131c | NOT-RUN (awaiting P2-131b/c merge) |
| `Q131q-11.2.5` | §11.2.5 Q-A15 / S13-RELEASE: each artefact alone refuses revert; combined blockers listed in enum order then studentId | api-tcp-pg | handoff :282; P2-131a_…md:386-398,413 (fail-closed default that ships; breadth OPEN) | Live, expired, invalidated, and consumed reservations; a commit (incl. invalidated); physical handoff; authorize-release; QR validate with no reservation — each alone → 409 INVALID_STATE + details.blockers. Enum order: student_held, physical_handoff_recorded, release_committed, release_reservation_exists, qr_presentation_validated, already_released_on_date, visit_binding_live. Artefacts not deleted (Q-A4). Tests the shipped default only. | one artefact per sub-probe | P2-131c | NOT-RUN (awaiting P2-131b/c merge) |
| `Q131q-11.2.6` | §11.2.6 INV-REVERT-1: revert does not clear hold_*, does not write a release or commit, does not bind or re-bind a visit | api-tcp-pg | handoff :283; P2-131a_…md:400-402 | No write to hold_*, retain_*, held_responsible_staff_id, invalidated_*, release_commit_id; visit_id never set to a visit; no signal. Snapshot comparison. | eligible revert (and a sibling hold to prove non-clearing) | P2-131c | NOT-RUN (awaiting P2-131b/c merge) |
| `Q131q-11.2.7` | §11.2.7 Q-C10: do not fail a well-formed school_admin revert for lack of a second actor, a notification, or a time window | api-tcp-pg | handoff :284; P2-131a_…md:404-406 (Q-C10 pending; Q2 unchanged) | A well-formed school_admin revert with only the contracted fields succeeds (200) or fails only for contracted reasons — never 403/409 for missing dual-control / notification / time window. | eligible revert, single actor, no notification, no window | P2-131c | NOT-RUN (awaiting P2-131b/c merge) |
| `Q131q-11.2.8` | §11.2.8 Access-matrix S1: school_admin only on revert; denials 403 ROLE_DENIED; notes include Q-A13–Q-A15 | api-tcp-pg | handoff :285; P2-131a_…md:356 | No new grants/denies vs the matrix commit. Other roles 403 ROLE_DENIED on revert. Enforcement specified-not-built until P2-131s. | each catalogued role | P2-131c + P2-131s | NOT-RUN (awaiting P2-131s enforcement flip + P2-131b/c implementation (matrix labels specified-not-built)) |
| `Q131q-BLK-Q4` | Q4 / PRD-009.1 — no guessed expected behaviour | unit | P2-131a_…md:113-115,299; handoff :48 | NOT SPECIFIED (beyond any fail-closed default already tested under the matching 10.5/11.2 case). This case must not pass by inventing an answer. | none | Chandra via Coordinator | SKIP / BLOCKED |
| `Q131q-BLK-QVC1` | Q-VC1 — no guessed expected behaviour | unit | P2-131a3_RECONCILIATION_GAPS.md:44 | NOT SPECIFIED (beyond any fail-closed default already tested under the matching 10.5/11.2 case). This case must not pass by inventing an answer. | none | Chandra via Coordinator | SKIP / BLOCKED |
| `Q131q-BLK-QA1` | Q-A1 (= Q-VC2) — no guessed expected behaviour | unit | P2-131a_…md:349; handoff :183 | NOT SPECIFIED (beyond any fail-closed default already tested under the matching 10.5/11.2 case). This case must not pass by inventing an answer. | none | Chandra via Coordinator | SKIP / BLOCKED |
| `Q131q-BLK-QLBL1` | Q-LBL1 — no guessed expected behaviour | unit | P2-131a3_RECONCILIATION_GAPS.md:57 | NOT SPECIFIED (beyond any fail-closed default already tested under the matching 10.5/11.2 case). This case must not pass by inventing an answer. | none | Chandra via Coordinator | SKIP / BLOCKED |
| `Q131q-BLK-QA2` | Q-A2 / Q-C4 — no guessed expected behaviour | unit | P2-131a_…md:350; handoff :184 | NOT SPECIFIED (beyond any fail-closed default already tested under the matching 10.5/11.2 case). This case must not pass by inventing an answer. | none | Chandra via Coordinator | SKIP / BLOCKED |
| `Q131q-BLK-QA3` | Q-A3 — no guessed expected behaviour | unit | P2-131a_…md:351; handoff :185 | NOT SPECIFIED (beyond any fail-closed default already tested under the matching 10.5/11.2 case). This case must not pass by inventing an answer. | none | Chandra via Coordinator | SKIP / BLOCKED |
| `Q131q-BLK-QA15` | Q-A15 — no guessed expected behaviour | unit | P2-131a_…md:398; handoff :262 | NOT SPECIFIED (beyond any fail-closed default already tested under the matching 10.5/11.2 case). This case must not pass by inventing an answer. | none | Chandra via Coordinator | SKIP / BLOCKED |
| `Q131q-BLK-QC10` | Q-C10 — no guessed expected behaviour | unit | P2-131a_…md:404-406; handoff :264,284 | NOT SPECIFIED (beyond any fail-closed default already tested under the matching 10.5/11.2 case). This case must not pass by inventing an answer. | none | Chandra via Coordinator | SKIP / BLOCKED |
| `Q131q-BLK-AUDIT` | audit retention — no guessed expected behaviour | unit | P2-131a_…md:11,299; Coordinator brief | NOT SPECIFIED (beyond any fail-closed default already tested under the matching 10.5/11.2 case). This case must not pass by inventing an answer. | none | Chandra via Coordinator | SKIP / BLOCKED |
| `Q131q-BLK-CUSTODY` | custody — no guessed expected behaviour | unit | P2-131a_…md:11,299; Coordinator brief | NOT SPECIFIED (beyond any fail-closed default already tested under the matching 10.5/11.2 case). This case must not pass by inventing an answer. | none | Chandra via Coordinator | SKIP / BLOCKED |
| `Q131q-BLK-OFFLINE` | offline policy — no guessed expected behaviour | unit | P2-131a_…md:11,299; Coordinator brief | NOT SPECIFIED (beyond any fail-closed default already tested under the matching 10.5/11.2 case). This case must not pass by inventing an answer. | none | Chandra via Coordinator | SKIP / BLOCKED |
| `Q131q-BLK-OLDQ` | old Q1/Q2/Q4 — no guessed expected behaviour | unit | P2-131a_…md:11,299; Coordinator brief | NOT SPECIFIED (beyond any fail-closed default already tested under the matching 10.5/11.2 case). This case must not pass by inventing an answer. | none | Chandra via Coordinator | SKIP / BLOCKED |
| `Q131q-BLK-QRBYPASS` | QR bypass — no guessed expected behaviour | unit | P2-131a_…md:11,299; Coordinator brief | NOT SPECIFIED (beyond any fail-closed default already tested under the matching 10.5/11.2 case). This case must not pass by inventing an answer. | none | Chandra via Coordinator | SKIP / BLOCKED |
| `Q131q-BLK-DELEGQR` | delegate-without-QR — no guessed expected behaviour | unit | P2-131a_…md:11,299; Coordinator brief | NOT SPECIFIED (beyond any fail-closed default already tested under the matching 10.5/11.2 case). This case must not pass by inventing an answer. | none | Chandra via Coordinator | SKIP / BLOCKED |

## Scaffolds

Under `tests/acceptance/p2-131q/`: `cases.ts`, `harness.ts` (pg-only, fail-loud), `fixtures.ts` (schoolDatesFromSeed), `no-write.ts`, `run.ts`, `README.md`.

