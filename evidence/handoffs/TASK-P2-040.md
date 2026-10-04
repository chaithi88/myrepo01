# Handoff — TASK-P2-040 loopback demo refresh

**Owner:** RG DevOps
**Branch:** `task/P2-040-devops-demo-refresh`
**Checkout:** `/workspace/rideguard-wt-devops-p2040`
**Serving product commit (process start):** `eaf688462cddf3205e969dd151edc7153a8ff773`
**Repo main tip at measure:** `eaf688462cddf3205e969dd151edc7153a8ff773`
**Date:** 2026-10-03 America/Chicago (CT)
**Not claimed:** G1. **RG-016 stays open.** **SEC-004 stays open.**

Evidence commit on this branch is docs only. Processes were not restarted after it. They still serve the product tree of `eaf6884`.

## Before

`/workspace/rideguard-wt-devops-p2038` HEAD `16e2d04` (docs on `bc9bc01`). cloud-api :4000, edge :4100, RCC :5173, TeacherView :3002, Postgres :5432 pid 1596321. Parent :3003 down.

## Backup

`evidence/test-runs/2026-10-03-p2-040-demo-refresh/backup/` (cloud + edge JSON). No `pg_dump` in the embedded binaries.

## Migration

Not a new schema change. `0012_p2_039_idempotency_response_status.sql` re-run on `rideguard_cloud` only; `IF NOT EXISTS` no-op (column already there from P2-039). `npm run migrate` not used. Edge `response_status` still absent. No `--force`, no `--reset`, no seed. Sticky tenant unchanged (1 tenant, 9 users, 9 memberships).

## Running after refresh

| Service | URL | PID | cwd |
|---------|-----|-----|-----|
| Postgres 18.4 | 127.0.0.1:5432 | 1596321 | preserved cluster (not restarted) |
| cloud-api | http://127.0.0.1:4000/health `persistence: pg` | 1761882 | this worktree `services/cloud-api` |
| edge | http://127.0.0.1:4100/health `actuationEnabled: false` | 1761881 | this worktree; journal still p2038 `services/edge/data` |
| RCC | http://127.0.0.1:5173/ HTTP 200 | 1761840 | this worktree |
| TeacherView | http://127.0.0.1:3002/ HTTP 200 | 1761904 | this worktree |
| Parent UI | :3003 | not running | not in LOCAL_DEMO |

`SIGNAL_ACTUATION_ENABLED=false`.

## Cancel probe

Guardian API create failed, so a pending synthetic row was inserted for the probe and removed after cancel did not persist.

| Step | HTTP | Body code |
|------|------|-----------|
| GET plan / POST change-request as Avery | 403 | `RELATIONSHIP_DENIED` |
| POST cancel as userOakRcc (real pending id) | 403 | `ROLE_DENIED` |
| POST cancel as Avery (`Idempotency-Key`, `expectedVersion: 1`) | 403 | `RELATIONSHIP_REQUIRED` |
| Live pickup plan | unchanged | both plans `car` version 1 |
| Persisted disposition | not cancelled | stayed `pending_school_review` until probe row removed |

## UI

Cannot check. Parent dev server is not running, and the page is client-rendered. No screenshot. No UI claim.

## Defect (do not treat as fixed)

`isActiveInterval` compares `String(pg Date)` to an ISO timestamp, so active guardian relationships look future-dated on TCP Postgres. Guardian cancel cannot succeed until that comparison uses real instants. Proposed fix is in `NOTES.md`. Not implemented.

## Chandra

None. Migration was not destructive.

## Coordinator

Integrate this evidence branch if wanted. Do not call this G1. RG-016 and SEC-004 stay open. Backend owns the timestamp comparison defect before a guardian cancel can be shown on the preserved demo.
