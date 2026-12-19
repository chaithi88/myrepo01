# RG-016 acceptance-criteria matrix (TASK-P2-097 Part 3)

**Status:** evidence assessment only, as of main `1a6d0f5` (Oct 25 2026). **RG-016 is not closed and SEC-004 stays open.** This document does not claim closure, does not define new criteria, and does not change any status in `docs/delivery/`. Authorization: Chandra, Oct 25 2026 2:15 PM CT, as reported by Coordinator.

## Where the criteria come from

RG-016 has no criteria file of its own: there is no `specs/` directory at the repo root, and `docs/acceptance/` only catalogs T01–T30. The criteria below are every criterion the repo attaches to RG-016, quoted verbatim:

1. The RG-016 task row's `acceptance` column: `docs/delivery/tasks.csv:17` (same text in `docs/source-package/templates/initial_backlog.csv:17`).
2. The requirements that row links (`"PRD-006,009"`): `docs/source-package/specs/01_Product_Requirements.md:14` and `:17`.
3. The acceptance scenarios that `docs/product/REQUIREMENTS_TRACEABILITY.md:18` maps to PRD-009 ("T41–T42"). Their text is in `docs/source-package/specs/13_Test_Strategy_and_Acceptance.md:35` (was :26 before the P2-097s INV-01 amendment).

PRD-006 and PRD-009 each have several sentences. To assess them, I gave each sentence its own row (suffix `.1`, `.2`, …). The text is unchanged. Each suffix is only a row label, not a new criterion.

Considered but **not** used as criteria:
- `RG016_SESSION_CLOSE_AND_RESOLUTIONS.md` and `RG016_GUARDIAN_ARRIVAL_PROPOSAL.md` are contracts and decisions (A2, B1, C3, D1, E1, ADR-012), not acceptance criteria. They are cited only as evidence.
- The pilot-wide "Acceptance" paragraph in `01_Product_Requirements.md` is a pilot-candidate gate, not RG-016's.
- RCC UX acceptance (`07_RCC_Application.md:27`) belongs to RCC generally and is not linked to RG-016.

## Rules used
- **Met:** a test on main asserts the criterion, and a complete recorded run on main passed it.
- **Not met:** main lacks the capability (no route, schema path or test exists).
- **Unverified:** the only evidence is on a branch, is partial (for example the incomplete P2-088 post-merge run, `evidence/test-runs/2026-10-16-p2-088-postmerge/SUMMARY.md`), is indirect, or is missing.
- **Blocked:** not met, because it cannot be verified while a required component is not built. A Blocked row counts as not met for closure and never loosens any criterion (rule added P2-097o, approved by Coordinator as integrator).

## Matrix

| Id | Criterion (verbatim) | Status | Evidence (on main unless noted) |
|---|---|---|---|
| RG-016 | "All remaining students have explicit disposition" | **Met** (server-enforced at session close) | Rule: `RG016_SESSION_CLOSE_AND_RESOLUTIONS.md:31` (`handed_over` / `dismissed_other_method` / `absent` / `held`, else 409 `DISPOSITION_INCOMPLETE`). Code: `services/cloud-api/src/services/sessionService.ts:152-153`. Test: `tests/acceptance/p2-045/closure-matrix.test.ts:79-93` (1a) and `:144` (1d). Runs: `evidence/test-runs/2026-10-09-p2-045/final-4606f78.md` (closure-matrix 31/31 on sql.js and pglite, 0 skip); corroborated on `1fe6030` by `2026-10-16-p2-088-postmerge/logs/A-acceptance-{sqljs,pg}.txt` (134/134, 120/120). Caveats (from `evidence/handoffs/RG-016.md`): no API route sets `absent`, and none marks a visit exited or a batch closed, so reaching a valid close through the product API alone is not shown. Enforcement holds; achievability is a gap. |
| PRD-006.1 | "RCC has Live, Exception, and Admin workspaces." | **Met** | `apps/rcc/src/App.tsx:212-214`; `tests/e2e/specs/p2-045-rcc-closure.spec.ts` passed 4/4 on sql.js and pg at main `e453dc0` (`evidence/test-runs/2026-10-16-p2-085b/logs/E-{sqljs,pg}-p2-045-rcc-closure.txt`, SUMMARY.md:35); also 4/4 at `4606f78` (P2-045 final). |
| PRD-006.2 | "TeacherView supports classroom and pickup staff permissions." | **Unverified** | No RG-016 evidence. The only recent run is teacher unit 137 passed in the **incomplete** P2-088 post-merge run. Earlier P2-030/P2-085t evidence was not re-assessed here. |
| PRD-006.3 | "ParentView supports family tasks." | **Unverified** | No RG-016 evidence. Parent unit 33 passed in the incomplete P2-088 post-merge run. The p2-035 browser journey **failed 2/3 twice on PGlite** in that run (passed on sql.js and pg). |
| PRD-006.4 | "Indoor displays show scoped staging information." | **Blocked** (P2-097n) | P2-098 verdict **BLOCKED** (`evidence/handoffs/TASK-P2-098.md`, merged `ebb40f3`; runs `evidence/test-runs/2026-10-25-p2-098-display-staging-scope/`): `apps/display` is a scaffold with no source/UI/API client; no display role, display account or display OpenAPI path exists. Server-side session scoping is only partially evidenced via staff stand-in credentials (live run 11/11, unit gap pins 22/22). Needs a display account/projection (cloud-api) and a display app. Counts as not met for closure (see Rules, Blocked). |
| PRD-009.1 | "Car pickup, bus, and walker dismissal are supported." | **Not met** | Re-verified P2-097n at main `9077a89` (`services/cloud-api/src` identical to `e1ca55d`): bus and walker exist only as a pickup-plan `method` (`database/schema.sql:164,180`; `pickupPlanService.ts:34-35`). `routes/register.ts` has no bus/walker dismissal route; dismissal routes are acknowledge-staging / ready / handoff / confirm-physical-handoff / hold / retain (`register.ts:627-812`), plus batch lock / stage / authorize-exit / hold (`:479-577`). No route writes dismissal `absent`, visit `exited` or batch `closed`: those states are only read (`sessionService.ts:152-157,166,536`; `batchService.ts:442,446,482`). `dismissed_other_method` is reachable only via retain. RCC code has no bus/walker handling (`rg -i '\bbus\b|walker' apps/rcc/src` finds only tests). |
| PRD-009.2 | "RCC must identify who remains." | **Met** (P2-097n) | Contract: TASK-P2-097 Part 4 (`DispositionIncompleteError.details.remainingStudents`). Server: Backend P2-094 (`sessionService.ts:158-165` non-terminal set). Test on main: `apps/rcc/realapi/p2096pending.realapi.test.ts` (B) "PRD-009.2 close 409 DISPOSITION_INCOMPLETE details … RCC panel names everyone" (also `apps/rcc/realapi/p2096.realapi.test.ts`, `apps/rcc/src/lib/p2096RemainingStudents.test.tsx`). Runs on main: **P2-096e** at `51f7956`, real-API 6 files 52/52 (`evidence/test-runs/2026-10-25-p2-096-rcc-completion-verify/main-51f7956-summary.log`, `main-51f7956-vitest-realapi-all.log`; `evidence/handoffs/TASK-P2-096.md` "Verified on main 51f7956"); **P2-096v** at `b474535`, real-API 7 files 58/58 and vitest 266/266 (`evidence/test-runs/2026-10-25-verify-b474535/SUMMARY.md`, `vitest-realapi-all.log:15`). Caveat: the RCC real-API harness runs on sql.js only (P2-096v risk 2). |
| PRD-009.3 | "Bus and walker flows do not borrow vehicle identification as release evidence." | **Unverified** | No bus or walker flows exist (see PRD-009.1), so there is nothing to test. This is not counted as met. |
| T41 | "bus/walker dismissal" | **Not met** | Re-verified P2-097n at main `9077a89`: no test named or covering T41 (`rg T41` hits only docs/status). No route (see PRD-009.1). |
| T42 | "held student at session close" | **Met** | `closure-matrix.test.ts:79-93` (held without named staff → 409 `HELD_STAFF_REQUIRED`) and `:144-195` (valid close with a held student: the report counts `held` = 1, the hold stays). Same runs as row RG-016. |

## Counts
- Met: **4** (RG-016, PRD-006.1, PRD-009.2, T42)
- Not met: **2** (PRD-009.1, T41)
- Blocked: **1** (PRD-006.4)
- Unverified: **3** (PRD-006.2, PRD-006.3, PRD-009.3)
- (Counts refreshed by P2-097n, Oct 30 2026; other rows not re-assessed.)

## Notes for Coordinator and Chandra
- Bus and walker dismissal (PRD-009.1, T41) is the one capability gap. Building it is a product and scope decision; this matrix does not propose a design.
- Recorded RG-016 deferrals (`evidence/handoffs/RG-016.md`) affect whether a session can actually reach close. Examples: no route for visit exited, batch closed or `absent`; and the case-owner assignment rule (Chandra).
- A complete post-merge run on current main would turn some "unverified" rows into a definite status. The P2-088 post-merge run is incomplete, and the PGlite p2-035 flake is untriaged.
- RG-016 remains **PARTIALLY COMPLETE, not closed** (`docs/delivery/BACKLOG.md:157`). SEC-004 remains open.


---

## P2-131x re-assessment at `d448ce9f` (Fri 2026-12-18, from 9:09 PM CT)

**Authority:** Coordinator, Fri 2026-12-18 9:09 PM CT (P2-131x). Branch `task/P2-131x-rg016-traceability-matrix` from `d448ce9f`; docs/evidence only; not merged; not pushed. Times are America/Chicago (CT).

**Status: RG-016 remains OPEN. SEC-004 remains OPEN.** This section is an evidence re-assessment only. It does not close RG-016, define new criteria or change any status in `docs/delivery/`. The Oct 25/30 matrix above is kept unchanged as history; every row and criterion in it, and every supporting S-row from the Dec 3 baseline (`evidence/status/2026-12-03-rg016-wave-baseline.md` §3), is carried into the table below. Rows move only on evidence read at `d448ce9f`.

### Stage definitions (kept separate)

- **Implemented:** the capability exists in product code at `d448ce9f`.
- **Integrated:** the capability is on local main `d448ce9f` together with the apps/contracts that use it (local merges only; D02).
- **Tested:** a recorded run at or before `d448ce9f` asserts it (QA, Security, Teacher, RCC, Parent evidence as cited).
- **Running:** present in the running local demo. **Updated P2-131x2 (Sat 2026-12-19, from 2:54 AM CT):** DevOps P2-131d phase 2 live cutover is recorded in `evidence/test-runs/2026-12-18-P2-131d/LIVE_CUTOVER.md` (commit `142f7b30`, merged `f71557ac`). The local synthetic demo now serves `d448ce9f` with migration `0020` applied to `rideguard_cloud` only, on local PostgreSQL 18.4 at 127.0.0.1:5432 (PG left running, not restarted). The six apps were started from `/workspace/rideguard-wt-devops-p2131d-serve` (`d448ce9f`) at 02:52:01 CST and all six returned 200 at 02:52:05 CST (cloud-api 4000, edge 4100, RCC 5173, Teacher 3002, Parent 3003, delegate-web 3004; loopback only). Post-cutover verification 02:52:11–02:52:20 CST was read-only: GET /v1/me ×7 all 200, historical sessions and Jordan's ready_for_pickup dismissal unchanged, row counts of all 49 cloud and 47 edge tables identical to the quiescent pre-0020 counts; **no live session or journey writes**. Cutover authorization: Chandra's own yes at 02:48 CST ("Yes, apply 0020 and cut over live to d448ce9f (no live session writes)"), as reported by Coordinator, citing DevOps `evidence/test-runs/2026-12-18-P2-131d/LIVE_CUTOVER.md`. The P2-131 disposition flow was exercised only on the **copy rehearsal** (disposable PG 127.0.0.1:55433, Fri 2026-12-18 21:15:45–21:16:50 CST; `README.md` §6): roster provisioning, walker record, absent, revert, RCC batch staging, cancel/discard and close 200. The car handoff path (staging ack → ready → handoff → confirm → exit → batch close) was **not** completed there, because `staff_classroom_assignment` is empty (Teacher staging 403 CLASSROOM_DENIED; live also 0 rows). So "running" below means the code is served by the refreshed local demo; it does not mean the P2-131 journeys were run on the live demo. Earlier state (P2-131x): no P2-131d evidence at `d448ce9f`; running was pending P2-131d.
- **Deployed:** **not deployed.** D02 local synthetic only; production NO-GO (Security `TASK-P2-131s-security-recheck-95074a29.md` §8).

### Evidence used (read-only at `d448ce9f`)

| Source | Verified content |
|---|---|
| Backend c4 `7908990b` (`f38eb4e2`) | Terminal-visit refusal on handoff / confirm-physical in every mode; NF-30 canonical ids on mark-absent / dismiss-other-method / revert. |
| Backend c5 `95074a29` (`c046bee9`) | `confirmPhysicalHandoff` early guard keys on the bound visit (`if (row.visit_id)`), per a10 §17.3. Handoff `evidence/handoffs/TASK-P2-131c5-backend.md`: cloud-api 1692 tests (1683 pass, 9 skip) sql.js+PGlite; 2145 (2132 pass, 13 skip) with pg; canonical 123/123; contracts 321/0. Bus/walker bound-cancelled variants declared skipped as unreachable (0020 Q-A5 CHECK). |
| Contracts `packages/contracts` | Routes present: mark-absent, dismiss-other-method, revert, visit exit, cancel, batch discard / begin-clearing / close. a9 Parent reverted-keeps-plan fixtures and a10 §17 wording included. Contracts tests 321/0 (re-run here at `d448ce9f`). |
| QA final `ca80a480` (`cf96a736`) | `evidence/test-runs/2026-12-12-P2-131q-c5/SUMMARY.md`: pg pass **103/0/14/23** (140); sql.js pass **3/0/0/0**; contracts 321/0; canonical 123/0/0/0; official3 138/0/5/0. Both c5 cancelled confirm-physical cells passed (409 INVALID_TRANSITION "Visit is cancelled", zero writes). |
| Security `35bd8753` (merged `d448ce9f`) | `evidence/handoffs/TASK-P2-131s-security-recheck-95074a29.md`: **CONDITIONAL GO** for a local synthetic demo of 95074a29 + migration 0020 only; production NO-GO. NF-33, NF-33-STD, NF-30 (sql.js, PGlite, pg), NF-31 **CLOSED**. 0020 sha256 59941e04…8556, pre-apply OK on throwaway pg. Regression 35 probes × 3 = 105 legs: 87 clean, 18 known-open legs (6 probes × 3), no new regression. Still open: OBS-NF33-STD-REVERT (Low), C9, NF-28, E6/OBS-9, C10 near-miss keys, C11-OBS-1, SEC-004, RG-016. |
| Teacher final `5c23e179` (`3a97ecaa`) | `evidence/handoffs/TASK-P2-131t2-teacher.md` c5 rerun: cancelled confirm-physical 409 INVALID_TRANSITION in Enhanced and Standard; unit 492/0; live a6 4/0, Standard probe 1/0, dispositions 20/0, a4 6/0, Std+Enh 15/0, guardian 22/0. |
| RCC c4 (`1613d011`, `b0c4555c`) | `evidence/handoffs/TASK-P2-131r-rcc.md` c4 addendum (**INTERIM**): 409 INVALID_TRANSITION on RCC handoff routes shown as a refusal; unit 320/0; full sql.js 424/0; real-API 104/0 sql.js and 104/0 TCP pg. |
| Parent p5 (`a20b80b1`, `4c12e2b7`) | `evidence/handoffs/TASK-P2-131p-parent.md` follow-up 5: live rerun on `d9ec4c6e`, absent/bus/walker badges and Q2 revert as before; parent-web 135/135, parent-mobile 20/20, delegate-web 53/53. |

### Matrix (all criteria kept)

| Id | Criterion (verbatim) | Status at `d448ce9f` | Implemented | Integrated | Tested | Running | Deployed | Evidence |
|---|---|---|---|---|---|---|---|---|
| RG-016 | "All remaining students have explicit disposition" | **Met for enforcement and achievability through product routes** | yes (mark-absent, dismiss-other-method, exit, begin-clearing, batch close; `register.ts` :587, :605, :614, :1604, :1613) | yes | yes | **yes — local demo (P2-131d cutover):** served from `d448ce9f` + 0020 on 5432; read-only verified, no live session writes; journeys on copy only | no | QA c5 `Q131q-C-RECON-01` passed: mixed session closed via product routes only (car handed_over + exit + begin-clearing + batch close; absent/bus/walker), close 200. `Q131q-C-SESS-01`: close refused 409 DISPOSITION_INCOMPLETE while expected rows remain. `Q131q-C-SESS-02`: reopen keeps dispositions. The Oct 25 caveat (no route for absent / exited / batch closed) is resolved. |
| PRD-006.1 | "RCC has Live, Exception, and Admin workspaces." | **Met** (unchanged) | yes | yes | yes (Oct evidence; RCC c4 full suite 424/0 sql.js) | **yes — local demo (P2-131d cutover):** served from `d448ce9f` + 0020 on 5432; read-only verified, no live session writes; journeys on copy only | no | Oct evidence as in the matrix above; RCC c4 addendum verification table. |
| PRD-006.2 | "TeacherView supports classroom and pickup staff permissions." | **Met for disposition permissions, on API evidence**; browser label check not run | yes | yes | partly | **yes — local demo (P2-131d cutover):** served from `d448ce9f` + 0020 on 5432; read-only verified, no live session writes; journeys on copy only | no | Teacher c5 live dispositions 20/0, a4 6/0 (role, classroom-scope, cross-school refusals in `integration-dispositions-p2131t.test.ts`). QA `Q131q-C-TV-01` (TeacherView bus/walker/absent dispositions, browser) is **not-run**. |
| PRD-006.3 | "ParentView supports family tasks." | **Met for read-only disposition status, on API/live evidence**; not re-assessed as a whole | yes | yes | partly | **yes — local demo (P2-131d cutover):** served from `d448ce9f` + 0020 on 5432; read-only verified, no live session writes; journeys on copy only | no | QA `Q131q-C-PAR-01` passed (absent/bus/walker, revert to expected). Parent p5 live rerun. The Oct PGlite p2-035 flake history was not re-checked here. |
| PRD-006.4 | "Indoor displays show scoped staging information." | **Blocked** (unchanged) | no | no | no | no | no | `apps/display` still has no `src/` at `d448ce9f`; `apps/display` unchanged `b6749e9c` → `d448ce9f`. Out of scope / not authorized by t529u (baseline §3). Counts as not met. |
| PRD-009.1 | "Car pickup, bus, and walker dismissal are supported." | **Partly met — recording/visibility only; Not met / OPEN** (R4) | recording yes; approved method-specific confirmation not decided | yes (recording) | recording yes | recording served on local demo (`d448ce9f` + 0020); read-only verified, no live session writes; recording exercised on copy rehearsal only | no | QA `Q131q-C-RCC-01`, `C-PAR-01`, `C-XSURF-01` passed (bus/walker recorded as dismissed_other_method). `Q131q-BLK-Q4` skipped BLOCKED-ON-CONTRACT: whether the classroom record is the "approved method-specific confirmation" (spec 08:19) is Chandra's call (design R4). |
| PRD-009.2 | "RCC must identify who remains." | **Met** | yes | yes | yes | **yes — local demo (P2-131d cutover):** served from `d448ce9f` + 0020 on 5432; read-only verified, no live session writes; journeys on copy only | no | QA `Q131q-C-SESS-01` passed (409 DISPOSITION_INCOMPLETE while expected rows remain); Oct evidence above. |
| PRD-009.3 | "Bus and walker flows do not borrow vehicle identification as release evidence." | **Met on the recorded negatives** | yes | yes | yes | **yes — local demo (P2-131d cutover):** served from `d448ce9f` + 0020 on 5432; read-only verified, no live session writes; journeys on copy only | no | QA `Q131q-C-VEH-01` passed ("17 keys refused 422 VALIDATION"); `Q131q-C-INV-01` passed (no release written). Security §5 section 2 S2-FIELDS 26 cells × 3 drivers, S2-UNAVAILABLE × 3: PASS. Teacher live test refuses a vehicle field with 422. |
| T41 | "bus/walker dismissal" | **Covered by QA disposition cases; no test named T41 exists** | yes (recording) | yes | partly | recording served on local demo (`d448ce9f` + 0020); read-only verified, no live session writes; recording exercised on copy rehearsal only | no | `rg T41` finds no test under services/apps/tests/packages at `d448ce9f`. QA `C-RCC-01`, `C-PAR-01`, `C-XSURF-01` cover bus/walker recording. Tied to PRD-009.1 / Q4. |
| T42 | "held student at session close" | **Met** (unchanged; holds stay effective) | yes | yes | yes | **yes — local demo (P2-131d cutover):** served from `d448ce9f` + 0020 on 5432; read-only verified, no live session writes; journeys on copy only | no | Oct evidence above; QA `Q131q-C-HOLD-01` passed (held record/other/revert 409; held batch discard/cancel refused). |
| S-1 (spec 03:53) | "reconcile … visits and batch occupancy" before close | **Met through product routes** | yes | yes | yes | **yes — local demo (P2-131d cutover):** served from `d448ce9f` + 0020 on 5432; read-only verified, no live session writes; journeys on copy only | no | QA `C-EXIT-01`, `C-BCLOSE-01`, `C-RECON-01` passed. |
| S-2 (spec 18:33) | "all physical batches reconciled, and authorized session closer" | **Met** (closer unchanged) | yes | yes | yes | **yes — local demo (P2-131d cutover):** served from `d448ce9f` + 0020 on 5432; read-only verified, no live session writes; journeys on copy only | no | QA `C-BCLOSE-01` (close with member pickup_resolved 409 RECONCILIATION_INCOMPLETE; begin-clearing, exit, close 200); `C-SESS-01` (rcc close 403 ROLE_DENIED). |
| S-3 (spec 08:19, 08:43) | "Bus and walker dismissals use their approved method-specific confirmation"; test "bus/walker transition" incl. direct-API rejection | **Not met / OPEN** (same as PRD-009.1) | recording and guards yes | yes | guards yes | recording served on local demo (`d448ce9f` + 0020); read-only verified, no live session writes; recording exercised on copy rehearsal only | no | QA `10.5.13` (METHOD_MISMATCH, no admin override) passed; direct-API role checks in Teacher live dispositions. Approved confirmation undecided (Q4). |
| S-4 (spec 18:15 / T48) | "Do not automatically stage an absent, already dismissed … student"; T48 staging after dismissed | **Unverified** | stage moves `expected` only (baseline) | — | no T48 test found | code served on local demo (`d448ce9f` + 0020); not exercised live (unverified) | no | `rg T48` finds only the baseline doc at `d448ce9f`; no recorded T48 negative found. |
| S-5 (T15) | "missed exit sensor" | **Partly: visit exit is explicit staff confirmation; T15 sensor path open** (hardware/edge, not authorized) | exit route yes; sensor no | yes (exit) | exit yes | exit route served on local demo (`d448ce9f` + 0020); **T15 sensor: not running** (no hardware/edge sensor; not authorized) | no | QA `C-EXIT-01` passed (unconfirmed 400 EXIT_NOT_CONFIRMED; pickup_resolved → exited 200). |

### Counts at `d448ce9f`

- Met (enforcement/achievability or recorded evidence): RG-016, PRD-006.1, PRD-009.2, PRD-009.3, T42, S-1, S-2.
- Partly met / evidence partial: PRD-006.2, PRD-006.3, PRD-009.1 (recording only), T41 (no named test), S-5 (no sensor).
- Not met / OPEN: S-3.
- Unverified: S-4.
- Blocked: PRD-006.4.

### Why RG-016 remains OPEN

1. **PRD-006.4 displays:** Blocked; no display app, role, account or projection.
2. **T15 hardware:** missed-exit sensor path not tested; hardware/edge not authorized.
3. **PRD-009.1 / Q4:** whether classroom recording is the approved method-specific bus/walker confirmation is undecided; row stays Not met / OPEN.
4. **SEC-004:** open (Security §8).
5. **Open Chandra policy items:** Q4 / PRD-009.1, Q-VC1, Q-VC2 / Q-A1, Q-LBL1, Q-A2 / Q-C4, Q-A3, Q-A15, Q-C10; legacy undecided items P2-076-Q1 / Q2 / Q4, audit retention, custody, offline policy, QR bypass, delegate-without-QR. QA c5 lists 14 BLOCKED-ON-CONTRACT entries covering these. Note: Parent p5 and RCC c4 report "Q-C10 closed as skipped", as reported by Coordinator; QA's catalog and this list still carry Q-C10, and no Chandra decision on Q-C10 was found at `d448ce9f`.
6. **Running locally, not deployed:** since the P2-131d cutover (P2-131x2) the refreshed local synthetic demo serves `d448ce9f` + 0020, read-only verified with no live session writes; the P2-131 journeys were verified on the copy rehearsal only, and the car handoff path was not completed there. Nothing is deployed (D02 local synthetic only; Security production NO-GO). Displays (PRD-006.4) and the T15 sensor (S-5) are not running.

### Open items carried

- Architect confirmation requested by QA / the RCC review on whether the RCC UI may classify 409 INVALID_TRANSITION as a non-conflict refusal on every RCC route (`evidence/test-runs/2026-12-12-P2-131q-a9/a10/rcc-review/RCC-C4-REVIEW.md`). Not ruled here.
- No mounted-screen test drives VERSION_CONFLICT to the stale banner (QA c5 open item 2).
- Security OBS-NF33-STD-REVERT (Low, defense in depth).

### P2-131x2 — Running column update after the P2-131d live cutover (Sat 2026-12-19, from 2:54 AM CT)

**Authority:** Coordinator, Sat 2026-12-19 2:54 AM CT. Branch `task/P2-131x2-rg016-running-cutover` from `f71557ac`; docs only; not merged; not pushed.

Only the Running column, the Running definition and item 6 of "Why RG-016 remains OPEN" changed. Status, Implemented, Integrated, Tested and Deployed columns are unchanged; Deployed stays **no** (not deployed; D02 local synthetic only).

| Row | Running after P2-131x2 |
|---|---|
| RG-016, PRD-006.1, PRD-006.2, PRD-006.3, PRD-009.2, PRD-009.3, T42, S-1, S-2 | served by the local demo (`d448ce9f` + 0020); read-only verified; journeys on copy rehearsal only |
| PRD-009.1, T41, S-3 | recording served; recording exercised on copy rehearsal only; rows stay Not met / OPEN on the policy question |
| S-4 | code served; unverified (no T48 test) |
| S-5 | exit route served; **T15 sensor not running** |
| PRD-006.4 | **no** — Blocked; `apps/display` still has no `src/` at `f71557ac` |

**RG-016 remains OPEN**: displays PRD-006.4, T15 hardware, PRD-009.1 / Q4, SEC-004, open Chandra policy items (Q4 / PRD-009.1, Q-VC1, Q-VC2 / Q-A1, Q-LBL1, Q-A2 / Q-C4, Q-A3, Q-A15, Q-C10) and legacy undecided items (P2-076-Q1 / Q2 / Q4, audit retention, custody, offline policy, QR bypass, delegate-without-QR). No criterion removed.
