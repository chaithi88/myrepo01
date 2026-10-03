# Handoff — TASK-P2-039 DevOps apply

**Owner:** RG DevOps  
**Branch:** `task/P2-039-devops-apply`  
**SQL source:** main `8b191bb018bb97c622935307916599ed73e4e58b` (Merge P2-039)  
**Serving checkout:** `/workspace/rideguard-wt-devops-p2038` still serving product commit `bc9bc0180bc3cc23f79da30693a61af8bfa65c01` (worktree tip `16e2d04` is the P2-038 evidence commit only). Processes were **not** restarted.  
**Date:** 2026-10-03 14:07 CT  
**Not claimed:** G1. **RG-016 stays open.** SEC-004 not closed.

## Applied

Yes, on preserved **rideguard_cloud** only (`127.0.0.1:5432`).

1. `ALTER TABLE idempotency_record ADD COLUMN IF NOT EXISTS response_status INTEGER NOT NULL DEFAULT 0` from `database/migrations/0012_p2_039_idempotency_response_status.sql`. Applied with node-pg. Embedded binaries have no `psql`. `npm run migrate` was **not** used (it also targets edge).
2. `npm run backfill:oak-exception-cover -w @rideguard/cloud-api` from `/workspace/rideguard` at `8b191bb`. Script refused path for `--force`/`--reset` was not used. Inserted only the missing cover user and membership.

No seed `--force`. No `--reset`. Sticky tenant not wiped. Edge DB not modified (`idempotency_record.response_status` still absent on `rideguard_edge`).

## Data preserved

| | before | after |
|---|---:|---:|
| app_user | 8 | 9 |
| membership | 8 | 9 |
| tenant | 1 | 1 |
| idempotency_record | 0 | 0 |
| other public tables | unchanged | unchanged (42) |

Cover row: user `33333333-3333-4333-8333-3333333333a6`, membership `aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa9`, roles `['pickup_staff']`, version 1.  
userOakRcc `33333333-3333-4333-8333-333333333301` membership `aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1` still `rcc_operator` + `pickup_staff`, version 1.

## Live API (no restart)

Same PIDs as P2-038 (cloud-api 1596951, edge 1596949, RCC 1596902, TeacherView 1596971, postgres 1596321), started 13:55 CT.

- `GET /health` cloud-api: `ok`, `persistence: pg`
- Edge health: `actuationEnabled: false`, `signalActuationEnabled: false`
- `GET /v1/me` cover user: **200**, roles `pickup_staff` only, version 1, `exception_operator` false
- `GET /v1/me` userOakRcc: **200**, roles `rcc_operator` + `pickup_staff`, version 1
- `POST /v1/pickup-plan-change-requests/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01/cancel` (same missing id that 500'd on P2-038): **404** `NOT_FOUND` "Change request not found". Not 500. Body does not mention `response_status`. No idempotency row written.

Column on cloud: `response_status integer NOT NULL DEFAULT 0`.

## Evidence

`evidence/test-runs/2026-10-03-p2-039-apply/` (`before.json`, `after.json`, `probe.json`, `NOTES.md`).

## Next

**RG Coordinator:** integrate this evidence branch. Do not treat this as G1. RG-016 remains open.  
**RG Backend:** no further DevOps action unless a real cancel that writes `idempotency_record` should be exercised. Schema gap that caused the P2-038 500 is closed on the preserved cloud DB.
