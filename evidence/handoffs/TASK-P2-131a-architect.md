# TASK-P2-131a — Architect handoff: dispositions, visit exit, batch clearing + close

- Authority: Chandra **t529u** (Thu 2026-12-03 6:49 PM CT), **as reported by Coordinator**; brief from Coordinator 6:58 PM CT. Standing ADR-013 (decision 15).
- Branch `task/P2-131a-dispositions-contract` from main `ba009a1a`, fresh worktree `/workspace/rideguard-wt-architect-p131a`. Local only; not pushed; not merged.
- Kind: **(b) NEW required behavior, contract ahead of Backend.** Contracts / ADR / docs / handoff only. No product code, no cloud-api, no apps, no migration file.
- Design: `docs/architecture/P2-131a_DISPOSITIONS_VISIT_EXIT_BATCH_CLOSE.md`; ADR-014 in `docs/architecture/DECISIONS.md`.
- Contracts: `packages/contracts/openapi/openapi.yaml` (5 paths, 8 schemas, `DismissalRow.otherMethod`, `ParentTodayChild.otherMethod`, start/close notes), 5 event payload schemas + fixtures, `audit/audit-events.p2-131a.json`, response/request/error fixtures, validator block "P2-131a".
- Written Thu 2026-12-03, 7:00–7:15 PM CST.

## 1. Backend (P2-131b dispositions + provisioning; P2-131c visit/batch)

1. **Migration `0020_p2_131_dismissal_other_method.sql` (additive only):** `ALTER TABLE student_dismissal ADD COLUMN other_method TEXT NULL`; CHECK `other_method IS NULL OR other_method IN ('bus','walker')`; CHECK `other_method IS NULL OR state = 'dismissed_other_method'`. Mirror in `schema.sql`, sql.js, PGlite. No backfill, no drop/rename. Edge parity deferred (item 8).
2. **Roster provisioning in `startSession`:** in the same transaction, after the guarded start UPDATE `changes === 1`, insert `expected` rows (version 1, visit null, other_method null) for every `student.active = true` of the school/tenant lacking a row for the session (`INSERT … SELECT … WHERE NOT EXISTS`; `UNIQUE (session_id, student_id)` backstop; any error rolls the start back). Add `rosterRowsProvisioned` (int) to the `session.started` afterState. Not on create, reopen, close, read or timer. Seed: provision for sessions the seed marks active.
3. **Car visit creation binds provisioned rows:** row `expected` + `visit_id IS NULL` → `UPDATE … SET visit_id = ?, version = version + 1 WHERE id = ? AND state = 'expected' AND visit_id IS NULL` (`changes === 1` else 409 `DISMISSAL_EXISTS`); row `absent`/`dismissed_other_method` → 409 `STUDENT_UNAVAILABLE` (checked first); any other existing row → 409 `DISMISSAL_EXISTS` (unchanged); no row → today's insert.
4. **`POST /v1/dismissals/:dismissalId/mark-absent`** — `requireRole(['classroom_staff'])`; body allowlist `{expectedVersion}`; check order and codes exactly as OpenAPI; domain `mark_absent`; constant audit reason `marked_absent`; no reason field.
5. **`POST /v1/dismissals/:dismissalId/dismiss-other-method`** — `classroom_staff`; body allowlist `{expectedVersion, method}`; any other key (vehicle/visit/batch/plate/lane/observation/QR/reservation/commit/delegation/driver/guardian/receiving staff) → 422 `VALIDATION`; source states `expected`/`staging_requested` only (service check; domain also allows retain's wider set — do not use it here); `held` → 409 `INVALID_TRANSITION`; live plan for (school, student, session school_date) must exist and match, and `visit_id` must be NULL, else 409 **`METHOD_MISMATCH`** (NEW; Q3 default); sets `other_method`; leaves hold/retain columns NULL.
6. **Shared disposition write path:** `assertAssignedClassroomForStaging` (403 `CLASSROOM_DENIED`) before session/version/state checks and again on idempotent replay (as return-to-class); session status `active|reopened` only (`closed` → 409 `SESSION_CLOSED`; `draft|ready` → 409 `SESSION_NOT_ACTIVE`); `lockStudentRelease` + re-read + re-check inside the transaction; CAS on (id, school, version, state) → `changes === 1` else `dismissalRaceConflict`; then `insertSuccessAuditEvent` and outbox (raw outbox writer, core forbidden-key check) in the same transaction; idempotency via `createIdempotentInTx` so refusals store nothing. Never touch reservations, delegations, parties, verifications, cases, holds, signals.
7. **`POST /v1/visits/:visitId/exit`** — `RCC_OPS_ROLES`; body `{expectedVersion, physicalExitConfirmed}`; `false` → 400 `EXIT_NOT_CONFIRMED`, missing → 422; 404 `VISIT_NOT_FOUND`; 409 `SESSION_CLOSED`/`SESSION_NOT_ACTIVE`; 409 `VERSION_CONFLICT`; domain `exit` from `pickup_resolved` (else `INVALID_TRANSITION`); batch must be `exit_authorized|clearing` (else 409 `INVALID_STATE`); every bound dismissal `handed_over|absent|dismissed_other_method` (else 409 `BATCH_UNRESOLVED`); CAS; audit + outbox `visit.exited`.
8. **`POST /v1/batches/:batchId/begin-clearing`** — `RCC_OPS_ROLES`; `{expectedVersion}`; 404 `BATCH_NOT_FOUND`; session checks; `assertBatchHasNoDisassociatedVisit` (409 `VISIT_DISASSOCIATED`); version; domain `begin_clearing`; CAS (`batchRaceConflict`); audit + outbox `batch.clearing_started`; no signal command.
9. **`POST /v1/batches/:batchId/close`** — `RCC_OPS_ROLES`; `{expectedVersion, physicalExitConfirmed}`; as 8 plus every member visit `exited|cancelled` else 409 `RECONCILIATION_INCOMPLETE`; domain `close` with `physicalExitConfirmed`; never exits visits; audit + outbox `batch.closed`; no signal.
10. **Session close / reopen: no change.** Do not add a close route, alter preconditions, or let reopen revert/re-provision anything.
11. **Reads:** `toDto` / snapshot / SSE add `otherMethod` (only on dismiss-other-method rows); `ParentTodayChild.otherMethod` for linked children only; `broadStatus` mapping unchanged.
12. **Audit catalog** `packages/contracts/audit/audit-events.p2-131a.json`: five actions, constant reasons, `beforeState {state, version}`, listed afterState keys, `changedRowsRequired: 1`, success only, no refusal/replay audits, shared denylist. No retention/deletion change.
13. **Tests:** three drivers + canonical TCP pg; T41 named test; PRD-009.3 vehicle-field negatives; decision-15 car-block after absent/bus/walker (also after close); held refusal; stale/concurrent CAS; idempotent replay + key reuse; product-API-only close of a mixed session; existing close tests will need roster-aware fixtures once provisioning lands (rule unchanged).

## 2. Teacher, RCC and Parent status mapping

| Row | Teacher (P2-131t) | RCC (P2-131r) | Parent (P2-131p) |
|---|---|---|---|
| `expected` (provisioned, no visit) | shows Absent / Bus / Walker actions for assigned classroom only | listed in remaining students | `broadStatus: expected` (unchanged) |
| `absent` | "Absent" (terminal; no actions) | "Absent (disposition; not a vehicle pickup release)" | `broadStatus: other`, `dismissalState: absent`, `otherMethod: null` |
| `dismissed_other_method` + `otherMethod: bus` | "Bus (recorded; not a vehicle pickup)" | "Bus (disposition; not a vehicle pickup release; not collected)" | `other` / `dismissed_other_method` / `otherMethod: bus` |
| … + `walker` | "Walker (recorded; …)" | "Walker (disposition; …)" | `other` / `dismissed_other_method` / `otherMethod: walker` |
| retained (`disposition: retained`, `otherMethod` null) | unchanged "Retained / other method (not collected)" | unchanged | unchanged, `otherMethod: null` |
| `held` | no disposition actions (server refuses 409 `INVALID_TRANSITION`) | unchanged | `held` |
| Visit `exited`, batch `clearing`/`closed` | — | RCC controls for rcc_operator: Exit visit, Begin clearing, Close batch; SessionClosePanel reconciliation flow | — |

Rules: apps show the server outcome only; never infer collected/released from a disposition; no undo control (Q2); no RCC write control for dispositions (P2-131-Q1); METHOD_MISMATCH shown as "Method differs from today's plan — change the plan first" (wording theirs). `broadStatus`/`parentStatus` meanings unchanged (item 7); `otherMethod` is additive. Labels above are suggestions.

## 3. Open questions (asked of Chandra via Coordinator — not answered here)

| ID | Question | Fail-closed default in the contract | Depends on it |
|---|---|---|---|
| **P2-131-Q1** | May `school_admin` and/or `rcc_operator` also record absent/bus/walker from RCC? | `classroom_staff` only; others 403 `ROLE_DENIED` | role gates of mark-absent / dismiss-other-method; access-matrix rows; RCC write controls (none) |
| **Q2** | Who, if anyone, may correct a wrong disposition? | No correction route; terminal; reopen does not revert | no undo path anywhere |
| **Q3** | Method differs from the live plan, or there is no plan? | 409 `METHOD_MISMATCH` (pending); use the existing plan-change workflow | dismiss-other-method plan check |

For Coordinator to route (not a new policy answer): whether the classroom record is the "approved method-specific confirmation" (spec 08:19). Until then **PRD-009.1 stays Not met / OPEN** (design R4).

## 4. Rulings summary

- **Reuse:** `dismiss_other` → `dismissed_other_method` + `other_method` (`bus|walker`); Coordinator recommendation adopted, narrowed to `expected`/`staging_requested`.
- **Dismissal rows:** roster provisioning at start (R2); bind on car visit; idempotent; once per school date (decision 15); reopen does not re-provision.
- **0020:** needed, additive: `student_dismissal.other_method` + two CHECKs.
- **PRD-009.1:** not satisfied by recording alone; stays Not met / OPEN. Missing: approved method-specific confirmation decision; Q3 coverage; Backend/Teacher implementation; T41 + PRD-009.3 evidence on three drivers + TCP pg; QA/Security sign-off.
- **Access-matrix line 4 fix** (`docs/security/access-matrix.csv`; the brief's `packages/contracts/access-matrix.csv` does not exist): the row `school_admin,create_start_close_session,…,W1-023 requireRole SESSION_MUTATION_ROLES (school_admin|rcc_operator)` was wrong — `SESSION_MUTATION_ROLES` gates only create/start (and includes `rcc_operator`, who had no row), while close and reopen use `SESSION_CLOSE_ROLES` = `school_admin` only (`roles.ts`, `register.ts` close/reopen, `sessionService.requireSchoolAdmin`). Replaced with four rows: school_admin + rcc_operator `create_start_session` yes; school_admin `close_reopen_session` yes; rcc_operator `close_reopen_session` no. Plus ten P2-131a rows.

## 5. Not verified / caveats

- No runtime check: contract only; nothing executed against cloud-api or any DB (5432 untouched).
- `docs/security/access-matrix.csv` sits in the Security area; edited because the brief explicitly asked for the line-4 fix and new rows. It is a separate commit so Coordinator/Security can take or drop it.
- Live DB migration ceiling (0019) not re-verified by me (baseline says UNVERIFIED).
- Impact of provisioning on existing Backend/QA/RCC tests is predicted from code reading, not run.
- SSE behaviour for new events assumed to follow snapshot re-reads (no new frame type); not exercised.

## 6. P2-131a2 follow-up (Parent Today contract; Thu 2026-12-03, 7:19–7:30 PM CST)

Authority: Coordinator follow-up 7:18 PM CT, based on Parent P2-131p findings. Branch `task/P2-131a2-parent-today-contract` from `d57f24b5`. Contracts / handoff only. 5432 untouched. No product-code edit.

### 6.1 Walker fixture

Added `packages/contracts/fixtures/responses/parent-today-child.walker.response.json` (same shape as the bus fixture, `pickupMethod`/`otherMethod`: `walker`). The P2-131a validator (`DismissalRow.otherMethod additive… ParentTodayChild additive`) now accepts that fixture alongside bus and absent.

### 6.2 `accessGranted` ruling: **Backend drops it from GET /v1/parent/today**

Read-only at `d57f24b5`:

- **Meaning (Backend `guardianService.ts`).** On `ParentTodayChild` (`:1000`, comment: "Explicit: pending invite never grants student operational access (SEC-013)"): `accessGranted: true` is set for every child built from an active `guardian_student_relationship` (`:1073`); `accessGranted: false` is set for pending-own invitation chips (`:1089`; no plan, no dismissal, empty permissions). It is a boolean of link state only.
- **Derivation.** Strict function of the branch taken: active relationship → true + `relationshipStatus: 'active'`; pending invitation not already linked → false + `relationshipStatus: 'pending-school-approval'`. It does not read eligibility, restrictions, custody, verification, or grant state. Consistent with the restricted-opaque convention (restricted links are already omitted from Today — `parent-apis-p2-020a.test.ts` RF-1; the flag itself never carries restriction or custody detail). No PF-2 / RF-5 meaning.
- **Policy.** Already approved (SEC-013 / P2-014): accept ≠ access; pending chip only. Not a new or undecided policy question, so this is **not** marked OPEN.
- **Parent web does not need it on this DTO.** `apps/parent-web/src/api/types.ts` `ParentTodayChildDto` has no `accessGranted`. `mapParentTodayToSnapshot` never copies it (P2-131p: "extra payload keys are never copied"). ChildCard, OnboardingPanel, DelegationPanel and PickupPlanPanel all gate on `relationshipStatus`. The only Parent `accessGranted` use is on **accept-invitation** (`OnboardingPanel.tsx:65`, `AcceptInvitationResult`) — a different response, unchanged by this ruling.

The brief allows adding the field only if it is as-built from approved policy, leaks nothing beyond what the parent already sees, **and Parent needs it**. The first two hold; the third does not — the parent already has `relationshipStatus` for the same distinction. Schema stays fail-closed (`additionalProperties: false`; no `accessGranted` property). Validator rejects `parent-today-child.access-granted.invalid.json`. OpenAPI `ParentTodayChild` and `GET /parent/today` describe the drop (P2-131a2).

### 6.3 Exact Backend delta (do not apply here)

All on the Today path only. Do **not** change accept-invitation.

1. `services/cloud-api/src/services/guardianService.ts`
   - Delete `accessGranted: boolean` and its SEC-013 comment from the `ParentTodayChild` type (`:999–1001`).
   - Delete `accessGranted: true,` from the active-relationship `children.push` (`:1073`).
   - Delete `accessGranted: false,` from the pending-invite `children.push` (`:1089`).
2. `services/cloud-api/README.md` (~line 113): drop "pending has `accessGranted: false`" from the GET `/v1/parent/today` row; keep the linked + pending-own scope wording. Pending remains a `relationshipStatus: pending-school-approval` chip with empty permissions and null plan/dismissal (SEC-013 unchanged).
3. Tests that assert the Today field — keep the SEC-013 behaviour, switch the assertion to `relationshipStatus`:
   - `services/cloud-api/test/parent-apis-p2-020a.test.ts` (~433–437): `jordan.accessGranted === true` → `jordan.relationshipStatus === 'active'` (if not already asserted).
   - `services/cloud-api/test/guardian-isolation-p2-014.test.ts` (~94 and ~270–273): `riley.accessGranted === false` → `riley.relationshipStatus === 'pending-school-approval'` (already asserted at ~88 in the first test; the second test after accept-without-approve should keep `relationshipStatus === 'pending-school-approval'` and no relationship row).
4. No migration, no OpenAPI change on Backend's side, no Parent-web change. Accept-invitation `accessGranted` (if present on that response) stays.

SEC-013 / SEC-012 evidence that cited Today `accessGranted: false` remains valid as a description of the pending-chip behaviour; the public signal is `relationshipStatus`.

## 7. P2-131a3 follow-up (reconciliation gaps; Thu 2026-12-03, 7:33 PM CST onward)

Authority: Coordinator task 7:32 PM CT, based on RCC P2-131r (merged main `9d47b32c`); within t529u (visit-exit and batch-close as needed to reconcile the session) **as reported by Coordinator**. Branch `task/P2-131a3-reconciliation-gaps` from main `9d47b32c` (main had not moved, clean). Contracts / docs / handoff only; P2-131-Q1, Q2, Q3 unchanged and fail-closed. 5432 untouched. Full reasoning: `docs/architecture/P2-131a3_RECONCILIATION_GAPS.md`; ADR-014 "P2-131a3 notes" (R5–R8).

### 7.1 Rulings

| Item | Ruling |
|---|---|
| (4) Blocking | **Add `POST /visits/{visitId}/cancel` and `POST /batches/{batchId}/discard`; do not extend exit.** Cancel: `rcc_operator`; sources `detected`, `needs_resolution`, `queued`, `assigned_to_batch`, `loading`; closed server-verified `reasonCode` (`all_students_non_car`, `false_detection`); 409 `INVALID_STATE` + `details.blockers` (closed codes + `studentId`) for held / committed / live reservation / handed over / staging / not non-car / not disassociated; check order and effects in the OpenAPI description; audit + outbox `visit.cancelled`. Discard: `rcc_operator`; sources `forming|locked|staging|loading|release_ready` (*P2-131a5: `held` is not a source, 409 `INVALID_TRANSITION` — see §12*); every member visit cancelled else 409 `RECONCILIATION_INCOMPLETE`; audit + outbox `batch.discarded`. No new error codes. |
| (2) details | Done: `ReconciliationIncompleteError` with optional closed `details` (remaining visits and batches: id, state, version, closed blocking code). No PII. |
| (3) freeze | Done: `SessionSnapshot.visits[]` = `Visit`, `batches[]` = `BatchRow`, closed. No key drift; 0 violations in 51 recorded snapshots (66 visits, 24 batches). |
| (5) label | **OPEN (Q-LBL1); not added.** Q-ID1/Q-ID2 undecided. Only as-built name is `remainingStudents[].displayName` on the school_admin 409; not reused. |

### 7.2 Files

OpenAPI (2 paths; `VisitCancelRequest`, `VisitCancelReasonCode`, `VisitCancelBlockerCode`, `VisitCancelBlockedError`, `BatchDiscardRequest`, `ReconciliationIncompleteError` and its code enums, `BatchRow`; snapshot items; close 409 `oneOf` third branch; descriptions on session close, exit and batch close); 2 event schemas + fixtures + 5 negatives; `audit/audit-events.p2-131a3.json`; 4 `docs/security/access-matrix.csv` rows (separate commit; Security area, as in §5); ~35 fixtures; validator block "P2-131a3". One existing assertion in the P2-097p4 close-409 test was updated for the three-branch `oneOf` (plain branch now `not.enum`, still ErrorBody-based).

### 7.3 Backend delta for the snapshot freeze

None required for keys. Constraint: do not add keys to `visitService.toDto` or `batchService.toDto` without a contract change.

### 7.4 Backend P2-131c list (numbered)

1. **Domain `batch.ts`:** add command `discard` -> `closed` from `forming|locked|staging|loading|release_ready` (*P2-131a5: `held` is **not** a source — superseded by §12; reject `held` with `INVALID_TRANSITION`*). Reject from `held|exit_authorized|clearing|closed` with `INVALID_TRANSITION`; guard ctx `allMemberVisitsCancelled` (missing/false -> result code mapped to 409 `RECONCILIATION_INCOMPLETE`). Add unit tests (all source/target pairs). Do not change `vehicleVisit.ts` (cancel already exists; `pickup_resolved` stays non-cancellable).
2. **`POST /v1/visits/:visitId/cancel`** (`visitService.cancelVisit`), `RCC_OPS_ROLES`, body allowlist `{expectedVersion, reasonCode}`, check order exactly as OpenAPI, `Idempotency-Key` via `beginIdempotent`/`createIdempotentInTx`.
3. **Blocker evaluation** (outside and again inside the transaction after `lockStudentRelease` in ascending `studentId`): bound students = `visit_student` ∪ `student_dismissal.visit_id = visit`. Per student emit every applicable code: `student_held` (`held`), `physical_handoff_recorded` (`handed_over`), `release_committed` (`release_authorized`, or dismissal `release_commit_id` non-null, or any `release_reservation` for `session_id`+`student_id` with `release_commit_id` non-null), `release_reservation_live` (same key, `release_commit_id IS NULL AND expires_at > transaction time`; a reservation with null `visit_id` still counts), `staging_in_progress` (`staging_requested|staging_acknowledged|ready_for_pickup`), `student_not_non_car` (reason `all_students_non_car` and state not `absent|dismissed_other_method`); visit-level `not_disassociated` for `false_detection` without a `visit_disassociation` row. `all_students_non_car` needs >= 1 bound student. Return all, ordered by enum order then `studentId`, as 409 `INVALID_STATE` with `details.blockers`; write nothing.
4. **Cancel effects (one transaction):** CAS `UPDATE vehicle_visit … WHERE id AND school_id AND version AND state IN (source set)`; `changes===1` else 409 `STALE_VERSION` (or `INVALID_TRANSITION` if the state moved). For `false_detection` only: unbind each `expected` dismissal bound to the visit (`visit_id = NULL`, `version + 1`, CAS `changes===1`); never for `all_students_non_car`. Do not touch `batch_visit`, reservations, holds, cases, signals.
5. **Audit + outbox** `visit.cancelled` per `audit-events.p2-131a3.json` and `events/visit-cancelled.payload.schema.json` (`insertSuccessAuditEvent` + raw outbox writer, same transaction; constant reason = `reasonCode`; `studentCount`, `unboundDismissalCount`; no ids of students, no free text; effect flags all false). No refusal or replay audit (Q-C OPEN).
6. **`POST /v1/batches/:batchId/discard`** (`batchService.discardBatch`), `RCC_OPS_ROLES`, `{expectedVersion}`; order per OpenAPI; do **not** call `assertBatchHasNoDisassociatedVisit`; precondition all member `vehicle_visit.state = 'cancelled'` (zero members allowed) else 409 `RECONCILIATION_INCOMPLETE` with `details`; domain `discard`; CAS (`batchRaceConflict`); audit + outbox `batch.discarded` (reason `all_member_visits_cancelled`, `visitCount`); no signal command; response `BatchTransitionResponse`.
7. **`RECONCILIATION_INCOMPLETE` details** on session close, batch close and batch discard: collect **all** visits not `exited|cancelled` and batches not `closed` (session scope; batch routes: that batch's members), compute `blockingCode` per the mapping in the schema, order by id (UTF-16), `remainingCount = visits + batches`, never truncate; ids/states/versions/codes only. Existing check order and code are unchanged; keep the legacy no-`details` body acceptable to clients.
8. **Snapshot:** no change; add a conformance test that `getSessionSnapshot` visits/batches validate against `Visit`/`BatchRow` (and fail on an extra key).
9. **Access:** `rcc_operator` only; `pickup_staff`, `school_admin`, `classroom_staff`, `enhanced_verifier`, `exception_operator`, parent roles -> 403 `ROLE_DENIED`; cross-school -> 403 `CROSS_SCHOOL_DENIED`.
10. **Tests** (three drivers + canonical TCP pg): cancel after absent/bus/walker (the P2-131r session closes via product APIs only: start, mark-absent, cancel, close); each blocker alone and combined; reservation expiry clears `release_reservation_live`; `false_detection` unbinds and the row can bind a new visit; held student blocks; stale/concurrent CAS; replay and key reuse; no audit on refusal; discard of an all-cancelled batch; discard refused with a live member; `details` content and ordering; session close succeeds after cancel + discard; reopen does not revert anything.
11. **Docs:** `services/cloud-api/README.md` routes table (two rows); do not touch session close/reopen, dismissal routes, or migrations (none needed).

### 7.5 OPEN (for Chandra via Coordinator; fail-closed as contracted)

- **Q-VC1** May staff cancel a visit whose students are still `expected` because the pickup was abandoned? Default: no (only `all_students_non_car` / `false_detection`).
- **Q-VC2** A `pickup_resolved` visit in a `held` batch, or a batch mixing cancelled and live visits, has no terminal path. Default: session stays unclosable; `details` names it.
- **Q-LBL1** Student label on dismissal rows (Q-ID1/Q-ID2 undecided). Default: none; RCC keeps its client synthetic label.
- Unchanged: P2-131-Q1, Q2, Q3, SEC-004, RG-016, PRD-009.1 (Not met / OPEN), audit retention, custody, offline policy, QR bypass, delegate-without-QR, edge parity.

### 7.6 Not verified

- Nothing executed against cloud-api or a DB (contract only); blocker SQL is by code and schema reading.
- Recorded snapshots contain only `queued`/`assigned_to_batch` visits and `staging` batches; other states are by code reading.
- Behaviour of batch lock/stage/authorize-exit with an already `cancelled` member visit not read in depth (Q-VC2).
- Whether `visit_student` and `student_dismissal.visit_id` can disagree in legacy data (the union is specified to be safe).
- `docs/security/access-matrix.csv` rows: Security review not requested here.

## 8. P2-131a4 follow-up — check order and absent binding (Thu 2026-12-03, from 7:46 PM CST)

Authority: Coordinator 7:46 PM CT, based on RCC's live run against Backend `1902b424` (all green) at `evidence/test-runs/2026-12-03-p2-131r-rcc/live-1902b424/` in the RCC worktree (not yet on main when this branch started). Contracts/docs only. 5432 untouched.

### 8.1 Ruling 1 — check precedence

**Verdict: the as-built `INVALID_TRANSITION` (state before plan) is what the P2-131a check order intended. Confirm. No Backend change.**

Cited: OpenAPI `/dismissals/{dismissalId}/dismiss-other-method` **Check order** (`409 INVALID_TRANSITION` then `409 METHOD_MISMATCH`); design doc §3 items 11 then 12; as-built `assertDispositionPreconditions` in `dismissalService.ts` at Backend `1902b424`. A state refusal must not leak plan information.

### 8.2 Ruling 2 — mark-absent keeps the visit binding

**Verdict: intended. No Backend change.** Source states include `expected`. Effects already said `visitId` unchanged. As-built `markAbsent` updates only `state` and `version`.

`all_students_non_car` then covers a queued visit whose bound students are all absent or dismissed_other_method (queued is a cancel source; no always-blockers apply). Sibling case: the visit continues for the still-expected student; the absent student stays blocked by `STUDENT_UNAVAILABLE` on reserve, both commits, handoff and confirm-physical (decision 15), including after close, even with `visit_id` still set. Exit and batch close never change a dismissal and never release the absent student. Cancel of that visit is refused with `student_not_non_car` while the sibling is expected. Un-absent is Q2 (the revert route), not a silent unbind.

## 9. P2-131-Q1 / Q2 / Q3 approved and Security `6638d10b` (7:47 PM CST)

Authority: Chandra, 2026-12-03 7:47 PM CT, as reported by Coordinator (t529s2288). Security ACCEPT-with-conditions of `296ffa27` at `6638d10b` (`evidence/handoffs/TASK-P2-131-security-cancel-discard-review.md`).

P2-131-Q1: `school_admin` may record absent/bus/walker, school-scoped, required closed `reasonCode` (`parent_contacted_school`, `school_record`, `classroom_report`, `other_documented`). `classroom_staff` stays assigned-only; `reasonCode` optional (as-built `1902b424` does not require it). `rcc_operator` stays denied. Audit: `actorRole` + `staffReasonCode`.

Q2: `POST /dismissals/{id}/revert`, `school_admin` only, `absent`/`dismissed_other_method` → `expected`, required `recorded_in_error`|`plan_changed`. History kept. 409 `INVALID_STATE` + blockers (not `ALREADY_CONSUMED`) if any release exists on the school date. Binding kept only if the visit is still in `detected`..`loading`; unbound if `pickup_resolved`/`exited`/`cancelled` (must not revive a cancelled visit). Never grants pickup authority.

Q3: `METHOD_MISMATCH` approved (no longer pending).

Security conditions addressed in the contract: 4.1 close/roster driven by `student_dismissal`; 4.2 `student_not_expected`, no partial unbind; 4.3 discard in-tx re-check; Q-A10c counts on `visit.cancelled`. Left for P2-131s / Backend: the probe lists in review §7 and plan §12. The four accepted cancel/discard matrix rows were not rewritten (Security said none required).

## 10. P2-131s Q-A1..Q-A11 (plan `9eda4401`, Coordinator 7:52 PM CST)

Full answers: `docs/architecture/P2-131a_DISPOSITIONS_VISIT_EXIT_BATCH_CLOSE.md` §12. OPEN questions for Chandra (via Coordinator), with fail-closed defaults:

- **Q-A1 (= Q-VC2).** Sanctioned terminal path for a `pickup_resolved` visit in a `held` batch, a batch mixing cancelled and live visits, or a visit with a held student? Default: none; session stays unclosable; `details` names it; no force-close.
- **Q-A2 / Q-C4.** Close-blocking rows for students later deactivated, withdrawn, or (historically) unstaffed? Default: no override and no auto-exclude; the row stays and blocks close until a disposition is recorded. (After P2-131-Q1, `school_admin` can record even without an assigned classroom.)
- **Q-A3.** Should driver-verification, QR validate, presentation mint/renew, and guardian-arrival also return 409 `STUDENT_UNAVAILABLE`? Default (written as contract): **yes**; nothing written; no override.
- **Q-A4** is technical unless Chandra wants auto-invalidation: leave a pre-existing commit in place (unusable); revert is refused while that release exists.

Technical (not sent to Chandra): Q-A5 CHECK `other_method IS NULL OR visit_id IS NULL`; Q-A6 idempotent 0020 + sqlite column CHECKs; Q-A7 `rosterRowsProvisioned` = rows inserted by this start (0 on replay); Q-A8 explicit deny rows (this matrix commit, for Security review); Q-A9 no edge writer authorized (Backend to confirm); Q-A10 and Q-A11 done in this wave.

### 10.1 Backend P2-131c delta list (against `p2-131-disposition-policy.ts` at `1902b424`)

File: `services/cloud-api/src/policy/p2-131-disposition-policy.ts` (Backend tip `1902b424`, read-only). Today: `DISPOSITION_RECORD_ROLES = ['classroom_staff']`; comments still say P2-131-Q1/Q2/Q3 OPEN; `DISPOSITION_AUDIT_REASONS` are action constants; `assertLivePlanMatchesMethod` / source states stay.

1. **Policy file.** Update the file header: P2-131-Q1/Q2/Q3 are approved (Chandra, 2026-12-03 7:47 PM CT, as reported by Coordinator (t529s2288)). Set `DISPOSITION_RECORD_ROLES = ['classroom_staff', 'school_admin']`. Add `DISPOSITION_REVERT_ROLES = ['school_admin']`. Add `DISPOSITION_STAFF_REASON_CODES = ['parent_contacted_school', 'school_record', 'classroom_report', 'other_documented']` and `DISPOSITION_REVERT_REASON_CODES = ['recorded_in_error', 'plan_changed']`. Keep `METHOD_MISMATCH_*` and `DISPOSITION_SOURCE_STATES` as they are. Add helpers: `reasonCode` required when `actor.role === 'school_admin'` on record routes (422 `VALIDATION` if missing or not in the enum); optional for `classroom_staff` (if present, must be in the enum). Do not require a reason in the schema sense for classroom (existing `{expectedVersion}` bodies stay valid).
2. **`dismissalService.ts` record paths.** `requireRole(DISPOSITION_RECORD_ROLES)`. Call `assertAssignedClassroomForStaging` only for `classroom_staff` (skip for `school_admin`). Accept `reasonCode` in the body allowlist (`Set(['expectedVersion'])` + `reasonCode`; dismiss-other also `method`). **Do not change check precedence** (ruling 1: state then plan, already correct in `assertDispositionPreconditions`). **Do not clear `visit_id` on mark-absent** (ruling 2; the UPDATE already leaves it). Audit `actorRole` from the actor; set `afterState.staffReasonCode` when provided; action `reason` stays `marked_absent` / `dismissed_bus` / `dismissed_walker`. Outbox: `actorRole` enum, optional `staffReasonCode`.
3. **`POST /v1/dismissals/:dismissalId/revert`.** New `revertDismissalDisposition`. Role `school_admin` only. Body `{expectedVersion, reasonCode}`. Check order exactly as OpenAPI. *(Visit binding, source states, and the "any release" blocker list in this bullet are **superseded by §11** / Q-A13–Q-A15. Do not keep a live visit binding on a successful revert.)* Domain command `revert_disposition`. Clear `other_method` (NULL). Do **not** invalidate reservations or commits (Q-A4). Audit + outbox `dismissal.disposition_reverted` per `audit-events.p2-131a4.json`. Idempotency as the other disposition writes. Never grants pickup authority.
4. **Cancel `student_not_expected` (Security 4.2 / Q-A10b).** For `false_detection`, if any bound student is not still `expected`, 409 `INVALID_STATE` with `student_not_expected` (and any other applicable blockers). Refuse the whole cancel. Write nothing. No partial unbind. Mixed case (one expected + one absent) is a refusal.
5. **`visit_student` / close (Security 4.1 / Q-A10a).** Roster, session close, and unresolved lists query `student_dismissal` only. Leftover `visit_student` / `Visit.studentIds` must not hide an `expected` student, count them as reconciled, or block a later bind. Optional: delete `visit_student` for the cancelled visit in the same transaction. Conformance test: after `false_detection`, close is still `DISPOSITION_INCOMPLETE` while those rows are `expected`.
6. **Discard in-tx re-check (Security 4.3 / Q-A11).** Re-read membership and require every member `cancelled` (or no members) inside the write transaction (`allMemberVisitsCancelled` + CAS), not only before it.
7. **Q-A10c.** One `visit.cancelled` audit/outbox with `studentCount` and `unboundDismissalCount`. No per-dismissal audit on unbind.
8. **Q-A3 fail-closed default (OPEN).** Add `assertStudentAvailable` (409 `STUDENT_UNAVAILABLE`) to record driver-verification, QR validate, presentation mint and renew, and `confirmGuardianArrival`. Write nothing on refusal. Keep the existing calls on reserve, both commits, handoff, confirm-physical, visit create.
9. **Q-A2 fail-closed.** No close override and no auto-exclude of deactivated / withdrawn students. `school_admin` can record a disposition for them (item 2).
10. **Q-A1 / Q-VC2 fail-closed.** Do not add a terminal path for a held batch, a held-student visit, or a mixed cancelled/live batch.
11. **Q-A7.** `rosterRowsProvisioned` = rows inserted by this start invocation (`0` on replay).
12. **Migration 0020 (specify only; do not write it here).** `ADD COLUMN IF NOT EXISTS`; `DO $$` / `pg_constraint` guards for the three CHECKs (values, state, and Q-A5 `other_method IS NULL OR visit_id IS NULL`) as in the design doc, following 0018's constraint pattern and 0019's `IF NOT EXISTS` column pattern. Re-apply must be a no-op. **sql.js cannot `ADD CONSTRAINT`:** put the same CHECKs as column-level CHECKs in `database/sqlite/schema.sqlite.sql` so they are enforced on sql.js. Mirror in `schema.sql`. Additive only; no data rewrite.
13. **Q-A9.** Confirm no edge path writes dispositions, exits, cancels or discards. If one exists, do not ship those transitions without these guards.
14. **Tests** (three drivers + TCP pg): ruling 1 (`ready_for_pickup` → `INVALID_TRANSITION` not `METHOD_MISMATCH`); ruling 2 (absent keeps binding; sibling visit continues; `STUDENT_UNAVAILABLE` on reserve/commit/handoff/confirm; exit does not release the absent student; `all_students_non_car` after all bound are non-car); school_admin record + required reasonCode; classroom_staff optional reasonCode; revert happy path and every blocker; revert does not revive a cancelled visit; revert refused when a commit predates the disposition (Q-A4); `student_not_expected` mixed case writes nothing; close after `false_detection` still incomplete; discard in-tx membership race; Q-A3 routes; `rosterRowsProvisioned === 0` on start replay; 0020 applied twice is a no-op; sql.js CHECKs enforced.
15. **Docs:** `services/cloud-api/README.md` rows for revert, school_admin on record routes, and the Q-A3 refusals. No session close/reopen precondition change except the query rule in item 5.

### 10.2 Teacher delta

1. Classroom staff UI unchanged in role: assigned students only. Optionally send `reasonCode`; do not require it. Show 409 `METHOD_MISMATCH` as today (Q3 approved — point the teacher at the plan-change flow, not an override).
2. Do not add a teacher revert control (`school_admin` only). A 403 `ROLE_DENIED` on `/revert` is expected.
3. After a student is reverted to `expected`, render them as any other `expected` row (clear any absent/bus/walker tag; `otherMethod` is null). *(P2-131a4b: a successful revert always leaves `visitId` null — see §11. A still-bound absent row cannot be reverted until the visit is cancelled.)*

### 10.3 RCC delta

1. Add `school_admin` record-absent / bus / walker from RCC, school-scoped, with a required closed `reasonCode` picker (the four codes; no free text). `classroom_staff` paths stay assigned-only and may omit the code.
2. Add `school_admin` revert UI on `absent` / bus / walker rows while the session is active or reopened: required `recorded_in_error` | `plan_changed`; render 409 `INVALID_STATE` blockers (release exists) without inventing an override.
3. After `false_detection` cancel, keep unbound students on the unresolved / expected list (do not drop them because `Visit.studentIds` still lists them). Session close remains blocked until those dismissals are terminal.
4. Do not offer cancel or exit as a way out of a held batch or a held-student visit (Q-A1 / Q-VC2 fail-closed). Surface `RECONCILIATION_INCOMPLETE.details` instead.
5. `rcc_operator` must not gain record or revert (403).

### 10.4 Parent delta

1. After a revert, map the child as an ordinary `expected` row: `dismissalState: expected`, `broadStatus: expected` (or the same mapping any other expected child uses), `otherMethod: null`. Do not leave an Absent/Bus/Walker chip.
2. Do not treat revert as a grant of pickup. Existing reserve/commit/handoff checks still apply; if a same-date block remains, `STUDENT_UNAVAILABLE` still holds.
3. No Parent UI for recording or reverting a disposition.

### 10.5 QA acceptance list

1. Check order: dismiss-other-method on `ready_for_pickup` (bound visit) is 409 `INVALID_TRANSITION`, not `METHOD_MISMATCH`; a matching-plan `expected` unbound row still gets `METHOD_MISMATCH` only when the plan differs or is missing.
2. mark-absent on `expected` bound to a queued visit succeeds and keeps `visitId`; sibling stays expected and the visit continues; absent student gets `STUDENT_UNAVAILABLE` on reserve, both commits, handoff, confirm; exit/batch does not mark them handed over; after the sibling is also non-car, `all_students_non_car` cancel succeeds.
3. school_admin can record at school scope with a required reasonCode; classroom_staff can omit it; rcc_operator is 403; unassigned teacher is 403 `CLASSROOM_DENIED`.
4. Revert: happy path to `expected`; history + audit kept; refused on closed session, wrong role, wrong state, stale version, and each release-exists blocker; does not revive a cancelled visit; does not grant pickup; a pre-existing commit blocks revert (Q-A4).
5. `false_detection` with one expected and one absent student: 409 `INVALID_STATE` / `student_not_expected`, nothing written (no partial unbind). (Security `6638d10b` 4.2)
6. After a successful `false_detection` unbind, session close is still `DISPOSITION_INCOMPLETE` while those students are `expected`, even if `Visit.studentIds` still lists them. (4.1)
7. Discard: a member added between the pre-check and the write cannot be discarded (in-tx re-check). (4.3)
8. Q-A3 default: driver-verification, QR validate, presentation mint/renew, and guardian-arrival return 409 `STUDENT_UNAVAILABLE` for an absent/bus/walker student and write nothing.
9. `rosterRowsProvisioned` is 0 on a start replay (Q-A7).
10. 0020 applied twice is a no-op; sql.js enforces the CHECKs, including `other_method IS NULL OR visit_id IS NULL` (Q-A5/Q-A6).
11. Matrix / S1: only the granted role×route cells are 2xx; every explicit deny row is 403 `ROLE_DENIED` and writes nothing. Update the plan's S1 oracle so `school_admin` is allowed on the two record routes and on revert.
12. Q-A1/Q-A2 fail-closed: no new terminal path for a held batch/visit; no close override for a deactivated student's provisioned row.
13. Q3 approved: plan mismatch / no plan / bound visit still 409 `METHOD_MISMATCH`; no admin override.

## 11. P2-131a4b — revert route and Q-A12..Q-A15 (Thu 2026-12-03, 7:58 PM CST)

**Authority:** Coordinator 7:58 PM CT, folding Security revised plan `e7cd2fe4` (read-only). Q2 is not re-opened. Times are America/Chicago (CST).

### Route name

Adopted: `POST /dismissals/{dismissalId}/revert` in OpenAPI, served as `POST /v1/dismissals/{dismissalId}/revert`. This **is** Security's placeholder `POST /v1/dismissals/{id}/revert`. Path conventions already omit `/v1` in the OpenAPI file and use `{dismissalId}` (same parameter name as mark-absent and dismiss-other-method). No alternate path.

### Verdicts

| ID | Verdict | Notes |
|---|---|---|
| Route | Adopted | `POST /v1/dismissals/{dismissalId}/revert` = Security placeholder. |
| **Q-A12** | Same schema | One `MarkAbsentRequest` / `DismissOtherMethodRequest`. Same closed `reasonCode` enum. Required for `school_admin` (service 422). Optional for `classroom_staff`. Not two body types. Technical confirmation of P2-131-Q1. |
| **Q-A13** | Refuse 409 while a live visit is bound | Blocker `visit_binding_live`. Cancel (or exited) first. Successful revert always clears `visit_id` to NULL. A revert never re-binds. Overrides the P2-131a4 keep-live-binding effect. |
| **Q-A14** | Refuse | `held`, retained, and `handed_over` → 409 `INVALID_TRANSITION`. Sources: `absent`, or `dismissed_other_method` with `other_method` in {bus, walker}. Security's default. |
| **Q-A15** | Fail-closed default; **OPEN** for Chandra | Any reservation, commit, handover or QR-validate row for that student and school date, whatever its status (including expired, invalidated, consumed). Default ships. Chandra may narrow it. |
| **INV-REVERT-1** | Invariant | A revert never clears a hold, never releases a student, and never re-binds a visit. |
| **Q2 / Q-C10** | Q2 exact; Q-C10 pending | Add no extra safeguards (no dual control, no notification, no time window). Q-C10 is asked of Chandra separately. |

### 11.1 Backend P2-131c delta (amends §10.1 item 3)

1. **Route.** Implement `POST /v1/dismissals/:dismissalId/revert` (`revertDismissalDisposition`). No other path.
2. **Domain `revert_disposition`.** Allowed only from `absent`, or from `dismissed_other_method` when `other_method` is `bus` or `walker`. `held`, retained (`other_method` NULL / `hold_disposition` `retained`), `handed_over`, `expected`, and every other state → 409 `INVALID_TRANSITION`. Zero writes. The hold is unchanged.
3. **Q-A13.** If `visit_id` is set and the visit is not `cancelled` or `exited` (or the visit is missing), 409 `INVALID_STATE` with `visit_binding_live`. After a cancelled or exited visit, allow the revert and set `visit_id` NULL in the same CAS. Never write a non-null `visit_id`. Event `visitBindingKept` is always `false`; `visitId` in the 200 body and event is always null.
4. **Q-A15 blockers** (school-date scoped, any session of this school, including closed sessions). 409 `INVALID_STATE` + `details.blockers`, not `ALREADY_CONSUMED`. Closed codes in enum order: `student_held`, `physical_handoff_recorded`, `release_committed`, `release_reservation_exists` (any `release_reservation` row, including expired, invalidated, consumed, committed), `qr_presentation_validated` (a `visit_party` row from a successful QR validate), `already_released_on_date`, `visit_binding_live`. Do **not** invalidate or delete those artefacts (Q-A4). `release_reservation_live` is **not** used on this route.
5. **INV-REVERT-1.** Never clear a hold, never release a student, never re-bind a visit, never write `hold_*` / `retain_*` / `held_responsible_staff_id` / `invalidated_*` / `release_commit_id`, never grant pickup authority, never write a signal.
6. **Q-C10 / Q2.** Add no extra safeguards. No second actor, no notification, no time window, no "reverted-from" mark. Do not 403 or 409 for the absence of those.
7. **Q-A12.** Already in §10.1 item 1–2: one schema; required `reasonCode` only for `school_admin`. No second request type.
8. **Tests** (three drivers + TCP pg), in addition to §10.1 item 14: live-bound absent revert is 409 `visit_binding_live` and writes nothing; after `all_students_non_car` cancel, revert 200 and `visit_id` is NULL (cancelled visit stays cancelled); `held` / retained / `handed_over` are 409 `INVALID_TRANSITION` and the hold is unchanged; expired reservation, invalidated reservation, consumed reservation, and QR-validate-only (`visit_party` with no reservation) each block revert; no extra-safeguard check is required for a well-formed school_admin revert.

### 11.2 QA delta

1. Contract route under test is `POST /v1/dismissals/{dismissalId}/revert`.
2. Q-A12: classroom record body without `reasonCode` still 200; school_admin without it is 422; both roles accept the same enum when present; a second/different body type must not appear.
3. Q-A13: bound-to-queued (and detected / loading / assigned_to_batch / needs_resolution) absent revert → 409 `INVALID_STATE` / `visit_binding_live`, zero writes, binding unchanged. After cancel with `all_students_non_car`, revert → 200, `visitId` null, visit remains cancelled. Probe that a successful revert never sets `visit_id`.
4. Q-A14: held, retained, and handed_over revert → 409 `INVALID_TRANSITION`, zero writes, hold/retain unchanged. Do not treat retained as a revert source just because the state name is `dismissed_other_method`.
5. Q-A15 / S13-RELEASE: each of live, expired, invalidated, and consumed reservations; a commit (including an invalidated commit); a physical handoff; authorize-release; and a QR validate success with no reservation — each alone is enough to refuse revert. Combined blockers are listed, enum order then `studentId`.
6. INV-REVERT-1 probes: revert does not clear `hold_*`, does not write a release or commit, does not bind or re-bind a visit.
7. Q-C10: do **not** fail a well-formed school_admin revert for lack of a second actor, a notification, or a time window. Q-C10 is pending; those checks are out of contract until Chandra rules.
8. Access-matrix S1: grants and denials unchanged in role (school_admin only on revert). Oracle notes now include Q-A13–Q-A15 refusals. Enforcement labels stay `specified-not-built` until P2-131s flips them.

### 11.3 Access-matrix delta

No new grants and no new deny rows. The `school_admin` / `revert_disposition` notes are updated in the separate matrix commit (flagged for Security): Q-A13 live-binding refusal; Q-A14 held/retained/handed_over refusal; Q-A15 any-status reservation/commit/handover/QR-validate; INV-REVERT-1; no extra safeguards (Q-C10 pending). Existing Q-A8 deny rows for other roles stay 403 `ROLE_DENIED`.

### 11.4 Teacher / RCC / Parent (small)

- Teacher: no revert control. After a 200 revert the row is `expected` and unbound (`visitId` null). A still-bound absent student keeps the absent tag until the visit is cancelled and the row is reverted. Drop the earlier "if visitId is still set after revert, show in-flow state" rendering (that 200 no longer exists).
- RCC: revert UI only on `absent` / bus / walker rows, not on held, retained, or handed_over. Surface `visit_binding_live` and the Q-A15 blockers with no override. After success, the student is expected and unbound.
- Parent: unchanged mapping; a reverted child is `expected` (no leftover disposition tag, no leftover `otherMethod`, no leftover visit binding).

### OPEN remaining after this wave

Q4 / PRD-009.1, Q-VC1, Q-VC2 / Q-A1, Q-LBL1, Q-A2/Q-C4, Q-A3, **Q-A15** (default ships; Chandra may narrow "any release"), **Q-C10** (pending; Q2 unchanged). Untouched: audit retention, custody, offline, old P2-076-Q1/Q2/Q4, QR bypass, delegate-without-QR, SEC-004, RG-016, edge parity (Q-A9).

## 12. P2-131a5 — held batch: no discard, no member-visit cancel (Thu 2026-12-03, 8:19 PM CST)

**Authority:** Coordinator, 8:19 PM CT, folding RCC P2-131r round 3 (tip `ebeb001f`, built against `d3c97391`). Times are America/Chicago (CST). Q-A1 / Q-VC2 stay OPEN.

### Ruling

RCC does not offer discard of a held batch, or cancel of a visit inside a held batch, and shows `NOT_OFFERED`. That is **correct**. OpenAPI `discardBatch` had listed `held` as a source; that inconsistency is removed fail-closed. Handoff §10.3 item 4 already required cancel and exit not to be offered as a way out of a hold.

| Topic | Verdict | Justification |
|---|---|---|
| Discard of a `held` batch | 409 `INVALID_TRANSITION`; `held` removed from source states | `held` is the batch's own state. This route already uses `INVALID_TRANSITION` for every other non-source state (`exit_authorized`, `clearing`, `closed`). Discard has no `INVALID_STATE` / blockers pattern. |
| Cancel of a visit in a `held` batch | 409 `INVALID_STATE` / `batch_held`; nothing written; no partial unbind | Visit sources still include `assigned_to_batch` / `loading`, so this is a side condition (same pattern as `student_held`), not a source-state miss. |
| Cancel of a visit with a held student | Already refused: 409 `INVALID_STATE` / `student_held` (OpenAPI `cancelVisit` blockers, P2-131a3) | Cited, unchanged. Both blockers are listed when both apply. |
| RCC `NOT_OFFERED` for both | **Correct** | Matches the fail-closed contract. |
| Q-A1 / Q-VC2 | **Stays OPEN** | No terminal path for a held batch; the session stays unclosable; no force-close. Details use `hold_resolution_required`. |

### 12.1 Backend P2-131c2 delta (as-built `task/P2-131c2-cancel-discard` at `1d8d1ff4`, read-only)

As-built **accepts** discard from `held`: `packages/domain/src/states/batch.ts` has `held: { resume_forming: 'forming', discard: 'closed' }` and `discard: 'closed'` on forming/locked/staging/loading/release_ready. `visitService.ts` cancel emits `student_held` for a bound held student but has **no** `batch_held` check, so a member visit in a held batch can be cancelled when its own students are all non-car and none is held.

Exact guard changes (do not implement here):

1. **Domain `packages/domain/src/states/batch.ts`:** remove `discard: 'closed'` from the `held` row. `held` stays `{ resume_forming: 'forming' }` only. `transition(..., 'discard')` from `held` must be `INVALID_TRANSITION`. Keep `discard: 'closed'` on `forming|locked|staging|loading|release_ready`. Keep the `allMemberVisitsCancelled` ctx guard. Unit-test: every source/target pair, including `held` + `discard` → `INVALID_TRANSITION` even when `allMemberVisitsCancelled` is true.
2. **`discardBatch` (`batchService.ts`):** after the batch is loaded, if `state === 'held'`, 409 `INVALID_TRANSITION` (check-order: with the other `INVALID_TRANSITION` source-state refusals, before `RECONCILIATION_INCOMPLETE`). Write nothing. No audit, no outbox. The batch stays `held`; holds on students are unchanged. Do not add a blockers body on this route.
3. **`cancelVisit` (`visitService.ts`):** when the visit has a `batch_id` and that batch's state is `held`, add `{ code: 'batch_held' }` (no `studentId`) to the blocker list. Keep existing `student_held` (and the rest). If any blocker is present, 409 `INVALID_STATE` with all applicable blockers (enum order then `studentId`), write nothing, no partial unbind, no audit/outbox. A visit that is not in a batch is unchanged.
4. **Session close `RECONCILIATION_INCOMPLETE.details`:** a remaining batch in state `held` uses `blockingCode: hold_resolution_required` (not `discard_or_complete_required`). A remaining visit whose batch is `held` uses `hold_resolution_required` (takes precedence over `exit_required` / `cancel_or_complete_required`). No force-close.
5. **Tests** (three drivers + TCP pg): discard of a `held` batch, with every member already `cancelled`, is 409 `INVALID_TRANSITION`, zero writes, batch still `held`; discard from `forming` (all members cancelled) still 200; cancel of an `assigned_to_batch` or `loading` visit in a `held` batch (all bound students absent/bus/walker, none held) is 409 `INVALID_STATE` / `batch_held`, binding and visit unchanged; cancel with both a held student and a held batch lists `student_held` then `batch_held`; unbatched cancel unchanged; session close with a held batch is 409 `RECONCILIATION_INCOMPLETE` with `hold_resolution_required` on the batch and on member visits; reopen does not discard or cancel.

### 12.2 QA delta

1. Contract: `POST /v1/batches/{batchId}/discard` against a `held` batch is 409 `INVALID_TRANSITION` (even when every member visit is `cancelled`); 0 writes; hold unchanged. Happy-path discard from the remaining source states is unchanged.
2. `POST /v1/visits/{visitId}/cancel` against a visit in a `held` batch is 409 `INVALID_STATE` with `batch_held` (and `student_held` when a bound student is held); 0 writes; no partial unbind. Unbatched and non-held-batch cancels are unchanged, including existing `student_held` refusals.
3. RCC: `NOT_OFFERED` for discard of a held batch and for cancel (and exit) of a visit inside a held batch is the correct client behaviour (round 3 `ebeb001f`). Do not treat a 409 on those actions as an RCC defect.
4. Session close with a held batch stays unclosable (`RECONCILIATION_INCOMPLETE`); details use `hold_resolution_required`; no force-close. Q-A1 remains OPEN.
5. Access-matrix S1: grants unchanged in role (`rcc_operator` only). Notes on the two yes rows record the held refusals (separate matrix commit, flagged for Security).

### 12.3 Access-matrix / Security plan

Matrix notes only (no new grants or denials) in the separate matrix commit. Security plan `P2-131s-recheck-plan.md` S4-BATCH-HOLD and the facts block still say discard from `held` is contractually allowed when every member is cancelled — that is stale after this wave; Architect did not edit Security's plan. Retarget the oracle: discard from `held` is 409 `INVALID_TRANSITION`; cancel of a member visit is 409 `INVALID_STATE` / `batch_held`.

### OPEN remaining after this wave

Q4 / PRD-009.1, Q-VC1, **Q-VC2 / Q-A1** (still OPEN; this wave only tightens the fail-closed default), Q-LBL1, Q-A2/Q-C4, Q-A3, Q-A15, Q-C10. Untouched: audit retention, custody, offline, old P2-076-Q1/Q2/Q4, QR bypass, delegate-without-QR, SEC-004, RG-016, edge parity (Q-A9).

## 13. P2-131a6 — NF-33 terminal visit must not authorize (Thu 2026-12-03, 9:28 PM CST)

**Authority:** Coordinator, 9:28 PM CT. Source: `evidence/handoffs/TASK-P2-131bc-security-probe-ruling.md` on main `13e15198`, NF-33 bullet (read-only). Times are America/Chicago (CST). Do not edit Security, QA or Backend files in this wave.

### Ruling

Pin Security NF-33 in the contract. A visit in `cancelled`, `exited` or `pickup_resolved` cannot receive an Enhanced authorization write. Code is 409 `INVALID_TRANSITION` on every listed route (existing 409 `ErrorBody`; reuse guardian-arrival `TERMINAL_VISIT_STATES`). Check order: after not-found and scope, before student-level checks. Zero writes (no reservation, commit, verification, `visit_party` or audit row). **INV-TERMINAL-VISIT-NO-AUTH:** the check uses the visit row's state, not a stale `visit_student` or `visit_party` row and not `student_dismissal.visit_id`. A stale link while the dismissal is unbound MUST NOT authorize the write.

QR validate uses 409 `INVALID_TRANSITION`, not 200 `WRONG_SCOPE` (Q-A3 already established 409 `ErrorBody` here for a hard policy refusal with no idempotency record).

Revert: new closed blocker **`visit_party_on_cancelled_visit`** — any `visit_party` for that student and school date on a cancelled visit, including `checkpoint_confirm`, refuses 409 `INVALID_STATE` in enum order. Q-A15 `qr_presentation_validated` remains source `qr_validate` only (excludes `checkpoint_confirm`); the new blocker is additive. Q-A15 stays OPEN.

Regression **C2W-STALE-PARTY** (test V in `tests/security/p2-131bc/p2-131bc-c2-writers.test.mts`) must flip to PASS. Architect does not edit that Security file. Keep C-VC1 dynamic checks.

### 13.1 Backend P2-131c2 / c delta (as Security cited; do not implement here)

As-built (Security on `3f1c8781` / `1d8d1ff4`): `authorizationProtocolService.assertVisitScope` (:244-257) checks existence and session only; `assertVisitStudentLink` (:134) accepts a stale `visit_student` when the dismissal is unbound; `resolveRecordedParty` (:186) accepts the stale party; `verificationService.ts:69-73` has no terminal-state check. `guardianArrivalService` already uses `TERMINAL_VISIT_STATES` (`:30,:265`) and throws 409 `INVALID_TRANSITION` (`Visit is ${state}`). `evaluateRevertBlockers` (`dismissalService.ts:1457-1466`) QR blocker excludes `checkpoint_confirm`.

Exact guard changes:

1. **`assertVisitScope`** (and any clone used by reserve, both commits, delegation reserve/commit, QR validate's visit load, and authorize-handoff / confirm-physical when they resolve a visit): after the visit row is loaded and school/session-scoped, if `state` is in `TERMINAL_VISIT_STATES` (`cancelled`, `exited`, `pickup_resolved` — reuse the set from `guardianArrivalService.ts`, preferably one shared export), throw 409 `INVALID_TRANSITION` with message `Visit is ${state}`. Do not consult `visit_student`, `visit_party`, or `student_dismissal.visit_id` for this decision. Re-run the same check inside the write transaction after locks. Write nothing (no reservation, commit, party, verification, audit, outbox, or idempotency record).
2. **`verificationService.ts`:** apply the same visit-state check after the visit is found and `ENHANCED_ONLY`, before `lockVisitParty` / `driverPersonId` matching. 409 `INVALID_TRANSITION`, nothing written, no audit row.
3. **`assertVisitStudentLink` / `resolveRecordedParty`:** a stale `visit_student` or `visit_party` on a terminal (or unbound) visit must not be treated as authorization. The visit-state guard in (1) is the primary control; do not add a "link exists ⇒ allow" path that skips it.
4. **`evaluateRevertBlockers`:** add `visit_party_on_cancelled_visit` when any `visit_party` exists for that student on that school date (any session of the school) whose visit is `cancelled`, including source `checkpoint_confirm`, `qr_validate`, and `guardian_takeover`. Keep `qr_presentation_validated` as source `qr_validate` only (any visit state). List all applicable blockers in enum order then `studentId`. A cancelled-visit QR party emits both codes.
5. **QR validate:** terminal visit → 409 `INVALID_TRANSITION` `ErrorBody`, not 200 `WRONG_SCOPE`. No idempotency record. Unknown / out-of-school visit stays 200 `WRONG_SCOPE`.
6. **`authorizeHandoff` / `confirmPhysicalHandoff`:** if the request `visitId` or the commit's visit is terminal, 409 `INVALID_TRANSITION` after the visit is found, before student-level `NOT_ASSOCIATED` / confirmation. Zero writes.
7. **Tests** (three drivers + TCP pg): C2W-STALE-PARTY sequence (arrival → mark-absent → cancel non_car → revert → reserve on the cancelled visit) must not write a reservation (either revert is 409 `visit_party_on_cancelled_visit`, or revert 200 and reserve is 409 `INVALID_TRANSITION` with zero writes); same for commit and driver-verifications; exited and pickup_resolved refuse reserve/commit/verify/QR the same way; a stale `visit_student` + unbound dismissal does not bypass the guard; revert after cancel with **no** `visit_party` still 200 and clears `visit_id` (test S); QR validate of a cancelled visit is 409, not 200 `WRONG_SCOPE`; both revert blockers listed when a QR party sits on a cancelled visit. Keep C-VC1 dynamic checks.

### 13.2 QA / Security delta

1. Each route in the table in design §15: a visit in `cancelled`, `exited` or `pickup_resolved` returns 409 `INVALID_TRANSITION` and writes nothing (no reservation, commit, verification, `visit_party`, audit). Check order: after not-found/scope, before student-level refusals (`VISIT_MISMATCH`, `STUDENT_UNAVAILABLE`, party eligibility).
1a. **Explicit route list (P2-131a7 amendment; includes `confirmGuardianArrival`, which an earlier QA message omitted):** `reserveVisitRelease`, `commitReservation`, `reserveDelegationRelease`, `commitDelegationConsumption`, `recordDriverVerification`, `validateQrPresentation`, **`confirmGuardianArrival`**, `guardianTakeover`, `authorizeHandoff`, `confirmPhysicalHandoff` — each × `cancelled` / `exited` / `pickup_resolved` (30 cells). Design §15 table :449 already contracts `confirmGuardianArrival`.
2. QR validate: 409 `ErrorBody` `INVALID_TRANSITION`, not 200 `valid:false` `WRONG_SCOPE`; no idempotency record.
3. Revert with a `checkpoint_confirm` (or any) `visit_party` on a cancelled visit for that student and school date: 409 `INVALID_STATE` / `visit_party_on_cancelled_visit`. A live-visit QR party still yields `qr_presentation_validated` only. Both codes when a QR party is on a cancelled visit.
4. Probe **C2W-STALE-PARTY** (test V) must flip to **PASS**. Do not treat a 409 on reserve after this sequence as a client defect. Keep C-VC1 dynamic checks (test S). Architect did not edit the Security probe or plan.
5. Access-matrix: no new grants or denials. Notes on `school_admin` / `revert_disposition` record the new blocker (separate matrix commit, flagged for Security).

### OPEN remaining after this wave

Q4 / PRD-009.1, Q-VC1, Q-VC2 / Q-A1, Q-LBL1, Q-A2/Q-C4, Q-A3, **Q-A15** (unchanged breadth; `visit_party_on_cancelled_visit` is additive), Q-C10. Untouched: audit retention, custody, offline, old P2-076-Q1/Q2/Q4, QR bypass, delegate-without-QR, SEC-004, RG-016, edge parity (Q-A9).

## 14. P2-131a7 — QA P2-131q a6 regressions (official3 133/1/5/4, canonical 109/12) (Sat 2026-12-12, 12:10 AM CST)

**Authority:** Coordinator. Evidence read only: `evidence/test-runs/2026-12-03-P2-131q-a6/` (QA run on `b759c2ba`). Branch `task/P2-131a7-qa-a6-rulings` from main `730f537c`; not merged; not pushed. Contracts, ADR notes and this handoff only. Services, apps, domain, migrations, tests and docs/security were read, not edited. Times are America/Chicago (CST).

**Range check.** `b759c2ba` **is an ancestor** of `730f537c` (3 commits: `2ea355a4`, `9eb0e053`, `730f537c`). `git diff b759c2ba 730f537c -- services packages apps database` is **empty**: the range adds only QA cases (`tests/acceptance/p2-131q/`) and evidence. The runtime that QA ran is the runtime on main today, so the failures below reproduce on `730f537c`. Backend `task/P2-131c3-nf33-nf30-nf31` sits at `730f537c` (no commits yet); its NF-33 guard is not on main.

### 14.1 Ruling 1 — close error precedence: `DISPOSITION_INCOMPLETE` first is **correct and intended**

Cited text (file:line at `730f537c`; line numbers shift in this branch by the new OpenAPI text):
- ADR-014 R2: `docs/architecture/DECISIONS.md:255` (roster provisioning at session start, one `expected` row per active student).
- Design R2 consequence (a) and **(d)**: `P2-131a_DISPOSITIONS_VISIT_EXIT_BATCH_CLOSE.md:63` — "Close now sees the whole roster … intended"; "(d) Existing tests that close a session with unvisited seeded students will see `DISPOSITION_INCOMPLETE` once provisioning lands; **Backend updates fixtures, not the rule**."
- Design §0 (verified at `ba009a1a`), close row: `…BATCH_CLOSE.md:28` (disposition → held staff → reconciliation → case owner + ack, in that order).
- OpenAPI `closeSession` preconditions (`openapi.yaml:184-208`) listed in the order disposition, held staff, reconciliation, acknowledgement; `:187` "Otherwise 409 `DISPOSITION_INCOMPLETE`"; `:279` "`HELD_STAFF_REQUIRED` … evaluated only after completeness passes".
- Spec: `RG016_SESSION_CLOSE_AND_RESOLUTIONS.md:31-34` (same four preconditions, same order).
- As built: `services/cloud-api/src/services/sessionService.ts:473-640` (disposition :543, held staff :553-570, reconciliation :579, cases/ack :589-640) (`closeSessionInTransaction`).

**The contract had not pinned the order between the four preconditions** beyond "held staff only after completeness". **Pinned now (fail closed, no behaviour change)** in the `closeSession` description (`P2-131a7 close error precedence`) and the 409 description. Full close order, first failing step wins, a refusal writes nothing:
1. `ROLE_DENIED` 403 (school_admin only), then body validation (`VALIDATION` 422; `VERSION_REQUIRED` 409) — as built before the session lookup.
2. `SESSION_NOT_FOUND` 404, `STALE_VERSION` 409, `ALREADY_CLOSED` 409, `INVALID_STATE` 409.
3. `DISPOSITION_INCOMPLETE` 409 (any non-terminal `student_dismissal`; full `details.remainingStudents`).
4. `HELD_STAFF_REQUIRED` 409.
5. `RECONCILIATION_INCOMPLETE` 409.
6. `ACKNOWLEDGEMENT_INCOMPLETE` 409 (case owner, then one acknowledgement per unresolved case); a duplicate acknowledgement is `VALIDATION` 422 as built.

Justification: the roster must be accounted for before any narrower check means anything; acknowledgement is a human step about cases left open after the board is settled. This is the as-built order, so **no Backend change**.

**Verdict: QA fixture moves. Contract pinned (docs only). Code does not move.**

Failure map (QA run): closure-matrix 1a-1f, 2/3, the two P2-045 PG cases, p2048b B-close "unowned open case" and official3 J4.11 all reach step 3 first because the provisioned rows are still `expected`. Each oracle was written for a roster of only the visited students.

### 14.2 Ruling 2a — canonical T01 `VERSION_CONFLICT` (expectedVersion 2, aggregate 3): **stale fixture**

- Start provisioning does **not** bump the session version beyond the one guarded start increment: `startSession` writes `version = n + 1` once (`sessionService.ts:118-190`); `provisionExpectedDismissals` only INSERTs dismissal rows (`rosterProvisioning.ts`). `session.started` `afterState.version` is that single value; `rosterRowsProvisioned` is the count of rows inserted by this invocation (OpenAPI start description, Q-A7). Contract and code agree.
- The 409 is on the **dismissal** aggregate (`t01-standard-single-child.test.ts:119-121`, `acknowledge-staging` with `expectedVersion: 2`). With provisioning, the row is `version 1` at start; the car visit **binds** it (`visitService.ts:584` `version = version + 1` → 2, ADR-014 R2, design :60, design §8 acceptance 1 :279); stage → `staging_requested` = 3. Before ADR-014 the visit INSERT made the row `version 1`, stage made 2. The test hardcodes the old chain (`expectedVersion: 2` for ack, 3 for ready).
- The contract described the bind but not its version effect. **Pinned now** in the `startSession` description: bind is `version + 1` (1 → 2); later transitions take `expectedVersion` from the latest response or read.

**Verdict: stale fixture (QA). Contract text clarified (docs only). No code change.**

### 14.3 Ruling 2b — p2048b `data must NOT have additional properties` (e1, line 1078): **contract gap, contract moves**

- Closed schema: `HoldDismissalResponse` (`additionalProperties: false`), checked at `p2048b-api.test.ts:1078` (`schemaErrors('HoldDismissalResponse', holdResp.body)`).
- Extra field: **`otherMethod`**. cloud-api `dismissalService.toDto` (:186-209) is the single DTO for every dismissal response (hold, mark-absent, dismiss-other-method, revert, list) and always emits `otherMethod` (`null` unless `dismissed_other_method` with `bus|walker`). P2-131a added `otherMethod` to `DismissalRow` ("null or absent on every other row"), whose `allOf` already forbids a method on a non-`dismissed_other_method` row, but I did not add it to the older closed `HoldDismissalResponse`. That is my omission, not a Backend defect: emitting `null` is within the `DismissalRow` contract.
- **Amended:** `HoldDismissalResponse.otherMethod` optional, `null` only (`enum: [null]`, nullable); `bus` / `walker` stays invalid on a held row. Fixtures: `hold-dismissal.other-method-null.response.json` (valid), `hold-dismissal.other-method-bus.invalid.json` (rejected). Existing hold fixtures without the key still validate.
- Other closed dismissal-shaped responses were checked: `ReturnToClassResponse` does not carry the row; the other row-bearing routes use `DismissalRow`. No other schema is affected.

**Verdict: contract moves (additive). No Backend change. QA: no fixture change; p2048b e1 passes once the branch merges and QA re-reads the contract.**

### 14.4 Ruling 3 — `confirmGuardianArrival` is in scope for NF-33 (INV-TERMINAL-VISIT-NO-AUTH)

Design §15 table (`…BATCH_CLOSE.md:449`): `POST /visits/{visitId}/guardian-arrival` / `confirmGuardianArrival` → 409 `INVALID_TRANSITION`, "already contracted (as-built `TERMINAL_VISIT_STATES`); P2-131a6 pins the check-order position and the invariant". My a6 message to QA omitted it by mistake; QA correctly followed design §15 and its three cells passed. Handoff §13.2 now lists the ten routes explicitly (below).

### 14.5 Backend delta

**None.** No contract change here requires a code change: close order is as built, start provisioning does not bump the session, the dismissal bind bump is as built, and `toDto` emitting `otherMethod: null` is now contract-legal. Do not drop `otherMethod` from the DTO and do not reorder the close checks. (Separate, unchanged: the NF-33 guard on `task/P2-131c3-nf33-nf30-nf31` is still owed per handoff §13.1; that is the real cause of the NF-33 failures in the same QA run, not a regression.)

### 14.6 QA delta (tests are QA-owned; not edited here)

1. **Close order (J4.11, closure-matrix 1a-1f and 2/3, P2-045 PG named-held cases, p2048b B-close).** Before the case under test, **settle the provisioned roster** so close can reach step 4-6: record a disposition on every `expected` row (`mark-absent` or `dismiss-other-method` by classroom_staff / school_admin; `hold` with named staff for a held case; a handed-over row where a handoff is part of the case). Rows bound to a queued visit: `mark-absent` keeps the binding (design §10.2); step 5 needs each visit `exited`/`cancelled` and each batch `closed` (existing routes). Then the original oracles run unchanged: `HELD_STAFF_REQUIRED` (a held row without staff, every other row terminal), `RECONCILIATION_INCOMPLETE` (queued visit, all rows terminal), `ACKNOWLEDGEMENT_INCOMPLETE` (unresolved case, no ack or no owner, rows terminal and visits reconciled). Do not weaken any expected code.
2. **Add a separate case** `DISPOSITION_INCOMPLETE`: freshly started session with provisioned `expected` rows and a valid ack list → 409 `DISPOSITION_INCOMPLETE` with `details.remainingCount` equal to the `expected` rows and `remainingStudents[].state = expected`; session status and version unchanged; no closure report. Add one **precedence** case: one held row without staff plus one still `expected` row → `DISPOSITION_INCOMPLETE` (not `HELD_STAFF_REQUIRED`) — this is the old 1a oracle, now on the pinned order. J4.12-J4.15 become runnable again once J4.11's roster is settled (they need a real 200 close).
3. **T01 and any test hardcoding dismissal versions:** read `expectedVersion` from the latest response (`stage.json().dismissals[0].version`, then each transition response), not literals 2 and 3. The earlier `premature confirm-physical-handoff` call with `expectedVersion: 2` is now vacuous (it fails on version, not on state); use the real version so INV-06 still tests the state refusal.
4. **p2048b e1:** no change.
5. Handoff §13.2 NF-33 list: `confirmGuardianArrival` in scope (see below). Counts: after items 1-3, official3 and canonical should recover to the pre-a6 baselines (138/0/5/0 and 121/0/0/0) apart from the NF-33 cells that wait on the Backend guard.

### 14.7 Handoff §13.2 amendment: explicit NF-33 route list (QA / Security)

Terminal-visit refusal (409 `INVALID_TRANSITION`, zero writes) applies to **all ten**: `reserveVisitRelease`, `commitReservation`, `reserveDelegationRelease`, `commitDelegationConsumption`, `recordDriverVerification`, `validateQrPresentation` (409, not 200 `WRONG_SCOPE`), **`confirmGuardianArrival`**, `guardianTakeover`, `authorizeHandoff`, `confirmPhysicalHandoff`, each × `cancelled`, `exited`, `pickup_resolved` (30 cells).

### 14.8 Files (this branch)

`packages/contracts/openapi/openapi.yaml` (close precedence, start bind-version pin, `HoldDismissalResponse.otherMethod`), two `fixtures/responses/hold-dismissal.other-method-*`, `scripts/validate-schemas.mjs` (block "P2-131a7"), `docs/architecture/DECISIONS.md` (P2-131a7 notes), this section and the explicit route list added to §13.2 (item 1a).

### OPEN remaining after this wave

No new product-policy question. Unchanged: Q4 / PRD-009.1, Q-VC1, Q-VC2 / Q-A1 (a held batch still cannot close the session), Q-LBL1, Q-A2/Q-C4, Q-A3, Q-A15, Q-C10.

## 15. P2-131a8 — c3 rulings: Standard-mode handoff guard, NF-30 scope (Sat 2026-12-12, from 12:36 AM CST)

**Authority:** Coordinator, 12:36 AM CT. Source read only: `evidence/handoffs/TASK-P2-131c3-backend.md` "Rulings needed" 1 and 3, and the c3 code on main `d07af09b`. Branch `task/P2-131a8-c3-rulings` from `d07af09b`; not merged; not pushed. Contracts, design doc, ADR notes and this handoff only. Times are America/Chicago (CST).

### 15.1 Ruling 1 — Standard-mode handoff on a terminal visit: **refuse, in every mode**

Design section 16.1. `authorizeHandoff` and `confirmPhysicalHandoff` refuse a visit in `cancelled`, `exited` or `pickup_resolved` in **Standard and Enhanced**, 409 `INVALID_TRANSITION` (`Visit is <state>`), zero writes, same check position (after not-found and scope, before `STUDENT_UNAVAILABLE` / `NOT_ASSOCIATED`).

Why: Standard carries the visit too (`visitId` is required in the handoff body in both modes, P2-086a "both modes"; Standard needs a recorded party on that visit; confirm reads the dismissal's stored `visit_id`). `cancelled` and `exited` are terminal; `pickup_resolved` only exits and is reached only when every bound dismissal is `handed_over` / `absent` / `dismissed_other_method`. Cancel is blocked while a bound student is `release_authorized` or `handed_over`, so the exposure is the NF-33 window (cancel or exit, then Q2 revert, stale `visit_student` / `visit_party`), and Standard needs no reservation or commit, so it is not safer. No Standard exception is contracted anywhere I checked; no product ambiguity, so nothing OPEN. INV-TERMINAL-VISIT-NO-AUTH now reads "every authorization write tied to that visit, in every mode" for these two routes.

As built at `d07af09b`: both guards are Enhanced-only. This is a Backend delta (15.4), not a contract defect in the routes' other behaviour.

### 15.2 Ruling 2 — NF-30 covers revert, mark-absent and dismiss-other-method: **yes, lower-case canonical**

Rule: Security ruling `TASK-P2-131bc-security-probe-ruling.md` NF-30 (names these three routes: idempotency `target` only, since audit/outbox use `row.id`); `docs/security/P2-131s-recheck-plan.md` :150 and S5-CANON :185; C11 `docs/security/P2-120f-ruling.md` :59. Already covered by c3: `exitVisit`, `cancelVisit`, `beginBatchClearing`, `closeBatch`, `discardBatch` (`canonicalUuidPathId`). Pinned in the three OpenAPI operation descriptions. Backlog P2-113 (refuse upper-case ids contract-wide) is not decided here.

### 15.3 Other mutating routes still uncovered (static read of `services/cloud-api` at `d07af09b`; not run)

The idempotency `target` is the raw path id (or body id) unless noted. Audit `entity_id` / outbox `aggregate_id` are listed where they use the path id.

| Route | Idempotency target | Audit / outbox id |
|---|---|---|
| `POST /sessions/{id}/start` | raw `sessionId` (`register.ts:189`) | row id |
| `POST /sessions/{id}/close` | raw (`:220`) | `sessionId` path id (`sessionService.ts:709`, outbox :757) |
| `POST /sessions/{id}/reopen` | raw (`:251`) | `sessionId` path id (:895, outbox :934) |
| `POST /visits/{id}/resolve` (incl. disassociate) | raw (`:352`) | `visitId` path id (`visitService.ts:735`) |
| `POST /visits/{id}/driver-verifications` | raw (`:417`) | new row id |
| `POST /visits/{id}/guardian-takeover` | raw (`guardianArrivalService.ts:358`) | row id; audit snapshots may carry the path id (not verified) |
| `POST /visits/{id}/guardian-arrival` | no idempotency record | new party id; `afterState.visitId` / `studentId` are request ids (C11 class) |
| `POST /batches/{id}/lock`, `/stage`, `/authorize-exit` | raw (`:496`, `:531`, `:562`) | no audit row found |
| `POST /batches/{id}/hold` | raw (`:641`) | `batchId` path id (`batchService.ts:690`) |
| `POST /dismissals/{id}/acknowledge-staging`, `/ready` | raw (`:690`, `:727`) | no audit row found |
| `POST /dismissals/{id}/handoff`, `/confirm-physical-handoff` | raw (`:764`, `:795`) | `current.id` (row) |
| `POST /dismissals/{id}/hold`, `/retain` | raw (`:833`, `:877`) | `dismissalId` path id (`dismissalService.ts:865`, :959) |
| `POST /dismissals/{id}/return-to-class` | raw (`dismissalService.ts:993`) | row id |
| `POST /pickup-plans/{studentId}/change-requests` | raw (`:1188`) | not checked |
| `POST /pickup-plan-change-requests/{id}/decide`, `/cancel` | raw (`:1221`, `:1258`) | not checked |
| `POST /delegations/{id}/revoke`, `/reserve-release`, `/commit-consumption` | raw (`:1373`, `:1449`, `:1496`) | row ids |
| `POST /visits/{v}/students/{s}/reserve-release` | raw `visitId/studentId` (`:1549`) | row ids (path ids lower-cased in the service, C11) |
| `POST /release-reservations/{id}/commit-consumption` | raw (`:1581`) | row id; OpenAPI calls the case behaviour "unspecified" (P2-113) |
| `POST /imports/{id}/commit` | raw (`:1683`) | row id |
| `POST /exceptions/{id}/resolution-proposals`, `/secondary-approvals`, `/owner`, `/resolve` | raw (`:1763`, `:1794`, `:1834`, `:1865`) | `exceptionId` path id (`exceptionsService.ts:1104` and siblings, outbox :1117) |
| `POST /visits` | body `sessionId` + key (`:317`) | not checked |

Already canonical: invitation approve/deny (`register.ts:1023`, :1062). Routes keyed by school or actor (`POST /sessions`, `/invitations`, `/delegations`, `/exceptions`, `/memberships`, `/imports`, QR validate, invitation accept) have no path id.

This list is wider than NF-30 and overlaps the P2-113 backlog (contract-wide canonical ids, owner Coordinator / Chandra). It is **not** a Backend delta of this wave; it is recorded so Security and Coordinator can scope it. Whether the older routes' non-canonical targets are findings is Security's call.

### 15.4 Backend delta (c3 follow-up; do not implement here)

1. **Standard handoff guard.** `services/cloud-api/src/services/dismissalService.ts`:
   - `authorizeRelease` :610: `refuseTerminalVisitInScope(db, actor.schoolId, body.visitId, { sessionId: String(row.session_id), requireEnhanced: true })` → drop `requireEnhanced` (or pass `false`).
   - `authorizeRelease` in-tx :698-701: `if (mode === 'ENHANCED_SECURITY') { ... assertVisitStateNotTerminal(v.state) }` → run for every mode.
   - `confirmPhysicalHandoff` :731: the early guard (only when `release_commit_id` matches and `visit_id` is set) → drop `requireEnhanced: true`.
   - `confirmPhysicalHandoff` in-tx :786: `if (vid) await refuseTerminalVisitInScope(..., { ..., requireEnhanced: true })` → drop `requireEnhanced`.
   - Update the comments at :608-609 and :729-730 and the header of `terminalVisit.ts` ("every Enhanced authorization write").
   - Keep the existing order: the early guard stays silent when the visit is not found in this school/session, so NOT_FOUND / NOT_ASSOCIATED precedence is unchanged. Zero writes on refusal.
2. **NF-30 on the three disposition writes.** `dismissalService.ts` `markAbsent` :1136, `dismissOtherMethod` :1269, `revertDismissalDisposition` :1523: lower-case a uuid-shaped `dismissalId` at entry, before the idempotency object is built (`target: dismissalId` at :1147, :1280, :1534), with the same rule as `canonicalUuidPathId` (`visitService.ts:873`; share it or copy it). Non-uuid ids pass through unchanged (existing 404). Audit/outbox already use `row.id`.
3. No change to Q-A15 behaviour, close order, or `otherMethod`.

### 15.5 QA delta

1. Standard mode, `authorizeHandoff` and `confirmPhysicalHandoff`, each × `cancelled`, `exited`, `pickup_resolved`: 409 `INVALID_TRANSITION`, zero writes (no dismissal change, audit, outbox or idempotency record). Include the NF-33 window: Standard cancel (`all_students_non_car`) or exit, Q2 revert, stage to `ready_for_pickup`, then handoff on the terminal visit. Cells that cannot be reached through product routes are declared not-run with the reason, as for the Enhanced matrix; use fixtures only where QA already does.
2. Enhanced cells for the same two routes stay as they are (regression).
3. Check order in Standard: terminal visit beats `STUDENT_UNAVAILABLE` and `NOT_ASSOCIATED`; not-found / scope still wins.
4. NF-30: revert, mark-absent, dismiss-other-method with an upper- or mixed-case `dismissalId` on pg and PGlite: same status as lower-case; `idempotency_record.target` lower-case; lower then upper with the same key and body replays (one record, one audit row). **P2-131a9 correction:** the same on sql.js: an upper- or mixed-case id gets the same status as the lower-case id (200 for a successful write), with a lower-case target. Parity across sql.js, PGlite and pg.
5. The uncovered routes in 15.3 are not QA failures of this wave; report them as inventory only.

### 15.6 Files (this branch)

`packages/contracts/openapi/openapi.yaml` (handoff shared paragraph + two 409 descriptions: every mode; three disposition descriptions: NF-30 canonical ids), six `fixtures/responses/*terminal-visit.standard-*.error.json`, `scripts/validate-schemas.mjs` (block "P2-131a8"), design doc `16, `DECISIONS.md` P2-131a8 notes, this section.

### Untouched

**Q-A15** (`guardian_takeover` counting toward `qr_presentation_validated`): Chandra's open policy question. Left as built; not ruled.

### OPEN remaining after this wave

No new product-policy question. Unchanged: Q4 / PRD-009.1, Q-VC1, Q-VC2 / Q-A1, Q-LBL1, Q-A2/Q-C4, Q-A3, Q-A15, Q-C10. P2-113 (contract-wide canonical ids) stays backlog.

## 16. P2-131a9 — NF-30 sql.js parity, question-label relabel, Parent reverted-keeps-plan fixture (Sat 2026-12-12, from 1:12 AM CST)

**Authority:** Coordinator, 1:12 AM CT. Branch `task/P2-131a9-nf30-sqljs-q1-relabel` from main `7908990b`; not merged; not pushed. Times are America/Chicago (CST).

### 16.1 NF-30 on sql.js: parity confirmed; section 15.5.4 corrected

Handoff section 15.4.2 stands: canonicalize a uuid-shaped `dismissalId` at entry, the same rule as the c3 routes, in every driver.

**Verification (run here, read-only, sql.js and PGlite):** Backend tests `services/cloud-api/test/p2-131c3-nf33-nf30-nf31.test.ts` and `p2-131c4-terminal-all-modes-nf30.test.ts`: 42/42 pass. The c3 NF-30 test sends UPPER-case ids to exit, begin-clearing, close, cancel and discard and asserts 200, a lower-case replay with the same key, canonical audit/outbox ids and lower-case targets, on sql.js too. So the c3 routes **do** behave the same on sql.js: a cased id is accepted like the lower-case id. The c4 test asserts the same for mark-absent, dismiss-other-method and revert (fresh cased write 200, lower-case target).

The old section 15.5.4 sentence saying sql.js keeps 404 for an upper-case id was wrong for the canonicalize-at-entry rule (it described the pre-fix behaviour). Corrected to: same status as the lower-case id on sql.js, PGlite and pg, lower-case target. The same wrong clause in the three OpenAPI disposition descriptions ("sql.js still does not find an upper-case id: existing 404") is corrected. The design doc had no such statement. No Backend delta.

### 16.2 Question-label relabel (labels only; no approval status changed)

- **P2-076-Q1**: the old P2-076 in-person ID-check question (ADR-012, `DECISIONS.md` open row), still UNAPPROVED.
- **P2-131-Q1**: the Dec 3 disposition question (may `school_admin` / `rcc_operator` record dispositions), approved by Chandra 2026-12-03 7:47 PM CT as reported by Coordinator.

Relabelled in `docs/architecture` (DECISIONS, design doc, P2-131a3, ARCHITECTURE_STATUS, P2-120d, P2-120g, ENHANCED_GUARDIAN_RESERVE_COMMIT_PROPOSAL, RG016_GUARDIAN_ARRIVAL_PROPOSAL, RG016_SESSION_CLOSE_AND_RESOLUTIONS), this handoff, and OpenAPI. The phrase "old" followed by the bare label became "old P2-076-Q1". Q2/Q3/Q4 labels are unchanged. Delivery files (`docs/delivery/decisions/2026-11-07-batch-1-17.md`, `docs/delivery/OPEN_DECISIONS.md`, `docs/delivery/tasks.csv`) are in a separate commit and are Coordinator files. Not edited (other owners): `docs/acceptance/P2-131q-PLAN.md`, `docs/security/*`.

### 16.3 Parent fixture: reverted bus/walker child keeps its plan

Compared `packages/contracts/fixtures/responses/parent-today-child.reverted-expected.response.json` (`pickupMethod: null`, `permissions: ["view"]`) with Parent's live fixtures `apps/parent-web/test/fixtures/parent-today-child.{bus,walker}-reverted-keeps-plan.live.json` (read only). As built, `getParentToday` sets `pickupMethod` from `pickup_plan.method` for the date and `permissions` from the guardian relationship; revert writes only the dismissal (`state = expected`, `other_method` and `visit_id` cleared). So a reverted bus/walker child keeps `pickupMethod` bus/walker, and its permissions are whatever the relationship had before, unchanged by the revert.

**Ruling:** keep the official `reverted-expected` fixture as the **no-plan** reverted child (`pickupMethod: null` is valid when the child has no `pickup_plan` for the date), because Parent's own test asserts `pickupMethod: 'none'` on it (`apps/parent-web/test/dispositionRevertFixtures.test.ts:95`). Promote the two live cases into `packages/contracts/fixtures/responses/` as `parent-today-child.bus-reverted-keeps-plan.response.json` and `...walker-reverted-keeps-plan.response.json`, with the synthetic ids and name of the official fixture set (`44444444-...4431`, "Synthetic Student").

**Permissions:** `ParentTodayChild.permissions` is an unconstrained string array; the contract defines no vocabulary. As built and seeded, an unrestricted active relationship carries `view_today`, `request_plan_change`, `create_delegation` (a restricted one `view_today`); `"view"` is not a value the server emits. The promoted fixtures use the seeded unrestricted set, which is what the live captures show, and permissions are relationship data, not a revert effect. Not a policy question, so nothing OPEN. The legacy official fixtures (`["view"]`) are left as they are; aligning their placeholder is a separate, optional clean-up.

### 16.4 Deltas

- Backend: none.
- Parent (optional): may switch to the two promoted fixtures; the legacy fixture stays valid.
- QA: NF-30 cells on sql.js expect parity with pg/PGlite (same status as lower-case), not 404. Backend c4 noted QA's revert NF-30 cells fail on a stale `expectedVersion` (fixture reads the version before mark-absent); that is QA's fixture fix.

## 17. P2-131a10 — confirm-physical on a cancelled visit: terminal check keys on the bound visit (Sat 2026-12-12, from 1:19 AM CST)

**Authority:** Coordinator, 1:19 AM CT, ruling option (b). Source: Teacher `task/P2-131t3-teacher-c4-rerun` at `5bcbb253`, live on `d9ec4c6e` (read only). Branch `task/P2-131a10-confirm-physical-terminal-order` from `task/P2-131a9-nf30-sqljs-q1-relabel` (`e64f4d18`); not merged; not pushed. Contracts, design doc and this handoff only. Times are America/Chicago (CST).

### 17.1 Finding and where the check sits (read-only, `dismissalService.ts` at `e64f4d18`; `services/` identical to `d9ec4c6e`)

Teacher saw confirm-physical-handoff on a **cancelled** visit return 409 `STUDENT_UNAVAILABLE`, not `INVALID_TRANSITION`, in Standard (probe) and Enhanced (a6 suite). Confirmed in code:

- `confirmPhysicalHandoff` (:721): after `getDismissalScoped`, the early guard (:731-733) is `if (row.release_commit_id && String(row.release_commit_id) === body.releaseCommitId && row.visit_id) await refuseTerminalVisitInScope(...)`. It is **keyed on the commit match**.
- A cancelled visit never has a commit (cancel is refused while a commit or reservation is live), and cancel keeps `visit_id` on a bound row that is not `expected` (`visitService` cancel unbinds only `expected` rows, and only for `false_detection`). So the guard is skipped and `assertStudentAvailable` (:734) answers first when the student is `absent` / `dismissed_other_method` on the school date. If the student were available, the next refusal would be `RELEASE_COMMIT_MISMATCH` (:735-739).
- The in-transaction guard (:787) does key on `vid = inTx.visit_id` alone, but it runs inside `applyTransition`, after both of those checks. It cannot fix the early order.
- QA's not-run reason (`tests/acceptance/p2-131q/a8.ts` :129-130) expected `RELEASE_COMMIT_MISMATCH`; the live answer for an absent student is `STUDENT_UNAVAILABLE`. Both are wrong under the ruling; both are zero-write.

### 17.2 Ruling (Coordinator option (b))

INV-TERMINAL-VISIT-NO-AUTH (a6) and the section 15 / a8 precedence put the terminal refusal before `STUDENT_UNAVAILABLE` and `NOT_ASSOCIATED`. On `confirmPhysicalHandoff` the terminal check keys on **the visit the row is bound to** (`student_dismissal.visit_id`), and on any visit the request names. The request names no visit (`ConfirmPhysicalHandoffRequest` is `expectedVersion` + `releaseCommitId`), so the bound visit is the only key. If that visit is `cancelled`, `exited` or `pickup_resolved`: **409 `INVALID_TRANSITION`** (`Visit is <state>`), **zero writes**, in **Standard and Enhanced**, **before** any availability, commit-match, disassociation or association check, whether or not `releaseCommitId` matches and whether or not the row has a commit. If the row is bound to **no visit** (`visit_id` null), or its visit is not found in this school and session, the existing order stands unchanged (silent guard, as `refuseTerminalVisitInScope` already behaves).

### 17.3 Exact Backend delta (do not implement here)

File `services/cloud-api/src/services/dismissalService.ts`, function `confirmPhysicalHandoff`:

1. **Early guard (:731-733).** Replace
   `if (row.release_commit_id && String(row.release_commit_id) === body.releaseCommitId && row.visit_id) { await refuseTerminalVisitInScope(db, actor.schoolId, String(row.visit_id), { sessionId: String(row.session_id) }); }`
   with
   `if (row.visit_id) { await refuseTerminalVisitInScope(db, actor.schoolId, String(row.visit_id), { sessionId: String(row.session_id) }); }`
   Keep it directly after `getDismissalScoped` and before `assertStudentAvailable` (:734). Update the comment at :729-730 ("the commit matches and its visit ...") to say the bound visit.
2. **Order after the change:** dismissal not-found / scope (and route role gate, idempotent replay) → **terminal bound visit → 409 `INVALID_TRANSITION`** → `STUDENT_UNAVAILABLE` → `RELEASE_COMMIT_MISMATCH` → `VISIT_DISASSOCIATED` → transition / `VERSION_CONFLICT` → in tx: `VISIT_DISASSOCIATED`, lock, terminal re-check (:787, already keyed on `visit_id`, unchanged), `STUDENT_UNAVAILABLE`, `ALREADY_CONSUMED`, `AUTHORIZATION_INVALID`, compare-and-swap.
3. **Error:** 409 `INVALID_TRANSITION`, message `Visit is <state>` (`cancelled` / `exited` / `pickup_resolved`), the same `ErrorBody` as the other NF-33 routes. Nothing written: no dismissal change, audit, outbox or idempotency record.
4. **In-tx guard (:787):** no change.
5. **No other route.** Sibling review (read-only): `authorizeHandoff` keys on the body `visitId` (:610); `confirmGuardianArrival` and `guardianTakeover` go through `assertArrivalContext` on the path visit (`guardianArrivalService.ts` :269); `recordDriverVerification` (`verificationService.ts` :62), `validateQrPresentation` (`authorizationProtocolService.ts` :506) and `reserveVisitRelease` (:1202) key on the path/body visit; `commitReservation` keys on the reservation's visit (:1371). `reserveDelegationRelease` (:696-700) and `commitDelegationConsumption` (:926) gate the early guard on the delegation matching the student / reservation; that keeps their not-found / mismatch precedence and is not commit keying. **No sibling has commit-only keying.**

### 17.4 Tests Backend should add (sql.js, PGlite, pg)

1. **Standard, cancelled, product routes:** visit with the student bound, mark-absent, cancel `all_students_non_car`; confirm-physical with any `releaseCommitId` → 409 `INVALID_TRANSITION` `Visit is cancelled`, zero writes (dismissal state/version, audit, outbox, idempotency). ~~Same with dismiss-other-method (bus/walker) instead of mark-absent.~~ **P2-131x correction (section 17.4.1):** that sentence was wrong. A `dismissed_other_method` (bus/walker) row bound to a visit is unreachable under the migration 0020 Q-A5 CHECK (`other_method IS NULL OR visit_id IS NULL`; `database/migrations/0020_p2_131_dismissal_other_method.sql` :8-9), and dismiss-other-method refuses a bound row. So bus/walker variants of this cancelled bound-visit cell are legitimately skipped as unreachable (Backend c5 did so: `evidence/handoffs/TASK-P2-131c5-backend.md` question 1). Bus/walker rows are unbound (`visit_id` NULL) and fall under section 17.4.5 (existing order: `STUDENT_UNAVAILABLE` for the unavailable student). The mark-absent variant stands.
2. **Enhanced, cancelled, same product-route sequence** → 409 `INVALID_TRANSITION`, zero writes.
3. **Commit mismatch on a cancelled bound row:** a fixture row bound to the cancelled visit with a null or non-matching `release_commit_id`, student not absent → 409 `INVALID_TRANSITION`, not `RELEASE_COMMIT_MISMATCH`.
4. **Exited / pickup_resolved** with the row bound and no matching commit (fixture if needed) → 409 `INVALID_TRANSITION`. Existing matching-commit cells stay green.
5. **Unbound row** (`visit_id` null) whose student is absent → existing 409 `STUDENT_UNAVAILABLE`; unbound and available with a non-matching commit → existing 409 `RELEASE_COMMIT_MISMATCH`.
6. **Precedence unchanged:** unknown dismissal → 404; live visit with matching commit on a ready row → 200 (regression); a disassociated visit that is not terminal keeps its existing `VISIT_DISASSOCIATED`.

### 17.5 QA delta (tests are QA-owned; not edited here)

Now runnable through product routes, expected **409 `INVALID_TRANSITION`** (`Visit is cancelled`), zero writes:
- `Q131q-15.5.1-std-confirmPhysicalHandoff-cancelled` (Standard; mark-absent or dismiss-other-method, cancel `all_students_non_car`, confirm-physical with any `releaseCommitId`).
- `Q131q-13.2.1-confirmPhysicalHandoff-cancelled` (Enhanced; same sequence).

Stays **not-run**: `Q131q-15.5.1-std-window-confirmPhysicalHandoff`. After cancel → Q2 revert the row is unbound (`visit_id` null) and a later visit rebinds it, so the bound visit is never the cancelled one; confirm-physical names no visit. Its existing order applies (unchanged).

Teacher cells (Teacher-owned): the updated cancelled confirm-physical assertion in `integration-terminal-visit-p2131a6.test.ts` and `integration-terminal-visit-c4-standard-probe.test.ts` should pass once the delta lands.

### 17.6 Files (this branch)

`packages/contracts/openapi/openapi.yaml` (handoff shared NF-33 paragraph and `confirmPhysicalHandoff` 409 description: bound-visit key, order), `packages/contracts/scripts/validate-schemas.mjs` (block "P2-131a10"), design doc section 15 table row and new section 17, this section. Existing `confirm-physical-handoff.terminal-visit*.error.json` fixtures are unchanged (same code and message).

### OPEN remaining after this wave

No new product-policy question. Unchanged: Q4 / PRD-009.1, Q-VC1, Q-VC2 / Q-A1, Q-LBL1, Q-A2/Q-C4, Q-A3, Q-A15, Q-C10.

## 18. P2-131x — RG-016 traceability re-assessment at `d448ce9f` and section 17.4.1 correction (Fri 2026-12-18, from 9:09 PM CST)

**Authority:** Coordinator, Fri 2026-12-18 9:09 PM CT. Branch `task/P2-131x-rg016-traceability-matrix` from `d448ce9f`; docs/evidence only; not merged; not pushed. Times are America/Chicago (CST).

### 18.1 RG-016 matrix

Re-assessment appended to `docs/architecture/RG016_ACCEPTANCE_MATRIX.md` ("P2-131x re-assessment at `d448ce9f`"). The Oct 25/30 matrix is kept unchanged; all 10 original rows and the 5 supporting S-rows from the Dec 3 baseline (`evidence/status/2026-12-03-rg016-wave-baseline.md` section 3) are carried, each with separate Implemented / Integrated / Tested / Running / Deployed columns and evidence citations.

- Running: pending P2-131d (DevOps local demo refresh, in progress as of 9:09 PM CT as reported by Coordinator); no P2-131d evidence at `d448ce9f`.
- Deployed: not deployed; D02 local synthetic only; production NO-GO.
- Security `35bd8753`: CONDITIONAL GO for a local synthetic demo of 95074a29 + 0020 only; NF-33, NF-33-STD, NF-30, NF-31 CLOSED.
- QA final (c5): pg 103/0/14/23; sql.js 3/0/0/0; canonical 123/0/0/0; official3 138/0/5/0; contracts 321/0.
- **RG-016 stays OPEN**: PRD-006.4 displays Blocked; T15 hardware; PRD-009.1 / Q4; SEC-004; open Chandra policy items Q4 / PRD-009.1, Q-VC1, Q-VC2 / Q-A1, Q-LBL1, Q-A2 / Q-C4, Q-A3, Q-A15, Q-C10; legacy P2-076-Q1 / Q2 / Q4, audit retention, custody, offline policy, QR bypass, delegate-without-QR.

### 18.2 section 17.4.1 correction

Item 1 of section 17.4 said "Same with dismiss-other-method (bus/walker) instead of mark-absent." Corrected in place: a bound bus/walker row is unreachable under the 0020 Q-A5 CHECK; those cells are legitimately skipped; bus/walker rows are unbound and fall under section 17.4.5. Section 17.5's parenthetical "mark-absent or dismiss-other-method" for the QA cancelled cells has the same problem; it is noted here and left as written, because section 17.5 is QA's cell list and QA c5 ran the mark-absent fixture (`evidence/test-runs/2026-12-12-P2-131q-c5/SUMMARY.md`: "mark-absent, cancel `all_students_non_car`").

### 18.3 Files

`docs/architecture/RG016_ACCEPTANCE_MATRIX.md`, this handoff. No contracts, product code, migrations, `docs/delivery/*` or other owners' files changed.
