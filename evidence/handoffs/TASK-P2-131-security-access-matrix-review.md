# TASK-P2-131 — RG Security review of access-matrix.csv in 384e3249

Local synthetic only. No production claims. SEC-004 and RG-016 stay OPEN.
America/Chicago (CT, UTC-6), Thu 2026-12-03, ~7:17 PM CT.
Worktree `/workspace/rideguard-wt-security-p2131-am-review`, branch `task/P2-131-security-access-matrix-review`, created from local main `d15d9b75` (contains `384e3249`).
No product code changed. No amend of `docs/security/access-matrix.csv`. No push, no merge to main, ports 5432 / demo ports untouched. Commit identity via env vars only; no `git config`.

Reviewed: `git show 384e3249` (Author: RG Coordinator; docs-only; `docs/security/access-matrix.csv` +14 / −1). Contract: `docs/architecture/P2-131a_DISPOSITIONS_VISIT_EXIT_BATCH_CLOSE.md` and ADR-014 in `docs/architecture/DECISIONS.md`. Authority t529u treated as reported by Coordinator (not independently verified). Code cross-check at `d15d9b75`.

## Verdict: ACCEPT

The line-4 split matches the running role gates. The ten P2-131a rows are least-privilege, fail-closed on Q1–Q3, and do not grant more than the contract. No existing row was removed in a way that weakens a denial or expands a grant. The P2-131a validator check that reads these rows can stay as written. Coordinator can integrate this note; no Architect change is required for the matrix or the validator.

This is a matrix/docs acceptance only. It is not a demo GO, not a production GO, and not the P2-131s implementation recheck (that still waits on Backend 131b/c and the apps).

## 1. Line-4 fix (create/start vs close/reopen) — ACCEPT

**Parent row (removed):** `school_admin,create_start_close_session,school,yes,API-enforced` with a note that `SESSION_MUTATION_ROLES` is `school_admin|rcc_operator`. That bundled close/reopen into the create/start set, omitted the already-enforced `rcc_operator` create/start grant, and could be read as allowing RCC close.

**Code at `d15d9b75` (all agree):**

| Gate | File:line | Members | Routes |
|---|---|---|---|
| `SESSION_MUTATION_ROLES` | `services/cloud-api/src/auth/roles.ts:19-22` | `school_admin`, `rcc_operator` | `POST /v1/sessions` `routes/register.ts:157`; `POST /v1/sessions/:sessionId/start` `register.ts:185` |
| `SESSION_CLOSE_ROLES` | `roles.ts:24-28` | `school_admin` only | `POST /v1/sessions/:sessionId/close` `register.ts:216`; `POST /v1/sessions/:sessionId/reopen` `register.ts:247` |
| Defense in depth | `sessionService.ts:267-271` `requireSchoolAdmin` | `school_admin` else 403 `ROLE_DENIED` | `closeSessionInTransaction` `sessionService.ts:459`; `reopenSessionInTransaction` `sessionService.ts:818` |

Create is school-scoped: `createSession` `sessionService.ts:56-58` throws 403 `CROSS_SCHOOL_DENIED` when `body.schoolId !== actor.schoolId`. Start/close/reopen SELECT/UPDATE with `school_id` / `tenant_id`.

**Replacement rows:**

| role | action | allowed | Ruling |
|---|---|---|---|
| `school_admin` | `create_start_session` | yes, API-enforced | Matches `SESSION_MUTATION_ROLES`. Close is correctly no longer in this set. |
| `rcc_operator` | `create_start_session` | yes, API-enforced | Documents the existing delegated-ops grant. Previously unlisted, not a new privilege. |
| `school_admin` | `close_reopen_session` | yes, API-enforced | Matches `SESSION_CLOSE_ROLES` and `requireSchoolAdmin`. P2-042 / RG-016 A2. |
| `rcc_operator` | `close_reopen_session` | no, API-enforced | Matches the code (403 `ROLE_DENIED`). The note that `exception_operator` is likewise denied is correct (`SESSION_CLOSE_ROLES` is `school_admin` only). |

`rcc_operator` may create/start but must not close or reopen. That is what the code already does, and it is security-conservative: close and reopen are reconciliation / exception-ack / reopen-reason operations, not delegated RCC ops. Enforcement `API-enforced` on the RCC close *denial* is accurate (the 403 is already in production code), unlike the not-yet-built P2-131 denials below.

## 2. P2-131a rows — ACCEPT

No mark-absent, dismiss-other-method, visit-exit, begin-clearing, or batch-close *routes* exist in `register.ts` at this SHA. Domain transitions and OpenAPI exist; product writers do not. `specified-not-built` on the yes-rows and `API-required` on the denials is correct. Staff role catalogue in `roles.ts:5-14`: `school_admin`, `rcc_operator`, `classroom_staff`, `pickup_staff`, `enhanced_verifier`, `exception_operator`, `device_adapter`, `guardian`. There is no `teacher` / `parent` / `delegate` / `driver` / `platform` role key; Teacher maps to `classroom_staff`, which the matrix uses.

| role | action | scope | allowed | Ruling |
|---|---|---|---|---|
| `classroom_staff` | `record_absent_disposition` | `assigned_students` | yes | Contract §2.1: assigned classroom only; others 403 `ROLE_DENIED` (Q1 fail-closed). Notes correctly say 403 `CLASSROOM_DENIED` off-assignment, never a release, and car pickup is blocked by `STUDENT_UNAVAILABLE`. |
| `classroom_staff` | `record_bus_walker_disposition` | `assigned_students` | yes | Contract §2.2 / PRD-009.3: `method` bus\|walker, no vehicle fields (422), plan missing/mismatch or bound visit → 409 `METHOD_MISMATCH` (Q3 fail-closed). Does not grant release, hold-clear, or authority. |
| `school_admin` | `record_student_disposition` | school | no | Q1 fail-closed. No escalation to admin write. |
| `rcc_operator` | `record_student_disposition` | session | no | Q1 fail-closed. Note that hold/retain is unchanged (item 10) is correct: `DISMISSAL_HOLD_RETAIN_ROLES` `roles.ts:52-55` stays `pickup_staff` + `rcc_operator`; this row does not grant or revoke that. |
| `pickup_staff` | `record_student_disposition` | session | no | Contract: all non-classroom roles 403. Hold/retain unchanged. |
| `any_authenticated` | `correct_recorded_disposition` | school | no | Q2 fail-closed: no correction route; terminal stays terminal; reopen does not revert (§2.6). |
| `rcc_operator` | `confirm_visit_exit` | `assigned_session` | yes | Contract §2.3: `rcc_operator` / `RCC_OPS_ROLES` (`roles.ts:37`, `[Roles.rccOperator]`). `pickup_resolved → exited`, `physicalExitConfirmed`, no signal. Scope matches existing RCC visit/batch rows. |
| `rcc_operator` | `batch_begin_clearing_close` | `assigned_session` | yes | Contract §2.4–2.5: both ops are `rcc_operator` only, so bundling (unlike the old create/start/close bundle) is safe. Every member visit `exited`\|`cancelled`; no signal; batch close never exits visits. |
| `pickup_staff` | `confirm_visit_exit` | session | no | Contract §2.3 names `pickup_staff` among the denied roles. No teacher/pickup exit grant. |
| `school_admin` | `batch_begin_clearing_close` | school | no | Contract: RCC only; school_admin closes the *session* via the existing route, not batches. No admin batch-close escalation. |

No new row grants teacher close, RCC reopen, hold-clear, release, or guardian authority. Disposition yes-rows are scoped to `assigned_students`, visit/batch yes-rows to `assigned_session`. Existing `any_authenticated,cross_school_resource_access,other_school,no` is unchanged. Contract invariant “recording a disposition never releases a student, clears holds, resolves cases, or grants guardian authority” is not contradicted by any grant.

## 3. CSV well-formedness and validators

- Header unchanged: `role,action,school_tenant_scope,allowed,enforcement,notes_spec_refs`.
- 57 lines (56 data + header), trailing newline; every row has exactly 6 columns under both naive `split(',')` (what the P2-131a validator uses) and `csv.reader`. New notes contain no commas.
- `allowed` values are `yes` / `no` / `conditional` only (30 / 24 / 2). New rows use `yes` or `no`.
- No new duplicate `(role, action)` keys.
- Pre-existing duplicates, not introduced by `384e3249`: `guardian,create_revoke_delegation` (×2, both yes), `guardian,cross_family_read` (×2, both no), `temporary_delegate,staff_operational_commands` (×2, both no). Same allowed value in each pair, so they do not flip a grant. Out of scope for this amend.

`packages/contracts` `node ./scripts/validate-schemas.mjs` at this worktree (deps symlinked read-only from `/workspace/rideguard-wt-architect-p131a/node_modules`, then removed): **passed=272 failed=0**. This includes `P2-131a ADR-014, design doc, handoff and access matrix carry the rulings`, which asserts the line-4 action is no longer `create_start_close_session` and that all 14 required `(role, action, allowed)` tuples are present. The display-app gap pin on `display_account,read_limited_staging,…` is unchanged (not re-run; row untouched).

## 4. Did the edit remove or weaken any existing row?

Only the one bundled `school_admin,create_start_close_session,yes` row was removed. School admin still has create/start *and* close/reopen, now as two accurate rows. RCC close is an explicit **no** (a tightening of the old note). RCC create/start **yes** records a privilege the code already enforced; it is not a new grant. All other pre-existing rows, including every denial, are byte-identical.

## 5. Non-blocking observations (no Architect change required)

1. **Denial coverage is representative, not exhaustive** — same style as the rest of the matrix. Contract §2.3 also denies `school_admin` and `exception_operator` on visit exit; §2.4–2.5 deny everyone but `rcc_operator` on batch ops. Those denials are implicit (no yes-row). The validator only pins `pickup_staff,confirm_visit_exit,no` and `school_admin,batch_begin_clearing_close,no`. Adding the extra explicit nos would not change the least-privilege reading and is not required to keep the validator passing.
2. **Pre-existing Hold/Retain doc conflict** (unchanged; already flagged in ADR-013 / P2-120a): `DISMISSAL_HOLD_RETAIN_ROLES` includes `rcc_operator`, but the matrix still has no Hold/Retain rows. P2-131a correctly leaves that alone.
3. **C9 / NF-28:** mark-absent has no client reason field (server constant `marked_absent`); bus/walker reasons are `dismissed_bus` / `dismissed_walker`. The matrix notes do not restate that. Fine for this file; P2-131s should still probe free-text / `evidenceReference`-style exposure on the new routes when they land. Chandra’s open C9 (free-text audit access) and NF-28 (`evidenceReference`) decisions are untouched.
4. When Backend 131b/c lands, the P2-131 yes-rows should move from `specified-not-built` to `API-enforced`, and the denials from `API-required` to `API-enforced`, as part of the P2-131s recheck — not in this commit.

## Demo / production

SEC-004 stays OPEN. RG-016 stays OPEN. Production remains NO-GO. This review does not change the local synthetic demo GO/NO-GO (still the last Security s7 tip plus 0019, with the existing privacy conditions). P2-131s will issue a new demo GO/NO-GO after Backend 131b/c and the apps, including migration 0020 (additive; ADR-014 R3) and the ADR-014 start-time roster provisioning checks.
