# Handoff — TASK-P2-038 loopback demo rebuild

**Owner:** RG DevOps  
**Branch:** `task/P2-038-local-demo-rebuild`  
**Serving commit:** `bc9bc0180bc3cc23f79da30693a61af8bfa65c01`  
**Checkout:** `/workspace/rideguard-wt-devops-p2038`  
**Date:** 2026-10-03 America/Chicago (CT)  
**Status:** stack_up (loopback). No public tunnel. No external deploy.  
**Not claimed:** G1. RG-016 is **not** closed.

Product behavior was previously verified at `cc4edee`. This tip adds evidence only; the processes below were started from `bc9bc01`, not from the older P2-032 worktree.

## Running

| Service | URL | Listener PID |
|---------|-----|----------------|
| TCP Postgres 18.4 | `127.0.0.1:5432` | 1596321 |
| cloud-api | http://127.0.0.1:4000/health (`persistence: pg`) | 1596951 |
| edge | http://127.0.0.1:4100/health (`actuationEnabled: false`) | 1596949 |
| RCC | http://127.0.0.1:5173/ (HTTP 200) | 1596902 |
| TeacherView | http://127.0.0.1:3002/ (HTTP 200) | 1596971 |

`git rev-parse HEAD` in the serving checkout: `bc9bc0180bc3cc23f79da30693a61af8bfa65c01`.

## Data

**Preserved: yes.** No `--reset`, no `seed --force`. Sticky tenant `Synthetic District Alpha` (`11111111-1111-4111-8111-111111111111`) still the only tenant. Counts unchanged: 8 `app_user`, 5 students, 8 memberships, 0 pickup-plan change requests. Seed log: `seed skipped: tenant already present`.

`npm run migrate` skipped existing `schema.sql` relations and applied additive migrations through `0011` (adds `membership.version`). Not a wipe.

## Verifications on the running API

1. **PASS** — GET `/v1/me` (userOakRcc) HTTP 200, `memberships[0].version` = 1.
2. **PASS route registered / handler error** — POST `/v1/pickup-plan-change-requests/{id}/cancel` HTTP **500** `INTERNAL`, not 404. TCP `idempotency_record` has no `response_status` column (`database/schema.sql`); sqlite schema does. `beginIdempotent` fails. Backend schema follow-up, not a DevOps wipe.
3. **PASS** — `classroomAssignments` present on GET `/v1/me` (empty array for this actor).
4. **PASS** — GET `/v1/exceptions` HTTP 200 for userOakRcc (`rcc_operator`).
5. **FAIL** — `userOakExceptionCover` `33333333-3333-4333-8333-3333333333a6` is **not** in the preserved DB. GET `/v1/me` HTTP 401 `UNAUTHENTICATED`. Cannot show pickup_staff-only on the live API without a reseed. Did not `--force`.
6. **PASS** — edge `actuationEnabled: false`.

Evidence: `evidence/test-runs/2026-10-03-p2-038-local-demo/`.

## Chandra

No action. Do not install Docker/Postgres on the Mac. Do not reseed unless someone explicitly accepts a wipe of the sticky synthetic tenant.

## Coordinator

Integrate this docs branch if wanted. Backend owns: (a) additive Postgres column `idempotency_record.response_status` so cancel works on TCP, (b) how to land `userOakExceptionCover` without `--force` on a sticky tenant. Do not treat this restart as G1 or as closing RG-016.
