# TASK-P2-042g — PGlite fully green (Backend)

- Branch: `task/P2-042g-pglite-green` (worktree `/workspace/rideguard-wt-backend-p2042g`, node_modules symlinked)
- Parent: main `6b4716f` (= 4e710b3 + P2-041e contracts-only merge; re-measured Oct 9)
- Impl commits: `c408a8d` (product fix + regression test), `e9d0918` (test driver-neutral)
- Local only. No push, no merge, no demo restart, no ports touched, no seed/migration run. No policy, permission, or schema change. No migration.
- userOakRcc not elevated; no exception_operator in Oak seed. RG-016 open, SEC-004 open, G1 unchanged.

## Counts

| Command | Before (6b4716f) | After |
|---|---|---|
| `CLOUD_DB_DRIVER=pglite npm test` (services/cloud-api) | 268/282 (14 fail) | **294/294** |
| `npm test` (sql.js default) | 282/282 | **294/294** |
| `npx tsc -p tsconfig.json --noEmit` | — | exit 0 |
| `packages/contracts npm test` | — | passed=59 failed=0 |
| `npx vitest run realapi --root apps/rcc` | — | 1 file, 12/12 (apps/rcc unchanged) |

+12 tests = new `test/pg-path-fixes-p2-042g.test.ts` (6 driver-independent sql-prep unit cases + 3 per driver × sql.js and PGlite). It fails 5/12 on the parent and passes on the fix.

## Root causes (captured with temporary 500/SQL logging, since removed)

**P1, product: sql-prep double alias.** `rewriteSqliteSqlForPg` rewrote every `roles_json`/`permissions_json` in a SELECT to `roles AS roles_json`, including names that were already aliased:
- `SELECT m.roles_json AS roles_json …` → `m.roles AS roles_json AS roles AS roles_json` (PG 42601 → 500). Callers: `dismissalService` hold with `responsibleStaffId` and `sessionService.namedHoldStaff` at close.
- `SELECT id, permissions AS permissions_json …` (from `permsCol(db)`) → `permissions AS permissions AS permissions_json` (42601 → 500). Callers: `importService` validate (existing relationship) and commit (relationship review).
Fix: an alias-aware rewrite (`x.col_json` → `x.col AS col_json`; `x.col_json AS a` → `x.col AS a`; an existing `AS col_json` alias is left alone). Non-SELECT rewrite unchanged.

**P2, product: CSV import boolean.** `INSERT INTO student (… active …) VALUES (…, 1, 1)` put an integer literal into a PG `BOOLEAN` (42804 → 500). Fix: `TRUE`, which SQLite 3.49 stores as 1.

**T1, test only: `payload_json`.** sql.js stores `outbox_event.payload_json TEXT`; PG has `payload JSONB`. Tests now read through `test/helpers/dbNeutral.ts#outboxPayloads`.

**T2, test only: PRAGMA/sqlite_master.** Replaced with `tableColumns`/`existingTables` (information_schema on PG), plus a positive guard that `student` is found.

**T3, test only: /health.** The test hard-coded `'sqljs'`. It now asserts `persistence === db.driver`. The product correctly reports `pglite`.

## Per-test table (PGlite failures on parent)

| Test | Cause | Product/Test | Fix |
|---|---|---|---|
| api: GET /health | asserted `'sqljs'` literal | Test | assert `db.driver` (T3) |
| P2-027 student schema has no photo column / no media_object table | `PRAGMA table_info` / sqlite_master | Test | dbNeutral helpers (T2) |
| P2-031b rcc creates but cannot resolve; … exception_operator can | `SELECT payload_json` | Test | outboxPayloads (T1) |
| P2-036 only the granted exception_operator resolves … | `SELECT payload_json` | Test | outboxPayloads (T1) |
| P2-029a guardian cancels own pending request | `SELECT payload_json` (cancel itself returned 200) | Test | outboxPayloads (T1) |
| P2-029a school_admin cancels; rcc read-only | `SELECT payload_json` | Test | outboxPayloads (T1) |
| P2-029a 409 STALE_VERSION while pending; missing version 422 | `SELECT payload_json` | Test | outboxPayloads (T1) |
| P2-042 rejects close for every missing requirement | 500 on hold with `responsibleStaffId` (`m.roles_json AS roles_json`) | **Product** | P1 |
| P2-042 denies rcc/exception_operator/pickup close; version rules | cascade: test 1 aborted before `openCase` was set → 422 caseId required | Product (via P1) | P1 |
| P2-042 closes with an immutable report … | cascade of test 1; then `payload_json` read | Product (P1) + Test (T1) | P1 + T1 |
| P2-042 reopen is school_admin only, audited | cascade (session never closed → NOT_CLOSED / STALE_VERSION) | Product (P1) + Test (T1) | P1 + T1 |
| P2-042 second close appends a new report | cascade | Product (P1) + Test (T1) | P1 + T1 |
| P2-017 happy path validate→preview→commit | 500 on validate (`permissions AS permissions_json`), then commit `active = 1` | **Product** | P1 + P2 |
| P2-017 commit is idempotent by checksum+school | same as above | **Product** | P1 + P2 |

Parent count check: 14 = 6 test-only (payload_json ×5, PRAGMA ×1) + /health (test-only) + 7 with product causes (P2-042 ×5, P2-017 ×2). The cancel tests were test-only on this tip; the P2-040 `isActiveInterval` fix already covers guardian cancel on PG.

## Live Postgres demo impact (DevOps: restart onto the new build to pick these up; not done here)

`PgStore` (real `pg`) uses the same `rewriteSqliteSqlForPg`, so on the current demo build:
- **Hold with `responsibleStaffId`** (`POST /v1/dismissals/{id}/hold`) → 500, including valid staff.
- **Session close** (`POST /v1/sessions/{id}/close`) → 500 whenever a held student has named staff. Close with no named-staff holds was not affected. Reopen was not directly affected.
- **CSV import** (`POST /v1/imports` validate, when an existing relationship is looked up; `POST /v1/imports/{id}/commit` creating a student) → 500.
- Not affected (test-only failures): /health, guardian/school_admin cancel, exception resolve (P2-031b/P2-036).
No migration or data change is needed. This is code only.

## Notes
- One full-suite invocation was killed externally (SIGTERM, exit 143, ~5 s in). An immediate rerun of each suite completed green. The cause is unknown and not a test failure.
