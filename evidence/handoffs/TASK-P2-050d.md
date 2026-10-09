# TASK-P2-050d — retain responsible-staff parity + hold/retain audit in the transaction

- Branch: `task/P2-050d-retain-staff-audit-txn` (local only; not pushed, not merged)
- Worktree: `/workspace/rideguard-wt-backend-p2050d` (node_modules symlinked: root, apps/rcc, services/cloud-api)
- Parent: `d47c967f91884948b4c34ba1149f682dfc4e6269` (main at start; contains P2-050b b8abe87 and P2-048d 74cf63a; also contains the already-merged P2-048f — the P2-048f branch/worktree were not touched)
- Impl: `1244ebd1a108599cda5ceadbc530c24b81c5b5ce`
- Evidence: `evidence/test-runs/2026-10-09-p2-050d/` (`SUMMARY.md`)

## 1) Retain responsibleStaffId → 422 RESPONSIBLE_STAFF_INVALID (matches hold)
- `dismissalService.ts`: new `assertResponsibleStaff()` = hold's check (active membership at the
  actor's school + tenant, `deactivated_at IS NULL`, staff role) → 422 `RESPONSIBLE_STAFF_INVALID`.
  Hold and retain both call it. Retain no longer returns 403 `CROSS_SCHOOL_DENIED` for an
  inactive / other-school / unknown staff id.
- Unchanged: retain role gate (`DISMISSAL_HOLD_RETAIN_ROLES`), caller school resolution
  (`resolveActor`), required-field 400s, version 409, stored values and response shape.
- Note: hold trims `responsibleStaffId` before checking; retain checks exactly the value it stores
  (as before — retain stores it untrimmed), so a whitespace-padded id on retain is now 422.
- Tests updated: `rcc-gaps-w1-012` (userPineRcc as staff: 403 → 422) and the P2-050b test that
  asserted 403 for inactive/other-school staff (→ 422). No other assertions changed.

## 2) Hold/retain audit inside the state-change transaction
- The `hold_dismissal` / `retain_dismissal` audit insert moved from after `applyTransition()` into its
  `afterOk` callback, i.e. inside `db.transaction` with the state/version UPDATE and the P2-050b
  detail UPDATE. Order inside the tx: guard → state+version UPDATE → audit INSERT → detail UPDATE.
  Audit content (action, reason text, actor, `state_version` = new version) unchanged.
- Hold/retain write no outbox rows (before or after); tests assert the outbox count is unchanged.

## Tests (`test/retain-staff-audit-txn-p2-050d.test.ts`, both drivers, 8 each)
- inactive, other-school, unknown and guardian staff → 422 on retain and on hold; nothing written
- userPineRcc other-school case → 422
- other retain behavior unchanged (400s, 409 stale, guardian caller 403 by role gate, success + one audit row)
- hold success → exactly one audit row at the new version
- (a) forced audit-insert failure (trigger on `audit_event`) for hold and retain → 500; state,
  version, stored hold/retain fields, audit, outbox, idempotency, signal counts unchanged; retry succeeds
- (b) forced failure after the audit write (trigger on the detail UPDATE of `student_dismissal`) for
  hold and retain → 500; audit row absent; row unchanged
- Against parent service code the staff and (a) tests fail (8/16). (b) also passes on the parent,
  because there the audit was written after the tx and was never reached; on this branch it proves
  the audit row is rolled back with the transaction.

## Counts
- sql.js `npm test`: 407/407 (parent 391/391)
- PGlite `CLOUD_DB_DRIVER=pglite npm test`: 407/407 (parent 391/391)
- tsc --noEmit exit 0; root typecheck exit 0; contracts 95/95; RCC realapi 21/21;
  teacher-web unit 62/62; teacher-web integration 6/6 (temp API 127.0.0.1:4252, temp SQLite, stopped and deleted)

## Not done / unchanged
- No policy change, no migration, no seed or role change, userOakRcc not elevated, no apps changed.
- Shared demo and ports 4000/4100/3002/5173 untouched. No push, no merge.
- RG-016 open, SEC-004 open.
