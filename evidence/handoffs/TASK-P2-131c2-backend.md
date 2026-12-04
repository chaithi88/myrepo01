# TASK-P2-131c2 Backend — visit cancel, batch discard, disposition revert, P2-131a5 held fail-closed

Date: 2026-12-03 America/Chicago (UTC-6)
Branch: `task/P2-131c2-cancel-discard`
Worktree: `/workspace/rideguard-wt-backend-P2-131c2`
Local merge into main: **not done**.

## Ancestry

- Prior P2-131b/c tip (held, not merged): `211b90bc`
- First merge of main into this branch (through `d3c97391` / P2-131a4b): `1d8d1ff4`
- Merge of P2-131a5 contracts (`09e297d4`) and access-matrix notes (`6f2feaf2`): `412fd2f5`
- Implementation + evidence tip: `1c4cf3c2` (`1c4cf3c24d14c8e13bed406e3243b35e230b86fb`). See SUMMARY.txt

Contains `211b90bc`, `d3c97391`, `2d316873`, `09e297d4`, `6f2feaf2`, and Security matrix commits `1be85651` / `dc8a3371`. Those matrix files were not edited on this branch.

## Contract

Implemented exactly as contracted from `evidence/handoffs/TASK-P2-131a-architect.md` §7.4 (cancel/discard), §10.1 (Q1–Q3 / Q-A1..Q-A11, with §11.1 amending revert), and §12 / P2-131a5 (held batch is not a discard or cancel path). Chandra approved Q1, Q2 and Q3 at 7:47 PM CT, local synthetic only, so Q1 and Q2 are in scope. Q-A1 / Q-VC2 stay **OPEN**: no terminal path for a held batch and no force-close.

No contract or OpenAPI edits. No access-matrix edits. `services/edge` was not touched (Q-A9: no edge disposition / cancel / discard / revert writer).

## Product

1. **Record paths.** `DISPOSITION_RECORD_ROLES` = `classroom_staff`, `school_admin`. Closed staff reason codes: `parent_contacted_school`, `school_record`, `classroom_report`, `other_documented`. Required for `school_admin` (missing → 422 `VALIDATION`); optional for `classroom_staff`. `school_admin` skips the assigned-classroom check but stays school-scoped. Check precedence unchanged (state before plan). Mark-absent does not clear `visit_id`. Audit includes `actorRole` and `staffReasonCode`.

2. **Revert.** `POST /v1/dismissals/:dismissalId/revert`, `school_admin` only (`DISPOSITION_REVERT_ROLES`). Body `{expectedVersion, reasonCode}` with `recorded_in_error` | `plan_changed`. Sources: `absent`, or `dismissed_other_method` with bus/walker only. `held`, `retained`, `handed_over` → 409 `INVALID_TRANSITION`. Live visit binding → 409 `INVALID_STATE` / `visit_binding_live`. Success always sets `visit_id` NULL and clears `other_method`. Any same-school-date reservation, commit, handover, authorize-release or QR-validate row, in any status (including expired, invalidated or consumed), is 409 `INVALID_STATE` with `release_reservation_exists` and/or `qr_presentation_validated`. Those rows are never invalidated or deleted (Q-A4). INV-REVERT-1: a revert never touches `hold_*`, `retain_*` or `release_commit_id`, never binds a visit, and never emits a signal. Audit `dismissal.disposition_reverted` in the same transaction, gated on `changes===1`, via `rawAudit` with R-RAW-2 pins. No Q-C10 extras. Session must be open or reopened.

3. **Cancel.** `POST /v1/visits/:visitId/cancel`, `rcc_operator`, `{expectedVersion, reasonCode}`, idempotency. S1: `visit_student` / `Visit.studentIds` stay historical; close, unresolved, and roster are driven by `student_dismissal` only. S2: `false_detection` uses `student_not_expected` and refuses the whole cancel (no partial unbind). P2-131a5: a visit whose batch is `held` adds `{code:'batch_held'}` (no `studentId`). All applicable blockers are returned in enum order (`student_held`, then `batch_held`, then the rest). Zero writes and no partial unbind when any blocker applies, including the `false_detection` / `student_not_expected` path. Unbatched cancel is unchanged.

4. **Discard.** `POST /v1/batches/:batchId/discard`, `rcc_operator`, `{expectedVersion}` only. Sources: `forming|locked|staging|loading|release_ready`. P2-131a5: `held` is **not** a source — 409 `INVALID_TRANSITION` even when every member visit is cancelled, checked with the other source-state refusals and before `RECONCILIATION_INCOMPLETE`. Zero writes, no audit, no outbox; the batch stays `held`. Domain `batch.ts` has `held: { resume_forming: 'forming' }` only. S3: lock batch + member visits `FOR UPDATE` (not sql.js), re-check cancelled inside the transaction, then CAS.

5. **Session close details.** `RECONCILIATION_INCOMPLETE.details` use `hold_resolution_required` for a remaining batch in state `held` and for member visits of a held batch (takes precedence over `exit_required` / `cancel_or_complete_required` / `discard_or_complete_required`). No force-close.

6. **Q-A3.** Driver-verification, QR validate, presentation mint/renew (session looked up by `grant.school_date`), and guardian-arrival return 409 `STUDENT_UNAVAILABLE` for an unavailable student, with no writes (all 3 drivers).

7. **Migration 0020.** `ADD CONSTRAINT` is idempotent in the 0018/0019 `pg_constraint` style. sql.js cannot `ADD CONSTRAINT`; column CHECKs live in its schema, including `other_method IS NULL OR visit_id IS NULL` (Q-A5). Existing writers satisfy it (mark-absent keeps `visit_id`; `other_method` is only set on `dismissed_other_method`).

## Coverage

`services/cloud-api/test/p2-131c2-cancel-discard-revert.test.ts` (13 tests × sql.js+PGlite, 14 on TCP pg including the S3 race) plus the existing `p2-131bc-dispositions-exit-close.test.ts` (Q1 expectation updated: missing admin `reasonCode` is 422 `VALIDATION`, not 403). Domain unit tests in `tests/state-machine/` cover every discard source/target pair, including `held` + `discard` → `INVALID_TRANSITION` even when `allMemberVisitsCancelled` is true, and every `revert_disposition` pair.

P2-131a5 tests (all 3 drivers): discard of a held batch whose members are all cancelled is 409 and the batch stays held (zero writes); forming discard remains 200; cancel of `assigned_to_batch` and `loading` members of a held batch is 409 `batch_held` with nothing changed; both blockers list `student_held` then `batch_held`; unbatched cancel is unchanged; session close with a held batch is 409 `RECONCILIATION_INCOMPLETE` with `hold_resolution_required` on the batch and member visits; reopen of the still-open session does not discard or cancel.

## Verification

See `evidence/test-runs/2026-12-03-P2-131c2-backend/SUMMARY.txt`.

## Local merge

Not done. Unmodified Security probes are not fully green: known-open findings are unchanged, and the three start-row / new-emitter collisions (`s5-au3`, `s6-nf24` D, `s6-rraw` S) remain. Security is already ruling on those collisions from `211b90bc`. This branch also still has them after P2-131a5.

## Re-verify after P2-131a5b contracts pin (8:45 PM CT)

Merged local main (`323c3fd6` / tip `8cb8bb10`) into this branch as `b4b1be1d` at 8:46 PM CST (merge, no rebase, no push). Main brought the retargeted domain-discard pin in `packages/contracts/scripts/validate-schemas.mjs`, plus QA plan/scaffold/evidence. It did not change `packages/domain` or `services/cloud-api`, so no extra cloud-api files were run.

`npm ci` 8:46:24–8:46:32 PM CST, 1078 packages, EXIT 0.

- contracts `validate-schemas.mjs`: 303 passed, 0 failed, 8:46:37–8:46:38 PM CST
- domain: 55 tests, 55 pass, 0 fail, 0 skipped, 8:46:38–8:46:39 PM CST
- tsc domain + cloud-api `--noEmit`: EXIT 0, 8:46:39–8:46:42 PM CST
- targeted 131bc + c2 canary on sql.js and PGlite only: 48 tests, 48 pass, 0 fail, 0 skipped, 8:46:42–8:46:47 PM CST

Local merge into main remains **not done**. Credential scan of this re-verify evidence: 0 hits. Times are America/Chicago (CST).
