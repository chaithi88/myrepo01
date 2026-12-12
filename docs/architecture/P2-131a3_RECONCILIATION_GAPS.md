# P2-131a3 — Reconciliation gaps (visit cancel, batch discard, RECONCILIATION_INCOMPLETE details, snapshot freeze)

| | |
|---|---|
| Owner | RG Architect |
| Authority | Chandra **t529u** (Thu 2026-12-03 6:49 PM CT), **as reported by Coordinator** (covers visit-exit and batch-close as needed to reconcile the session). Task from Coordinator Thu 2026-12-03 7:32 PM CT, based on RCC **P2-131r** (merged main `9d47b32c`). |
| Scope | Contracts and docs only. Additive. Local synthetic. No push, no `github` remote, 5432 demo DB untouched. P2-131-Q1, Q2, Q3 (P2-131a) stay OPEN with their fail-closed defaults. |
| Evidence read | `evidence/handoffs/TASK-P2-131r-rcc.md`; cloud-api `snapshotService`, `visitService`, `batchService`, `sessionService`, `dismissalService`; domain `vehicleVisit.ts`, `batch.ts`; `database/schema.sql`; `docs/delivery/OPEN_DECISIONS.md`; CHANDRA_DECISIONS files; recorded snapshots under `evidence/test-runs`. |

## 1. Problem (RCC P2-131r)

Session close requires every dismissal terminal, every visit `exited|cancelled`, every batch `closed`. After P2-131a a visit can exit only through a batch in `exit_authorized`/`clearing`. A visit with **no batch**, or in a batch that never exits, cannot reach a terminal state and **no route cancels a visit**. Example: a car visit was created, then every bound student was recorded `absent`, `bus` or `walker`. The session cannot close through product APIs.

## 2. Ruling for item 4 (BLOCKING): add a cancel transition; do not extend exit

**Chosen path: new `POST /visits/{visitId}/cancel` + new `POST /batches/{batchId}/discard`.** Domain `cancel` for visits already exists (no domain change). Batches need one new domain command `discard` (additive, no new state).

Why not extend `exit` to unbatched visits: `exit` means *a physical exit was confirmed* (`physicalExitConfirmed`). A visit whose students all ended non-car has no vehicle exit to confirm; recording one would be a false claim and would blur the audit meaning of `visit.exited`. Cancel says what happened (the visit will not complete) and is already in the domain machine (INV: domain owns transitions, ADR-004).

### 2.1 `POST /visits/{visitId}/cancel`

| Aspect | Rule |
|---|---|
| Role | `rcc_operator` (`RCC_OPS_ROLES`, same as visit exit). Others 403 `ROLE_DENIED`. |
| Body | `{ expectedVersion, reasonCode }`, strict allowlist. `reasonCode` is a **closed enum**: `all_students_non_car` \| `false_detection`. No free text. |
| Source states | `detected`, `needs_resolution`, `queued`, `assigned_to_batch`, `loading` (exactly the domain `cancel` edges). `pickup_resolved` is **not** cancellable (use exit). `exited`/`cancelled` -> 409 `INVALID_TRANSITION`. |
| Server verification of `reasonCode` | `all_students_non_car`: the visit has >= 1 bound student (union of `visit_student` and dismissals with this `visit_id`) and every one is `absent` or `dismissed_other_method`. `false_detection`: the visit has a recorded disassociation (`Visit.disassociated`) and every bound student is still `expected`. The client never asserts the fact; the server reads it. |
| Blockers (409 `INVALID_STATE`, `details.blockers`) | Batch-level: `batch_held` (P2-131a5: the visit is a member of a batch in state `held`; whole cancel refused, nothing written, no partial unbind). Any bound student with: `student_held`, `physical_handoff_recorded` (`handed_over`), `release_committed` (state `release_authorized`, dismissal `release_commit_id`, or any reservation with a commit), `release_reservation_live` (reservation for the student in this session, no commit, `expires_at` in the future), `staging_in_progress` (`staging_requested`/`staging_acknowledged`/`ready_for_pickup`), `student_not_non_car` (reason `all_students_non_car` and the student is not absent/other-method). Visit-level: `not_disassociated` (`false_detection`). **All** applicable blockers are listed (enum order, then `studentId`), ids and closed codes only, never truncated. The blocker list says exactly what blocks. |
| Check order | 400 / 413; 403 `CROSS_SCHOOL_DENIED`; 403 `ROLE_DENIED`; 400 `IDEMPOTENCY_KEY_MISSING`; replay (409 `IDEMPOTENCY_KEY_REUSE` / stored); 422 `VALIDATION` (unknown key, bad enum, `expectedVersion`); 404 `VISIT_NOT_FOUND`; 409 `SESSION_CLOSED`/`SESSION_NOT_ACTIVE`; 409 `VERSION_CONFLICT`; 409 `INVALID_TRANSITION`; 409 `INVALID_STATE` + blockers; in transaction: per-student `lockStudentRelease` (ascending `studentId`), re-read, re-check blockers, CAS -> 409 `STALE_VERSION`/`INVALID_TRANSITION`. **No new error codes.** |
| Effects | Visit `cancelled`, version + 1. For `false_detection` only: each bound dismissal still `expected` is unbound (`visit_id` NULL, version + 1, CAS) so it can bind a later visit. For `all_students_non_car` dismissals are untouched. `batch_visit` row kept. Audit + outbox `visit.cancelled` (reason = `reasonCode`), same transaction. |
| Never | Release a student, clear a hold, resolve a case, grant guardian authority, write a signal, touch a reservation/delegation/party/verification. |
| Idempotency | `Idempotency-Key` required; same key + same body replays the stored 200; same key + different body 409 `IDEMPOTENCY_KEY_REUSE`; no audit/outbox on replay. |

**Students that ended non-car after the visit was created** (absent, bus, walker): once every bound student is `absent`/`dismissed_other_method`, `all_students_non_car` cancels the visit. Because absent/other-method already refuse car pickup (decision 15), no live path can use the visit.

**Held:** a visit with a held student is never cancellable (`student_held`), even if every other student is non-car. A visit that is a member of a `held` batch is also never cancellable (`batch_held`), even if every bound student is absent/bus/walker and none is held (P2-131a5; RCC `NOT_OFFERED` is correct). **Handoff in progress:** staging states, a live reservation, a commit and a handed-over student always block; the reservation blocker self-clears when the reservation expires.

### 2.2 `POST /batches/{batchId}/discard`

Needed because a batch that never reaches `exit_authorized` cannot be closed (`close` needs `clearing`, and `begin-clearing` needs `exit_authorized`). Role `rcc_operator`; body `{ expectedVersion }`; source `forming|locked|staging|loading|release_ready` (**P2-131a5:** `held` is **not** a source; 409 `INVALID_TRANSITION`, same as `exit_authorized` / `clearing` / `closed`; Q-A1 / Q-VC2 fail-closed — no terminal path, session stays unclosable, no force-close); every member visit must be `cancelled` (or no members) else 409 `RECONCILIATION_INCOMPLETE` with `details`; effect batch `closed`; audit/outbox `batch.discarded` (reason `all_member_visits_cancelled`). No `physicalExitConfirmed`: nothing physical is claimed. Domain: add command `discard` -> `closed` with ctx guard `allMemberVisitsCancelled` (Backend, ADR-004). A disassociated visit cannot be a batch member (`resolve` precedes `assign_batch`, and batch create refuses it), so `VISIT_DISASSOCIATED` is not part of discard.

### 2.3 Policy that needs Chandra (OPEN, fail-closed)

- **Q-VC1 (OPEN).** May staff cancel a visit whose students are still `expected` because the pickup was *abandoned* (parent left, never arrived, vehicle gone)? That decides abandonment while a parent might still be on site, which is custody/policy authority nobody has granted. **Fail-closed default (as contracted):** not allowed. The only cancel reasons are the two server-verifiable ones. Staff must first record each student's disposition (absent, bus, walker, or the existing hold) and then cancel.
- **Q-VC2 (OPEN).** Residual deadlock: a `pickup_resolved` visit in a batch that is `held` (or a batch mixing a cancelled and a still-live visit) has no terminal path: exit needs `exit_authorized`/`clearing`, discard needs all members cancelled, the domain has no `held` -> exit edge. Not solved here (needs the held-batch resolution workflow, which no decision defines). Fail-closed: the session stays unclosable and `RECONCILIATION_INCOMPLETE.details` names the batch and visit. Behaviour of lock/stage/authorize-exit with a `cancelled` member is **UNVERIFIED** (not read in depth).

## 3. Item 2: `RECONCILIATION_INCOMPLETE.details` (done, cheap, additive, optional)

`ReconciliationIncompleteError` (ErrorBody + optional closed `details`): `remainingCount`, `remainingVisits[]` `{visitId, state, version, batchId|null, blockingCode}`, `remainingBatches[]` `{batchId, state, version, blockingCode}`. Blocking codes are closed enums: visits `hold_resolution_required` (member of a `held` batch; P2-131a5; takes precedence), `exit_required` (`pickup_resolved`, not in a held batch) / `cancel_or_complete_required` (all earlier states, not in a held batch); batches `begin_clearing_required` (`exit_authorized`), `close_required` (`clearing`), `discard_or_complete_required` (forming, locked, staging, loading, release_ready), `hold_resolution_required` (`held`; P2-131a5 — not a discard source). Ordered by id (UTF-16), never truncated, `remainingCount` = visits + batches. **No** student ids/names, plate, vehicle/family ids or free text. Visible only to the caller of the route that already can read the same rows (school_admin for session close, rcc_operator for batch routes). On batch routes, `remainingBatches` may be empty. Session close's 409 `oneOf` gains the third branch; the plain branch now excludes both detail-bearing codes. A server that omits `details` still conforms (legacy fixture).

## 4. Item 3: frozen snapshot item shapes

`SessionSnapshot.visits[]` = shared `Visit` (closed). `SessionSnapshot.batches[]` = new `BatchRow` (closed; same members as `BatchTransitionResponse`, `visitIds` ordered by `batch_visit.ordinal`). Read at `9d47b32c`: `snapshotService` serialises visits through `visitService.toDto` and batches through `batchService.toDto`; keys match. **Drift: none by key.** Checked against the 51 recorded snapshots under `evidence/test-runs` (66 visits, 24 batches): 0 violations; recorded states are only `queued`/`assigned_to_batch` (visits) and `staging` (batches), so other states are checked by code reading, not by recorded values. Backend delta: **none required**; Backend must not add a key to either DTO without a contract change (`additionalProperties:false`). Note the contract test now fails a drifting snapshot.

## 5. Item 5: student label on dismissal rows (OPEN; kept out of the schema)

P2-121a Q-ID1 / Q-ID2 are **undecided** (`docs/architecture/P2-121a_RG016_NEXT_WAVE_PROPOSAL.md`, `docs/delivery/OPEN_DECISIONS.md`; not in any CHANDRA_DECISIONS file). The only as-built staff-visible name is `remainingStudents[].displayName` (from `student.display_name`) on the school_admin-only 409 `DISPOSITION_INCOMPLETE`, a refusal body, not a roster read. Reusing it on `DismissalRow` would expose a name to every role that reads dismissals (classroom staff, enhanced verifier, exception operator, RCC) and would in effect pick the label format. **Q-LBL1 (OPEN):** add a label to dismissal rows? **Fail-closed default:** no label; RCC keeps its client-side synthetic label (`apps/rcc` `studentLabel`) and the id. No schema change.

## 6. Backend P2-131c list

See `evidence/handoffs/TASK-P2-131a-architect.md` section 7.4.


## 7. P2-131a4 follow-up (Security `6638d10b`, Q-A10 / Q-A11)

- **C-VC1 / 4.1:** roster, close and the RCC unresolved list are driven by `student_dismissal`. Leftover `visit_student` rows and `Visit.studentIds` on a cancelled visit are historical and do not hide an `expected` student or count them as reconciled.
- **C-VC2 / 4.2:** `false_detection` with any bound student not still `expected` is 409 `INVALID_STATE` / `student_not_expected`. The whole cancel is refused; there is no partial unbind.
- **C-VC3 / 4.3 / Q-A11:** discard re-reads membership and re-checks `allMemberVisitsCancelled` inside the write transaction.
- **Q-A10c:** unbind attribution is `studentCount` + `unboundDismissalCount` on the single `visit.cancelled` audit/event; no per-row dismissal audit.
- **Q-A1** is Q-VC2, still OPEN, fail-closed.

## 8. P2-131a5 — held batch is not a discard or cancel path (Thu 2026-12-03, 8:19 PM CT)

Coordinator, folding RCC P2-131r round 3 (`ebeb001f`, built against `d3c97391`): RCC does not offer discard of a held batch, or cancel of a visit inside a held batch, and shows `NOT_OFFERED`. That is **correct**. The earlier contract listed `held` as a discard source; that inconsistency is removed fail-closed.

- `POST /batches/{batchId}/discard`: source states are `forming|locked|staging|loading|release_ready` only. `held` → 409 `INVALID_TRANSITION` (same code as every other non-source batch state). Nothing is written. The hold is unchanged.
- `POST /visits/{visitId}/cancel`: a visit in `assigned_to_batch` / `loading` (valid source states) whose batch is `held` is refused 409 `INVALID_STATE` / `batch_held`. A held student was already refused (`student_held`). Whole cancel refused; no partial unbind.
- **Q-A1 / Q-VC2 stay OPEN.** No terminal path for a held batch; the session stays unclosable; no force-close. Session-close `RECONCILIATION_INCOMPLETE.details` uses `hold_resolution_required` for a held batch and for visits in it (not `discard_or_complete_required`).
