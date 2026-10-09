# TASK-P2-050b: hold/retain detail on dismissal read surfaces (Backend)

Local only; not pushed; not merged. Synthetic data only. RG-016 open, SEC-004 open, G1 unchanged.
No seed role change; userOakRcc not elevated; no exception_operator added to the Oak seed.

- Branch: `task/P2-050b-dismissal-hold-detail` (worktree `/workspace/rideguard-wt-backend-p2050b`)
- Parent: `a505fece8634a7dff10830d40f7bece8bb8f161c` (main; contains P2-050c `c5a7522` and P2-048b `39b4bab`)
- Impl: `42d19186531866ba4455b1cf02c197f160353c23`
- Tip: this handoff commit (see `git log -1`)

## Contract (P2-050c `DismissalRow`, main)
Fields served exactly as named: `disposition` (`held`|`retained`), `reason` (string|null),
`safeDisposition` (retained only, string|null), `responsibleStaffId` (uuid|null).
- Held row with stored detail: `{disposition:'held', reason, responsibleStaffId}`; `safeDisposition` absent.
- Retained row with stored detail: `{disposition:'retained', reason, safeDisposition, responsibleStaffId}`.
- Every other state: none of the four keys. Detail is served only when the stored disposition matches
  the current state (held ⇔ `held`, retained ⇔ `dismissed_other_method`).
- Held/retained rows recorded before 0015 (no stored detail): the four keys are absent (contract
  "may omit"). No backfill from audit text.
All three surfaces (`GET /v1/dismissals`, `GET /v1/sessions/{id}/snapshot`, SSE `snapshot`) use
`listDismissals` → `toDto`, so they carry identical rows. No contract mismatch found.

## Migration `database/migrations/0015_p2_050b_dismissal_hold_detail.sql`
```sql
ALTER TABLE student_dismissal ADD COLUMN IF NOT EXISTS hold_disposition TEXT;
ALTER TABLE student_dismissal ADD COLUMN IF NOT EXISTS hold_reason TEXT;
ALTER TABLE student_dismissal ADD COLUMN IF NOT EXISTS retain_safe_disposition TEXT;
ALTER TABLE student_dismissal ADD COLUMN IF NOT EXISTS retain_responsible_staff_id UUID;
```
Additive only: nullable, no default, no drops/rewrites/updates. Held staff reuses
`held_responsible_staff_id` (0013), which already matches the contract's held mapping; retain staff
gets its own column so the 0013 column keeps its meaning (session close reads it for held rows).
Parity: `database/schema.sql`, `database/sqlite/schema.sqlite.sql`,
`services/cloud-api/src/db/sqlite-additive-columns.ts` (4 entries) and the PGlite migration list
(`pglite-store.ts`). TCP migrate scripts read the directory. Not applied to the live demo
(DevOps applies; migrate:false is the TCP default).

## Writes
- `POST /v1/dismissals/{id}/hold`: in the state-change transaction sets `hold_disposition='held'`,
  `hold_reason` (exactly as accepted, same value as the audit reason), `held_responsible_staff_id`
  (named staff or NULL), and clears retain columns.
- `POST /v1/dismissals/{id}/retain`: in the state-change transaction sets `hold_disposition='retained'`,
  `hold_reason`, `retain_safe_disposition`, `retain_responsible_staff_id`. Held staff column is kept.
- A rejected hold/retain (validation, staff, stale version) writes nothing.
- Validation unchanged: hold `reason` optional; retain still requires reason / responsibleStaffId /
  safeDisposition (400 REASON_REQUIRED / RESPONSIBLE_STAFF_REQUIRED / SAFE_DISPOSITION_REQUIRED).
  No new free-text surface (E1). Audit rows unchanged in shape.

## Defect fix: retain staff rule
Retain now uses hold's check (shared `findResponsibleStaffMember` + `hasStaffRole`, tenant-scoped):
an active member without a staff role (e.g. guardian) → 422 `RESPONSIBLE_STAFF_INVALID`.
Kept as before: no active membership at this school (inactive or other-school) → 403
`CROSS_SCHOOL_DENIED` (existing test `rcc-gaps-w1-012` asserts this). Hold returns 422
RESPONSIBLE_STAFF_INVALID for that case; unifying retain to 422 too is a one-line change if wanted.

## Retain route status
`POST /v1/dismissals/:dismissalId/retain` **exists** in cloud-api (W1-012) and is used by Teacher,
but is **not in OpenAPI** (P2-050c keeps it undocumented). Retain fields are wired. The C3 exception
resolution `retain_missing_student` stays blocked (`WORKFLOW_MISSING`); not changed.

## Tests
New `services/cloud-api/test/dismissal-hold-detail-p2-050b.test.ts` (23 tests; each API case runs on
sql.js and PGlite in-memory): hold persists + serves on list/snapshot/SSE; hold without reason/staff
→ nulls; retain persists + serves; hold→retain; old rows absent and not backfilled from audit text;
non-held rows carry nothing (even with stale stored detail); retain with guardian → 422
RESPONSIBLE_STAFF_INVALID, row/audit/outbox/idempotency/signals unchanged; inactive / Pine staff →
403 unchanged; retain/hold reason validation unchanged; stale-version hold writes nothing; every row
and response validates against OpenAPI `DismissalRow`, `DismissalListResponse`, `SessionSnapshot`;
migration static additive check; PGlite pre-0015 DB, migration applied twice, rows unchanged;
pre-0015 SQLite file opened twice via the additive-columns path, rows unchanged.

| Run | Result |
| --- | --- |
| cloud-api sql.js `npm test` | 357/357 (parent 334/334) |
| cloud-api `CLOUD_DB_DRIVER=pglite npm test` | 357/357 (parent 334/334) |
| `tsc --noEmit` (cloud-api) / root `npm run typecheck` | exit 0 / exit 0 |
| `npm test -w @rideguard/contracts` | 90/90 |
| `npx vitest run realapi --root apps/rcc` | 12/12 |
| teacher-web unit | 62/62 |
| teacher-web `test:integration` vs isolated API on :4251 (temp sql.js) | 6/6, 0 skipped |

Outputs: `evidence/test-runs/2026-10-09-p2-050b/` (see SUMMARY.md).

## Notes / not done
- Hold/retain audit inserts still run after the transaction (pre-existing); unchanged.
- Old 0013-era held rows keep `held_responsible_staff_id` but serve no detail (no stored disposition).
- No apps changed. Shared demo, ports 4000/4100/3002/5173, seed and live migration untouched.
