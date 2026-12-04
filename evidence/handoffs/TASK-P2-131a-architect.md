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

Rules: apps show the server outcome only; never infer collected/released from a disposition; no undo control (Q2); no RCC write control for dispositions (Q1); METHOD_MISMATCH shown as "Method differs from today's plan — change the plan first" (wording theirs). `broadStatus`/`parentStatus` meanings unchanged (item 7); `otherMethod` is additive. Labels above are suggestions.

## 3. Open questions (asked of Chandra via Coordinator — not answered here)

| ID | Question | Fail-closed default in the contract | Depends on it |
|---|---|---|---|
| **Q1** | May `school_admin` and/or `rcc_operator` also record absent/bus/walker from RCC? | `classroom_staff` only; others 403 `ROLE_DENIED` | role gates of mark-absent / dismiss-other-method; access-matrix rows; RCC write controls (none) |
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

Authority: Coordinator task 7:32 PM CT, based on RCC P2-131r (merged main `9d47b32c`); within t529u (visit-exit and batch-close as needed to reconcile the session) **as reported by Coordinator**. Branch `task/P2-131a3-reconciliation-gaps` from main `9d47b32c` (main had not moved, clean). Contracts / docs / handoff only; Q1, Q2, Q3 unchanged and fail-closed. 5432 untouched. Full reasoning: `docs/architecture/P2-131a3_RECONCILIATION_GAPS.md`; ADR-014 "P2-131a3 notes" (R5–R8).

### 7.1 Rulings

| Item | Ruling |
|---|---|
| (4) Blocking | **Add `POST /visits/{visitId}/cancel` and `POST /batches/{batchId}/discard`; do not extend exit.** Cancel: `rcc_operator`; sources `detected`, `needs_resolution`, `queued`, `assigned_to_batch`, `loading`; closed server-verified `reasonCode` (`all_students_non_car`, `false_detection`); 409 `INVALID_STATE` + `details.blockers` (closed codes + `studentId`) for held / committed / live reservation / handed over / staging / not non-car / not disassociated; check order and effects in the OpenAPI description; audit + outbox `visit.cancelled`. Discard: `rcc_operator`; sources `forming|locked|staging|loading|release_ready|held`; every member visit cancelled else 409 `RECONCILIATION_INCOMPLETE`; audit + outbox `batch.discarded`. No new error codes. |
| (2) details | Done: `ReconciliationIncompleteError` with optional closed `details` (remaining visits and batches: id, state, version, closed blocking code). No PII. |
| (3) freeze | Done: `SessionSnapshot.visits[]` = `Visit`, `batches[]` = `BatchRow`, closed. No key drift; 0 violations in 51 recorded snapshots (66 visits, 24 batches). |
| (5) label | **OPEN (Q-LBL1); not added.** Q-ID1/Q-ID2 undecided. Only as-built name is `remainingStudents[].displayName` on the school_admin 409; not reused. |

### 7.2 Files

OpenAPI (2 paths; `VisitCancelRequest`, `VisitCancelReasonCode`, `VisitCancelBlockerCode`, `VisitCancelBlockedError`, `BatchDiscardRequest`, `ReconciliationIncompleteError` and its code enums, `BatchRow`; snapshot items; close 409 `oneOf` third branch; descriptions on session close, exit and batch close); 2 event schemas + fixtures + 5 negatives; `audit/audit-events.p2-131a3.json`; 4 `docs/security/access-matrix.csv` rows (separate commit; Security area, as in §5); ~35 fixtures; validator block "P2-131a3". One existing assertion in the P2-097p4 close-409 test was updated for the three-branch `oneOf` (plain branch now `not.enum`, still ErrorBody-based).

### 7.3 Backend delta for the snapshot freeze

None required for keys. Constraint: do not add keys to `visitService.toDto` or `batchService.toDto` without a contract change.

### 7.4 Backend P2-131c list (numbered)

1. **Domain `batch.ts`:** add command `discard` -> `closed` from `forming|locked|staging|loading|release_ready|held`; reject from `exit_authorized|clearing|closed` with `INVALID_TRANSITION`; guard ctx `allMemberVisitsCancelled` (missing/false -> result code mapped to 409 `RECONCILIATION_INCOMPLETE`). Add unit tests (all source/target pairs). Do not change `vehicleVisit.ts` (cancel already exists; `pickup_resolved` stays non-cancellable).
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
- Unchanged: Q1, Q2, Q3, SEC-004, RG-016, PRD-009.1 (Not met / OPEN), audit retention, custody, offline policy, QR bypass, delegate-without-QR, edge parity.

### 7.6 Not verified

- Nothing executed against cloud-api or a DB (contract only); blocker SQL is by code and schema reading.
- Recorded snapshots contain only `queued`/`assigned_to_batch` visits and `staging` batches; other states are by code reading.
- Behaviour of batch lock/stage/authorize-exit with an already `cancelled` member visit not read in depth (Q-VC2).
- Whether `visit_student` and `student_dismissal.visit_id` can disagree in legacy data (the union is specified to be safe).
- `docs/security/access-matrix.csv` rows: Security review not requested here.
