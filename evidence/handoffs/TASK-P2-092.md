# Handoff: TASK-P2-092 demo refresh prep (DevOps)

- **Date:** 2026-10-25 CT.
- **Authorization:** Chandra, 2:15 PM CT. Local synthetic only, no push.
- **Branch:** `task/P2-092-refresh-prep`, at main `1fe6030`. Committed locally, not pushed.
- **Evidence:** `evidence/test-runs/2026-10-25-p2-092-refresh-prep/` (see its README).
- **Runbook:** `infra/DEMO_REFRESH_RUNBOOK.md`.

## Demo state: unchanged
- **Serving:** `/workspace/rideguard-wt-devops-p2089` (product e453dc0).
- **PIDs:** postgres 34180, cloud-api 36168, edge 36175, rcc 36143, teacher 36212, parent 36213. These are the same before and after this task.
- **Row counts:** identical before and after. rideguard_cloud has 49 tables. rideguard_edge has 47 tables, all with 0 rows.
- **Not applied to the demo:** no migration, restart, seed or delete. 0018 is not on live.
- **p2089 uncommitted (not mine, untouched):** `M apps/{parent,teacher}-web/next-env.d.ts`, `?? apps/parent-web/{AGENTS,CLAUDE}.md`. These look like Next/dev-generated files.

## Backups (pg_dump 18.6 -Fc, 14:19 CT)
`/workspace/rideguard-backups/2026-10-25-p2-092/`
- `rideguard_cloud.dump`: sha256 `519f835d82df6598ecbda2ba102947e41151c78392af7b81f150caef47a4aa07`
- `rideguard_edge.dump`: sha256 `847db9fa38299228a9931ddde34abfbe0b01bbec791515035fe45c7a7b810614`

Both restores were verified. Every table count matches live (49/49 and 47/47).

## 0018 (`0018_p2_088_release_reservation_party.sql`)
- **Additive.** It only relaxes NOT NULL, adds nullable columns, FKs and a partial unique index, and adds the XOR CHECK (`NOT VALID` then `VALIDATE`). It has no DROP of objects, no DELETE, TRUNCATE, RENAME, ALTER TYPE or UPDATE.
- **Restored demo copy:**
  - Run 1 applies cleanly (psql -1 and migrate.mjs). VALIDATE passes because there are 0 rows, and counts are preserved.
  - Run 2 fails with `constraint "release_reservation_exactly_one_party" ... already exists`. The whole file rolls back, so there is no damage. It is **not idempotent**.
- **Fresh empty DB:** migrate.mjs fails on the **first** run, because schema.sql already creates the constraint. The schema still ends up complete. This reproduces the bug that **P2-099** is fixing.
- **Backend recommendation:** guard the ADD CONSTRAINT. For example, use a `DO $$ ... IF NOT EXISTS (select 1 from pg_constraint where conname=...)` block, or DROP CONSTRAINT IF EXISTS before ADD.
- **No other pending migrations.** 0018 is the only migration newer than the demo cloud (live = 0017).
- **Order matters.** Apply 0018 (P2-099 version), then restart on 1fe6030+. Without 0018, the 1fe6030 code returns 500 on the delegation reserve (insert `visit_party_id`) and on dismissal handoff (select `guardian_user_id`). e453dc0 is compatible with the 0018 schema.
- **Ready for P2-099:** `p2092_scratch_cloud_p2099` is a pristine restore at 0017 for the fixed-version dry-run.

## Edge
Edge persists only to the NDJSON journal (`EDGE_DATA_DIR=/workspace/rideguard-wt-devops-p2038/services/edge/data`, journal 0 bytes). Evidence:
- The edge has no pg dependency, no DATABASE_URL, and no :5432 sockets.
- `pg_stat_activity` shows 0 rideguard_edge connections.
- All 47 edge tables have 0 rows and zero ins/upd/del since the Oct 16 stats reset.
- `EDGE_DATABASE_URL` and `rideguard_edge` appear only in infra scripts and docs.

**Conclusion:** the edge 0012/0015/0016/0017 gap does not affect any demo journey (P2-072: parity/CI mirror only).

Never run bare `npm run migrate`: it targets both DBs.

## Delegate-flow flags (detail in runbook §7c)
- 1fe6030 needs 0018.
- NF-1: delegation reserve requires a QR-validated `visit_party` delegate. After a guardian arrival it returns 409 VISIT_MISMATCH.
- The seeded grant is past its window. Reading or validating it lazily writes `expired`, so create a fresh delegation for the demo.
- delegate-web :3004 is not running.
- A QR validate overwrites Avery's guardian `visit_party` row on visit …11. Static code read, no live probe: see `evidence/test-runs/2026-10-25-p2-092-refresh-prep/party-overwrite-observation.md` (code: `services/cloud-api/src/services/authorizationProtocolService.ts` recordDelegateVisitParty ≈L271–305).
- There is no QR-bypass or delegate-without-QR flag.
- The Parent default date is still 2026-09-17.

## Open / next
- Waiting for the P2-099 tip to dry-run on `p2092_scratch_cloud_p2099` (migrate.mjs, run twice, plus a fresh-DB rerun).
- Applying anything to the demo needs a separate approval.
- Scratch DBs left in place: p2092_scratch_{cloud,edge,cloud_runner,cloud_xor,cloud_fresh,cloud_p2099}.
