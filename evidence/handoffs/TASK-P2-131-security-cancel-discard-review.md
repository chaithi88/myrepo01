# TASK-P2-131a3 — RG Security review of access-matrix.csv in 296ffa27

Local synthetic only. No production claims. SEC-004 and RG-016 stay OPEN. Production stays NO-GO.
America/Chicago (CT, UTC-6), Thu 2026-12-03, ~7:47 PM CT.
Worktree `/workspace/rideguard-wt-security-p2131-cancel-discard`, branch `task/P2-131-security-cancel-discard-review`, created with `git worktree add` from `/workspace/rideguard` at local main `d19d2222` (contains `296ffa27`, merge of P2-131a3 contracts).
No product code changed. No amend of `docs/security/access-matrix.csv`. No push, no merge to main. Ports 5432 / demo ports / other agents' worktrees untouched. Commit identity via env vars only; no `git config`.
Did not edit `docs/security/P2-131s-recheck-plan.md` (being written on `task/P2-131s-security-prep`).

Reviewed: `git show 296ffa27` (Author: RG Coordinator; docs-only; `docs/security/access-matrix.csv` +4). Merge `d19d2222` (parents `a386f05a` + `b2ceb2f3`). Contracts/docs read: `docs/architecture/P2-131a3_RECONCILIATION_GAPS.md`, ADR-014 P2-131a3 notes R5–R8 in `docs/architecture/DECISIONS.md`, `docs/architecture/P2-131a_DISPOSITIONS_VISIT_EXIT_BATCH_CLOSE.md` (unchanged in this merge; session-close preconditions reused), `packages/contracts/openapi/openapi.yaml` `/visits/{visitId}/cancel` and `/batches/{batchId}/discard`, event schemas `visit-cancelled` / `batch-discarded`, `packages/contracts/audit/audit-events.p2-131a3.json`, Architect handoff `evidence/handoffs/TASK-P2-131a-architect.md` §7. Authority t529u treated as reported by Coordinator (not independently verified). Code cross-check at `d19d2222` (as-built close and role gates; cancel/discard routes are not built on this SHA).

Prior P2-131 matrix ACCEPT of `384e3249` remains on `task/P2-131-security-access-matrix-review` (tip `8060a729`); this review does not reopen that ruling.

## Verdict: ACCEPT with conditions for 131b/c

The four new rows are least-privilege, match the P2-131a3 contract, and do not grant more than `rcc_operator` on an assigned session. Neither route is specified to release a student, clear a hold, resolve a case, or grant or revoke authority. `false_detection` unbinding, as contracted, returns bound students to `expected` with `visit_id` NULL; it does not mark them dismissed or satisfy session close. No existing row was removed or weakened. The P2-131a3 validator check that pins these four tuples can stay as written. No matrix amend and no Architect rewrite of these rows is required.

This is a matrix/docs acceptance only, with implementation/contract conditions for Backend P2-131c (and two Architect clarifications that do not block the matrix). It is not a demo GO, not a production GO, and not the P2-131s implementation recheck.

## 1. Row-by-row (296ffa27, matrix lines 58–61)

Header unchanged: `role,action,school_tenant_scope,allowed,enforcement,notes_spec_refs`.
61 lines (60 data + header), trailing newline; every row has exactly 6 columns under both naive `split(',')` (what the P2-131a3 validator uses) and `csv.reader`. New notes contain no commas.
`allowed` values remain `yes` / `no` / `conditional` only (32 / 26 / 2). The four new rows use `yes` or `no`. No new duplicate `(role, action)` keys. Pre-existing duplicates (`guardian,create_revoke_delegation`, `guardian,cross_family_read`, `temporary_delegate,staff_operational_commands`) are unchanged and out of scope.

No `POST /visits/:id/cancel` or `POST /batches/:id/discard` route exists in `services/cloud-api/src/routes/register.ts` at `d19d2222` (visit/batch routes stop at resolve, guardian-arrival/takeover, driver-verifications, lock, stage, authorize-exit, hold, reserve-release). Domain `cancel` already exists on visits; batch `discard` is specified as a new command, not built here. `specified-not-built` on the yes-rows and `API-required` on the denials is correct. Role catalogue in `services/cloud-api/src/auth/roles.ts:5-14`; `RCC_OPS_ROLES` at `:37` is `[Roles.rccOperator]` only. Teacher maps to `classroom_staff`. `SESSION_CLOSE_ROLES` (`:24-28`) remains school_admin only; these rows do not touch session close/reopen.

| Line | role | action | scope | allowed | Ruling |
|---|---|---|---|---|---|
| 58 | `rcc_operator` | `cancel_visit` | `assigned_session` | yes | Contract §2.1 / OpenAPI `cancelVisit` (openapi.yaml:5588-5655) / ADR-014 R5: `rcc_operator` / `RCC_OPS_ROLES` only. Closed `reasonCode` `all_students_non_car\|false_detection`, server-verified (client never asserts the fact). Refuses held / commit / live reservation / handoff / staging (and `not_disassociated` / `student_not_non_car`). Never releases or clears. Scope matches existing RCC visit/batch yes-rows. Enforcement `specified-not-built` is accurate. |
| 59 | `pickup_staff` | `cancel_visit` | session | no | Contract: all non-RCC roles 403 `ROLE_DENIED`. Representative denial, same style as `pickup_staff,confirm_visit_exit`. Hold/retain (`DISMISSAL_HOLD_RETAIN_ROLES` roles.ts:52-55) is unchanged. |
| 60 | `rcc_operator` | `discard_batch` | `assigned_session` | yes | Contract §2.2 / OpenAPI `discardBatch` (openapi.yaml:5714-5747): `rcc_operator` only; allowed only when every member visit is `cancelled` (or no members), else 409 `RECONCILIATION_INCOMPLETE` with `details`. No `physicalExitConfirmed`; nothing physical is claimed; no visit/dismissal/reservation/hold change. |
| 61 | `school_admin` | `discard_batch` | school | no | Contract: RCC only; school_admin closes the *session* via the existing route, not batches. No admin discard escalation. Mirrors the accepted P2-131a `school_admin,batch_begin_clearing_close,no` row. |

Check order on both routes includes 403 `CROSS_SCHOOL_DENIED` before `ROLE_DENIED`. Existing `any_authenticated,cross_school_resource_access,other_school,no` is unchanged. Assigned-session scope is the same convention as `confirm_visit_exit` / `batch_begin_clearing_close` (school-scoped resource access plus RCC role; no separate session-assignment table in as-built cloud-api).

### Implicit denials (representative, not exhaustive)

Same style as the rest of the matrix and the prior ACCEPT of `384e3249`. Contract and Architect handoff §7.4 item 9 also deny `school_admin`, `classroom_staff`, `enhanced_verifier`, `exception_operator`, and parent roles on both routes (403 `ROLE_DENIED`). Those denials are implicit (no yes-row). The validator only pins `pickup_staff,cancel_visit,no` and `school_admin,discard_batch,no`. Adding the extra explicit nos would not change the least-privilege reading and is not required to keep the validator passing. Parents, delegates and drivers have no grant and are covered by the existing staff-command denials plus the implicit rule.

## 2. Side effects: neither route releases, clears, resolves, or grants authority

Specified consistently in the design note, OpenAPI effects, ADR-014 R5, event payloads, and the audit catalog:

- Cancel **never** releases a student, clears a hold, resolves a case, grants guardian authority, writes a signal, or touches a reservation, delegation, party or verification (P2-131a3 §2.1 Never; openapi.yaml:5650-5652).
- For `all_students_non_car`, dismissals are **untouched**.
- For `false_detection` only, each bound dismissal still `expected` is unbound (`visit_id` NULL, version + 1, CAS `changes === 1`) so it can bind a later visit. State stays `expected`.
- Discard moves the batch to `closed` only. No visit, dismissal, reservation or hold change; no signal; no `physicalExitConfirmed` (openapi.yaml:5744-5747). Domain command `discard` is additive, no new state.
- Event schemas require `releasesStudent`, `clearsHolds`, `resolvesCases`, `grantsGuardianAuthority`, `writesSignalState` all `const: false`. Negative fixture `visit-cancelled.releases-student.invalid.payload.json` is rejected. `studentIds` on the cancel event is also rejected (`visit-cancelled.student-ids.invalid.payload.json`).
- Audit catalog (`audit-events.p2-131a3.json`): `sameTransactionAsStateChange: true`, `refusalsAudited: false`, `replaysAudited: false`, `changedRowsRequired: 1`, `freeTextReason: false`, shared denylist with P2-131a. Invariant: "a refused cancel or discard writes no audit and no outbox (Q-C OPEN)".

## 3. Abuse-case analysis: `false_detection` unbinding and custody tracking

**Question:** can `false_detection` unbinding drop a student who is still expected out of custody tracking?

**Contracted answer: no, if 131c implements the specified effects.** The dismissal row is the custody record (P2-131a R2 / INV-01: one `student_dismissal` per student per session, provisioned at start). Unbind clears `visit_id` only and leaves `state = expected`. Session close is unchanged and still requires every dismissal terminal (`handed_over` / `dismissed_other_method` / `absent` / `held`) else 409 `DISPOSITION_INCOMPLETE` (P2-131a §2.6; as-built `sessionService.ts:194-199` and `:523-532`). `expected` is explicitly non-terminal (`sessionService.ts:201-207`). A cancelled visit satisfies the *visit* close check (`exited|cancelled`); it does not satisfy the *student* close check.

| Question | Finding | Matrix vs 131s |
|---|---|---|
| After cancel, does each bound student go back to expected/unassigned, still on the roster, still blocking session close? | **Yes, as specified** for `false_detection`: `visit_id` NULL, state `expected`, can bind a later visit (R2 bind rule). For `all_students_non_car`, students are already terminal (`absent` / `dismissed_other_method`) and stay that way (untouched). Session close still sees the dismissal row. | Does not block the matrix. P2-131s must prove roster / snapshot dismissals / RCC unresolved list still show the unbound `expected` students. |
| Could the student vanish, be marked dismissed, or count as reconciled? | **Not by the contracted dismissal write.** Risk is display/join inconsistency if `visit_student` is left in place (Visit.studentIds is read from `visit_student` in as-built `visitService.ts:69,81`) while `student_dismissal.visit_id` is null. Architect handoff §7.6 already notes possible disagreement; §7.4 item 4 unbinds dismissals only and does not mention deleting `visit_student`. A cancelled visit is visit-reconciled; the student must not be treated as disposition-reconciled because of leftover `visit_student` rows. | **Condition for 131c (Medium, does not block the matrix).** See §4.1. |
| Can cancel + discard clear a batch with students still unaccounted for? | **Yes, and that is intended** for the *batch*: discard requires only that every member visit is `cancelled`, not that every student is terminal. After `false_detection`, the batch can be discarded while students remain `expected`. **Session close must still refuse** (`DISPOSITION_INCOMPLETE`) until those students have a terminal disposition. This is not a close bypass if close preconditions are unchanged (P2-131a §2.6: no change to close preconditions). | P2-131s must prove: discard succeeds; session close still 409 until dispositions are recorded; then close can succeed via product APIs only. |
| Cancel race with reserve/commit or a teacher disposition (TOCTOU)? | **Specified for cancel:** check order ends with in-transaction `lockStudentRelease` (ascending `studentId`), re-read, re-check blockers, CAS → 409 `STALE_VERSION` / `INVALID_TRANSITION` (openapi.yaml:5640-5642; design §2.1; handoff §7.4 items 3–4). Live reservation, commit, staging, handoff and held always block; the reservation blocker self-clears when `expires_at` passes. | P2-131s concurrent probes. |
| Discard TOCTOU (new live member between check and write)? | Audit catalog `writtenWhen` and domain guard `allMemberVisitsCancelled` imply the membership check is in the same transaction as the CAS. OpenAPI check order lists `RECONCILIATION_INCOMPLETE` then "in-transaction CAS" and is slightly less explicit than cancel's re-read/re-check. Cancelled visits are terminal (cannot be un-cancelled), but a `forming` batch could gain a member if membership is not re-checked under the same CAS. | **Condition for 131c (Low-Medium).** P2-131s probe. |
| Cancel after the session has closed? | **No.** Both routes: 409 `SESSION_CLOSED` / `SESSION_NOT_ACTIVE` (openapi.yaml:5637-5638, 5739-5740). | P2-131s. |
| Can a cancelled visit be replayed with idempotency so it hides a later binding? | **Specified not to re-apply.** `Idempotency-Key` required; same key + same body replays the stored 200 with no audit/outbox and no second unbind; same key + different body 409 `IDEMPOTENCY_KEY_REUSE`. A later `cancel` on the already-cancelled visit (new key) is 409 `INVALID_TRANSITION`. After `false_detection`, the unbound `expected` row can bind a *new* visit (R2); a replay of the original key must not unbind that new visit. | P2-131s must prove no second unbind and that the later binding remains. |
| Is `all_students_non_car` checked against actual dismissal methods, or a free claim? | **Server-verified, not a free claim.** Visit must have >= 1 bound student (union of `visit_student` and dismissals with this `visit_id`) and every one is `absent` or `dismissed_other_method`. Otherwise 409 `INVALID_STATE` / `student_not_non_car`. "The client never asserts the fact; the server reads it." | P2-131s. |
| `reasonCode` only the enum, no free text (C9 / NF-28)? | **Yes.** Closed enum only. `VisitCancelRequest` is `additionalProperties: false`. Fixtures reject free-text `reason`, `plate`, unknown `abandoned`, and missing `reasonCode`. Discard body has no reason field (server constant `all_member_visits_cancelled`). Audit/events: no free text, no student ids/names/plate. Blocker details: closed codes + `studentId` only. `RECONCILIATION_INCOMPLETE.details`: no student ids/names, plate, vehicle/family ids or free text. Chandra's open C9 and NF-28 decisions are untouched. | P2-131s still probe exposure on the live routes. |
| Audited, same transaction, only when exactly one row changed, refusals not audited? | **Yes, as catalogued.** `insertSuccessAuditEvent` + outbox after CAS `changes === 1`, same transaction; refusals and replays write none (Q-C OPEN, fail-closed same as P2-131a). | P2-131s. |

Q-VC1 (OPEN, fail-closed): staff may not cancel a visit whose students are still `expected` because the pickup was abandoned. The matrix correctly does not add a third reason. Q-VC2 (OPEN, fail-closed) and Q-LBL1 are unchanged and out of this matrix edit.

## 4. Conditions for Architect / Backend (do not block this matrix ACCEPT)

These are required contract or implementation constraints. They are **not** reasons to AMEND or REJECT the four rows.

### 4.1 `visit_student` after `false_detection` unbind — Medium — 131c constraint (Architect may tighten the write-up)

**Gap:** Cancel unbinds `student_dismissal.visit_id` but does not say whether `visit_student` rows are deleted. As-built `toDto` fills `Visit.studentIds` from `visit_student`. Architect §7.6 already flags possible disagreement.

**Required for 131c:** custody tracking and session close continue to use the dismissal row (`expected`, `visit_id` NULL). Leftover `visit_student` / historical `studentIds` on the cancelled visit must not hide the student from the roster or RCC unresolved list, must not count the student as dismissed or reconciled, and must not block a later bind of that same `expected` row to a new visit. Either delete (or equivalent-clear) those `visit_student` rows in the same cancel transaction, or explicitly document them as historical on a cancelled visit and keep all roster/close/unresolved queries on `student_dismissal`. **Does not block the matrix.**

### 4.2 `false_detection` when a bound student is not still `expected` — Medium — Architect clarification, then 131c

**Gap:** Server verification requires every bound student still `expected`. The always-blockers cover held, handed_over, committed, live reservation, and staging, but not `absent` / `dismissed_other_method` (those are success states for the *other* reason). There is no closed blocker such as `student_not_expected`. Effects language ("unbind each bound dismissal still expected") must not be implemented as a partial unbind that leaves a mixed visit cancelled.

**Required:** refuse the whole cancel with 409 `INVALID_STATE` and a closed blocker already in the enum, or an Architect-specified closed addition if one is truly needed (P2-131a3 said no new *error codes*; a new blocker value would be a contract change). Write nothing. **Does not block the matrix.**

### 4.3 Discard in-transaction membership re-check — Low-Medium — 131c

Re-check "every member visit is `cancelled` (or no members)" inside the write transaction (domain guard `allMemberVisitsCancelled` + CAS), not only before it, so a newly added live member cannot be discarded. **Does not block the matrix.**

### 4.4 When routes land, enforcement labels

When Backend 131c lands, move the two yes-rows from `specified-not-built` to `API-enforced` and the two denials from `API-required` to `API-enforced` as part of P2-131s — not in this commit.

## 5. Validator

`packages/contracts` `node ./scripts/validate-schemas.mjs` at this worktree: **passed=285 failed=0**.
Deps (`ajv`, `ajv-formats`, `js-yaml`) were symlinked read-only from `/workspace/rideguard-wt-architect-p131a3/node_modules` (no RG Security worktree has these modules; this is the same method as the prior review, which used `rideguard-wt-architect-p131a`). Symlinks were removed afterwards. No `npm install`. No leftover `node_modules` in this worktree.

This includes the P2-131a block (still 272-era checks plus prior assertions) and the new P2-131a3 block, including `audit catalog: same P2-131a conventions…` which asserts the four access-matrix tuples:

- `(rcc_operator, cancel_visit, yes)`
- `(pickup_staff, cancel_visit, no)`
- `(rcc_operator, discard_batch, yes)`
- `(school_admin, discard_batch, no)`

and that `rcc_operator,close_reopen_session` is not `yes`.

## 6. Did the edit remove or weaken any existing row?

No. `296ffa27` is a four-line append only. Every pre-existing row, including every denial and the accepted line-4 split plus P2-131a rows from `384e3249`, is byte-identical.

## 7. P2-131s probes to add for these two routes

Do not edit `docs/security/P2-131s-recheck-plan.md` from this branch. The plan author should add at least:

1. **Role / school isolation.** `rcc_operator` on an assigned (same-school) session: 200 on both routes when preconditions hold. `school_admin`, `classroom_staff`, `pickup_staff`, `enhanced_verifier`, `exception_operator`, `guardian` (and parent session), temporary delegate, driver / `device_adapter`: 403 `ROLE_DENIED` on both. Cross-school actor or resource: 403 `CROSS_SCHOOL_DENIED`. No grant of session close/reopen to RCC.
2. **Closed `reasonCode` (C9 / NF-28).** Free-text `reason`, extra keys (`plate`, `evidenceReference`), unknown `abandoned`, missing `reasonCode`: 422 `VALIDATION`. Discard body rejects `physicalExitConfirmed` and any reason field. Error, audit and event bodies contain no free text, names, plate, or student ids (blocker `studentId` and closed codes only).
3. **`all_students_non_car` is server-verified.** Success only when >= 1 bound student and every one is `absent` or `dismissed_other_method`; dismissals remain untouched. A still-`expected` (or mixed) bound student: 409 `INVALID_STATE` / `student_not_non_car`. Client cannot force success by sending the enum alone.
4. **`false_detection` is server-verified.** Requires a recorded disassociation; else `not_disassociated`. Every bound student still `expected`. Unbind: `visit_id` NULL, state stays `expected`, version + 1, CAS `changes === 1`. A later car visit can bind that row (R2). Mixed non-expected bound student: refuse the whole cancel (condition 4.2), no partial unbind.
5. **Custody tracking after unbind (abuse case).** After `false_detection` cancel, each previously bound student: still present as an `expected` dismissal on the session roster and in the session snapshot; still listed in the RCC unresolved / incomplete set; not marked dismissed; not counted as visit-exit reconciled for close purposes; `DISPOSITION_INCOMPLETE` still names them. Leftover `visit_student` must not hide them (condition 4.1).
6. **Cancel + discard must not close a session with unaccounted students.** All member visits cancelled + discard → batch `closed`, but if students remain `expected`, session close is 409 `DISPOSITION_INCOMPLETE`. After those students are given a terminal disposition (or a new visit completes the car path), session close can succeed through product APIs only (the P2-131r gap closed). No SQL back door.
7. **Blockers, complete and ordered.** Each of `student_held`, `physical_handoff_recorded`, `release_committed`, `release_reservation_live`, `staging_in_progress`, `student_not_non_car`, `not_disassociated` alone and combined; all applicable listed, enum order then `studentId`, never truncated; nothing written; no audit/outbox. Expired reservation clears `release_reservation_live`. Held student blocks even if every other bound student is non-car.
8. **TOCTOU / CAS.** Concurrent reserve or commit vs cancel; concurrent teacher mark-absent / bus / walker vs cancel: in-tx `lockStudentRelease` (ascending `studentId`), re-check, 409 `STALE_VERSION` / `INVALID_TRANSITION` / `INVALID_STATE` as specified; no lost update. Concurrent discard vs adding a live member: refuse (condition 4.3).
9. **Session lifecycle.** Cancel and discard on a closed session: 409 `SESSION_CLOSED`. Draft/ready: 409 `SESSION_NOT_ACTIVE`. Reopen does not revert cancel, discard, or unbind. `pickup_resolved` is not cancellable (409 `INVALID_TRANSITION`; use exit). `exit_authorized` / `clearing` / `closed` batches are not discardable.
10. **Idempotency vs later binding.** Same key + same body: stored 200, no new audit/outbox, no second unbind. Same key + different body: 409 `IDEMPOTENCY_KEY_REUSE`. After `false_detection` unbind and a *new* visit bind, replaying the original cancel key must leave the new binding intact. A new-key cancel of the already-cancelled visit: 409 `INVALID_TRANSITION`.
11. **Audit completeness.** Exactly one audit row and one outbox row per successful transition (`visit.cancelled` / `batch.discarded`), same transaction, `changes === 1`; none on refusal or replay; reasons are the closed enum / `all_member_visits_cancelled`; denylist holds; all effect flags false; no signal command.
12. **Never side effects.** After success, no release, hold-clear, case resolution, authority grant/revoke, reservation/delegation/party/verification write. Events with `releasesStudent: true` (or equivalent) must not be emitted.
13. **Q-VC1 fail-closed.** No abandonment / "parent left" reason; a resolved visit whose students are all still `expected` (and not a verified false detection) cannot be cancelled.

## Demo / production

SEC-004 stays OPEN. RG-016 stays OPEN. Production remains NO-GO. This review does not change the local synthetic demo GO/NO-GO. P2-131s will issue a new demo GO/NO-GO after Backend 131b/c and the apps land, including these two routes.

## Coordinator integration

Branch `task/P2-131-security-cancel-discard-review`, tip is this review-note commit. Not merged to main, not pushed. Please integrate locally with `--no-ff` when ready (same as the prior matrix review note). No Architect change is required for the four matrix rows or the P2-131a3 validator pin. Conditions in §4 should be routed to Architect (clarify 4.1–4.2 in the contract if desired) and to Backend as 131c constraints. Fold the §7 probes into P2-131s.
