# TASK P2-099 — migration 0018 idempotency + lockBatch disassociated-visit check

- Owner: RG Backend (executor)
- Branch: `task/P2-099-migration-0018-lockbatch` (local only — not pushed, not merged)
- Worktree: `/workspace/rideguard-wt-backend-p2099`
- Base: `6e5d500` "Merge Security P2-088s evidence (NF-4 finding, Oct 16)"
- Commits:
  - `c8def5f` part 1 — 0018 re-run safe (impl + test + part-1 evidence)
  - `525aa9b` part 2 — lockBatch refuses a batch holding a disassociated visit (impl + test + part-2 evidence)
  - tip — this handoff + full-suite evidence (see `git log`)
- Evidence: `evidence/test-runs/2026-10-25-p2-099/` (all `.txt`; scripts under `scripts/`)
- Status: DONE. Part 1 unblocks the DevOps 0018 dry run.

## Part 1 — 0018 truly idempotent

### Root cause
`database/migrations/0018_p2_088_release_reservation_party.sql` had a bare
`ALTER TABLE release_reservation ADD CONSTRAINT release_reservation_exactly_one_party CHECK (...)`.
`schema.sql` already contains that constraint, so on a **fresh DB** `infra/.../migrate.mjs`
(schema.sql then 0002+) failed with exit 1:

```
0018_p2_088_release_reservation_party.sql failed (whole file rolled back):
constraint "release_reservation_exactly_one_party" for relation "release_reservation" already exists
```

On a **demo-state DB** (through 0017) the first run applies 0018 fine (exit 0) but **every
later migrate run fails the same way (exit 1)** — i.e. the demo itself would break on its next
migrate after 0018. Extra finding, not just a fresh-DB problem.

It was hidden because the PGlite store, `infra/pglite/migrate.mjs` and
`tests/acceptance/tcp-pg-harness.ts` `applyProductSchema` all swallow "already exists" as an
"idempotent skip". Those were **left unchanged** (reported only; worth a follow-up so the
harness fails the way migrate.mjs does).

### Fix (additive; migrate.mjs NOT modified — verified identical to 6e5d500)
- `ADD CONSTRAINT ... NOT VALID` wrapped in `DO $p2_088$ ... IF NOT EXISTS (SELECT 1 FROM pg_constraint
  WHERE conname='release_reservation_exactly_one_party' AND conrelid='release_reservation'::regclass) ...`,
  followed by an unconditional `VALIDATE CONSTRAINT` (no-op when already valid).
- `CREATE UNIQUE INDEX IF NOT EXISTS release_reservation_one_commit_per_visit_student` (unchanged, already guarded).
- Other statements checked for re-run safety: `ALTER COLUMN delegation_id DROP NOT NULL` (idempotent),
  `ADD COLUMN IF NOT EXISTS guardian_user_id / visit_party_id` with FKs (idempotent). No destructive DDL.
- `schema.sql` and `database/sqlite/schema.sqlite.sql` already carry the constraint + index → parity kept, not modified
  (sqljs parity test asserts index present and XOR CHECK enforced).
- 0016 / 0017 checked: only `CREATE TABLE/INDEX IF NOT EXISTS` and `ADD COLUMN IF NOT EXISTS` → **not affected**.
  A scan of all 0002+ migrations finds 0018 was the only bare `ADD CONSTRAINT`; the new test enforces that going forward.

### Proof on throwaway TCP pg (127.0.0.1:55991, embedded pg 18.4, user rg_p2099, DBs `p2099_*`; never 5432 / rideguard_cloud)
| DB | run | pre-fix (6e5d500 0018) | post-fix |
|---|---|---|---|
| fresh (schema.sql + 0002+) | 1 | **exit 1** | exit 0 |
| fresh | 2 | **exit 1** | exit 0 |
| demo-state (ea95b85^ schema + 0002..0017 + synthetic rows) | 1 | exit 0 | exit 0 |
| demo-state | 2 | **exit 1** | exit 0 |

Demo-state row counts (48 tables, 15 rows total) **identical** before, after run 1, after run 2:
app_user 2, delegation 2, dismissal_session 1, release_reservation 2, school 1, student 2,
student_dismissal 2, tenant 1, vehicle_visit 1, visit_party 1 (all others 0).
After: constraint present with convalidated=true, unique index present, delegation_id /
guardian_user_id / visit_party_id nullable, FKs present.
Files: `p1-prefix-migrate.txt`, `p1-prefix-exit-codes.txt`, `p1-postfix-migrate.txt`, `p1-postfix-exit-codes.txt`.
pg torn down: `p1-pg-stop.txt` (stopped + removed /tmp/p2099-pg; nothing listening on 55991).

### Test `services/cloud-api/test/migration-0018-idempotent-p2-099.test.ts`
| run | pre-fix | post-fix |
|---|---|---|
| pglite + sqljs | 1/5 pass (4 fail) | 5/5 |
| TCP pg | 1/6 pass (5 fail) | 6/6 |

## Part 2 — lockBatch disassociated-visit check
`services/cloud-api/src/services/batchService.ts` `lockBatch` now calls the same
`assertBatchHasNoDisassociatedVisit(db, actor, batchId)` as stageBatch, in the same order:
body validation (`ORDER_NOT_CONFIRMED` 400, unchanged, still first) → `getBatchScoped` (404/403 scope) →
**disassociated check (409 `VISIT_DISASSOCIATED`)** → session / version / transition; repeated as the
first statement inside `db.transaction` (race re-check). Refusal writes nothing. No role or auth changes.

Pre-fix: lock returned 200 on a batch holding a disassociated visit, and `VERSION_CONFLICT` instead of
`VISIT_DISASSOCIATED` with a stale version.

### Test `services/cloud-api/test/lock-batch-disassociated-p2-099.test.ts`
Synthetic test-local school_admin; covers control 200, 409 + full no-write snapshot (batch, batch_visit,
audit, signal, outbox, idempotency_record, disassociations) + same-key retry still 409, ordering
(stale version, already-locked batch: same code as stage), cross-school actor gets 403/404 with no visit-id leak,
and in-transaction re-check (disassociation injected after the pre-check → 409, nothing written).
| run | pre-fix | post-fix |
|---|---|---|
| sqljs + pglite | 4/10 pass (6 fail) | 10/10 |
| TCP pg | 2/5 pass (3 fail) | 5/5 |

## Full runs at tip of part 2 (525aa9b), sequential
| run | result | file |
|---|---|---|
| cloud-api full, sql.js (CLOUD_DB_DRIVER unset), --test-concurrency=3 | **840/840 pass** | `12-cloud-api-sqljs-conc3.txt` |
| cloud-api full, PGlite, --test-concurrency=3 | **840/840 pass** | `13-cloud-api-pglite-conc3.txt` |
| TCP pg: P2-099 new + migration tests | 11/11 pass | `20-pg-new-and-migration-tests.txt` |
| TCP pg: P2-088 regression | 24/24 pass | `21-pg-p2088-regression.txt` |
| `npm run typecheck` (all) | exit 0 | `30-typecheck-all.txt` |
| contracts | exit 0 | `31-contracts.txt` |

Note: the first full-suite attempt at default concurrency (8) is kept as `10-*.txt` / `11-*.txt`
(sql.js 832/834, PGlite 796/804). Those failures were the **box-wide OOM killer** (shared 16 GB, no swap;
dmesg "Out of memory: Killed process … (node)"): SIGKILLed test files after their subtests had passed,
plus one P2-088 race round timing out to RESERVATION_EXPIRED under load. The re-run at concurrency 3
(`SUMMARY-rerun.txt`, `scripts/rerun-lowconc.sh`) is clean on both drivers. No code change between the runs.

## Constraints honoured
Local only (no push/merge); demo and ports 4000/4100/3002/3003/5173/5432 untouched (still listening, not
touched); no seed --force/--reset; no role changes; synthetic data only; authorization not widened;
migrate.mjs unchanged; `/workspace/rideguard-wt-backend-p2094` and `/workspace/coord-verify-1025` not touched.

## Follow-ups (not done here)
1. Make PGlite store / `infra/pglite/migrate.mjs` / `tcp-pg-harness.ts` stop swallowing "already exists" for 0002+ migrations so this class of bug fails in tests.
2. Demo pg: once 0018 (fixed) lands, the next demo migrate will be exit 0; with the old 0018 it would be exit 1.
