# RG-016 next wave (P2-131) — verified baseline, inventory, acceptance matrix and plan

Written Thu 2026-12-03, ~7:00–7:40 PM CST (America/Chicago) by the RG Coordinator analyst. Docs/evidence only; no product code read-write, no DB writes, no push.
Authority: Chandra message **t529u** (Thu 2026-12-03 6:49 PM CT) — local synthetic RideGuard wave: TeacherView bus/walker/absent dispositions, matching RCC/ParentView status, visit-exit + batch-close for session reconciliation, integration with the existing close/reopen. Standing: **t461u** batch 1–17 (`docs/delivery/decisions/2026-11-07-batch-1-17.md`).

Status words: *implemented* (code on main) ≠ *integrated* (merged) ≠ *tested* (recorded run) ≠ *running* (served on demo) ≠ *deployed* (never; there is no deployment). UNVERIFIED = I could not check it myself.

---

## 1. Starting point (checked live 2026-12-03 6:50–7:05 PM CST)

| Item | Value | How verified |
|---|---|---|
| Local `main` | `449dffd1` (board: P2-129b live demo, Nov 25 7:31 PM CST); worktree clean | `git log`, `git status` |
| Main runtime | identical to **`a826b8c1`** (P2-123m) — `git diff a826b8c1 main -- services packages apps database` empty | git |
| `0999f8b7` (cited in earlier summaries as HEAD) | **does not resolve** in this repo — treat as a mistaken id; use `a826b8c1`/`449dffd1` | `git rev-parse` |
| Migration ceiling (repo) | `0019_p2_123d_session_release_recovery.sql`, no 0020 | `ls database/migrations` |
| Running demo commit | **`c8e0662e`** (detached, clean) in `/workspace/rideguard-wt-devops-p2129b-serve`; runtime-identical to `a6827d11`, `7be6c7ba`, `903e70e3` | `git -C … log`, blob diff |
| Listening (all 127.0.0.1 only) | 5432 postgres PID 58104; 4000 cloud-api 59218; 4100 edge 59217; 5173 RCC 59170; 3002 teacher 59271; 3003 parent 59270; 3004 delegate 59272 — same PIDs as the Nov 25 cutover record, so no restart since | `ss -ltnp` |
| Health | 4000 `/health` `{"ok":true,"persistence":"pg"}`; 4100 `/health` ok, `simulationMode:true`, `actuationEnabled:false`, `signalActuationEnabled:false`; 5173/3002/3003/3004 HTTP 200 | `curl` 7:00 PM CST |
| Live DB migration ceiling | **UNVERIFIED by me.** Read-only psql on the socket needs a password; I did not read credential files. DevOps P2-129b record: 0019 applied cloud-only Nov 25 7:28:46 PM CST, index `dismissal_session_one_operational_date` + nullable `invalidated_*` columns present (`evidence/handoffs/TASK-P2-129b-devops.md`). | evidence only |
| Pre-0019 live backups | `/workspace/rideguard-backups/2026-11-24-p2-129b/live-pre-0019/` cloud `480bbe16…`, edge `95ca4a93…` (P2-129b) | evidence only |

### Tested commits and verdicts
| Gate | Commit (runtime) | Result | Time (CST) | Source |
|---|---|---|---|---|
| QA P2-126h official3 | `7be6c7ba`+harness `9890e9fa` (runtime = **c8e0662e**) | **138 passed / 0 failed / 5 skipped / 0 not-run**; closed-port control ECONNREFUSED (no fallback); canonical pg 121 **not-run** on that SHA, cited 121/0/0/0 from runtime-identical `903e70e3` (P2-126g) | Nov 23 9:15 PM | `evidence/handoffs/TASK-P2-126h-qa.md` |
| QA P2-126i official3 + canonical pg | `3c605184` (runtime c5874ffa) | 138/0/5/0 + 121/0/0/0, TCP pg 18.4, through 0019 | Nov 23 10:14–10:16 PM | `TASK-P2-126i-qa.md` |
| QA P2-126j (gate on `a826b8c1`) | — | **NOT RUN.** Board row still `assigned`, no handoff/branch exists | — | `tasks.csv:362` |
| RCC P2-128r (p2044 date collision) | — | **NOT RUN.** Row `assigned`, no branch; RCC suite stays 337/338 (known pre-existing) | — | `tasks.csv:363` |
| Security P2-125s7 | `a826b8c1` / board `17ba855d` (control 276e8fbd) | NF-24/24c, NF-29, R-RAW-2 CLOSED; suites: cloud-api sql.js 1583/0/1, PGlite 1583/0/1, teacher-web 357/357, parent-web 79/79, contracts 258/0, rcc 337/1 fail (pre-existing p2044); **conditional GO a826b8c1+0019, production NO-GO** | Nov 23 10:38–11:10 PM | `TASK-P2-125s7-security-p2123m-recheck.md` |
| Security GO covering the running SHA | P2-125s5 conditional GO `a6827d11+0019` (= c8e0662e) | conditions: synthetic only; lower-case ids; no concurrent double-submit of POST /v1/invitations and /v1/visits | Nov 2026 | `OPEN_DECISIONS.md:140` |

### Runtime diff running `c8e0662e` → `main` (non-test, runtime paths)
`git diff --stat c8e0662e main -- services packages apps database/migrations` (tests excluded): **13 files, +580/−353, all `services/cloud-api/src`** — `routes/register.ts`, `services/{authorizationProtocol,batch,dismissal,exceptions,guardianArrival,guardian,idempotency,pickupPlan,session,verification,visit}Service.ts`, new `util/rawAudit.ts`. Zero app, package, migration or schema changes. This is the P2-123l + P2-123m hardening (s5/s6/s7). The demo refresh at the end of this wave will move the demo past it.

### Open findings (as of P2-125s7; none closed since)
| Item | State |
|---|---|
| **SEC-004** physical signal actuation/commissioning (high) | OPEN — blocks live actuation; untouched by this wave |
| **NF-28** `evidenceReference` stored as free-text reason (`verificationService.ts:117`) | OPEN (Architect/Chandra) |
| **C9 / Q-AUD-READ** free-text reasons visible to exception_operator + rcc_operator | OPEN (held; Chandra) |
| **E7 OBS-9** UPPER reservationId/visitId folded on pg/PGlite | OPEN Low |
| S4-OBS-1; C11-OBS-1 | OPEN Info |
| S7-OBS-1..4 | NEW Info (peek latency; non-masking oracle; generic 409; over-pins) |
| Audit retention / purge | OPEN — no policy (t461u item 3: preserve, no auto-deletion) |
| RG-016 | OPEN (partially_complete) |

### Green for local synthetic scope ≠ product readiness
- **Green for this local synthetic scope:** QA journeys + canonical pg green on runtime c5874ffa/c8e0662e; Security conditional GO on a826b8c1 (main runtime); demo healthy at c8e0662e+0019 on loopback. Caveat: the QA gate on main runtime `a826b8c1` (P2-126j) was never run.
- **Not product-ready:** RG-016 open (bus/walker, displays, reconciliation achievability); SEC-004 open; production NO-GO; M3–M6 not started (native, displays, website, SMS/identity, hardware, analytics, cloud, pilot); D02/D04–D15 unresolved; no real data, OIDC/MFA, FERPA/COPPA.

---

## 2. Existing implementation inventory (main `449dffd1`)

| Capability | What exists (file:line) | Tested? | Gap |
|---|---|---|---|
| Session close | `POST /v1/sessions/:id/close` `routes/register.ts:214` (`SESSION_CLOSE_ROLES`=school_admin, `auth/roles.ts:28`); `closeSession` `services/sessionService.ts:417`; one transaction, immutable closure report, forbidden effect keys `:221` | Yes: `test/session-close-resolution-p2-042.test.ts`, `disposition-incomplete-details-rg016-p2-094.test.ts`, `session-rowcount-p2-073.test.ts`, `tests/acceptance/p2-045/closure-matrix.test.ts`, RCC realapi p2044/p2096/p2124 | Reuse; no new close route |
| Session reopen | `POST /v1/sessions/:id/reopen` `register.ts:245`; `reopenSession` `sessionService.ts:802` — `closed→reopened`, reasons list `:211`, does **not** touch dismissals/visits/batches | Yes (same + p2124 realapi) | Reuse; define how dispositions behave in a reopened session (they persist; see Q2) |
| RCC close/reopen UI | `apps/rcc/src/components/SessionClosePanel.tsx`; `apps/rcc/src/lib/sessionClose.ts:226,363`; remaining-students panel (PRD-009.2) | Yes: `p2096*.realapi`, `p2124*.realapi`, unit | Extend to drive reconciliation (exit visits, close batches) |
| **Close preconditions today** | (1) every `student_dismissal` row in the session terminal: `handed_over`/`dismissed_other_method`/`absent`/`held` (`:194`, else 409 `DISPOSITION_INCOMPLETE` with remainingStudents `:528`); (2) held needs active named staff (409 `HELD_STAFF_REQUIRED` `:546`); (3) every visit `exited`/`cancelled` (`:208`, 409 `RECONCILIATION_INCOMPLETE` `:568`); (4) every batch `closed` (`:582`); (5) every unresolved case owned by active staff + one acknowledgement each (`:598–635`) | Yes | (1) is reachable only via handoff/retain/hold — **no API writes `absent`**, and `dismissed_other_method` only via retain; (3) **no API writes visit `exited`** (batch authorize-exit stops visits at `pickup_resolved`, `batchService.ts:449-475`); (4) **no API writes batch `clearing`/`closed`** (authorize-exit stops at `exit_authorized`, `:493`). So a session with any car visit cannot be closed through product workflows today. |
| Roster coverage at close | `student_dismissal` rows are created only per car visit (`visitService.ts:581`) and by seed (`db/seed.ts:367`); `startSession` (`sessionService.ts:116`) creates none | — | Bus/walker/absent students without a car visit have **no row**: close cannot see them and Teacher has nothing to act on. Architect must rule how rows are provisioned (contract item, not policy). |
| Absent | Domain `mark_absent` from `expected`/`staging_requested` only (`packages/domain/src/states/studentDismissal.ts:24,30`); terminal, no exit. Car-availability guard already refuses `absent`/`dismissed_other_method` (`services/releaseAvailability.ts:10`, 409 `STUDENT_UNAVAILABLE`; t461u item 15). Read-side labels: teacher `lib/dismissalOutcome.ts:76`, RCC `lib/releaseAccounting.ts:48`, parent `lib/dismissalLabels.ts:23`, guardian broad status `guardianService.ts:982` (→ `other`) | Domain mark_absent: **no unit test** (`tests/state-machine/studentDismissal.test.ts` has none); availability guard tested (P2-120a/P2-123d) | **No route, no audit action, no event, no OpenAPI path, no UI control** |
| Bus / walker | Only as `pickup_plan.method` (`database/schema.sql:164,180`; `pickupPlanService.ts:35-36`); domain `dismiss_other` (also allowed from `held`, `studentDismissal.ts:56`) used only by retain (`dismissalService.ts:862`, roles pickup_staff+rcc_operator `roles.ts:52`) | Retain tested | **No bus/walker dismissal route, no method tag on the dismissal row, no event, no UI**; parent shows plan method only (`apps/parent-web/src/components/ChildCard.tsx:8-11`) |
| Visit exit | Domain `pickup_resolved --exit--> exited` (`vehicleVisit.ts:10`); unit-tested `tests/state-machine/vehicleVisit.test.ts:8-30`; read in `guardianArrivalService.ts:29`, `batchService.ts:449` | Domain only | **No route, audit action, event or UI** |
| Batch close | Domain `exit_authorized→begin_clearing→clearing→close→closed`, close requires `physicalExitConfirmed` (`batch.ts:22,50`; tested `tests/state-machine/batch.test.ts:27`); routes lock/stage/authorize-exit/hold `register.ts:490-590` (RCC_OPS_ROLES = rcc_operator `roles.ts:37`) | Domain only | **No begin-clearing/close route, audit, event (`batch-exit-authorized` is the last event schema) or RCC control** |
| Disposition (word) | Today means hold/retain detail (`dismissalService.ts:52-80`, `hold_disposition`) and pickup-plan change disposition (`pickupPlanService.ts:85`) | Yes | Name collision — contract must use distinct field names |
| Reconcile | `exceptionsService.ts:45,198` `reconcile_duplicate_visit` intentionally blocked; close takes `reconciliationReportId` as an opaque uuid, "not proof of reconciliation" (`sessionService.ts:409`) | — | No reconciliation report generator; keep opaque (no change needed for t529u) |
| Contracts | OpenAPI `packages/contracts/openapi/openapi.yaml`: sessions close `:143`, reopen `:267`, dismissals hold/retain/return-to-class/ack/ready/handoff/confirm `:833–1485`, batches lock/stage `:616/670`, authorize-exit `:5239`; events dir has `session-closed`, `session-reopened`, `batch-exit-authorized` | contracts 258/0 | No paths/events for absent, bus/walker, visit exit, batch clearing/close |
| Teacher classroom scope | `assertAssignedClassroomForStaging` `classroomAssignmentService.ts:120`; ack/ready `CLASSROOM_STAGING_ROLES` = classroom_staff (`register.ts:640,677`) | Yes | Reuse for disposition writes |

### Role permissions relevant to this wave (existing, approved and enforced)
- `classroom_staff`: acknowledge staging / mark ready for **assigned** students (`access-matrix.csv:11`; spec 18:37). t529u now authorizes **TeacherView classroom actions to record bus, walker and absent** → classroom_staff, assigned classroom only (this answers P2-121a Q-AB1 = A).
- `rcc_operator`: visits, batch lock/stage/authorize-exit/hold (`access-matrix.csv:7-8`; `roles.ts:37`) → batch begin-clearing/close and visit exit fall inside this existing batch/visit lifecycle permission.
- `school_admin`: only close/reopen (`roles.ts:28`; A2 contract `RG016_SESSION_CLOSE_AND_RESOLUTIONS.md:18-25`). Delegated RCC close stays disabled.
- `pickup_staff`, `rcc_operator`: hold/retain unchanged (t461u item 10 — do not broaden).
- Doc drift to fix in contract: `access-matrix.csv:4` still says close uses SESSION_MUTATION_ROLES; code is school_admin only.
- Approvals that cover this wave: t529u (scope); t461u item 15 (absent/dismissed_other_method are explicit dispositions, not vehicle releases, must block car pickup; one active session/date; reopen existing session; closed-session releases count); item 11 (reopen: audit, preserve closure report, no replay, don't change completed handoffs); item 10 (hold/retain not broadened); item 3 (no audit deletion); item 7 (parentStatus label meanings deferred — keep existing meanings; add, don't redefine); item 8 (edge parity deferred).

---

## 3. RG-016 acceptance matrix (all criteria; none removed)

Source list per `docs/architecture/RG016_ACCEPTANCE_MATRIX.md` (Oct 25/30): `tasks.csv:17` acceptance, PRD-006/009 (`specs/01_Product_Requirements.md:14,17`), T41/T42 (`specs/13_Test_Strategy_and_Acceptance.md:38`). Supporting spec text cited by those rows is listed separately (S-rows) so earlier caveats are not lost.

| Id | Criterion (verbatim) | Status now | After this wave (planned) |
|---|---|---|---|
| RG-016 | "All remaining students have explicit disposition" | **Met + verified** for enforcement (closure-matrix 31/31, P2-045; P2-094 details) — **achievability not met** (no product path to absent / visit exited / batch closed; roster students without a row are invisible) | **Completed-by-this-wave (planned):** product-API-only reconciliation to a valid close incl. absent/bus/walker, exited visits, closed batches, roster coverage ruling |
| PRD-006.1 | "RCC has Live, Exception, and Admin workspaces." | Met + verified (P2-045, P2-085b e2e 4/4) | Unchanged; QA regression |
| PRD-006.2 | "TeacherView supports classroom and pickup staff permissions." | **Met-unverified** (matrix Oct 25 "Unverified"; teacher-web 357/357 in P2-125s7 and J2 journeys since, but no RG-016 re-assessment) | Completed-by-this-wave (planned) for classroom disposition permissions + Architect re-assessment |
| PRD-006.3 | "ParentView supports family tasks." | **Met-unverified** (parent-web 79/79 P2-125s7; matrix row not re-assessed; PGlite p2-035 flake history) | Partly: status visibility for bus/walker/absent (planned); re-assessment |
| PRD-006.4 | "Indoor displays show scoped staging information." | **Still open — Blocked** (P2-098: `apps/display` scaffold only; no display role/account/projection/OpenAPI) | **Out of scope / not authorized by t529u.** Remaining scope: `display_account` role + seed; allowlisted staging projection + SSE in cloud-api; display app (kiosk, freshness, clear-after-dismissal); label policy Q-ID1 and granularity Q-ID2 (P2-121a §5); T16 stale display; QA/Security scope+PII. RG-016 **cannot close** while this row is open. |
| PRD-009.1 | "Car pickup, bus, and walker dismissal are supported." | **Not met** | Completed-by-this-wave (planned) **for status recording/visibility only** (t529u excludes routing, logistics, vehicle ID, custody). Architect must state explicitly whether recording-only satisfies "supported"; if not, the row stays open. |
| PRD-009.2 | "RCC must identify who remains." | Met + verified (P2-096e/096v; caveat sql.js harness) | Must still hold once bus/walker/absent and roster rows exist (QA regression on TCP pg) |
| PRD-009.3 | "Bus and walker flows do not borrow vehicle identification as release evidence." | Unverified (no flows) | Completed-by-this-wave (planned): negatives — no visitId/batchId/QR/observation accepted; bus/walker row keeps `visit_id` NULL; Security probe |
| T41 | "bus/walker dismissal" | **Not met** | Completed-by-this-wave (planned): named T41 acceptance test, sql.js + PGlite + TCP pg |
| T42 | "held student at session close" | Met + verified (closure-matrix :79-93, :144-195) | Regression only; holds stay effective |
| S-1 (spec 03:53) | "reconcile … visits and batch occupancy" before close | Enforced, not achievable via API | Planned (visit exit + batch close) |
| S-2 (spec 18:33) | "all physical batches reconciled, and authorized session closer" | Enforced (school_admin) | Planned achievability; closer unchanged |
| S-3 (spec 08:19, 08:43) | "Bus and walker dismissals use their approved method-specific confirmation"; test "bus/walker transition" incl. direct-API rejection | Not met | Planned (TeacherView + server guard + QA direct-API negatives) |
| S-4 (spec 18:15 / T48) | "Do not automatically stage an absent, already dismissed … student"; T48 staging after dismissed | Partly (stage only moves `expected`); no T48 test | Planned: QA T48 negative for absent/bus/walker |
| S-5 (T15) | "missed exit sensor" | Not tested; no exit route | Partly: visit exit is explicit staff confirmation (no sensor); T15 sensor path remains open (hardware/edge, not authorized) |

Counts now: Met+verified 4 (RG-016 enforcement, PRD-006.1, PRD-009.2, T42); Met-unverified 2 (PRD-006.2, PRD-006.3); Not met 2 (PRD-009.1, T41); Unverified 1 (PRD-009.3); Blocked/not authorized 1 (PRD-006.4). **RG-016 stays OPEN after this wave** because of PRD-006.4 at minimum.

---

## 4. Plan — wave P2-131 (rows added to `docs/delivery/tasks.csv`, status `planned`)

| Task | Owner | Depends on | Acceptance (summary) |
|---|---|---|---|
| P2-131a | RG Architect | t529u | Contract before code: transition table (absent / bus / walker / visit exit / batch begin-clearing + close), eligible roles, refusal codes, audit actions + required fields (actor, role, time, session/student/visit/batch, from→to state, versions, reason code — no free text unless needed; no PII, C9/NF-28), events, OpenAPI + fixtures, access-matrix rows, roster-row provisioning ruling, whether additive migration 0020 is needed, close/reopen integration, PRD-009.1 "supported" interpretation, policy questions Q1–Q3 isolated |
| P2-131b | RG Backend | P2-131a | Disposition routes for absent/bus/walker on the existing domain commands (`mark_absent`, `dismiss_other` + method tag); classroom scope; holds refused; date-availability guard reused; idempotency/CAS/row-count guards; audit+outbox+SSE in one txn; additive 0020 only if contracted; 3 drivers + TCP pg |
| P2-131c | RG Backend | P2-131a | Visit exit + batch begin-clearing/close routes on existing domain transitions; rcc_operator; preconditions (no non-terminal student; all visits exited/cancelled before batch close; `physicalExitConfirmed`); no signal writes; close now reachable via product APIs |
| P2-131t | RG Teacher | P2-131a (mock), P2-131b (live) | Classroom actions record bus/walker/absent for assigned students; shows server outcome only; held/blocked students show no action; direct-API negatives |
| P2-131r | RG RCC | P2-131a, P2-131b, P2-131c | Live/remaining-students show bus/walker/absent; visit exit + batch close controls (rcc_operator); SessionClosePanel reconciliation flow; P2-128r p2044 date fix folded in (338/338) |
| P2-131p | RG Parent | P2-131a, P2-131b | ParentView shows recorded bus/walker/absent for linked children via additive field; existing parentStatus meanings unchanged (t461u item 7) |
| P2-131q | RG QA | P2-131b,c,t,r,p | Fresh integrated SHA: verification list of t529u §5 + T41/T48/PRD-009.3 + official3 + canonical TCP pg + regressions; also covers carried P2-126j gap |
| P2-131s | RG Security | P2-131b,c (+apps) | Independent recheck: isolation, role escalation, vehicle-borrow, stale/concurrent/duplicate, holds, audit completeness, 0020 additive + pre-apply query; GO/NO-GO for demo |
| P2-131x | RG Architect | P2-131q, P2-131s | RG-016 matrix re-assessment (docs): rows moved only on evidence; displays row stays Blocked/not authorized; RG-016 not closed |
| P2-131d | RG DevOps | P2-131q + P2-131s GO | Demo refresh: verified cold + logical backup, rollback plan, additive migration only (if any), API stopped during migrate, preserve data/audit, health + principal journeys + new disposition journey; record running SHA |

Estimate (Dec 3 7:40 PM CST start): optimistic **Mon Dec 7**, likely **Thu Dec 10 – Sat Dec 12**, pessimistic **Fri Dec 18** (all CT). Basis: P2-041→P2-045 session-close wave took 6 days (Oct 3–9); the t461u wave took 16 days Nov 7→Nov 23 with 7 Security rounds and a reboot; single fix→recheck→QA loops on Nov 23 took ~2 h each. Assumptions: agents available continuously; Q1–Q3 answered within ~24 h (otherwise only those slices slip); at most 2 Security fix rounds for likely, 5 for pessimistic; no box reboot; inode headroom (P2-126h hit inode exhaustion); migration, if any, is additive.

### Policy questions that actually block part of this wave (not answered by t529u/t461u)
- **Q1 — RCC/admin recording fallback.** t529u authorizes TeacherView classroom recording and RCC *status*; it does not say RCC may record. Should `school_admin` (RCC Admin) also record absent/bus/walker, e.g. for a classroom with no assigned/available staff? Options: A no — classroom_staff only; B school_admin also, reason code required; C school_admin + rcc_operator. **Recommend B.** Blocks: RCC write controls only, and closing a session whose classroom has no assigned staff. Teacher path, visibility, visit exit and batch close proceed.
- **Q2 — Correcting a recorded disposition.** Domain makes `absent`/`dismissed_other_method` terminal, and decision 15 makes them block car pickup for the whole date, so a wrong tap strands the student. Options: A no correction in this wave; B school_admin may correct absent/bus/walker → `expected` while the session is open or reopened, with reason code, history preserved, refused if any release/handoff exists; C the recording teacher may also undo within N minutes. **Recommend B** (A for this wave if no answer). Blocks: only the correction action; also answers "does reopen revert dispositions" (recommend: never automatically — reopen keeps them, consistent with item 11).
- **Q3 — Recording a method that differs from the live pickup plan (or no plan exists).** Options: A refuse (409 METHOD_MISMATCH / no plan) and use the existing plan-change workflow; B teacher may record a different method with reason. **Recommend A** — B would let staff override a guardian's plan, which is new custody authority (excluded by t529u). Blocks: recording for mismatched/no-plan students only.

Already answered (not asked again): Q-AB1 (classroom_staff may record absent — t529u); Q-AB2 (no absent after `staging_acknowledged`/`release_authorized` — domain + item 15 return-to-class); held students (refused — t529u "holds remain effective"; retain stays the only path from held, item 10); receiving staff / bus aide (not added — no logistics, t529u); visit/batch roles (rcc_operator, existing batch lifecycle permission); reopen semantics (item 11); dispositions never release, clear holds or grant guardian authority (t529u). Q-BW1 (reuse `dismissed_other_method` + method tag vs new states) is an Architect contract choice; recommend reuse (no state-set change; close terminal set unchanged).

### Boundaries for every brief
No bus routing, transport logistics, vehicle identification or new custody authority. Dispositions never release, clear holds, resolve cases or grant guardian authority. Edge parity migrations deferred. No automatic audit deletion. SEC-004 stays open. No displays, native, website, SMS/identity, analytics, publishing, cloud or pilot. No live hardware. Synthetic data only. Real TCP pg must fail loudly with no fallback. Local `git merge --no-ff` after checking changed paths; **no push** (the `github` remote exists — do not use it). Never wipe/reset/seed the 5432 demo DB; demo changes only via DevOps with backup. Times in CT; passed/failed/skipped/not-run separately with SHA, driver, commands.
