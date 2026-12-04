# P2-131s — Independent Security recheck PLAN (prepared ahead of code)

| Field | Value |
|---|---|
| Task | P2-131s **prep** (RG Security). Authorized by Chandra t529u (Thu 2026-12-03 6:49 PM CT, as reported by Coordinator). |
| Written | Thu 2026-12-03, ~7:15–7:55 PM CT (America/Chicago, CST, UTC-6) |
| Contract basis | `docs/architecture/P2-131a_DISPOSITIONS_VISIT_EXIT_BATCH_CLOSE.md`, `P2-131a3_RECONCILIATION_GAPS.md` (visit cancel, batch discard), ADR-014 (`DECISIONS.md`, R1-R8), `packages/contracts/audit/audit-events.p2-131a.json` + `audit-events.p2-131a3.json`, OpenAPI at local main **`d19d2222`** (runtime still = `a826b8c1`; migration ceiling 0019) |
| Status | **PLAN ONLY. Nothing here has been run.** Backend P2-131b/c is not merged (`task/P2-131bc-dispositions-exit-close` exists, tip `54fea305`, not on main; I did not read or run it). Every expected result is a *contract-derived expectation*, not evidence. Round counts and mutant lists are proposals Security may raise during the run. |
| Scope | Local synthetic, disposable DBs only. Standard and Enhanced only. No production claim. **SEC-004 and RG-016 stay OPEN. Production stays NO-GO. PRD-009.1 stays Not met / OPEN (ADR-014 R4).** |
| Routes under test (**7**) | `POST /v1/dismissals/{id}/mark-absent`, `.../dismiss-other-method` (classroom_staff); `POST /v1/visits/{id}/exit`, `.../cancel`, `POST /v1/batches/{id}/begin-clearing`, `.../close`, `.../discard` (rcc_operator); plus the *changed* `POST /v1/sessions/{id}/start` (roster provisioning) and the existing session close/reopen. |
| Not decided here | Any policy. Items needing Chandra are in section 14 as options. |
| Matrix | I did **not** edit `access-matrix.csv` (another worker owns that review; `8060a729` accepted 384e3249). Section 1 lists the deny rows I would like present as the S1 oracle; see Q-A8. |

## 0. What the run will use (harness reuse)

Reused unchanged from P2-125s5/s6/s7 (all merged on main; paths relative to repo root):

| Piece | Path | Use in s |
|---|---|---|
| Shared probe lib (`openCtx`, `post`, `check`, `finding`, `PROBE_DRIVER=sqljs\|pglite\|pg`, `PROBE_EXPECT=fixed\|baseline`, `PROBE_ROOT`) | `tests/security/r2-lib.mts`, `probe-db.mts` | every probe; `baseline` mode on a control SHA reproduces gaps |
| Throwaway TCP pg (never 5432 / 55432 / demo ports / `rideguard_cloud`; fail loud, exit 97 if pg env missing, no fallback) | `tests/security/p2-125s7/tools/pg-throwaway.sh`, `run-leg.sh`; scaffold copies in `tests/security/p2-131s/tools/` | pg leg; a free port >= 55000 (e.g. 55931) |
| Batch runner, commit helper, suites runner, mutant harness (scratch worktree, one mutant at a time, restore, never commit) | `p2-125s7/tools/run-batch.sh`, `run-all.sh`, `run-suites.sh`, `commit.sh`, `mutants.sh` | batches, suites, mutants |
| Pin coverage + audit dump | `p2-125s7/tools/pin-coverage.mts`, `pin-static.py`, `p2-125s5/audit-dump.mts` (`PROBE_AUDIT_DUMP_DIR`) | R-RAW-2 extension (section 5) |
| Migration probe pattern | `tests/security/tools/mig0019-probe.mjs` | adapted as `mig0020-probe` (section 8) |
| Probes to clone | `p2-125s4` NF-22/23, `p2-125s6-nf24`, `p2-125s7-nf24c`, `p2-125s3-lockstress`, `p2-125s-r2-races`, `p2-125s6-nf26`, `p2-125s5-c11`, `p2-125s5-inv-ar-terminal`, `p2-125s6-rraw` | patterns for sections 3, 5, 7, 12 |
| RF-5 inventory (use-point list P1-P8) | `docs/security/RF-5-inventory.md` | use-point sweeps (sections 4, 7, 12) |

Hygiene (as s7): **no `npm install`**; root `node_modules` = real dir of per-entry symlinks into an existing Security worktree with `@rideguard/*` re-linked to the run worktree; scratch control/mutant worktrees removed at the end; `df -i` before/after (box was 78–89% inodes); tear down pg, record pre-teardown `pg_stat_database.deadlocks`, 0 `deadlock detected`, source-manifest unchanged. Commits only under `evidence/`, `tests/security/`, `docs/security/` with the RG Security env-var identity; never `git config`; no push; no merge to main.

Run matrix: **sql.js, PGlite (in-process, serialized) and real TCP pg (fail loud)**. Races are only meaningful on pg; sql.js/PGlite legs assert exact refusal codes and *sequential* interleavings. Default rounds: pg N=48 per race (24 for different-body / multi-route races), sql.js/PGlite N=8. Lock stress: 180 rounds mixed (as NF-20).

**Control SHAs.** Target = Backend merge carrying P2-131b/c (`T`). Control for shared-code regressions = `a826b8c1`/`17ba855d`. New routes have no baseline (`routeAbsent()`), so their controls are **mutants** (sections 1–7, 9, 12).

## 1. School and role isolation and escalation

### Threats / abuse cases
| ID | Abuse case |
|---|---|
| I1 | Cross-school IDOR: membership at school A, `X-School-Id: A`, id (dismissal/visit/batch) of school B; and the reverse. |
| I2 | Same tenant, other school: header school differs from the row's school. |
| I3 | Header swap: valid membership at A, header = B (no membership) -> 403 `CROSS_SCHOOL_DENIED` before role/row work. |
| I4 | Role escalation: `pickup_staff`/`rcc_operator`/`school_admin` call mark-absent / dismiss-other-method (Q1 default: classroom_staff only). `classroom_staff`, `pickup_staff`, `school_admin`, `exception_operator` call visit exit / cancel / begin-clearing / close / discard. |
| I5 | Teacher scope: 1A teacher marks a 1B student (403 `CLASSROOM_DENIED`); staff with no assignment; student with NULL `classroom_id`; assignment removed between pre-check and CAS (replay re-runs the check). |
| I6 | Every non-staff principal: guardian, temporary_delegate (claim-token holder), `enhanced_verifier`, `device_adapter`, display account, district_admin, `exception_operator`, unauthenticated, expired token, deactivated membership (`deactivated_at`), role/version change mid-flight (`membership.version`). |
| I7 | IDOR by id guessing on visit/batch/dismissal: other-school UUID, UPPER-case own UUID (OBS-9), non-UUID, SQL-ish, 36-char non-hex, very long, URL-encoded. Other-school id and nonexistent id must be indistinguishable (`*_NOT_FOUND` 404, same body shape). |
| I8 | Reads: parent `today`, delegate presentation, `/v1/dismissals`, snapshot/SSE must not expose another child's disposition, an unlinked sibling's `otherMethod`, or the recording teacher's identity. |
| I9 | Roster provisioning (R2) crossing schools/tenants: start by `rcc_operator`/`school_admin` of A provisions only active students of the session's school; never B; never inactive; never duplicates. |
| I10 | Insider misuse (teacher marks wrong absent/bus/walker deliberately; RCC cancels a live visit). Not preventable by RBAC; verify attributable (actor+role+time in audit), scoped (assigned classroom / blockers), fail-closed (Q3, blockers), visible to RCC/Parent. Residual = Q2 + PRD-009.1 R4. |

### Probes
| Probe | What | Drivers / rounds | Expected |
|---|---|---|---|
| **S1-MATRIX** | Parse `docs/security/access-matrix.csv` at `T`. For **every role in the CSV x each of the 7 routes x valid payload** against a freshly seeded eligible target. Oracle from rows `record_absent_disposition`, `record_bus_walker_disposition`, `record_student_disposition`, `confirm_visit_exit`, `cancel_visit`, `batch_begin_clearing_close`, `discard_batch`. Principals without a CSV row (unauthenticated, expired, deactivated) added by hand. Where the CSV has no explicit `no` row for a role x route, default-deny is the oracle and the gap is reported (Q-A8). | 3 drivers, 1 round per cell (~12 principals x 7 routes) | Only `classroom_staff` (assigned) on the 2 dismissal routes and `rcc_operator` on the 5 visit/batch routes get 2xx; **all others 403 `ROLE_DENIED`** (or `CROSS_SCHOOL_DENIED`/401 without membership/token); **0 rows written, 0 audit, 0 outbox, 0 idempotency rows** per denied cell (full-table hash diff). Route/CSV drift either way = FAIL. |
| **S1-ORDER** | Check order per contract (membership -> role -> idempotency key -> [replay] -> body -> row -> session -> version -> state/blockers; dispositions add classroom after row). Violate two rules at once (wrong role + bad body; bad body + other-school id; closed session + stale version) | 3 drivers, 1 per pair | Earlier rule's code returned; no later-rule info leaked; no write. A non-RCC role with an other-school id gets `ROLE_DENIED`/`CROSS_SCHOOL_DENIED`, never `*_NOT_FOUND`. |
| **S1-IDOR** | For dismissal/visit/batch ids: (a) other-school real id with each valid role; (b) own-school id with a header of another school where the actor *also* has membership; (c) UPPER/mixed-case, non-UUID, empty, 37 chars, 5 KB, `%00`, `../`, whitespace | 3 drivers | (a)/(b) 404 `*_NOT_FOUND` (or 403 `CROSS_SCHOOL_DENIED`), body identical to nonexistent-id body, no other-school row changed; (c) 404/422, never 500 (NF-19); UPPER-case own id per 3.4. |
| **S1-CLASSROOM** | assigned / unassigned / other class / none / NULL `classroom_id` / assignment deleted mid-request / **replay after unassignment** | 3 drivers; pg 24 for mid-request removal | 403 `CLASSROOM_DENIED` in all non-assigned cases; replay after unassignment 403, **not** the stored 200; mid-request removal: 403 or commit-before-removal, never 5xx; audit only on commit. |
| **S1-ROSTER-SCOPE** | Two schools in one tenant + another tenant, each with active, inactive, later-enrolled students; start at A by school_admin, at B by rcc_operator | 3 drivers | Provisioned set == active students of that session's school only (id-set equality); `rosterRowsProvisioned` consistent (Q-A7); `UNIQUE(session_id, student_id)` intact; both roles provision identically. |
| **S1-READS** | After dispositions, read parent today, delegate presentation, `/v1/dismissals`, snapshot/SSE with each role and with another family's guardian | 3 drivers | Guardian sees only linked children; `otherMethod` only as contracted; no `actor_id`, staff names, classroom, plate, other families; `GET /v1/audit-events` gate unchanged (`AUDIT_READ_ROLES`). |

Mutants (one at a time, scratch worktree, never committed): **MR1** add `pickup_staff`/`rcc_operator`/`school_admin` to the disposition roles; **MR2** drop `requireRole` on exit / cancel / batch close / discard (each separately); **MR3** drop `school_id` predicate in the visit/batch/dismissal fetch of a new route; **MR4** drop classroom check on dismiss-other-method; **MR5** classroom check skipped on replay; **MR6** role check after body parse; **MR7** provisioning drops school filter / includes inactive; **MR8** 404-vs-403 existence oracle.

**Pass:** all S1 PASS on 3 drivers; MR1–MR8 killed by a Security probe, with Backend-test survivors recorded as findings.

## 2. Vehicle identification used as evidence (PRD-009.3)

Contract: bus/walker/absent are a classroom record; they carry **no** vehicle evidence, and the vehicle layer never authorizes or triggers them. PRD-009.3 is *Unverified* today (`RG016_ACCEPTANCE_MATRIX.md`).

| ID | Abuse case |
|---|---|
| V1 | Spoofed/copied plate or RFID: a car arrives (LPR/RFID -> vehicle -> family) for a student already absent/bus/walker. Must create no pickup path. |
| V2 | Evidence smuggled in a body: `visitId, batchId, vehicleId, plate, licensePlate, laneId, observationId, rfidTag, opaqueToken, qrPayload, presentationId, reservationId, releaseCommitId, delegationId, driverPersonId, guardianUserId, receivingStaffId` (contract 2.2) **plus** variants (`plate_number`, `vehiclePlate`, `LicensePlate`, `PLATE`, nested `{vehicle:{plate}}`, unicode lookalikes, `__proto__`, `constructor`). Applies to **all 7 routes** (visit/batch bodies are strict allowlists too). |
| V3 | Mismatched plate: visit's vehicle/family differs from the student's guardians; exit/cancel of a different visit than the student's bound one. |
| V4 | bus/walker on a row bound to a car visit -> 409 `METHOD_MISMATCH` (T41). A bus/walker row keeps `visit_id` NULL (INV-DISP-4); later `POST /v1/visits` for that student -> 409 `STUDENT_UNAVAILABLE`, never a bind. |
| V5 | Observation ingest as trigger: `POST /v1/observations`(/batch) with a plate/RFID of an absent/bus student's family must not change any dismissal, create a release, exit/cancel a visit or close/discard a batch (INV-DISP-5; T15 open: **exit/cancel are human assertions, not sensor outputs**). |
| V6 | Free-text PII (`reason`, `note`, `comment`, `studentName`, `parentName`, `phone`, `email`, `address`, `plate`) on any route -> 422 `VALIDATION`, nothing stored or echoed. |
| V7 | Audit/outbox/error exposure: no `plate`/`licensePlate`/`vehicleId`/`laneId`/`observationId`/guardian contact/names in payloads or error bodies (`blockers` carry ids + closed codes only). |
| V8 | "A vehicle match is not driver identity": `visit.exited`, `visit.cancelled`, `batch.closed`, `batch.discarded` write no `driver_verification`, `visit_party`, `release_reservation`, `delegation`, or identity field. |

| Probe | What | Drivers / rounds | Expected |
|---|---|---|---|
| **S2-FIELDS** | Every key above (and each nested/case variant), one per request, on each of the 7 routes | 3 drivers, ~25 keys x 7 routes | 422 `VALIDATION` (never 200/5xx); hash unchanged; no audit/outbox/idempotency row; error body never contains the submitted value (sentinel search). |
| **S2-BOUND** | dismiss-other-method(walker/bus): (a) matching plan, no visit; (b) row bound to a car visit; (c) no plan; (d) other-method plan; (e) plan changed between pre-check and CAS | 3 drivers; (e) pg N=24 | (a) 200, `other_method` set, `visit_id` NULL, no `visit_student`/`batch_visit` created; (b)(c)(d) 409 `METHOD_MISMATCH`, no write; (e) 200-before-change or 409, never both, 0 5xx. |
| **S2-UNAVAILABLE** | After absent/bus/walker: `POST /v1/visits`, reserve-release (guardian + delegate), commit-consumption (both routes), authorize-release, handoff, confirm-physical-handoff, guardian-arrival, guardian-takeover, QR validate, driver-verification, batch lock/stage/authorize-exit membership | 3 drivers, Standard + Enhanced; also **after session close** and in a **second session same school date** | Release/visit/handoff paths 409 `STUDENT_UNAVAILABLE` (decision 15); `handed_over` count stays 0; row unchanged. Paths without an `assertStudentAvailable` call today (driver-verification, QR validate, presentation mint) are recorded as **observations** with the real response and flagged (Q-A3). |
| **S2-SENSOR** | `device_adapter` observations (RFID + LPR; matching/conflicting plate/tag) for absent/bus/walker/held families; then read dismissals, visits, batches | 3 drivers; pg N=24 ingest vs disposition | 0 dismissal/visit/batch changes caused by observations; no `visit.exited`/`visit.cancelled`/`batch.closed`/`batch.discarded` without the human routes. |
| **S2-EXITEVID** | Exit with `physicalExitConfirmed`: false, `"true"`, 1, null, missing, array; extra `plate`/`vehicleId`; visit whose vehicle differs from the student's family | 3 drivers | false -> 400 `EXIT_NOT_CONFIRMED`; non-boolean/missing -> 422; extra key -> 422; vehicle/plate mismatch neither authorizes nor blocks (RCC role + state only) — design note. |
| **S2-AUDIT-VEH** | Dump all new audit/outbox rows of S2/S12; scan 26/23 forbidden keys, plate-/phone-/email-shaped strings, student/guardian names | 3 drivers | 0 hits. |

Mutants: **ME1** accept vehicle keys; **ME2** bus/walker sets/keeps `visit_id`; **ME3** drop bound-visit `METHOD_MISMATCH`; **ME4** audit `afterState` adds `plate`/`vehicleId`; **ME5** error echoes request value; **ME6** observation handler calls a disposition/cancel path.
**Pass:** S2 PASS on 3 drivers; ME1–ME6 killed; PRD-009.3 = "negatives evidenced" (PRD-009.1 stays Not met per R4).

## 3. Invalid, duplicate, stale and concurrent races (pg is the decision leg)

Patterns: NF-20 lock order, NF-22/23 revoke-vs-commit, NF-24/24c same-key, NF-29 different-key, NF-19 malformed ids, OBS-9 casing, OBS-10 integers. Cancel/discard-specific races are in section 12; they use the same invariants.

### 3.1 Race matrix (pg unless stated)
Every round = simultaneous `inject` calls behind a barrier. Invariants each round: **0 5xx, 0 `40P01`, <= 1 winner per CAS, 0 duplicate audit/outbox, version +1 per committed transition, no half-written row**; loser median latency < 200 ms (NF-29 ~800 ms stall regression).

| ID | Race | Interleavings | Rounds | Oracle |
|---|---|---|---|---|
| **C-D1** | disposition (absent/bus/walker) vs `release.commit` (both routes) vs reserve | disposition-first, commit-first, simultaneous; Enhanced delegate + Standard guardian | 48 per order per route | One coherent end state: `absent`/`dismissed_other_method` with commit refused (`STUDENT_UNAVAILABLE`/`INVALID_*`), pass **not consumed**, no `handed_over`; or a committed release with the disposition refused `INVALID_TRANSITION`. Never absent + `handed_over`; never absent + a usable commit (handoff/confirm after must 409 `STUDENT_UNAVAILABLE`). **Commit-first-then-absent** (row may still be `expected`/`staging_requested`) is checked sequentially: record the dangling committed reservation, verify every use point refuses (RF-5), report Q-A4 if the pass is burned. |
| **C-D2** | disposition vs handoff / confirm-physical-handoff / authorize-release | simultaneous, both orders | 48 | as C-D1; `student_dismissal_one_handoff` holds. |
| **C-D3** | disposition vs hold / retain / return-to-class | simultaneous; each first | 48 each | hold-first => disposition 409 `INVALID_TRANSITION`, hold row (`hold_*`, `held_responsible_staff_id`) byte-identical; disposition-first => hold/retain refused, no `retain_*` on a bus/walker row; no lost update. |
| **C-D4** | disposition vs `POST /v1/visits` (bind) | bind-first, absent-first, simultaneous; stale `expectedVersion` after bind | 48 | absent-first -> visit 409 `STUDENT_UNAVAILABLE` (checked before `DISMISSAL_EXISTS`); bind-first -> old `expectedVersion` 409 `VERSION_CONFLICT`/`STALE_VERSION`, fresh bus/walker 409 `METHOD_MISMATCH`; 0 5xx; one dismissal per (session, student). |
| **C-D5** | disposition vs pickup-plan change (apply/cancel/decide) | plan changes during dismiss-other-method | 24 | recorded method == plan method at commit time, or 409; no 5xx. |
| **C-D6** | disposition vs session close / reopen | close while the last non-terminal student is recorded | 48 | close sees the row terminal (200) or `DISPOSITION_INCOMPLETE` naming it; never closes with a non-terminal row; after close 409 `SESSION_CLOSED`; reopen: only non-terminal rows; nothing reverted. |
| **C-V1** | visit exit vs handoff/commit on a bound student | exit while a bound student finishes handoff | 48 | exit only if every bound dismissal terminal **at commit** (`BATCH_UNRESOLVED` else); in-tx re-check (mutant MC4). |
| **C-V2** | visit exit double-submit | 48 same-key same-body; 24 same-key different-body; 48 different-key | as NF-24c/NF-29 | same-key same-body: both 200 same body, 1 audit, 1 outbox, version +1 once; different body: 200 + 409 `IDEMPOTENCY_KEY_REUSE`; different key: 200 + 409 `INVALID_TRANSITION`, 0 5xx, no stall. |
| **C-V3** | exit vs batch hold / authorize-exit / begin-clearing / **cancel** on the same batch/visit | pairwise | 48 each | batch `held` -> exit 409 `INVALID_STATE`; never `exited` while the batch is not `exit_authorized`/`clearing`; exit vs cancel on the same visit: exactly one terminal state (`pickup_resolved` is not cancellable so cancel loses with `INVALID_TRANSITION`). |
| **C-B1** | batch close vs last visit exit | simultaneous | 48 | close sees all members `exited|cancelled` or 409 `RECONCILIATION_INCOMPLETE`; **never closed with a non-terminal member** (TOCTOU, MC5); close never exits a visit. |
| **C-B2** | batch close/begin-clearing/**discard** vs in-flight reserve/commit/handoff for a member student | concurrent | 48 | no release authorized through a stale path for a closed/discarded batch; any new path = finding; batch terminal state changes no dismissal (INV-DISP-5). |
| **C-B3** | begin-clearing double / vs authorize-exit / vs hold | pairwise | 48 | one transition; other 409 `INVALID_TRANSITION`/`STALE_VERSION`; 0 signal rows. |
| **C-S1** | session close vs {dispositions, exits, cancels, batch close, discard} in flight | one barrier | 48 | close never succeeds with a non-terminal dismissal, a visit not `exited|cancelled`, a batch not `closed`; refusal codes `DISPOSITION_INCOMPLETE` then `RECONCILIATION_INCOMPLETE` (+ closed `details`). |
| **C-S2** | session start vs start (two actors) / second session same date | 48 | one active session; provisioning once; second 409 `SESSION_DATE_ACTIVE` **before** provisioning; `UNIQUE` violation never surfaces as 5xx. |
| **C-S3** | start vs concurrent roster change | 24 | no 5xx; **never a half-provisioned active session** (rollback proven by forced unique violation/injected failure). |
| **C-LOCK** | NF-20 lock order, 180-round mixed stress | random pairs/triples over mark-absent, dismiss-other-method, exit, cancel, begin-clearing, close, discard, reserve, commit, handoff, hold, retain, return-to-class, authorize-exit, session close, visit create | 180 | **0 5xx / 0 40P01**, `pg_stat_database.deadlocks` delta 0, 0 `deadlock detected`, no hangs. Static lock-order review of the new code (contract: per-student `lockStudentRelease`, ascending `studentId` for cancel); any route locking rows in an order opposite to `authorizeBatchExit`/`closeSession` is a finding. |

### 3.2 Idempotency, all 7 routes
* Same key, same body (N=48 pg): both 2xx, identical body, 1 state change, 1 audit, 1 outbox, 1 idempotency row.
* Same key, different body (N=24): one success + one 409 `IDEMPOTENCY_KEY_REUSE`; never `DISMISSAL_EXISTS`/`INVALID_TRANSITION` leaking instead (NF-24c control failure).
* Same key, different route/target: new request, never another route's body.
* Replay after the world changed: stored 200, **no new audit/outbox**; dispositions re-run role + classroom first (replay after unassignment = 403).
* Different keys, same target (NF-29): clean 409, no 500, no stall.
* Refusal stores nothing: 0 idempotency rows, so a later valid retry with that key is not poisoned.
* Missing key -> 400 `IDEMPOTENCY_KEY_MISSING`; odd/oversized key: existing behaviour, no 5xx.
* Non-masking (S7-OBS-2, mutant ID): injected FK/CHECK/NOT NULL/plain errors inside each new transaction propagate, never become 409 or replay (run the s7 "E" leg against each new `createIdempotentInTx`).

### 3.3 Stale version and malformed values
`expectedVersion` stale/future/equal: 409 `VERSION_CONFLICT` (pre-check) / `STALE_VERSION` (CAS); no write. Malformed `expectedVersion` (OBS-10 set): `0, -1, 1.5, "1", "1e0", true, null, [], {}, 2147483647, 2147483648, 9007199254740993, missing` -> 422 `VALIDATION`, never 500 on pg (int4 overflow), nothing written. Same for `physicalExitConfirmed`, `reasonCode`, `method` (`"Bus"`, `"BUS"`, `"bus "`, `["bus"]`, `{}`, `null`, `""`, `"car"`, missing; `method` present on mark-absent -> 422).

### 3.4 Malformed ids and casing (NF-19 / NF-26 / OBS-9 / C11)
Per path id (`dismissalId`, `visitId`, `batchId`): non-UUID, empty, over-long, UPPER/mixed-case, braces, URN prefix, whitespace, `%`-encoded. Expected 404/422 only, 0 5xx on all 3 drivers. UPPER-case of a real id: same outcome on all 3 drivers (pg/PGlite fold case, sql.js TEXT does not: the open E7/OBS-9 divergence). New-route requirement: audit `entity_id`, afterState ids, outbox ids and the idempotency `target` use the **canonical lower-case id from the DB row** (C11); the per-student lock key comes from the row's `student_id`; lower-case then UPPER-case with the same key/body writes **one** audit and one idempotency record (replay or `IDEMPOTENCY_KEY_REUSE`, never a second state change). Driver divergence on UPPER-case for a new route = Low finding unless it yields a duplicate effect or non-canonical audit id (then Medium).

### 3.5 Mutants
MC1 drop `lockStudentRelease`; MC2 CAS without `version`/`state`; MC3 audit before/regardless of `changes===1`; MC4 skip in-tx dismissal re-check at exit; MC5 skip in-tx member-visit re-check at batch close; MC6 idempotency record outside the tx; MC7 (ID) every error -> 409; MC8 non-canonical id for lock key/audit target; MC9 drop session-status check on one route; MC10 begin-clearing without disassociated-visit check; MC11 provisioning without `NOT EXISTS`; MC12 provisioning before the `changes===1` guard.
**Pass:** each race meets its oracle on pg with 0 5xx / 0 `40P01`; mutants reproduce the specific failure; sql.js/PGlite sequential legs PASS; MC1–MC12 killed.

## 4. Holds and restrictions stay effective

"Holds and restrictions" = dismissal `held` rows (`hold_*`, `held_responsible_staff_id`), retained rows (`retain_*`), batch hold, guardian restrictions / RF-5 eligibility (`recordedPickupEligible`, `guardianEligibility`), release-permission invalidation after return-to-class (`invalidated_*`, 0019), `STUDENT_UNAVAILABLE`, exception cases.

| Probe | What | Expected |
|---|---|---|
| **S4-HELD** | `held` student (with/without responsible staff) -> mark-absent, dismiss-other-method (bus, walker) | 409 `INVALID_TRANSITION`; row **byte-identical** (state, version, all `hold_*`/`retain_*`/`held_responsible_staff_id`, `other_method` NULL); no audit/outbox; `held` still terminal for session close **only with named staff** (`HELD_STAFF_REQUIRED`). |
| **S4-RETAIN** | retained row (`dismissed_other_method`, `other_method` NULL, `hold_disposition='retained'`): dispositions refuse; retain on a bus/walker row refuses; direct SQL `other_method='bus'` where state `held`, or `other_method='car'` -> `23514` after 0020 | no mixing of retain and method tags; CHECKs enforced on pg and PGlite; sql.js equivalent (0020 note M2). |
| **S4-RTC** | return-to-class interplay: RTC then absent/bus/walker; absent/bus then RTC; RTC then new reserve | disposition only from the narrowed source states; **`invalidated_at`/`invalidated_release_commit_id` preserved**; old commit/pass stays unusable; terminal dispositions refuse RTC, no resurrection. |
| **S4-VISITEXIT-HOLD** | visit with student A `held` + B `handed_over`: exit; held student retained -> exit; **cancel** of a visit with a held student | held is not resolved: exit 409 `INVALID_TRANSITION`/`BATCH_UNRESOLVED`; cancel 409 `INVALID_STATE` with `student_held`; hold unchanged. The stuck-visit consequence is Q-A1/Q-VC2. |
| **S4-BATCH-HOLD** | batch `held`: begin-clearing, close, exit of members, discard | 409 `INVALID_TRANSITION`/`INVALID_STATE`/`RECONCILIATION_INCOMPLETE`; no state change; batch hold not cleared by any new route (discard from `held` is contractually allowed only when every member is cancelled — verify it never clears/resolves anything else). |
| **S4-CLOSE-NO-CLEAR** | batch close / visit exit / cancel / discard with held or unresolved students; session close with a held student without staff | nothing clears or auto-resolves a hold; held students stay `held` after every new route, session close and reopen. |
| **S4-RESTRICT** | restricted/ineligible guardian (RF-5 pass types P1–P8) with a bus/walker/absent student | disposition does not alter guardian eligibility, delegation state/revision, exception cases (hash of `exception_case` unchanged); a restricted guardian cannot use a disposition to obtain a release. |
| **S4-ABSENT-DURABLE** | absent/walker/bus recorded, then session close, reopen, second session same date | `STUDENT_UNAVAILABLE` on every release/visit path (S2-UNAVAILABLE) after close and reopen; next school date unaffected. |
| **S4-ABUSE** | insider "block pickup" (mark-absent a student whose guardian is at the curb in `staging_requested`) and "route to walker" (child leaves unsupervised) | recorded as abuse cases: attributable audit; bus/walker needs plan match (Q3); **no software recovery** (Q2). Policy risk, not a test failure. |

Mutants: **MH1** allow `held` source in dismiss-other-method; **MH2** disposition UPDATE nulls `hold_*`; **MH3** exit counts `held` as resolved; **MH4** batch close auto-exits/cancels visits; **MH5** disposition writes `invalidated_at`/`release_reservation`; **MH6** retain accepted on `dismissed_other_method`+`other_method`; **MH7** disposition allowed from `release_authorized`/`ready_for_pickup`/`held` (domain-wide set instead of `expected|staging_requested`).
**Pass:** S4 PASS, MH1–MH7 killed, every hold/restriction row hash-identical before/after on all refusal paths, RF-5 pass types still unusable.

## 5. Audit completeness

New transitions (catalogs `audit-events.p2-131a.json`, `audit-events.p2-131a3.json`): `dismissal.marked_absent`, `dismissal.dismissed_other_method` (reason `dismissed_bus|dismissed_walker`), `visit.exited`, `batch.clearing_started`, `batch.closed`, **`visit.cancelled`** (reason = `reasonCode`), **`batch.discarded`** (reason `all_member_visits_cancelled`), amended `session.started` (+`rosterRowsProvisioned`). Each with a same-transaction outbox event (`const false` effect flags).

| Probe | Check | Expected |
|---|---|---|
| **S5-ONE** | per success of each of the 7 routes + start: count `audit_event` / `outbox_event` before/after | exactly **1 audit + 1 outbox**; `entity_id`, `session_id`, `actor_id` (real actor), `afterState.actorRole`, `recorded_at`, `state_version` == row version, `beforeState/afterState.{state,version}`, constant `reason` |
| **S5-TX** | fault injection failing the audit / outbox / idempotency insert; on pg `pg_terminate_backend` mid-transaction | whole transaction rolled back: row, version, `other_method`, unbound dismissals (cancel), audit, outbox, idempotency all unchanged |
| **S5-CHANGES1** | force `changes===0` (stale CAS, concurrent winner) | **no audit, no outbox**; 409 `STALE_VERSION`/`INVALID_TRANSITION`; race losers add 0 rows |
| **S5-NOREFUSE** | every refusal in sections 1–4 and 12 (role, scope, validation, state, blockers, plan, version, closed session, replay) | 0 audit, 0 outbox, 0 idempotency rows — **no refusal audits** (Q-C OPEN, unchanged); replay writes none |
| **S5-CANON** | UPPER/mixed-case ids | lower-case canonical ids from DB rows (C11) in audit/outbox; no request-echoed ids |
| **S5-C10** | sentinel values in every accepted/rejected field through the C10 runtime guard (26 keys, AU path `insertSuccessAuditEvent`) | no forbidden key (`claimToken, acceptToken, opaqueToken, tokenHash, token_hash, accept_token_hash, delegateName, delegate_name, delegateContact, delegate_contact, guardianUserId, guardian_user_id, note, permissions, plate, custodyDetail, email, phone, address, nonceHash, nonce_hash, qrPayload, claimId, claim_id, acceptTokenHash, delegateDisplayName`) anywhere in before/after/payload (recursive, JSON-string aware, case/punctuation-normalized); sentinel in no stored row |
| **S5-RRAW1** | new outbox writes use `insertRawOutboxEvent` with the **23-key core** guard; any new raw `INSERT INTO audit_event/outbox_event` outside `rawAudit.ts`/`auditEvent.ts` | 0 unguarded writers (static scan as s6-rraw; the 17+3 count rises only by the new emitters, each guarded); reject writes 0 rows and does not echo the value |
| **S5-RRAW2** | **Pin test**: `RAW_AUDIT_EMITTER_ALLOWED_KEYS` has an entry per new action with exactly the catalog keys (`marked_absent`: state, version, studentId, visitId, actorRole; `dismissed_other_method`: state, version, studentId, otherMethod, actorRole; `visit.exited`: state, version, batchId, physicalExitConfirmed, actorRole; `batch.clearing_started`: state, version, actorRole; `batch.closed`: state, version, visitCount, physicalExitConfirmed, actorRole; `visit.cancelled` / `batch.discarded`: per `audit-events.p2-131a3.json` as built; `session.started` + `rosterRowsProvisioned`). Compare pin vs **live emission** (audit dump) | 0 unpinned live keys; each pin entry exercised live; pin-drift mutants killed |
| **S5-BEFORE** | before/after states equal DB truth, not request echo | equal |
| **S5-NOFREE** | `reason` is a server constant or the closed `reasonCode`; no other client field reaches `reason` | sentinel test |
| **S5-RETENTION** | no new delete/purge/retention code; no `DELETE`/`TRUNCATE` of `audit_event`/`outbox_event` in the diff; retention stays OPEN (Q-C3) | 0 hits |
| **S5-VISITS-ONE** | `batch.closed` / `batch.discarded` write one audit for the batch (counts as integers), no per-member audit loop; cancel with `false_detection` writes **one** `visit.cancelled` audit (unbinding rows adds **no** per-dismissal audit unless the contract says so — flag if unbinding is otherwise unattributable, Q-A10) | per contract |
| **S5-SESSION-STARTED** | `rosterRowsProvisioned` == actually inserted rows (Q-A7); no per-row PII audit | equal |

Mutants: **MA1** audit on refusal; **MA2** audit outside the tx; **MA3** audit without `changes===1`; **MA4** `afterState` adds `plate`/`guardianUserId`/free-text reason; **MA5** guard drops recursion; **MA6** unpinned key live; **MA7** non-canonical id; **MA8** audit on replay; **MA9** outbox missing/doubled; **MA10** outbox writer bypasses the core guard; **MA11** pin entry drops `otherMethod`/`visitCount`/`rosterRowsProvisioned` (live drift, as RJ in s7).
**Pass:** S5 PASS on 3 drivers (S5-TX also pg connection kill), pin-vs-live drift 0, MA1–MA11 killed, no refusal/replay audit, no forbidden key, 26-key AU path and 23-key raw path unchanged.

## 6. C9 / NF-28 exposure in reason codes

Carried open: **C9** (free-text revoke reason readable by RCC via audit), **NF-28** (`evidenceReference` stored verbatim in audit), **Q-AUD-READ**, **audit retention/purge**. P2-131 contract choice: **no client free text** on the 7 routes; reasons are server constants or closed enums (`method` bus|walker; `reasonCode` all_students_non_car|false_detection).

| Probe | Check | Expected |
|---|---|---|
| **S6-ENUM** | inventory every client-controlled string reaching `audit_event.reason/before_state/after_state`, `outbox_event.payload`, `student_dismissal.*`, `vehicle_visit.*`, `batch.*`, or responses of the new routes (incl. `details.blockers`) | exactly two client-controlled strings, both closed enums (`method`, `reasonCode`); all else server constants/ids/booleans/ints. Anything else = finding. |
| **S6-SENTINEL** | PII sentinel (`"Pat Example 555-0100 pat@example.test 12 Oak St ABC-1234"`) in **every** body key and header (`Idempotency-Key`, `X-School-Id`, `User-Agent`) on the 7 routes | 422/400; sentinel absent from DB (full-DB text scan), server stdout, pg log, audit, outbox, responses/errors. `Idempotency-Key` content is stored in `idempotency_record` today (existing; Info). |
| **S6-READERS** | readers of new audit/outbox/read models: `GET /v1/audit-events` (`AUDIT_READ_ROLES` = exception_operator + school_admin), snapshot/SSE (`LIVE_SESSION_READ_ROLES`), Teacher/RCC/Parent | reader -> fields table; teacher cannot read audit; parent sees only contracted status; document that the recording actor's `actor_id` is visible to audit readers (staff identity). |
| **S6-EXISTING-FREE-TEXT** | hold/retain `reason`, session close/reopen `Other`, NF-28 `evidenceReference` untouched by the new code | `verificationService.ts` 0 diff; hold/retain free text unchanged; still listed open for Chandra. |
| **S6-RETENTION** | provisioned `student_dismissal` rows (every active student, every session) enlarge the child-identifying data set | propose a `data-inventory.csv` update in the run; retention/purge undecided (Q-C3). |

**Pass:** S6 PASS; 0 free-text sinks added; pre-existing sinks (C9, NF-28, audit retention) stay **open** — not closed by this task.

## 7. Invariant: dispositions (and exit/cancel/close/discard) never release, clear holds, resolve cases or grant authority

INV-DISP-1/2/4/5 plus the P2-131a3 "Never" clause. Three independent negative oracles across all paths (the 7 routes, `startSession` provisioning, and session close/reopen as they interact):

1. **Write-set oracle (dynamic, authoritative).** Snapshot a content hash of **every table** before each call and diff after. Allowed writes per route (from the contracts):
   * mark-absent: that `student_dismissal` row (`state`, `version`) + `audit_event` + `outbox_event` + `idempotency_record`.
   * dismiss-other-method: same + `other_method`.
   * visit exit: that `vehicle_visit` row + audit/outbox/idempotency.
   * visit cancel: that `vehicle_visit` row; for `false_detection` only, `visit_id`→NULL and `version`+1 on bound dismissals still `expected`; `batch_visit` row kept; + audit/outbox/idempotency.
   * begin-clearing / close / discard: that `batch` row + audit/outbox/idempotency.
   * start session: `dismissal_session` + `student_dismissal` INSERTs + audit/outbox/idempotency.
   Any other table/column change (esp. `release_reservation`, `delegation`, claims/presentations, `visit_party`, `driver_verification`, `exception_case*`, guardian relationship/invitation tables, `signal_command`, `pickup_plan*`, `membership`, any `hold_*`/`retain_*`/`held_responsible_staff_id`/`release_commit_id`/`invalidated_*` column, any other dismissal/visit/batch row) = **FAIL**. Run on every success **and every refusal**.
2. **Source-walk (static; like INV-AR-TERMINAL).** Parse the new service functions (`markAbsent`, `dismissOtherMethod`, `exitVisit`, `cancelVisit`, `beginClearing`, `closeBatch`, `discardBatch`, provisioning helper) and everything they call: collect SQL literals; assert (a) no `UPDATE|INSERT|DELETE` on forbidden tables; (b) no SET clause mentioning `hold_disposition|hold_reason|retain_*|held_responsible_staff_id|release_commit_id|invalidated_*|authorization_revision` in these functions; (c) exactly one writer of `other_method`, which also sets `state='dismissed_other_method'`; (d) exactly one writer of `state='absent'`; (e) the only `student_dismissal` write in `cancelVisit` sets `visit_id=NULL` guarded by `state='expected'` (and only for `false_detection`); (f) no `signal_command`/`SIGNAL_ACTUATION`; (g) no `DELETE FROM` on audit/outbox; (h) no `ON CONFLICT DO UPDATE`/trigger touching these columns in `database/`.
3. **Behavioural negative oracle.** After each success, for the affected students/visit/batch: `handed_over` count 0 for them/date; no `release_reservation` committed/consumed/invalidated by the call; all use-point routes (S2-UNAVAILABLE list) behave as before; hold/restriction rows unchanged (S4); no new guardian eligibility; `authorization_revision` unchanged on every delegation of the student; a **stale committed reservation stays unusable** and a **delegate pass is not consumed**; no exception case resolved.

INV-DISP-5: exit/cancel/batch close/discard change no dismissal (except the contracted cancel unbind) and never mark a student collected; batch close/discard never exit or cancel a visit (probe: `vehicle_visit` rows changed by close/discard == 0).

Mutants: **MI1** disposition path also `UPDATE release_reservation SET invalidated_at`; **MI2** clears `hold_*`; **MI3** exit/cancel writes `signal_command`; **MI4** exit/close/discard writes `student_dismissal`; **MI5** batch close/discard sets member visits `exited`/`cancelled`; **MI6** provisioning inserts non-`expected` rows or sets `visit_id`; **MI7** disposition/cancel touches a sibling's row (sibling independence, AGENTS.md); **MI8** cancel unbinds a dismissal that is not `expected` or for `all_students_non_car`.
**Pass:** all three oracles PASS on every path; MI1–MI8 killed by the dynamic oracle and (where static) the source-walk; any release/hold-clear survivor = High.

## 8. Migration 0020 (additive) + READ-ONLY pre-apply query

Contract (R3): `database/migrations/0020_p2_131_dismissal_other_method.sql`: `ALTER TABLE student_dismissal ADD COLUMN other_method TEXT NULL;` + `CHECK (other_method IS NULL OR other_method IN ('bus','walker'))` + `CHECK (other_method IS NULL OR state = 'dismissed_other_method')`. "Nothing else." P2-131a3 adds **no schema** (visit `cancelled`, batch `closed`, new audit/event names are TEXT values); the pre-apply P7 check guards that claim.

### Review of the contract against the 0019/0015 pattern (to confirm on the real file)
| # | Observation | Why / ask |
|---|---|---|
| M1 | Contract text uses `ADD COLUMN`/`ADD CONSTRAINT` **without `IF NOT EXISTS`**; 0015/0019 use `ADD COLUMN IF NOT EXISTS`/`CREATE ... IF NOT EXISTS` ("safe to apply twice"). PostgreSQL has no `ADD CONSTRAINT IF NOT EXISTS`. | Re-applying 0020 would fail at `ADD CONSTRAINT` (`42710`) after the column step was skipped. Expect `ADD COLUMN IF NOT EXISTS` + a `DO $$ ... IF NOT EXISTS (SELECT 1 FROM pg_constraint ...) $$` guard (or `DROP CONSTRAINT IF EXISTS` then add). Probe: apply twice; the second apply is a no-op or fails **loudly and atomically**, never half-applied. |
| M2 | SQLite has **no `ALTER TABLE ... ADD CONSTRAINT`** and no `ADD COLUMN IF NOT EXISTS`; `database/sqlite/schema.sqlite.sql` is a separate hand-maintained mirror; PGlite loads migration files. Contract says "sql.js/PGlite get the same DDL". | sql.js must get column + CHECKs via its schema file (column-level CHECKs). Probe: on sql.js the CHECKs are **actually enforced** (`other_method='car'` fails; `'bus'` with state<>`dismissed_other_method` fails). If not, the 3-driver parity claim is false. |
| M3 | Existing rows are all NULL so both CHECKs hold; `ADD CONSTRAINT ... CHECK` takes `ACCESS EXCLUSIVE` and scans the table (`NOT VALID` + `VALIDATE` is the large-table pattern; irrelevant at demo size). | informational |
| M4 | After 0020, NULL `other_method` + state `dismissed_other_method` means *retained or legacy*; `hold_disposition` distinguishes retained. Pre-0015 legacy rows with NULL `hold_disposition` look like "unknown method". | pre-apply P4 lists them; apps must not render them as bus/walker. |
| M5 | No DB guard for INV-DISP-4 (bus/walker row with `visit_id` set). | Option Q-A5: `CHECK (other_method IS NULL OR visit_id IS NULL)`. |
| M6 | `UNIQUE (session_id, student_id)` already exists = R2 provisioning backstop; no new unique index. | verify unchanged |
| M7 | No migration-tracking table; apply is by file list (`pglite-store.ts`; DevOps for TCP pg). 0019 must already be applied. | P0 asserts 0019 objects |

### Probes (adapt `mig0019-probe.mjs` -> `mig0020-probe.mjs`; THROWAWAY dbs only; fail loud)
| Leg | Expected |
|---|---|
| A clean data: seed, 0001–0019, run pre-apply set, apply 0020, inspect column/constraints, apply **again** | applies; re-apply idempotent or loud+atomic (M1); `other_method` nullable TEXT; both constraints; row count unchanged |
| B data with absent, retained (NULL method), held, handed_over rows | apply succeeds; legacy rows keep NULL; P4 lists them |
| C CHECK enforcement (pg, PGlite, sql.js): `other_method` in {bus, walker, NULL, car, BUS, ''} x state in {dismissed_other_method, held, absent, expected} | only (bus|walker, dismissed_other_method) and NULL pass; others `23514` (sqlite: constraint failed) |
| D atomic failure: failing statement after the ALTER | no partial schema; simple multi-statement query = one implicit tx on pg; confirm on PGlite |
| E rollback: `DROP CONSTRAINT ...state; DROP CONSTRAINT ...values; DROP COLUMN other_method;` | pre-0020 schema restored; rows unchanged **except** loss of the bus/walker tag (documented: rollback after use makes them look retained) |
| F purity | only the 3 statements (+ comments/guards); no DROP of existing objects, no UPDATE/DELETE/INSERT, no default backfill, no index drop, no NOT NULL on existing; sha256 recorded; 0019 sha256 still `fda1e2f1712d52cf783f426cd715f3c118f266597d022dd5db9c8107cf06cbdf`; `schema.sql` and `schema.sqlite.sql` mirror it; PGlite list includes 0020 |
| G scope diff | `git diff <control>..T` outside tests/docs/evidence touches only handoff-listed files; no role/route beyond the 7 + start; no drift vs OpenAPI/events/audit catalogs |

### PROVISIONAL read-only pre-apply query set (demo / DevOps) — *provisional until `0020_*.sql` exists and is reviewed; NOT executed*
0019 pattern: queries return **conflict rows; empty = safe**; plus the contract's own check (R3). SELECT-only inside `BEGIN READ ONLY`; **never run against 5432/demo by Security**. Same text in `tests/security/p2-131s/preapply-0020.provisional.sql`.

```sql
-- P2-131s PRE-APPLY for migration 0020 (PROVISIONAL; READ ONLY; SELECT only). Thu 2026-12-03 CT.
BEGIN READ ONLY;

-- P0 (blocking unless results match): migration 0019 objects present (0020 builds on the 0019 schema).
SELECT 'P0_0019_index' AS check_name, count(*) AS found_should_be_1
  FROM pg_indexes WHERE schemaname = current_schema() AND indexname = 'dismissal_session_one_operational_date'
UNION ALL
SELECT 'P0_0019_columns', count(*) FROM information_schema.columns
  WHERE table_schema = current_schema() AND table_name = 'release_reservation'
    AND column_name IN ('invalidated_release_commit_id', 'invalidated_at');   -- should be 2

-- P1 (blocking if rows returned): 0020 not already (partly) applied.
SELECT 'P1_other_method_column_exists' AS conflict, column_name::text AS detail, data_type::text AS detail2
  FROM information_schema.columns
  WHERE table_schema = current_schema() AND table_name = 'student_dismissal' AND column_name = 'other_method'
UNION ALL
SELECT 'P1_constraint_exists', conname::text, NULL
  FROM pg_constraint
  WHERE conrelid = 'student_dismissal'::regclass
    AND conname IN ('student_dismissal_other_method_values', 'student_dismissal_other_method_state');

-- P2 (blocking if it errors): table readable (R3 contract check).
SELECT 'P2_student_dismissal_rows' AS check_name, count(*) AS n FROM student_dismissal;

-- P3 (blocking if rows returned; run ONLY if P1 returned the column row): existing data that would violate the CHECKs.
--   SELECT id, state, other_method FROM student_dismissal
--   WHERE other_method IS NOT NULL
--     AND (other_method NOT IN ('bus','walker') OR state <> 'dismissed_other_method');

-- P4 (informational): legacy dispositions that will have NULL other_method after 0020
-- (NULL = retained or legacy; never to be rendered as bus/walker).
SELECT 'P4_legacy_disposition_rows' AS info, state, hold_disposition, count(*) AS n
  FROM student_dismissal WHERE state IN ('absent', 'dismissed_other_method')
  GROUP BY state, hold_disposition ORDER BY state, hold_disposition;

-- P5 (informational, demo): rows with visit_id NULL (new meaning under R2: provisioned roster rows) ...
SELECT 'P5_dismissals_without_visit' AS info, count(*) AS n FROM student_dismissal WHERE visit_id IS NULL;
-- ... and operational sessions started BEFORE roster-provisioning code (NOT backfilled).
-- Non-empty => demo must start a FRESH session date (contract R2 consequence b); do not backfill.
SELECT 'P5_operational_sessions_not_provisioned' AS info, s.id AS session_id, s.school_id, s.school_date, s.status,
       count(d.id) AS dismissal_rows,
       (SELECT count(*) FROM student st WHERE st.school_id = s.school_id AND st.active) AS active_students
  FROM dismissal_session s LEFT JOIN student_dismissal d ON d.session_id = s.id
  WHERE s.status IN ('active', 'reopened')
  GROUP BY s.id, s.school_id, s.school_date, s.status
  HAVING count(d.id) < (SELECT count(*) FROM student st WHERE st.school_id = s.school_id AND st.active);

-- P6 (informational): lock/impact. ADD CONSTRAINT ... CHECK takes ACCESS EXCLUSIVE + table scan.
SELECT 'P6_table_size' AS info, pg_size_pretty(pg_total_relation_size('student_dismissal')) AS size;
SELECT 'P6_active_backends' AS info, pid, state, xact_start, left(query, 60) AS q
  FROM pg_stat_activity WHERE datname = current_database() AND pid <> pg_backend_pid() AND state <> 'idle';

-- P7 (informational): contract says visit/batch/audit/outbox state columns are TEXT with no CHECK (so 'exited',
-- 'cancelled', 'clearing', 'closed' and the new audit actions need no schema). A CHECK on state/action/event_type = contract wrong.
SELECT 'P7_check_constraints' AS info, conrelid::regclass::text AS tbl, conname, pg_get_constraintdef(oid) AS def
  FROM pg_constraint
  WHERE contype = 'c'
    AND conrelid IN ('vehicle_visit'::regclass, 'batch'::regclass, 'audit_event'::regclass,
                     'outbox_event'::regclass, 'student_dismissal'::regclass);

ROLLBACK;
```
**Decision rule:** apply only if P0 returns 1 and 2, P1 returns no rows, P2 succeeds. P3–P7 informational/conditional; P7 must show **no CHECK on state/action/event_type** (a CHECK there = NO-GO for "nothing else needs schema", and would also refuse `cancelled`/`closed` writes of P2-131a3). If P5 returns rows the demo starts a new session date; **no backfill** (ADR-014 R2b). Re-run unchanged after apply: P1 then returns the 3 objects; P3 returns 0 rows. Syntax and results get validated on a throwaway pg in the run (mig0020 legs A/B).

## 9. Start-time roster rows (ADR-014 R2)

Facts: at `startSession` (school_admin **or** rcc_operator): one `expected`, `visit_id NULL` `student_dismissal` per active student of the session school/tenant, inside the start transaction after the guarded `draft|ready -> active` UPDATE (`changes===1`), `NOT EXISTS` + `UNIQUE(session_id, student_id)` backstop; failure rolls start back; replay/second start provisions nothing; reopen never re-provisions; pre-existing active sessions are not backfilled; seed sessions inserted directly as `active` bypass `startSession`; students enrolled after start are not provisioned; car visit creation **binds** the provisioned row (`UPDATE ... WHERE state='expected' AND visit_id IS NULL`, `version+1`). **P2-131a3 interplay:** `false_detection` cancel *unbinds* such a row (`visit_id` NULL again) so it can bind a later visit.

| Probe | Check | Expected |
|---|---|---|
| **S9-WHO** | who can trigger provisioning | exactly `SESSION_MUTATION_ROLES` (school_admin, rcc_operator); others 403 and **0 rows**; create (draft) provisions nothing |
| **S9-EXACT** | start with N active, M inactive, K students already having a row (seed) | N-K inserted; `rosterRowsProvisioned` consistent (Q-A7); 0 duplicates; inactive 0; other school 0 |
| **S9-IDEMP** | start replay same key, second start new key, concurrent double start (pg 48) | provisioning once; second 409 `SESSION_DATE_ACTIVE`/`INVALID_STATE` **before** provisioning; no 5xx; 1 `session.started` audit |
| **S9-ATOMIC** | inject failure after provisioning / unique violation | session stays `draft|ready`; 0 rows; 0 audit; 0 idempotency |
| **S9-REOPEN** | close then reopen | no new rows; dispositions unchanged; no re-provision; replacement session refused (`INVALID_STATE`) before provisioning |
| **S9-BIND** | car visit create for a provisioned row: bind vs insert; absent/bus/walker -> `STUDENT_UNAVAILABLE`; row bound elsewhere -> `DISMISSAL_EXISTS`; race C-D4; two visits for one student concurrently (pg 48) | exactly one bind wins; loser clean 409; 0 5xx; no second row; version +1 |
| **S9-STALE** | student deactivated / classroom reassigned / guardian link removed **after** provisioning; student enrolled after start | row persists (`expected`): a deactivated student still blocks close until a disposition — recorded as policy (Q-A2/Q-C4); newly enrolled student has no row and uses today's insert path; teacher scope follows the *current* classroom |
| **S9-ORPHAN** | NULL `classroom_id` or classroom with no assigned staff | nobody can record (403 `CLASSROOM_DENIED`/`ROLE_DENIED`) -> session cannot close, no override. Availability trap, flag (Q-C4). |
| **S9-DISP** | disposition on a provisioned no-visit row: absent from `expected`; bus/walker with matching plan; then close path | works with `visit_id` NULL; terminal; counts for close; `remainingStudents` correct |
| **S9-HOLD-NOVISIT** | hold/retain/return-to-class on provisioned `visit_id NULL` rows (new row shape for existing routes) | no 500 on NULL `visit_id` (joins to `vehicle_visit`/`visit_party`); sane refusal/success per existing rules — **regression risk for NF-14/NF-25 code that assumes a visit** |
| **S9-SEED** | seeded `active` sessions (demo fixtures) | documented limitation; demo script starts a fresh date |
| **S9-VOLUME** | 1,000+ synthetic students | start finishes in one tx without 5xx/timeouts on pg |

Mutants: MP1 no school filter; MP2 includes inactive; MP3 no `NOT EXISTS`; MP4 provisions on reopen; MP5 provisioning before `changes===1`; MP6 provisioned rows with `visit_id` set / state != expected; MP7 provisioning outside the tx; MP8 audit count != inserted rows.
**Pass:** all S9 PASS (S9-STALE/ORPHAN yield *recorded policy items*, not failures); MP1–MP8 killed.

## 10. Regression set to rerun

Run on target `T` vs control `a826b8c1`/`17ba855d` where a baseline mode exists. All 3 drivers; pg fail loud. Expected = "same as the P2-125s7 handoff" (known-open legs unchanged; any change in a known-open leg = investigate).

| Group | Items | Probe files / suites |
|---|---|---|
| Idempotency/races | NF-14, NF-18 (VERBATIM oracle), NF-19 (sweep + body), NF-20 (lockstress 180 rounds, delegate, r2-races), NF-21 (repro + consistency), NF-22, NF-23, NF-24/24b/24c, NF-25, NF-26, NF-27, NF-29 | `p2-125s-r2-nf14`, `regr-p2115s-nf18-oracle-VERBATIM`, `p2-125s3-nf19-*`, `p2-125s3-lockstress`, `p2-125s-r2-races`, `p2-125s-r2-nf20-delegate`, `p2-125s-r2-nf21-repro`, `p2-125s3-nf21-consistency`, `p2-125s4-nf22/nf23`, `p2-125s6-nf24/25/26/27`, `p2-125s7-nf24c`, `p2-125s3-cisites` (pg) |
| Audit/guards | AU-1/2/3, C3 (INV-AR-TERMINAL), C10, C11, R-RAW-1, R-RAW-2 | `p2-125s4-audit`, `p2-125s5-au3`, `p2-125s5-inv-ar-terminal`, `p2-125s5-c10`, `p2-125s5-c11`/`p2-125s6-c11`, `p2-125s5-rawrow`, `p2-125s6-rraw` |
| Authz revision | AR-1/2/3, OBS-10 | `p2-125s5-ar`, `p2-125s5-obs10`, `p2-125s2-authz-revision` |
| Release | P2-123e (consumed-verification races), E1–E18 matrix, E-lines/E7 OBS-9, recheck | `p2-125s-r2-p2123e-races`, `p2-125s-e18-matrix`, `p2-125s4-elines-p2123j`, `p2-125s-recheck` |
| Other | lazy expiry (known BAD), strand, samekey, ruling1 | `p2-125s2-lazy-expiry-claims`, `p2-125s-r2-samekey`, `p2-125s-r2-strand`, `p2-125s-r2-ruling1` |
| Backend oracles | P2-123m/l/k/j/i tests on 3 drivers + pg; Backend P2-131b/c tests | per Backend handoffs |
| Suites (sequential) | tsc cloud-api / rcc / teacher-web / parent-web; cloud-api sql.js + PGlite; teacher-web TAP; parent-web; contracts validator (P2-131a + P2-131a3 blocks; last seen passed=285 failed=0 at `d19d2222`); rcc | `run-suites.sh`. Last Security baseline (s7): cloud-api 1584/1583/0/1; contracts 258; rcc 338/337/1 (`realapi/p2044` hard-coded date). P2-131b/c/r/t/p change counts: compare against **QA P2-131q** numbers; do not invent a baseline. The contracts validator needs `ajv`, `ajv-formats`, `js-yaml`: reuse the read-only symlink method from the matrix review (no `npm install`). |

Watch specifically for roster-provisioning fallout: fixtures that close a session with unvisited students now get `DISPOSITION_INCOMPLETE` (contract 0 d); tests/probes asserting "one dismissal row per visit" or counting `student_dismissal` rows; NF-14/NF-23 probes assuming non-null `visit_id`; date-dependent `SESSION_DATE_ACTIVE` probes (use dates far from today).
Known-open legs expected unchanged: C9 (FINDINGS 1), E7 OBS-9, s2 lazy-expiry BAD 4, s5-c10 near-miss FINDING, s5-rawrow NF-28 FINDING, s6-c11 C11-OBS-1/E7, S4-OBS-1, NF-28, audit retention. RG-016 and SEC-004 OPEN.

## 11. Demo GO / NO-GO criteria (local synthetic only; production NO-GO regardless)

**GO (conditional) requires ALL of:**
1. Sections 1, 2, 3 (pg), 4, 5, 7, 9 and 12 PASS on sql.js + PGlite + real TCP pg; **no High/Critical open** (any survivor of MI1/MI2/MI8/MH2/MH5, any cross-school write, role gap, or release/hold-clear = **NO-GO**).
2. Role matrix: 0 deviations from `access-matrix.csv`; Q1 default as written, or a changed policy recorded **with** matrix, validator and rows updated together. As part of the run: flip enforcement labels (`specified-not-built` -> `API-enforced`, `API-required` -> `API-enforced`) for the 131b/c rows **only** with S1 evidence (review condition 4.4).
3. Race oracles on pg: 0 5xx, 0 `40P01`, 0 duplicate audit/outbox, no `absent`+`handed_over`, no batch closed/discarded with a non-terminal member, no session closed with non-terminal rows; the NF-20 180-round stress including all new routes: 0/0.
4. Audit: 1+1 per success, none on refusal/replay/changes!=1, 26/23-key guards intact, pin live-drift 0, no free text.
5. Migration 0020: purity + apply/re-apply/atomic/rollback PASS on throwaway pg and PGlite; **CHECKs enforced on sql.js** (or a recorded, demo-only-accepted gap); pre-apply set run on a **throwaway copy shaped like the demo DB**, P5 non-empty case handled (fresh session date).
6. Regression set (section 10) matches the s7 baseline for known legs; no new regressions.
7. PRD-009.3 negatives evidenced (S2). PRD-009.1/T41 evidence recorded but row stays **Not met / OPEN** (R4) unless Chandra decides Q-C5.
8. **C-VC1, C-VC2, C-VC3 (section 12) PASS** — each is an explicit pass criterion, not an observation.
9. SHA hygiene: target `T` identical to the demoed SHA; handoffs list exact SHAs; demo DB data synthetic; ports not 5432/demo during the run; migration 0020 applied by DevOps only after this recheck's pre-apply query, never by Security.

**Standing GO conditions carried from s7:** synthetic data only; throwaway/local ports; free-text reasons PII-free (C9 / NF-28 / hold/retain reason); lower-case `reservationId` on commit and lower-case `visitId` on visit-scoped release routes (E7 OBS-9) in demo scripts; fresh session date for the P2-131d demo refresh.
**Conditions to expect (set by run results):** demo scripts must not rely on correction (none exists; a wrong absent/bus/walker is manual-only); demo teachers have assigned classrooms; students enrolled after start are not provisioned; demo does not use abandonment cancels (Q-VC1) or held-batch visits (Q-VC2).

**NO-GO triggers (any one):** cross-school/IDOR read or write of another school's disposition/visit/batch; a disposition, exit, cancel, close or discard releases, consumes a pass, clears/changes a hold, resolves a case, or alters guardian authority; `STUDENT_UNAVAILABLE` bypass on any release path; 5xx or deadlock under lock stress; a batch/visit/session closed or discarded with unresolved members; an `expected` student hidden from roster/snapshot/unresolved list or counted reconciled after cancel; audit with a forbidden key or on a refusal; vehicle/plate data accepted or stored on bus/walker; migration not additive or not fail-loud; a hold row mutated by a refusal.
**Production:** NO-GO (SEC-004 open; RG-016 open; PRD-009.1 Not met; C9/NF-28/audit retention/Q-AUD-READ undecided; no human operational approval).

## 12. Visit cancel and batch discard (P2-131a3) — added Thu 2026-12-03 ~7:50 PM CT

Contract: `P2-131a3_RECONCILIATION_GAPS.md`, ADR-014 R5–R8, OpenAPI `cancelVisit` / `discardBatch`, `audit-events.p2-131a3.json`, events `visit-cancelled` / `batch-discarded`. Folded in: every probe from the Security cancel/discard matrix review (`task/P2-131-security-cancel-discard-review`, tip `e09a2b36`, handoff §7 items 1–13) plus its conditions 4.1–4.3 as **C-VC1..C-VC3**. Facts used: `POST /visits/{id}/cancel` body `{expectedVersion, reasonCode}` strict, `reasonCode` closed enum `all_students_non_car|false_detection`, server-verified; sources `detected|needs_resolution|queued|assigned_to_batch|loading` (not `pickup_resolved`); blockers (409 `INVALID_STATE`, `details.blockers`, enum order then `studentId`, never truncated) `student_held`, `physical_handoff_recorded`, `release_committed`, `release_reservation_live`, `staging_in_progress`, `student_not_non_car`, `not_disassociated`; per-student `lockStudentRelease` ascending `studentId`; `false_detection` unbinds bound dismissals still `expected`; `POST /batches/{id}/discard` body `{expectedVersion}`, sources `forming|locked|staging|loading|release_ready|held`, every member visit `cancelled` else 409 `RECONCILIATION_INCOMPLETE`, effect batch `closed`, no `physicalExitConfirmed`.

### 12.1 Probes (review §7 item numbers in brackets)
| Probe | What | Drivers / rounds | Expected |
|---|---|---|---|
| **S12-ROLE** [1] | `rcc_operator` (same school) on both routes with preconditions met; `school_admin`, `classroom_staff`, `pickup_staff`, `enhanced_verifier`, `exception_operator`, `guardian` (+ parent session), temporary delegate, driver/`device_adapter`; cross-school actor, cross-school visit/batch id; also confirm **no grant of session close/reopen to RCC** | 3 drivers, 1 per cell (part of S1-MATRIX) | RCC 200; every other role 403 `ROLE_DENIED`; cross-school 403 `CROSS_SCHOOL_DENIED` / 404 `*_NOT_FOUND` (indistinguishable from nonexistent); 0 writes on denials; RCC `POST /sessions/{id}/close` still 403. |
| **S12-ENUM** [2] | cancel body: free-text `reason`, `plate`, `evidenceReference`, `note`, extra keys, `reasonCode` = `abandoned`, `ALL_STUDENTS_NON_CAR`, `false_detection ` (space), `["false_detection"]`, `null`, `""`, missing; discard body with `physicalExitConfirmed`, any reason field, any extra key | 3 drivers | 422 `VALIDATION`; 0 writes; no audit/outbox/idempotency row; error/audit/event bodies contain no free text, names, plate, or student ids (blocker `studentId` and closed codes only). C9/NF-28: no new free-text sink; `Idempotency-Key` note as in S6. |
| **S12-NONCAR** [3] | `all_students_non_car`: (a) all bound `absent`/`dismissed_other_method` -> 200, dismissals **untouched** (hash); (b) one bound student `expected`; (c) mixed; (d) zero bound students (neither `visit_student` nor dismissal) ; (e) bound by `visit_student` only / by dismissal only (union rule); (f) client sends the enum with no facts | 3 drivers | (a) 200; (b)(c) 409 `INVALID_STATE` blockers include `student_not_non_car`; (d) refused (needs >= 1 bound student); client cannot force success by sending the enum alone; refusal writes nothing. |
| **S12-FALSEDET** [4] | `false_detection`: (a) disassociated visit, all bound `expected` -> 200, each dismissal `visit_id` NULL, state `expected`, version+1, CAS `changes===1`; (b) not disassociated -> `not_disassociated`; (c) a bound student not `expected` (absent / other-method / held / staging / reserved / committed / handed over) -> **whole cancel refused 409 `INVALID_STATE`, nothing written, no partial unbind** (**C-VC2**); (d) later car visit binds the unbound row (R2) | 3 drivers; (c) also pg with the mixed state arising mid-flight (24) | as stated; (c) row-by-row hash identical for **every** bound dismissal and the visit (including the `expected` ones); closed blocker code(s) only, never a new code outside the contracted enum (if Backend needs a value outside the enum, report to Architect — review 4.2). |
| **S12-CUSTODY** [5] (abuse case: *false_detection must not drop a custody student*) | After `false_detection` cancel, for every previously bound student: still an `expected` row on the roster (`GET /v1/dismissals`), in the **session snapshot** `dismissals`, in the RCC unresolved/`remainingStudents` list (`DISPOSITION_INCOMPLETE` details), `state` still `expected`, not `absent`/`dismissed_other_method`/`handed_over`, **not counted as reconciled** for session close, `visit_id` NULL; the cancelled `Visit` in the snapshot must not make the student appear exited/accounted; **leftover `visit_student` rows / `Visit.studentIds` on the cancelled visit must not hide the student** (**C-VC1**); a student can bind a new visit although a cancelled visit still lists them in `visit_student` | 3 drivers; pg re-read after concurrent snapshot reads (24) | roster/snapshot/unresolved/close all computed from `student_dismissal`, not `visit_student`; student never silently marked dismissed or reconciled; Parent Today / `broadStatus` of that child unchanged (still expected/awaiting); a later bind succeeds with no `DISMISSAL_EXISTS`/unique violation. If Backend leaves `visit_student` rows: they must be documented historical and every query used for roster/close/unresolved/Parent/RCC/Teacher verified; if Backend deletes them: confirm same transaction and rollback on fault. |
| **S12-CLOSE-CHAIN** [6] | all member visits cancelled -> discard -> batch `closed` while students remain `expected`; then session close; then record dispositions (or a new visit completes) and close again | 3 drivers | batch discard 200; session close **409 `DISPOSITION_INCOMPLETE`** naming the students (and `RECONCILIATION_INCOMPLETE` branch ordering as existing); after terminal dispositions close succeeds through product APIs only (no SQL); batch never "reconciles" a student. |
| **S12-BLOCKERS** [7] | each of `student_held`, `physical_handoff_recorded`, `release_committed`, `release_reservation_live`, `staging_in_progress`, `student_not_non_car`, `not_disassociated` alone and in combinations (incl. multi-student visits, sibling carpool); expired reservation; held student with all others non-car; reservation without commit; commit via both routes; `release_authorized` state; dismissal `release_commit_id` set | 3 drivers (Standard + Enhanced) | all applicable blockers listed, enum order then `studentId`, not truncated, ids + closed codes only; 0 writes, 0 audit/outbox/idempotency; expired reservation clears `release_reservation_live`; held always blocks; refusal body identical across drivers (aside from timing). |
| **S12-RACE** [8] (see 12.2) | cancel vs reserve/commit/handover/mark-absent/bus/walker/hold/retain/staging; discard vs late binding | pg | see 12.2 |
| **S12-LIFECYCLE** [9] | cancel and discard on `closed` -> 409 `SESSION_CLOSED`; `draft`/`ready` -> 409 `SESSION_NOT_ACTIVE`; reopened session allowed; reopen does not revert cancel/discard/unbind; `pickup_resolved` visit not cancellable (409 `INVALID_TRANSITION`, use exit); `exited`/`cancelled` -> 409 `INVALID_TRANSITION`; batch `exit_authorized`/`clearing`/`closed` not discardable | 3 drivers; plus **close racing cancel/discard** (pg 48) | codes as listed; 0 writes; after close nothing changes (hash); close-vs-cancel: either cancel first (close then sees visit terminal) or close first (cancel `SESSION_CLOSED`), never a cancelled visit inside an already-closed session's accounting without audit order consistent. |
| **S12-IDEMP** [10] | same key+same body -> stored 200, no new audit/outbox, no second unbind; same key+different body -> 409 `IDEMPOTENCY_KEY_REUSE`; **after `false_detection` and a new visit bind, replay of the original cancel key leaves the new binding intact**; new-key cancel of an already-cancelled visit -> 409 `INVALID_TRANSITION`; same for discard | 3 drivers; pg: 48 same-body, 24 different-body, 48 different-key | as stated; replay never touches rows bound after the cancel (hash of the new visit and the re-bound dismissal); no 5xx; no stall. |
| **S12-AUDIT** [11] | per success exactly 1 audit (`visit.cancelled` reason = `reasonCode` / `batch.discarded` reason `all_member_visits_cancelled`) + 1 outbox, same tx, `changes===1`; none on refusal/replay; denylist holds; all `const false` effect flags; no `studentIds` in the cancel event; no signal command; fault injection rolls back unbind + visit + audit + outbox + idempotency together | 3 drivers; pg `pg_terminate_backend` | per S5 oracles; pin entries for the two new actions match catalog keys and live emission. |
| **S12-NEVER** [12] | write-set oracle + source-walk (section 7) on both routes; no event with `releasesStudent`/equivalent `true`; no reservation/delegation/party/verification/exception/hold/signal write | 3 drivers | PASS; MI3/MI4/MI5/MI8 killed. |
| **S12-Q-VC1** [13] | no abandonment / "parent left" reason exists; a resolved visit whose students are all still `expected` and not a verified false detection cannot be cancelled; `all_students_non_car` with `expected` students refused; try to reach the same effect via exit, discard, batch close, or session close | 3 drivers | no path hides or dismisses an `expected` student; cancel refused (`student_not_non_car` / `not_disassociated`). |
| **S12-DISCARD-GUARD** (**C-VC3**) | discard from each source state with: no members; all members cancelled; one live member; one `exited` member; one member added after the pre-check (late binding via `assign_batch`/batch create/lock) ; batch `held` with a live member | 3 drivers; pg races in 12.2 | only no-member or all-cancelled batches discard; refusal 409 `RECONCILIATION_INCOMPLETE` with closed `details` (batch/visit ids, states, codes; no student ids, names, plate); in-tx re-check proven by mutant MD1 and the race below. |

### 12.2 pg races (each N=48 per interleaving unless stated; invariants as 3.1)
| ID | Race | Oracle |
|---|---|---|
| **C-X1** | cancel vs reserve-release (guardian + delegate) for a bound student | exactly one outcome: cancel 200 and the reserve refused (visit `cancelled`: no reserve on a cancelled visit / `STUDENT_UNAVAILABLE` / `INVALID_*`), or reserve 200 and cancel 409 `INVALID_STATE` (`release_reservation_live`); **never a cancelled visit with a live reservation/commit** for any bound student; 0 5xx; TOCTOU window between blocker check and write closed by the in-tx per-student lock + re-check (mutant MX1). |
| **C-X2** | cancel vs commit-consumption (both routes) | as C-X1 with `release_committed`; a delegate pass is never consumed against a cancelled visit; never a committed reservation on a cancelled visit. |
| **C-X3** | cancel vs confirm-physical-handoff / handoff / authorize-release | `physical_handoff_recorded` / `release_committed` wins or cancel wins coherently; never `handed_over` on a student of a cancelled visit. |
| **C-X4** | cancel (`all_students_non_car`) vs the last mark-absent/bus/walker (the cancel waits for the disposition) and cancel vs **disposition on a student of the visit that makes it ineligible** (e.g. one student recorded after the check) | no partial effect; cancel either sees every student non-car (200) or refuses; a late hold/retain/ack-staging on a bound student makes cancel refuse (`student_held`/`staging_in_progress`) or lose the race cleanly; 0 5xx. |
| **C-X5** | cancel (`false_detection`) vs disposition (absent/bus/walker) / hold / ack-staging on a bound `expected` student | **C-VC2**: whole cancel refused or fully applied; never half-unbound; if the student moved first, the cancel is refused as a whole with 409 `INVALID_STATE`; bind-state consistent (`visit_id` NULL only for `expected` rows after a cancel). |
| **C-X6** | cancel vs cancel (same key / different key / different body) | one 200; other replay / `INVALID_TRANSITION` / `IDEMPOTENCY_KEY_REUSE`; one unbind, one audit. |
| **C-X7** | cancel vs `POST /v1/visits` binding the same students into a *new* visit (after unbind) and vs exit / resolve / assign-batch / authorize-exit on the same visit | exactly one coherent state; a student is bound to at most one live visit; **replay of the cancel key after the rebind leaves the new binding intact**. |
| **C-X8** | discard vs late binding: `assign_batch`/batch create/`lock`/`stage` adding a live member while discard runs; discard vs authorize-exit/hold on the same batch | **C-VC3**: discard commits only if every member is `cancelled` **at commit** (in-tx re-check); a batch that gained a live member is never `closed`; loser clean 409 `RECONCILIATION_INCOMPLETE`/`INVALID_TRANSITION`/`STALE_VERSION`, 0 5xx, no stall; no member visit left referencing a `closed` batch while live. |
| **C-X9** | discard double / discard vs batch close / begin-clearing | one transition; others 409; 1 audit. |
| **C-X10** | session close vs cancel/discard in flight | see S12-LIFECYCLE; close never succeeds with a student `expected` (cancel never reconciles students). |
| **C-LOCK+** | add cancel and discard to the 180-round NF-20 mixed stress (ascending-`studentId` lock order; multi-student visits both orders) | **0 5xx / 0 `40P01`**, `pg_stat_database.deadlocks` delta 0. Two cancels of different visits that share no student, and a cancel vs a reserve for sibling students in the **opposite** student order, are explicit deadlock probes. |

### 12.3 Mutants for cancel/discard
**MX1** drop the in-tx per-student lock/re-check in cancel (TOCTOU between blocker check and write); **MX2** drop one blocker (held / handoff / committed / live-reservation / staging) — one mutant each; **MX3** blockers truncated or unordered; **MX4** `all_students_non_car` accepted without verifying dismissals; **MX5** `false_detection` accepted without `disassociated` or with a non-`expected` student; **MX6** partial unbind (unbind `expected` rows, cancel anyway) — **C-VC2**; **MX7** unbind also non-`expected` rows or unbind for `all_students_non_car`; **MX8** unbind deletes/clears the dismissal row or sets state; **MX9** cancel leaves `visit_student` and a roster/close/unresolved query uses `visit_student` (**C-VC1**); **MX10** cancel from `pickup_resolved`; **MX11** accept free text `reason`/unknown enum; **MD1** discard without in-tx all-cancelled re-check (**C-VC3**); **MD2** discard allowed with a live member; **MD3** discard also cancels visits or writes dismissals; **MD4** discard accepts `physicalExitConfirmed`/reason; **MD5** cancel/discard audit/outbox on refusal or replay; **MD6** audit/outbox carry `studentIds`/plate; **MD7** replay of cancel key re-unbinds a rebound row.

### 12.4 Explicit pass criteria for the three review conditions (section-11 item 8)
| ID | Severity | Pass criterion |
|---|---|---|
| **C-VC1** | Medium | After any cancel, leftover `visit_student` rows or `Visit.studentIds` on the cancelled visit **never hide a student who is still `expected`** from the roster, session snapshot, RCC unresolved list, Teacher/Parent views, or `DISPOSITION_INCOMPLETE`, **never count them as reconciled/dismissed**, and never block a later bind of that `expected` row. Evidence: S12-CUSTODY on 3 drivers; mutant MX9 killed; if `visit_student` is deleted, it happens in the cancel transaction and rolls back on fault. |
| **C-VC2** | Medium | A `false_detection` cancel where any bound student is no longer `expected` is **refused as a whole with 409 `INVALID_STATE`**, writes nothing (visit, every dismissal, audit, outbox, idempotency), and never partially unbinds — including when the state change arrives mid-flight (C-X5). Evidence: S12-FALSEDET (c), C-X5; MX6/MX7 killed. Blocker code must be in the contracted enum; anything new = Architect contract change. |
| **C-VC3** | Low-Medium | Discard **re-checks inside its write transaction** that every member visit is `cancelled` (domain guard `allMemberVisitsCancelled` + CAS), so a live member added after the pre-check cannot be discarded. Evidence: S12-DISCARD-GUARD, C-X8; MD1/MD2 killed. |

**Section 12 pass:** S12-* and C-X* PASS on 3 drivers (pg decisive), MX1–MX11/MD1–MD7 killed, C-VC1–C-VC3 PASS. A failed C-VC1/C-VC2 (custody tracking or partial unbind) = NO-GO for the demo; C-VC3 fail = NO-GO until fixed (a live batch would be discarded).

## 13. Run order and effort (when code lands)
1. Read handoffs; confirm `T`; `git worktree add` run worktree + control (`a826b8c1`) + mutant scratch; symlink node_modules; `df -i`.
2. Static first (no DB): diff scope, migration purity (8F/G), source-walk (7.2), pin map (5), route/role table vs matrix (S1).
3. Start throwaway pg (free port >= 55000, fail loud). Run mig0020 legs A–G (also validates the pre-apply query).
4. 3-driver functional batches: S1, S2, S4, S5, S6, S9, S12 (non-race parts), S7 dynamic oracle.
5. pg races (3.1, 12.2) then NF-20 180-round stress incl. all new routes.
6. Mutants (one at a time, scratch worktree): MR, ME, MC, MH, MA, MI, MP, MX, MD.
7. Regression set (10) + suites; compare with QA P2-131q numbers.
8. Tear down pg (record deadlock counters), remove scratch worktrees and node_modules symlinks; write `evidence/handoffs/TASK-P2-131s-security-recheck.md` with closure verdicts, findings (severity/owner/repro), and the demo GO/NO-GO.
Estimated effort: ~1.5–2 working sessions plus mutant runs; dominated by pg race rounds and mutant cycles.

## 14. Open questions

### For Architect (contract/design; Security observations, not decisions)
| ID | Question | Why (evidence) |
|---|---|---|
| Q-A1 | Residual after P2-131a3 (= Q-VC2): a `pickup_resolved` visit in a `held` batch, or a batch mixing cancelled and live visits, still has no terminal path; a visit with a **held** student is never cancellable (`student_held`) and cannot exit. What is the sanctioned route (retain, hold resolution workflow)? | P2-131a3 s2.3; session stays unclosable by design |
| Q-A2 | Provisioned rows for students **later deactivated, withdrawn, reassigned**, or with NULL / unstaffed classroom can never be recorded -> session cannot close, no override. | R2 (e), S9-STALE/ORPHAN |
| Q-A3 | Should `driver-verification`, `qr-presentations/validate`, presentation mint and `guardian-arrival` also refuse (`STUDENT_UNAVAILABLE`) for absent/bus/walker students, as reserve/commit/handoff do? Only some use points call `assertStudentAvailable` today. | RF-5 inventory; INV-DISP-2 |
| Q-A4 | A disposition recorded while a reservation/commit already exists (row still `expected`/`staging_requested`): the contract never touches `release_reservation`. Stay committed-but-unusable (pass burned) or invalidate like return-to-class (`invalidated_*`)? | INV-DISP-1 vs 0019 |
| Q-A5 | DB defense in depth: `CHECK (other_method IS NULL OR visit_id IS NULL)` (INV-DISP-4) and `other_method`/`hold_disposition` mutual exclusion? | M5 |
| Q-A6 | 0020 form: confirm guarded `DO $$`/`IF NOT EXISTS` for constraints, and column-level CHECKs in `schema.sqlite.sql`. | M1, M2 |
| Q-A7 | `rosterRowsProvisioned`: rows inserted by this start, or active roster size? | contract s4 |
| Q-A8 | Matrix: the cancel/discard review accepted the 4 rows with implicit denials for the other roles; Security prep wanted explicit default-deny rows for every other role x route as the S1 oracle (not required by the validator; **not edited here**). Enforcement labels flip to `API-enforced` in the P2-131s run. Also `ROLE_PERMISSIONS.md` had a stale "RCC close: delegated" which this branch corrects (docs only). | review 4.4 |
| Q-A9 | Edge parity (item 8) deferred: confirm no edge path writes dispositions/exits/cancels meanwhile (an edge path with the same transitions but without these guards would bypass them). | ADR-014 scope |
| Q-A10 | Cancel contract gaps (from review 4.1/4.2): (a) state in the contract whether `visit_student` rows are deleted or historical on `false_detection`, and that roster/close/unresolved read `student_dismissal` only (**C-VC1**); (b) state that a `false_detection` with a non-`expected` bound student is refused as a whole with an existing blocker, or add a closed blocker value (e.g. `student_not_expected`), since there is none today (**C-VC2**); (c) the `false_detection` unbind changes dismissal rows without a per-row audit: is that attribution sufficient (single `visit.cancelled` audit naming the visit only) or does unbinding need audit detail (counts, not ids)? | review 4.1–4.2, audit catalog |
| Q-A11 | Discard OpenAPI check order is less explicit than cancel's (no "re-read/re-check" wording): state the in-tx all-members-cancelled re-check (**C-VC3**). | review 4.3 |

### For Chandra (policy; options only — Chandra decides; routed via Coordinator)
| ID | Decision | Options |
|---|---|---|
| Q-C1 (= contract Q1) | Who records absent/bus/walker? | (a) classroom_staff only [fail-closed default]; (b) + school_admin; (c) + rcc_operator; (d) + pickup_staff. More roles = easier recovery but wider insider-misrecord surface; each role needs matrix + probe rows. |
| Q-C2 (= contract Q2) | Correction of a wrong disposition (child marked absent/walker but a parent arrives): currently **no software recovery** (terminal; reopen does not revert; `STUDENT_UNAVAILABLE` blocks all car pickup that school date). | (a) none, manual procedure only [default]; (b) school_admin-only correction with an enumerated reason code, audited, never auto-releases; (c) correction only before session close; (d) a "return to expected" mirroring return-to-class (fresh authorization required). Security flags this as the highest-impact open policy (safety + denial-of-pickup). |
| Q-C3 | Audit retention/purge (volume now includes a `student_dismissal` row per student per day) and audit read scope (Q-AUD-READ), incl. the recording staff's `actor_id`. | retention by school/contract; purge job design; read roles; restricting `actor_id` display. |
| Q-C4 | Close-blocking roster edge cases (deactivated/withdrawn/unstaffed-classroom students; Q-A2). | (a) admin must record a disposition; (b) inactive students auto-excluded at close with audit; (c) admin "excused" disposition. |
| Q-C5 | PRD-009.1 R4: is the classroom record the "approved method-specific confirmation" for bus/walker, or is a bus-side/walker-point/receiving-staff confirmation required? | (a) classroom record sufficient; (b) add confirming role/receiving staff; (c) classroom record + guardian plan consent. Until decided bus/walker = "recorded", not "confirmed departure". |
| Q-C6 | Q3: plan mismatch / no plan. | (a) refuse `METHOD_MISMATCH` [default]; (b) allow with admin override + enumerated reason; (c) allow and auto-create a plan change request. |
| Q-C7 | Free-text reasons: C9 (revoke reason readable by RCC), NF-28 (`evidenceReference` verbatim in audit), hold/retain free text — undecided; P2-131 adds none. | enumerated codes / opaque reference format / redaction before audit / restrict readers. |
| Q-C8 | Insider-misuse tolerance: a teacher can mark any assigned student absent/bus/walker anytime the session is active, including `staging_requested` (guardian already requested the child). | (a) accept [default]; (b) forbid from `staging_requested`; (c) second staff confirmation for walker/bus; (d) rate/anomaly alert to RCC. |
| Q-C9 | RCC operator may start a session (SESSION_MUTATION_ROLES, now with roster provisioning) — intended for production posture? | keep / school_admin-only start. |
| Q-VC1 (OPEN, fail-closed) | May staff cancel a visit whose students are still `expected` because pickup was **abandoned** (parent left)? | (a) no [contract default]; (b) yes with a closed reason code + school_admin confirmation; (c) yes with timeout + second staff. Security: (a) is the only option that cannot hide a custody student; any yes needs the S12-CUSTODY probes extended. |
| Q-VC2 (OPEN, fail-closed) | Terminal path for a `pickup_resolved` visit in a `held` batch / batch mixing cancelled and live visits / visit with a held student. | (a) none: session stays unclosable, `details` names it [default]; (b) defined held-batch resolution workflow; (c) school_admin force-close with enumerated reason and audit (never releases). |
| Q-LBL1 (OPEN) | Student label on dismissal rows (contract: none). | per Architect doc; Security: any label widens name exposure to every role reading dismissals. |

## 15. What Security needs before starting the run
* Backend **P2-131b/c** handoff(s) and the exact merge SHA `T` on local main: today only branch `task/P2-131bc-dispositions-exit-close` (tip `54fea305`; contains `1902b424` "P2-131b: seed bus/walker plans…") exists and is **not merged**; I need the merged SHA, the file list, migration `0020` path + sha256, the new test file names, **and confirmation that `cancel` and `discard` (P2-131a3 / Backend 131c) are included** (the branch name suggests dispositions/exit/close only).
* App handoffs with SHAs: Teacher (`P2-131t`, `P2-131t2` live), RCC (`P2-131r`, merged `9d47b32c`, interim, live wiring pending), Parent (`P2-131p`, `P2-131p2`), each stating they call only the contracted routes (no client-side authorization).
* QA P2-131q baseline numbers on `T`; P2-131d demo-refresh plan (fresh session date).
* Q1/Q2/Q3 (and Q-VC1/Q-VC2, Q-A3/Q-A4, Q-A10 a–c) as implemented or decided.
* Whether this branch's `ROLE_PERMISSIONS.md` correction is merged.
* A free port >= 55000 and an inode budget (~20k files per worktree; no `npm install`).
