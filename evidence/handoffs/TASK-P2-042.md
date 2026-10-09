# Engineering handoff

Task ID and requirement IDs: **TASK-P2-042** / RG-016 approved choices A2, B1, C3, D1, E1 (server side), plus the P2-040 Postgres cancel defect. Chandra re-authorized this approved work on Oct 9. No new policy.
Author and reviewer: RG Backend (author); RG Coordinator (integrator review)
Repository branch: `task/P2-042-session-close-and-resolution` (local only, not pushed, not merged)

- Parent: `3ef298620e2e7490cff1fc48e2f9edb3fbefea45` (`3ef2986`, main tip, RCC P2-043 merge). Main had not moved, so no rebase was needed.
- Frozen contract: P2-041 `ea499f8` (contracts), merged to main at `03a396f06e5a7c037580f2032d48c11f3611667a`.
- Commits on this branch:
  1. `0ce3dfe` P2-042 WIP checkpoint (uncommitted Oct 4 work), committed as found
  2. `0e1cb9e` feat(P2-042): A2 close/reopen, B1 secondary approvals, C3 map, D1/E1, cancel instant fix
  3. `d98ba69` test(P2-042): coverage, Postgres cancel regression, 0013 additive check (+ plan_date fix)
  4. this handoff commit

RG-016 is **not** closed. SEC-004 stays open. Simulated G1 unchanged. No push, no demo restart, no seed --force/--reset, no migration applied to the live demo, Oak seed unchanged (`userOakRcc` stays `rcc_operator` + `pickup_staff`; no `exception_operator` in seed). No evidence registry. No custody narrative storage.

## Routes

| Route | Roles | Notes |
|---|---|---|
| `POST /v1/sessions/{id}/close` | `school_admin` only | `rcc_operator` close removed (`SESSION_CLOSE_ROLES`). 409 `DISPOSITION_INCOMPLETE`, `HELD_STAFF_REQUIRED`, `RECONCILIATION_INCOMPLETE`, `ACKNOWLEDGEMENT_INCOMPLETE`, `STALE_VERSION`, `ALREADY_CLOSED`, `VERSION_REQUIRED`, `IDEMPOTENCY_CONFLICT`. 422 custody text / effect keys / client actor. |
| `POST /v1/sessions/{id}/reopen` | `school_admin` only | Separate `session_reopen` audit with reason. 409 `NOT_CLOSED`, `STALE_VERSION`, `VERSION_REQUIRED`. Response consts `replaysCommands=false`, `restoresConsumedAuthorizations=false`, `changesHandoffStatus=false`, `closureReportUnchanged=true`; server re-checks dismissals, delegations, reservations, signal count, and report JSON before/after. |
| `POST /v1/exceptions/{id}/secondary-approvals` | caller must currently hold `exception_operator` or `school_admin` at X-School-Id | 201. 403 `ROLE_DENIED`, `SELF_APPROVAL_FORBIDDEN`; 409 `NO_ELIGIBLE_REVIEWER`, `SECONDARY_REVIEW_NOT_APPLICABLE`, `STALE_VERSION`, `ALREADY_RESOLVED`, `VERSION_REQUIRED`; 422 `BREAK_GLASS_FORBIDDEN`, `EVIDENCE_REGISTRY_UNAVAILABLE`, `RESOLUTION_FORBIDDEN`, `RESTRICTION_DETAIL_FORBIDDEN`. `authorizesResolution=false`, `c3Action=unsupported`. |
| `POST /v1/exceptions/{id}/resolve` | `exception_operator` only (unchanged) | C3 map below. B1 gate function `assertSecondaryApprovalGate` (409 `SECONDARY_APPROVAL_REQUIRED` / `SECONDARY_APPROVAL_INVALID`) is wired but unreachable this wave because both B1 types have no action. |
| `POST /v1/visits/{id}/resolve` | `rcc_operator`, `exception_operator` (unchanged) | `unknown:true` with no selected vehicle now persists a `visit_disassociation` row (prior vehicle/family kept), clears the visit's vehicle/family link, and writes a `visit_disassociate_observation` audit. It does not resolve the exception. |
| `POST /v1/dismissals/{id}/hold` | `pickup_staff`, `rcc_operator` (unchanged) | Optional `responsibleStaffId` (must be active staff at the school, else 422 `RESPONSIBLE_STAFF_INVALID`), stored in `student_dismissal.held_responsible_staff_id`. Replaces the WIP's encoding of staff in the audit reason. |

The WIP route `POST /v1/exceptions/{id}/reviewer-approval` was renamed to the contract path. WIP columns `exception_case.reviewer_approval_*` were replaced by the `exception_secondary_approval` table (0013 was never applied anywhere).

## Permission matrix (this task)

| Action | school_admin | exception_operator | rcc_operator | pickup_staff / classroom / guardian |
|---|---|---|---|---|
| Session close | yes | 403 | 403 (delegated close disabled) | 403 |
| Session reopen | yes | 403 | 403 | 403 |
| Secondary approval | yes, if not the proposer | yes, if not the proposer | 403 | 403 |
| Exception resolve | 403 (unchanged) | yes | 403 (unchanged) | 403 |
| Visit resolve / disassociate | 403 (unchanged) | yes | yes | 403 |

## C3 action table (server)

| Type | Resolution | Status | Code on attempt |
|---|---|---|---|
| mismatched_tag_plate | disassociate_false_observation | **supported** | uses the recorded visit disassociation, or runs visit resolve `unknown:true` if the visit still needs resolution; else 422 `WORKFLOW_TARGET_MISSING` |
| unreadable_plate | correct_misread_plate | blocked | 422 `EVIDENCE_REQUIRED` (empty/omitted) / `EVIDENCE_REGISTRY_UNAVAILABLE` (non-empty); blockCode `EVIDENCE_REGISTRY_UNAVAILABLE` |
| duplicate_active_visit | reconcile_duplicate_visit | blocked | 422 `RESOLUTION_ACTION_BLOCKED`, blockCode `WORKFLOW_MISSING` |
| missing_student | retain_missing_student | blocked | 422 `RESOLUTION_ACTION_BLOCKED`, blockCode `WORKFLOW_MISSING` (no `POST /v1/dismissals/{id}/retain`) |
| invalid_qr | reject_invalid_delegation | **blocked (deviation from contract)** | 422 `RESOLUTION_ACTION_BLOCKED`, blockCode `WORKFLOW_MISSING`. Revoke is guardian-only; not routed for staff |
| late_parent | reschedule_pickup_method | **blocked (deviation from contract)** | 422 `RESOLUTION_ACTION_BLOCKED`, blockCode `WORKFLOW_MISSING`. Change-requests is guardian-only; no late-parent endpoint added |
| unknown_tag, changed_driver, custody_restriction, stalled_vehicle, overtaking, staff_disagreement | none | unsupported | 422 `RESOLUTION_NOT_ALLOWED` (B1 approval does not change this) |
| any | grant_guardian_authority, erase_history, confirm_physical_handoff, authorize_exit, mark_collected | forbidden | 422 `RESOLUTION_FORBIDDEN` |

Every `resolutionActions` row has `grantsGuardianAuthority`, `clearsCustodyRestriction`, `confirmsPhysicalHandoff`, `authorizesExit`, `marksCollected`, `writesSignalState` = false. `allowedResolutions` is computed from the server map, not from stored JSON.

## Contract deviations for Architect follow-up

1. `invalid_qr` and `late_parent` are executable in P2-041 but blocked here per Coordinator instruction (P2-043 and P2-042 resume): their routes are guardian-only and staff permissions are not broadened. The contract should be amended or a staff-permitted workflow contracted.
2. `ExceptionCase` gains `delegationId` (already in contract) and **`visitDisassociation`** (`{disassociationId, visitId, actorId, disassociatedAt, resolvesException:false}` or null). Visit DTO gains `disassociated` and `disassociation`. The contract schemas are `additionalProperties: false`, so these need adding.
3. Hold body gains optional `responsibleStaffId` (hold is not in OpenAPI today).
4. Missing `expectedVersion` on close, reopen, and secondary approvals is 409 `VERSION_REQUIRED` (membership-route pattern). Malformed is 422.
5. Reopened session status is `reopened`; close is allowed from `reopened` and appends a new report.
6. Outbox payloads for `session.closed`, `session.reopened`, `exception.secondary_approved` were not validated against the P2-041 event schemas in this task.

## Migration 0013 (additive: yes)

File: `database/migrations/0013_p2_042_session_close.sql`. Only `ALTER TABLE ... ADD COLUMN IF NOT EXISTS` (nullable UUID, no default) and `CREATE TABLE/INDEX IF NOT EXISTS`. No DROP, UPDATE, DELETE, RENAME, ALTER COLUMN, or NOT NULL on existing tables. Requires `gen_random_uuid()` (already used by schema.sql). Tested on PGlite by dropping the new objects and applying the file twice; existing rows unchanged. `database/schema.sql` and `database/sqlite/schema.sqlite.sql` carry the same objects. `pglite-store.ts` lists 0013. **Not applied to the preserved TCP demo**; DevOps applies it (and adds it to `infra/scripts/postgres-migrate-tcp.sh`, not touched here).

```sql
ALTER TABLE exception_case ADD COLUMN IF NOT EXISTS delegation_id UUID;
ALTER TABLE student_dismissal ADD COLUMN IF NOT EXISTS held_responsible_staff_id UUID;
CREATE TABLE IF NOT EXISTS session_closure_report (id UUID PK DEFAULT gen_random_uuid(), tenant_id, school_id, session_id, closed_by TEXT, session_version INT, report_json TEXT, created_at TIMESTAMPTZ);
CREATE INDEX IF NOT EXISTS session_closure_report_session ON session_closure_report (session_id, created_at);
CREATE TABLE IF NOT EXISTS exception_secondary_approval (id, tenant_id, school_id, exception_id, reviewer_user_id, reviewer_role, proposer_user_id, proposed_resolution, evidence_revision, proposal_digest, valid INT DEFAULT 1, approved_at, invalidated_at, audit_id);
CREATE INDEX IF NOT EXISTS exception_secondary_approval_case ON exception_secondary_approval (exception_id, approved_at);
CREATE TABLE IF NOT EXISTS visit_disassociation (id, tenant_id, school_id, session_id, visit_id, actor_id, prior_vehicle_id, prior_family_id, visit_version, created_at);
CREATE INDEX IF NOT EXISTS visit_disassociation_visit ON visit_disassociation (visit_id, created_at);
```
(Abbreviated; the file has full types and FKs.)

## Cancel defect (P2-040)

- `guardianService.isActiveInterval` now compares instants (`toInstantMs` handles Date, ISO string, epoch ms; unparseable fails closed). Callers: guardian relationship read/list, pickup-plan permission (create, cancel). `delegationService.requireLinkedWithCreatePerm` had the same string comparison and now uses instants with the same rules.
- With that fixed, guardian cancel on Postgres then hit a 500: `plan_date` (DATE) comes back as a Date and `String(Date)` was used as the lookup key. `pickupPlanService.planDateOnly` normalizes it (also used in decide and plan DTOs).
- Who may cancel is unchanged (other guardian and rcc_operator still 403 in the PGlite test).

## Invariants confirmed by tests

Acknowledgement never clears a hold, resolves a case, or marks collected. Closure report is insert-only and byte-identical after reopen; a second close appends. Reopen changes no dismissal, delegation, reservation, signal, or case row. Self-approval, other-school, and non-role approvals are denied; naming a reviewer is not approval; a changed proposal/evidence revision invalidates the prior approval; a reviewer who loses the role no longer counts; no reviewer → 409. Disassociation leaves the exception open (visible via `visitDisassociation`), and only a separate exception_operator resolve closes it. `restriction_detail` is never changed or dropped. No signal writes.

## Tests

- `cd services/cloud-api && node --import tsx --test test/session-close-resolution-p2-042.test.ts` → 17 pass, 0 fail
- `cd services/cloud-api && node --import tsx --test test/p2-042-pg-cancel-and-migration.test.ts` → 5 pass, 0 fail (fails without the instant fix: RELATIONSHIP_DENIED)
- `cd services/cloud-api && npm test` → 184 tests, 46 suites, 184 pass, 0 fail
- `cd services/cloud-api && npx tsc -p tsconfig.json --noEmit` → exit 0
- `cd packages/domain && npm test` → 24 pass, 0 fail (domain unchanged; dist not rebuilt)

Updated existing tests to P2-041 semantics: `exceptions-api-p2-031b` (named reviewer no longer the gate; no visitId → `WORKFLOW_TARGET_MISSING`), `exceptions-api-p2-036` (same), `role-gates-w1-023` (close body per contract).

Worktree note: `node_modules` symlinks to `/workspace/rideguard` (ignored locally via `.git/info/exclude`).

## Remaining

None of the requested items are unfinished. Open follow-ups: the six contract deviations above (Architect), DevOps applying 0013 to the TCP demo, RCC reading `visitDisassociation`.
