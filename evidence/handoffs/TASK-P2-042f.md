# TASK-P2-042f — Visit resolve atomicity and related defects (Security P2-045s FAIL obs e)

- Branch: `task/P2-042f-visit-resolve-atomicity` (local only, not pushed, not merged)
- Parent: main `e6a53ec6de131bf3860530c84dee2691efa071b9` (re-measured: `git log main` tip at start)
- Impl: `39c5631e5548e1b902eacc5bbbb7dc3c614106bd`
- No policy change. No role change (userOakRcc unchanged; no exception_operator in the Oak seed). RG-016 open, SEC-004 open, G1 unchanged. Shared demo and ports 4000/4100/3002/5173 not touched; no seed --force/--reset; no live migration; no schema/migration change. `apps/rcc` not changed.
- Source of the reproduction: Security's P2-045s probe `/workspace/scratch-p2045s/probe-p2045s.test.mts` and its logs `probe-sqljs.log` / `probe-pglite.log` (not committed in the repo; no P2-045s file exists under `evidence/` or `docs/security`). Sequences used: "obs e re-bind attempt" (expectedVersion 999 + selectedVehicleId → 409 VERSION_CONFLICT but visit re-linked) and "obs e rebind bypass (clean)" (queued disassociated visit, correct version + selectedVehicleId → 409 INVALID_TRANSITION but re-linked; then batch create 201, lock 200, stage 200, authorize-exit 200, signal_command +1). The probe's `500/INTERNAL` on create-batch is item 4.

## Items

| # | Status | Note |
|---|---|---|
| 1 | Done | `visitService.resolveVisit`: visit/session reads, vehicle scope check, transition (state + version) check and every write run in one `db.transaction`; no write happens before the checks pass. The state/version UPDATE is version-guarded and re-read; a mismatch throws 409 `VERSION_CONFLICT` and rolls back. The vehicle/family link is written only after the checks. A rejected resolve now changes nothing: visit vehicle/family/state/version, audit, visit_disassociation, idempotency record, batch, signal_command, outbox all unchanged; batch create stays 409 `VISIT_DISASSOCIATED` (so no batch exists to lock), and stage/authorize-exit on a batch that already holds the visit stay 409 with no signal command. |
| 2 | Done | `batchService`: `VISIT_DISASSOCIATED` is keyed on a `visit_disassociation` row for the visit (school-scoped), not on empty vehicle/family. No route ends a disassociation, so every recorded one is active. Also re-checked inside the stage and authorize-exit write transactions (the existing pre-check keeps error ordering, incl. before the version compare on authorize-exit). Handoff and Enhanced reserve/commit untouched. A queued visit with legitimately empty vehicle/family (created needs_resolution, resolved without a vehicle; no record) is a real state and is batchable (test). |
| 3 | Done | `exceptionsService.resolveException`: inside the resolve write transaction the case is re-read, state/version re-checked, then `assertSecondaryApprovalGate` runs, then the workflow and writes. Tests: gate reads and the resolve write are in the same transaction (spy); an approval invalidation fired from another call chain at the moment of the gate check is serialized after the commit (order `gate-check, resolve-write, invalidated`; on the parent it lands between); stale approval → 409 `SECONDARY_APPROVAL_STALE` with nothing changed; forced failure after the gate rolls back case, visit, disassociation, audit and outbox. The gate is still unreachable through the two B1 types (no executable action); tests re-type a real proposed+approved custody case to `mismatched_tag_plate` by SQL to drive it. |
| 4 | Done | `createBatch`: a visit already in a batch (`batch_visit.visit_id` UNIQUE) → 409 `VISIT_ALREADY_BATCHED` (was 500 INTERNAL). Covers a second batch, Security's sequence (visit placed in a batch while queued) and duplicate ids in one request; the failed create rolls back. No existing contract code fit (`VISIT_NOT_QUEUED` is wrong for a queued visit) → **new code, Architect follow-up**. |
| 5 | Done (contained) | Assessment: all three adapters used a client-wide `inTx` flag. sql.js and PGlite (one connection each): while a transaction was open, any other request's statements ran on that connection (saw and joined uncommitted work, were rolled back with it), and another request's `transaction()` was treated as nested and joined the open one. pg (Pool): `runner()` returned the open tx's `PoolClient` to every request, so other requests ran inside it, and a second transaction joined the first. Fix, inside the adapters only (no call site changes): `src/db/txScope.ts` (`AsyncLocalStorage` + FIFO lock). sql.js/PGlite: a transaction holds the connection lock until COMMIT/ROLLBACK; statements/transactions from other call chains wait; nested calls in the same call chain still join. pg: the tx client is bound to its call chain; others use the pool (own connection); concurrent transactions each get their own client. Tests on sql.js/PGlite show an outside read does not see uncommitted rows, an outside write and an outside transaction are not rolled back with the open one, and a concurrent API request completes independently; pg covered by a fake-pool unit test (no TCP Postgres started). |

## New error codes

- `VISIT_ALREADY_BATCHED` (409, `POST /v1/batches`) — new; Architect to add to OpenAPI `/batches` 409 list.

## Tests (per driver)

New: `services/cloud-api/test/visit-resolve-atomicity-p2-042f.test.ts` — 30 tests / 13 suites: 14 per driver (sql.js, PGlite) + 2 pg fake-pool. Against the parent `src` the same file is 11 pass / 19 fail.

| Command | Result |
|---|---|
| `cd services/cloud-api && node --import tsx --test test/visit-resolve-atomicity-p2-042f.test.ts` | 30 / 30 pass |
| `cd services/cloud-api && npm test` (sql.js default) | 282 tests, 75 suites, 282 pass, 0 fail (parent: 252/252) |
| `cd services/cloud-api && CLOUD_DB_DRIVER=pglite npm test` | 282 tests, 268 pass, 14 fail. Parent: 252 tests, 238 pass, 14 fail — the identical 14 (test-file sqlite-isms such as `PRAGMA` and `payload_json` column reads in older suites written for sql.js only); no new failure. The suites that pin their driver (042d, 042b, 039, 042, W1-022, and the new file) run both drivers and pass. |
| `cd services/cloud-api && npx tsc -p tsconfig.json --noEmit` | exit 0 |
| `cd packages/contracts && npm test` | passed=59 failed=0 |
| `npx vitest run realapi --root apps/rcc` | 1 file, 12 / 12 pass |

## Follow-ups

- Architect: add `VISIT_ALREADY_BATCHED` (409) to `POST /batches`; reword `VISIT_DISASSOCIATED` (OpenAPI `/batches`, `/stage`, `/authorize-exit`, RG016 doc) from "disassociated and has no vehicle or family" to "has a recorded visit disassociation".
- `POST /batches/{id}/lock` has no `VISIT_DISASSOCIATED` check (not in the contract). With create blocked there is no normal path to a locked batch holding a disassociated visit, and stage/exit still block it; left as is (no policy change).
- Handoff and Enhanced reserve/commit with a disassociated visit: still pending Chandra; untouched.
- Pre-existing, not changed: `stageBatch` / `lockBatch` UPDATE ... AND version = ? do not verify the affected row count.
- PGlite-under-env failures (14) are pre-existing test-portability issues, not product defects; out of scope.
