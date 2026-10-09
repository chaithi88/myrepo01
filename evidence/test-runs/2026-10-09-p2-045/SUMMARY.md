# TASK-P2-045 — QA closure verification (RG-016 A2/B1/C3/D1/E1)

**FINAL product commit: `4606f78fd2e166751f892e1154ba7a4ab8731056`** (named by Coordinator; P2-042g merged).
Final run: `final-4606f78.md`, logs `logs/final-4606f78/`, screenshots `screenshots-final-4606f78/`,
SHA proof `rev-parse-final-4606f78.txt` (14 lines, all `4606f78…`). Every result on 4606f78 passed on every driver run.

Earlier commits (NOT final): the original run was on `f3b249e02e98180fd23f3e99a9920dfc3bfe7168`
(SHA proof `rev-parse-before-suites.txt`); the bypass test was re-run on `6b4716f` (`bypass-6b4716f.md`).
Sections below "Results per item" describe the f3b249e run unless a commit/driver is named.

## Per-commit, per-driver matrix
| Suite | f3b249e (sql.js) | 6b4716f (sql.js) | **4606f78 FINAL sql.js** | **4606f78 FINAL pglite** |
|---|---|---|---|---|
| cloud-api full suite | passed 248/248 | not-run | **passed 294/294** | **passed 294/294** |
| `closure-matrix.test.ts` (items 1–6) | passed 31/31 (91 checks) | not-run | **passed 31/31 (91)** | **passed 31/31 (91)** |
| `disassociation-bypass.test.ts` | **failed** 2/7 (Security bypass) | passed 7/7 | **passed 7/7** | **passed 7/7** |
| `pg-path-cases.test.ts` (new: hold w/ named staff; close w/ named held staff; control) | not-run (added for final) | not-run | **passed 3/3** | **passed 3/3** |
| RCC vitest (src, no DB) | passed 145/145 | not-run | **passed 145/145** | n/a |
| RCC realapi p2044 | passed 12/12 | not-run | **passed 12/12** | **passed 12/12** |
| RCC Playwright p2-045-rcc-closure (stack default) | passed 4/4 | not-run | **passed 4/4** (sql.js stack) | not-run (stack default only) |
| P2-035 delegate journey | passed 3/3 attempt 2 (attempt 1 2/3, sign-in flake) | not-run | **passed 3/3 run 1** | not-run (sql.js stack) |
| parent-enhanced incl. T24–T29 | passed 24/24 | not-run | **passed 24/24** | not-run (harness hard-wires sql.js) |
| cancel P2-029a | passed 8/8 | not-run | **passed 8/8** | **passed 8/8** |
| classroom P2-030a + teacher filter | passed 5/5 + 16/16 | not-run | **passed 5/5 + 16/16** | 5/5 passed (teacher filter n/a) |
| membership version P2-031b + P2-036 | passed 8/8 + 3/3 | not-run | **passed 8/8 + 3/3** | **passed 8/8 + 3/3** |

QA harness change for the final run: test-only `CLOUD_DB_DRIVER` switch (sqljs default, pglite in-memory, anything
else refused) + driver-neutral `jsonCol()` read; no assertion changed. Documented in `final-4606f78.md`.

G1 not expanded (simulated claim on 6cc288f unchanged). **RG-016 and SEC-004 stay open**; no
acceptance gate was added for them. `userOakRcc` not elevated (still `rcc_operator`+`pickup_staff`,
asserted). Demo ports 4000/4100/3002/5173 and 5432 Postgres untouched.

## Stack and identities
| What | Where |
|---|---|
| QA API matrix | real `buildApp` over HTTP 127.0.0.1:4072, fresh sql.js `db/qa-closure-matrix.sqlite` |
| Bypass test | real `buildApp` over HTTP 127.0.0.1:4073, fresh `db/qa-bypass.sqlite` |
| RCC UI stack | `tests/e2e/helpers/p2045-stack.mts`: API 127.0.0.1:4070 + QA fixture side port 4074 (read-only SELECT; "visits exited"), fresh `db/qa-rcc-ui.sqlite`; RCC Vite 5199 (userOakAdmin), 5201 (QA proposer), 5202 (QA reviewer), 5203 (userOakRcc) |
| Delegate journey | `npm start` cloud-api 127.0.0.1:4070, fresh `db/qa-delegate-journey.sqlite`, PRESENTATION_TTL_MS=600000; teacher localhost:3065, parent :3066, delegate :3067, RCC 127.0.0.1:5199 |

Distinct synthetic identities (inserted into the isolated DBs only, `tests/acceptance/p2-045/harness.ts`):
`…404501` school_admin A (closer) · `…404502` school_admin B (independent approver) · `…404503`
exception_operator proposer · `…404504` exception_operator reviewer · `…404505` exception_operator
creator · `…404506` exception_operator owner · `…404507` rcc_operator only · `…404508` pickup_staff ·
`…404509` pickup_staff (named held staff) · `…404510` exception_operator resolver. Seeded used
read/as-is: userOakAdmin, userOakRcc (denial only), guardian Avery (denial only).

Fixture writes without an API route (documented, not a product claim): (a) visit state `exited`
for A2 valid close (no cloud-api route moves a visit to exited/cancelled or a batch to closed; exit
comes from edge), (b) test-inserted batch rows only in the bypass test's correct-product branch
(not used on f3b249e because the API itself created the batch).

## Results per item
| # | Item | Suite / evidence | f3b249e | Count |
|---|---|---|---|---|
| 1 | A2 server enforcement | `closure-matrix.test.ts` (logs/closure-matrix.txt, logs/closure-matrix-table.txt) | passed | 17 checks (6 tests) |
| 2 | Role boundaries | closure-matrix | passed | 27 checks |
| 3 | VERSION_REQUIRED / STALE_VERSION | closure-matrix | passed | 9 checks (close, reopen, propose, approve; resolve stays 422 VALIDATION) |
| 4 | B1 supersede / server-owned fields | closure-matrix | passed | 12 checks |
| 5 | C3 per-type | closure-matrix | passed | 18 checks (12 types) |
| 6 | D1 / E1 | closure-matrix | passed | 7 checks (custody text: 4 keys × 6 routes = 24 requests) |
| 1–6 | QA API matrix total | closure-matrix.test.ts | **passed 31/31 tests, 91 recorded checks, 0 skipped** | |
| 5 | **Security bypass: rejected 409 resolve re-links a disassociated visit** | `disassociation-bypass.test.ts` (logs/bypass-test.txt, logs/bypass-results.jsonl) | **failed 2/7 passed, 5 failed** (expected; pending Backend P2-042f) | 7 |
| 5 | Security bypass test, **re-run on `6b4716f`** (P2-042f + P2-041e; NOT final) | `bypass-6b4716f.md`, logs/bypass-6b4716f-test.txt | **6b4716f: passed 7/7** (f3b249e: failed 5/7) | 7 |
| 7 | RCC UI against real API | `tests/e2e/specs/p2-045-rcc-closure.spec.ts` (logs/playwright-p2-045.txt, screenshots/) | passed 4/4 (final run on fresh stack DB) | 4 tests, 14 screenshots |
| 8 | P2-035 delegate journey | p2-035-delegate-journey.spec.ts (logs/playwright-p2-035.txt; attempt 1 in logs/playwright-p2-035-attempt1.txt + p2035-attempt1/) | passed 3/3 on attempt 2; attempt 1 2/3 (see Failures) | 3 |
| 8 | parent-enhanced incl. T24–T29 | logs/reg-parent-enhanced.txt | passed 24/24 (T24–T29 ok 14–19) | 24 |
| 8 | cancel P2-029a | logs/reg-cancel-p2-029a.txt | passed 8/8 | 8 |
| 8 | classroom filter (API + teacher) | logs/reg-classroom-p2-030a.txt, logs/reg-teacher-classroom-filter.txt | passed 5/5 + 16/16 | 21 |
| 8 | membership version (GET /v1/me version, VERSION_REQUIRED, STALE_VERSION) | logs/reg-exceptions-p2-031b.txt, logs/reg-exceptions-p2-036.txt | passed 8/8 + 3/3 | 11 |
| — | cloud-api full suite | logs/cloud-api-npm-test.txt | passed 248/248 | 248 |
| — | Backend P2-042/042d/042b suites (also inside 248) | logs/reg-session-close-p2-042.txt, reg-b1-a2-p2-042d.log, reg-events-p2-042b.log | passed 17 + 52 + 12 | 81 |
| — | RCC vitest (src) | logs/rcc-vitest-src.txt | passed 145/145 (17 files) | 145 |
| — | RCC realapi | logs/rcc-realapi.txt | passed 12/12 | 12 |

Skips: none in any suite.

### Item details (oracles cite docs/architecture/RG016_SESSION_CLOSE_AND_RESOLUTIONS.md)
1. **A2** (RG016:31–40, 48): DISPOSITION_INCOMPLETE (expected student), HELD_STAFF_REQUIRED (hold without staff), RESPONSIBLE_STAFF_INVALID (guardian named), RECONCILIATION_INCOMPLETE (queued visit; random and fixed recon ids both refused), ACKNOWLEDGEMENT_INCOMPLETE (no ack; ack but unowned case; one of two acked), client `acknowledgingActorId` 422. Valid close by school_admin: report `immutable/clearsHolds=false/marksCollected=false/unresolvedCasesRemainOpen`, ack record actor = server admin, `clearsHold/resolvesCase/marksCollected` false; held student still `held`; case still `in_progress`; `session.closed` outbox 1; ALREADY_CLOSED. Reopen: reason required (422 REASON_REQUIRED), 200 `reopened`, same report id, `closureReportUnchanged/replaysCommands=false/restoresConsumedAuthorizations=false/changesHandoffStatus=false`, `session_reopen` audit +1 by admin, `session.reopened` outbox 1; dismissals, signal_command, release_reservation, qr_presentation, delegation, case rows byte-identical before/after; NOT_CLOSED on second reopen. Re-close: new report id, higher sessionVersionClosed, 2 reports, first row byte-identical.
2. **Roles**: close and reopen 403 ROLE_DENIED for rcc_operator (QA), userOakRcc, exception_operator, pickup_staff, guardian. Propose: only exception_operator (201); school_admin/rcc_operator/pickup_staff/guardian 403 ROLE_DENIED. Approve: proposer/creator/owner 403 SELF_APPROVAL_FORBIDDEN; rcc_operator/pickup_staff/guardian/userOakRcc 403 ROLE_DENIED; independent exception_operator 201 and independent school_admin 201. Resolve: rcc_operator and school_admin 403 ROLE_DENIED. Valid approval does not make staff_disagreement resolvable (422 RESOLUTION_NOT_ALLOWED, RG016:60).
3. **Versions**: VERSION_REQUIRED 409 and STALE_VERSION 409 on close, reopen, proposal, approval. Resolve missing version stays 422 VALIDATION (RG016:50).
4. **B1**: proposal rev 1 → 2 approvals valid → proposal rev 2 (`supersedesProposalId`=p1) → review shows every approval `valid=false`, `invalidatedAt` set, `boundToCurrentRevision=false`, `approvedForCurrentRevision=false`, history `supersededAt` → approve p1: 409 PROPOSAL_SUPERSEDED. Client fields: approval `proposedResolution/proposerUserId/proposalDigest` 422 PROPOSAL_SERVER_OWNED; `evidenceRevision` 422 EVIDENCE_REVISION_SERVER_OWNED; proposal `revision/evidenceRevision/proposalDigest` 422 EVIDENCE_REVISION_SERVER_OWNED; unknown proposalId 404 PROPOSAL_NOT_FOUND; non-B1 type 409 SECONDARY_REVIEW_NOT_APPLICABLE.
5. **C3** (RG016:84–97): per type —

   | Type | allowedResolutions | row status | Attempt → code |
   |---|---|---|---|
   | mismatched_tag_plate | [disassociate_false_observation] | executable | visit `unknown:true` 200 → case stays `open` with `visitDisassociation` (`resolvesException=false`), audit `visit_disassociate_observation`; POST /batches 409 VISIT_DISASSOCIATED; separate exception_operator resolve 200 resolved, disassociation not repeated (1 row); resolve again 409 ALREADY_RESOLVED |
   | unreadable_plate | [] | blocked | correct_misread_plate → 422 EVIDENCE_REQUIRED |
   | duplicate_active_visit | [] | blocked | reconcile_duplicate_visit → 422 RESOLUTION_ACTION_BLOCKED |
   | missing_student | [] | blocked | retain_missing_student → 422 RESOLUTION_ACTION_BLOCKED |
   | invalid_qr | [] | blocked | reject_invalid_delegation → 422 RESOLUTION_ACTION_BLOCKED |
   | late_parent | [] | blocked | reschedule_pickup_method → 422 RESOLUTION_ACTION_BLOCKED |
   | unknown_tag, changed_driver, custody_restriction, stalled_vehicle, overtaking, staff_disagreement | [] | unsupported | each of 5 non-evidence resolutions → 422 RESOLUTION_NOT_ALLOWED (30/30); correct_misread_plate → 422 EVIDENCE_REQUIRED (D1 evaluated first; recorded, not asserted as RESOLUTION_NOT_ALLOWED) |

   Also: `mark_collected` → 422 RESOLUTION_FORBIDDEN; blank reason → 422 REASON_REQUIRED. Every rejected case stayed unresolved.
6. **D1/E1**: non-empty refs → 422 EVIDENCE_REGISTRY_UNAVAILABLE on create, resolve, proposal, approval; correct_misread_plate with omitted and empty refs → 422 EVIDENCE_REQUIRED; `restrictionDetail/custodyNarrative/custodyText/narrative` on create, resolve, close, reopen, proposal, approval → 24/24 422 RESTRICTION_DETAIL_FORBIDDEN; session unchanged, no row stored.
7. **RCC UI** (real API, 4 signed actors): 7a proposer disassociates mismatched case — UI text "Visit observation disassociated … The exception is not resolved; it remains In progress", note "not exception resolution"; backend case not resolved, visitDisassociation set, 1 disassociation row; POST /batches 409 VISIT_DISASSOCIATED. 7b blocked reasons visible: duplicate_active_visit "RESOLUTION_ACTION_BLOCKED · WORKFLOW_MISSING", overtaking "RESOLUTION_NOT_ALLOWED"; backend allowedResolutions []. 7c proposer stores proposal (rev 1), own approve disabled with SELF_APPROVAL reason; reviewer approves (row data-valid=true; backend valid, approvedForCurrentRevision true, authorizesResolution false); proposer re-proposes ("superseded"); reviewer reload shows data-valid=false + "No independent valid approval"; backend rev 2, invalidatedAt set; old id 409 PROPOSAL_SUPERSEDED. 7d userOakRcc: close/reopen disabled with block message; admin: close → "A student has no terminal disposition yet." (backend active) → API hold with named staff → "…not exited or cancelled…" (RECONCILIATION_INCOMPLETE, backend active) → fixture visits exited → close with fixed-choice acks → "Session closed … No hold was cleared and no student was marked collected" (backend closed, 1 report, Jordan held, cases unresolved, ack actor = userOakAdmin, ack consts false) → reopen "Session reopened … Commands not replayed, authorizations not restored, handoff status unchanged" (backend reopened, report byte-identical, signal_command unchanged, 1 session_reopen audit) → re-close (2 reports, first byte-identical, UI shows new report id). Screenshots `screenshots/7a-*`…`7d-*`.

## Per-commit: Security bypass test (`tests/acceptance/p2-045/disassociation-bypass.test.ts`)
| Commit | Result | Notes |
|---|---|---|
| `f3b249e` | failed — 2 passed, 5 failed of 7 | rejected 409 visit resolve re-linked the visit; batch 201, stage 200, authorize-exit 200, 1 signal_command |
| `6b4716f` (P2-042f + P2-041e, **not final**; P2-042g pending) | passed 7/7 | no test change; P2-041e contract re-checked (see `bypass-6b4716f.md`) |
| **`4606f78` FINAL**, sql.js | passed 7/7 | `logs/final-4606f78/disassociation-bypass-sqljs.txt` |
| **`4606f78` FINAL**, pglite | passed 7/7 | `logs/final-4606f78/disassociation-bypass-pglite.txt` |

Rows in "Results per item" ran on `f3b249e`; final results are in the per-commit, per-driver matrix above.

## Failures (actual vs expected)
**On 4606f78 FINAL: none (sql.js and pglite).** Rows below are history from f3b249e only.

| Test | Commit | Expected (oracle) | Actual | Owner |
|---|---|---|---|---|
| bypass (2) visit resolve rejected with 409 changes nothing | f3b249e | 409 and visit row unchanged (vehicle_id/family_id stay null) — OpenAPI `/visits/{visitId}/resolve` 409 Conflict; RG016:109–114 | 409 INVALID_TRANSITION **but** vehicle_id=`…6601`, family_id=`…5501` written (re-linked) | RG Backend (P2-042f) |
| bypass (3a) POST /batches | f3b249e | 409 VISIT_DISASSOCIATED (RG016:139) | **201**, batch created (`forming`) | RG Backend (P2-042f) |
| bypass (3b) POST /batches/{id}/stage | f3b249e | 409 VISIT_DISASSOCIATED (RG016:139) | **200**, batch `staging` (after lock 200) | RG Backend (P2-042f) |
| bypass (3c) POST /batches/{id}/authorize-exit | f3b249e | 409 VISIT_DISASSOCIATED (RG016:139); disassociation `authorizesExit=false` | **200** | RG Backend (P2-042f) |
| bypass (4) no signal command | f3b249e | 0 signal_command rows for the session ("No signal write", RG016:82/109) | **1** signal_command row (`authorize_exit`) | RG Backend (P2-042f) |

This is the Security bypass reported on f3b249e, pending Backend P2-042f. The test is not weakened.
Control step (1b) passed: before the 409, POST /batches was correctly VISIT_DISASSOCIATED.

Other non-product notes (not product failures):
- P2-035 attempt 1: the expired-delegation case failed at Parent sign-in (`today-children`/`parent-tabs` never visible after Sign in, 30 s; screenshot in p2035-attempt1/). Journey and revoked cases passed. A full re-run on a fresh sqlite + API restart passed 3/3. Recorded as a harness/dev-server flake, not counted as a pass for attempt 1.
- Closure matrix first run: 3 failures were my oracle error (expected 200 for secondary-approvals; OpenAPI says **201**). Fixed the oracle to the contract and re-ran: 31/31.
- P2-045 UI first run: 7d failed because the test filled acks before the page loaded; fixed the wait, restarted the stack with a fresh DB, 4/4.

## Table 1 — Intentionally blocked actions (product correctly refuses; passed as denial tests on f3b249e, and on 4606f78 FINAL under sql.js AND pglite via closure-matrix 31/31 + pg-path control)
| Action | Code |
|---|---|
| Close/reopen by rcc_operator, userOakRcc, exception_operator, pickup_staff, guardian | 403 ROLE_DENIED |
| Close with undispositioned student / held without staff / unreconciled visit / unresolved case unowned or unacknowledged | 409 DISPOSITION_INCOMPLETE / HELD_STAFF_REQUIRED / RECONCILIATION_INCOMPLETE / ACKNOWLEDGEMENT_INCOMPLETE |
| Close already closed / reopen not closed | 409 ALREADY_CLOSED / NOT_CLOSED |
| Hold naming non-staff | 422 RESPONSIBLE_STAFF_INVALID |
| Close/reopen/propose/approve without version / stale | 409 VERSION_REQUIRED / STALE_VERSION |
| Propose by non-exception_operator | 403 ROLE_DENIED |
| Approve by proposer / creator / owner | 403 SELF_APPROVAL_FORBIDDEN |
| Approve by non-review role | 403 ROLE_DENIED |
| Approve superseded proposal / unknown proposal | 409 PROPOSAL_SUPERSEDED / 404 PROPOSAL_NOT_FOUND |
| Client proposal fields on approval | 422 PROPOSAL_SERVER_OWNED / EVIDENCE_REVISION_SERVER_OWNED |
| Client revision fields on proposal | 422 EVIDENCE_REVISION_SERVER_OWNED |
| B1 on non-B1 type | 409 SECONDARY_REVIEW_NOT_APPLICABLE |
| correct_misread_plate | 422 EVIDENCE_REQUIRED (blocked, no evidence registry) |
| reconcile_duplicate_visit, retain_missing_student, reject_invalid_delegation, reschedule_pickup_method | 422 RESOLUTION_ACTION_BLOCKED |
| Any resolution on the 6 unsupported types | 422 RESOLUTION_NOT_ALLOWED |
| Resolve staff_disagreement even with valid approval | 422 RESOLUTION_NOT_ALLOWED |
| Resolve by rcc_operator / school_admin | 403 ROLE_DENIED |
| Forbidden resolution (mark_collected) / blank reason | 422 RESOLUTION_FORBIDDEN / REASON_REQUIRED |
| Batch a disassociated visit (no prior 409) | 409 VISIT_DISASSOCIATED |
| Evidence refs anywhere | 422 EVIDENCE_REGISTRY_UNAVAILABLE |
| Custody text anywhere | 422 RESTRICTION_DETAIL_FORBIDDEN |
| RCC UI: non-admin close/reopen, self-approval | disabled control + visible reason, no request |

## Table 2 — Unfinished work / not-run (NOT a pass)
Re-checked on **4606f78 FINAL**: no RCC, OpenAPI, or RG016 change since f3b249e; product src change since 6b4716f is only
sql-prep/import. Every item below is **still unfinished on 4606f78**; owners unchanged. Added on 4606f78: parent-enhanced
and browser journeys not-run on pglite (test harness/stack choice, not a product gap; owner RG QA).
| Item | Status | Why | Owner |
|---|---|---|---|
| Owner assignment on an existing case | not-run | No assign route (RG016:74, pending Chandra decision). Owner only settable at create; an unowned case can never satisfy close (confirmed: ACKNOWLEDGEMENT_INCOMPLETE). | RG Architect (contract) → RG Backend |
| Staff picker for responsible staff / owner in RCC | not-run | RCC has no picker; responsibleStaffId set via API in tests. | RG RCC |
| SECONDARY_APPROVAL_STALE | not-run | Resolve B1 gate unreachable this wave (no executable action for B1 types, RG016:60/136). Mocked-only. | RG Backend / RG Architect |
| RESOLVER_IS_APPROVER | not-run | Same gate, unreachable (RG016:137). | RG Backend / RG Architect |
| NO_ELIGIBLE_REVIEWER | not-run | Practically unreachable: a non-conflicted caller is itself an independent reviewer (RG016:70). | RG Backend / RG Architect |
| SECONDARY_APPROVAL_REQUIRED / SECONDARY_APPROVAL_INVALID (resolve gate) | not-run | Same unreachable gate. | RG Backend |
| parent-enhanced / P2-035 / RCC UI on pglite | not-run | `tests/acceptance/helpers.ts` builds `SqliteDb` directly; browser stacks ran their default sql.js. Product pglite coverage comes from the 294 + QA API suites. | RG QA |
| Visit exit / batch close through the API before close | not-run (fixture used) | No cloud-api route sets visit `exited`/`cancelled` or batch `closed`; A2 valid close with any visit needed a DB fixture. | RG Backend (edge exit path) |
| VISIT_DISASSOCIATED on handoff / Enhanced reserve-commit | not-run | Explicitly not contracted (RG016:143, open decision). | RG Architect |
| ~~Re-link via rejected 409 resolve (Security bypass)~~ | **resolved: passed on 4606f78 FINAL (sql.js 7/7, pglite 7/7)**; failed on f3b249e; passed 6b4716f | Fixed by P2-042f. Kept here only for history; not unfinished. | RG Backend |

Logs are committed as `.txt` copies (repo .gitignore excludes `*.log`).

Statuses used: passed | failed | blocked | not-run.
