# TASK-P2-058: Security P2-057s D-1..D-4 fixes (RG Backend)

- **Objective:** fix Security's P2-057s code defects D-1 (MEDIUM), D-2, D-3, D-4 (LOW). Defect fixes only; no policy change, no reason length cap, no schema/migration change.
- **Requirement IDs / inputs:** Security evidence `evidence/handoffs/TASK-P2-057s-security-recheck.md` (D-1..D-4, latent note "stage and lock not checking updated row count").
- **Input revision:** main `3165a8e0d6e9b0b05d2c6e82e15354e10e384e2c`.
- **Branch / worktree:** `task/P2-058-dismissal-row-count`, `/workspace/rideguard-wt-backend-p2058` (node_modules symlinked like prior worktrees). Local only: not pushed, not merged.
- **Impl commit:** `90e91f8b5ff58dd901e5e9bb5701b400a1fb9f50`. This handoff + evidence are the next commit.
- **RG-016 open. SEC-004 open.** userOakRcc and seed roles untouched.

## Files changed (impl)

| File | Change |
|------|--------|
| `services/cloud-api/src/db/types.ts` | `DbClient.run` now returns `RunResult { changes }` |
| `services/cloud-api/src/db/client.ts` | sql.js: `getRowsModified()` (read before persist) |
| `services/cloud-api/src/db/pglite-store.ts` | PGlite: `affectedRows` |
| `services/cloud-api/src/db/pg-store.ts` | pg: `rowCount` |
| `services/cloud-api/src/types/sqljs.d.ts` | declares `getRowsModified` |
| `services/cloud-api/src/services/dismissalService.ts` | D-1 applyTransition CAS + race classification + in-tx response; hold/retain responses from the written row; D-2 service gate; D-3/D-4 in `assertResponsibleStaff` + in-tx re-check |
| `services/cloud-api/src/services/batchService.ts` | row-count check on lock, stage (batch and per-student), authorize-exit, batch hold |
| `services/cloud-api/test/dismissal-row-count-p2-058.test.ts` | new: 18 tests x sql.js + PGlite |
| `services/cloud-api/test/visit-resolve-atomicity-p2-042f.test.ts` | test-only: its hooked DbClient mock now returns `db.run`'s result |

Interfaces: `DbClient.run` return type `Promise<void>` → `Promise<RunResult>`. Existing callers that ignore it are unaffected. No HTTP route, request schema or contract change. No migration.

## Per item

**D-1 (MEDIUM): fixed.**
- `applyTransition` covers hold, retain, handoff (authorize_release), request/ack staging, ready and confirm-physical-handoff. Its transaction now re-reads the row, runs `guardInTx`, then runs `UPDATE student_dismissal ... WHERE id AND school_id AND version = expectedVersion AND state = <pre-checked state>`.
- When that update hits 0 rows, it throws a 409 inside the transaction, so everything rolls back: no detail-field write, no audit, no release_commit_id/visit_id. Because the route writes `completeIdempotent` only after success, no idempotency success record is written either.
- The 409 code comes from the in-tx re-read. If the state moved to one the domain refuses this command from, it is **INVALID_TRANSITION**. Otherwise it is **STALE_VERSION** (the version moved, and the same or a still-allowed state remains).
- The response DTO is built inside the transaction from the row it wrote. Hold and retain no longer force `disposition`/`reason`/`responsibleStaffId`/`safeDisposition`. They return those values from the written row (`toDto`/`holdDetail`), keeping the same keys, so the P2-050c contract cross-check in `packages/contracts` still passes.
- Results for Security's repros: handoff-mid / hold-outer gives **409 STALE_VERSION**. Hold is legal from release_authorized, but the version moved. State stays release_authorized v2, with no hold detail, no hold audit and no idempotency row. Hold-mid / handoff-outer gives **409 INVALID_TRANSITION**: state stays held, with release_commit_id and visit_id NULL. That reverse case was also broken at base (200 with a release_commit_id written on a held row).
- Racing holds and retains: hold-vs-hold, hold-vs-retain and retain-vs-retain give INVALID_TRANSITION, and retain-vs-hold gives STALE_VERSION. The winner's reason is kept, with exactly one audit and no duplicate state_version. In parallel rounds (2 holds + 2 retains, 6 rounds per driver), exactly one request gets 200.
- Batch: `lockBatch` now runs in a transaction. `stageBatch`, `authorizeBatchExit` and `holdBatch` use the same CAS (`school_id`, `version`, `state`). On 0 rows they return 409 with the same STALE_VERSION/INVALID_TRANSITION rule and roll back, so no staging, visit transition, audit or **signal command** is written. Stage's per-student `request_staging` update is also version/state-guarded (409 STALE_VERSION).
- Beyond the brief: authorize-exit and batch hold have the identical pattern, and exit is the path that writes the signal command. Lock/stage responses are re-read inside the transaction.
- Note on codes: a stale `expectedVersion` caught by the *pre-check* still returns the domain's existing **409 VERSION_CONFLICT**, unchanged. Only the in-transaction race returns STALE_VERSION/INVALID_TRANSITION, as specified. Architect may want to document both.

**D-2 (LOW): fixed.** `listDismissals` calls `requireRole(actor, LIVE_SESSION_READ_ROLES)`, the same as `getSessionSnapshot` and `openSessionEventStream`. Its only internal caller is `getSessionSnapshot`, which already passes the request actor; snapshot and SSE are unchanged and tested. A direct service call by a guardian, device_adapter or no-role actor gets 403 ROLE_DENIED.

**D-3 (LOW): fixed.** `findResponsibleStaffMember` joins `app_user` and requires `u.deactivated_at IS NULL`, so a deactivated user gets 422 RESPONSIBLE_STAFF_INVALID on hold and retain, with nothing written. `assertResponsibleStaff` now also runs inside the write transaction (via `guardInTx`). Deactivating the staff member between the pre-check and the transaction gives 422 with nothing written.

**D-4 (LOW): fixed.** `assertResponsibleStaff` checks the id against the canonical 8-4-4-4-12 hex format before querying, so a non-uuid id gets 422 RESPONSIBLE_STAFF_INVALID on sql.js and PGlite (previously a 500 on PGlite). The check is hex-only, not RFC-strict, so it accepts any id a uuid column holds.

## Verification (impl commit `90e91f8b5ff58dd901e5e9bb5701b400a1fb9f50`)

Evidence: `evidence/test-runs/2026-10-09-p2-058/` (see SUMMARY.md there).

| Command | Result |
|---------|--------|
| `cd services/cloud-api && npm test` | 482/482 (446 base + 36) |
| `CLOUD_DB_DRIVER=pglite npm test` | 482/482 |
| `node --import tsx --test test/dismissal-row-count-p2-058.test.ts` | 36/36 (18 x 2 drivers) |
| Same file on base 3165a8e (pre-fix) | **27 fail** / 9 pass (controls; see SUMMARY) |
| `npx tsc -p tsconfig.json --noEmit` (cloud-api) | exit 0 |
| `cd packages/contracts && npm test` | 102/102 |
| `npx vitest run realapi --root apps/rcc` | 32/32 |
| `cd apps/teacher-web && npm test` | 62/62 |
| teacher-web `test:integration` vs temp cloud-api on 127.0.0.1:4758 | 6/6 (server stopped, temp DB deleted) |

## Unresolved / notes
- The pg (TCP Postgres) driver is not exercised here; `rowCount` is wired but untested on pg. On pg READ COMMITTED, the guarded UPDATE re-evaluates its WHERE after a concurrent commit, so the row count is the authority there.
- Pre-check stale versions return VERSION_CONFLICT and in-transaction races return STALE_VERSION. Both are 409; this is a contract wording question for Architect, and no behavior was changed for it.
- Latent notes from P2-057s that are not in scope remain (pg VISIT_ALREADY_BATCHED race, lock with no disassociation check, plain resolve not audited, obs d free text).
- The shared demo was not restarted, and ports 4000/4100/3002/5173 were not touched. No seed --force/--reset, no live migration, apps unchanged.

## Rollback
Revert the impl commit. No data or schema changes to undo.

## Next owner
RG Coordinator (review/merge), then Security re-check of D-1..D-4. After merge, DevOps restarts the demo onto the new build; no migration is needed.

## Readiness
Implemented and tested locally on sql.js and PGlite (synthetic). Not production ready. RG-016 open, SEC-004 open.
