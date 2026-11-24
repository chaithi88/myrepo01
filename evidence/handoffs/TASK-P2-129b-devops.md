# TASK-P2-129b — DevOps PREP + full rehearsal on a copy

Observed Tuesday, Nov 24, 2026, 6:16 AM through 6:28 AM CST (America/Chicago). Local synthetic / loopback only.

## Objective
Back up and refresh the local synthetic demo to **exactly** `c8e0662e7325f4629fccfa285e2b427886cab6fd` (runtime `a6827d11`) with migration 0019 under Security P2-125s5 conditions. **Not** `a826b8c1`. Live steps (start PG on the original data dir with crash recovery, apply 0019 to live) were **not authorized** and were **not run**. Chandra's own yes is still required for live.

## Input revision
Evidence worktree `/workspace/rideguard-wt-devops-p2129b`, branch `task/P2-129b-devops` from current main `5015e797e0599ea911a29a7fc58497651b799542` ("Update board: P2-125s7 merged…"). Serve worktree `/workspace/rideguard-wt-devops-p2129b-serve` detached at `c8e0662e7325f4629fccfa285e2b427886cab6fd`, left clean (next-env.d.ts reverted). Runtime trees vs `a6827d11` differ only in `services/cloud-api/test/**` (45 files); apps/packages/services/infra/database excluding tests: empty. 0019 SHA256 `fda1e2f1712d52cf783f426cd715f3c118f266597d022dd5db9c8107cf06cbdf`.

## What was done
1. **Re-verify, read-only.** After workspace hydration settled (~6:18–6:19 AM CST), demo ports 5432/4000/4100/5173/3002/3003/3004 were free. Original cluster still `in production` (checkpoint 0/90739C0, redo 0/9073968, last modified Fri Oct 30 14:48:57 2026). SHA256 vs Nov 12 manifest: 7206 files, 197639143 bytes, **SHA256_PASS** (0 missing/extra/changed). Re-hashed after rehearsal stop at 6:28:02 AM CST: still exact match. `postmaster.pid` left in place. Disk/inodes comfortable (`/workspace` 95G / 7.3M inodes free). Dedicated PG 18.4 tools and PGDG client 18 restored; p2089 `node_modules` not recreated; no other-agent 55xxx PG touched.
2. **Backups** under `/workspace/rideguard-backups/2026-11-24-p2-129b/` (700/600): fresh cold copy verified against Nov 12; serve-config copies (no real dotenv; no secrets in this handoff); after copy recovery, `pg_dump -Fc` both DBs (read-only `PGOPTIONS`) + SHA256SUMS + `pg_restore --list`. Cloud `7656a982e11fa1cc88ed6db2f26c190971528bdce190c17916ae068b922ca2ad` (141231 B); edge `0900ca24bd3216c2298e443d943d6ca59518813100643f1306566a471e5b29f4` (124741 B). These dumps represent the same data as live (live was not running).
3. **Serve worktree** created at c8e0662e; `npm ci` + four prebuilds with agent-env cleared. No serve-tree commits.
4. **Rehearsal on a copy.** Started 18.4 on `127.0.0.1:55432` (PID 10583, 6:22:49–6:27:25 AM CST). Recovery: same short redo 0/9073968 → 0/9073A38, normal end-of-WAL at 0/9073A70, no PANIC/corruption. Security pre-apply query in a READ ONLY transaction: **0 rows**. 0019 applied cloud-only with `psql -X -1 -v ON_ERROR_STOP=1` (never plain `npm run migrate`). Index `dismissal_session_one_operational_date` + nullable `invalidated_release_commit_id` / `invalidated_at` present; edge untouched; row counts 49/47 unchanged (`NO_DIFFERENCES`). All six apps ran on alternate loopback ports 4900/4910/5917/5922/5923/5924 without code changes, actuation false, helpers unset, health 200. Arrangement A journeys on the copy: guardian path PASS (after binding Avery's user id); delegate QR PASS; teacher verify PASS (after binding the delegation id); RCC read of existing session PASS; no session started on 2026-09-25. Honest FAILs of the P2-109 `driverPersonId` placeholders (`422 DRIVER_PERSON_MISMATCH`). x and s2 SKIP. Apps and PG stopped cleanly; rehearsal copy kept.
5. **Prepared, not run:** `evidence/test-runs/2026-11-24-P2-129b/live/PREPARED-LIVE-CUTOVER.sh` (refuses without `RG_P2129B_LIVE_AUTHORIZED=CHANDRA_YES`, refuses busy ports, refuses non-loopback, refuses pre-check ≠ 0). Confirmed refuse-gate exit 2; :5432 still down.

## Journeys (copy only) — pass / fail / skip

| Step | Result |
|---|---|
| GET /v1/me × 7 | PASS |
| Jordan inventory (`ready_for_pickup` v1 on …11, pre-handoff) | PASS |
| k (today, change-request, cancel+replay, arrival created:false) | PASS |
| k-dv `guardian-avery-synthetic` | FAIL 422 `DRIVER_PERSON_MISMATCH` (NF-14; current contract) |
| k-dv-bound Avery `…3306` | PASS 201 |
| k-release + k-handoff | PASS (`release_authorized`) |
| v (Riley visit in existing session …201) | PASS |
| g / h / i (delegation + QR on Riley visit; …11 untouched) | PASS |
| j `delegate-pat-synthetic` | FAIL 422 `DRIVER_PERSON_MISMATCH` (NF-14; current contract) |
| j-bound recorded grant `81b3750a-…` | PASS 201 |
| x delegate reserve/commit/handoff | SKIP (known 403 `AUTHORIZATION_INVALID`, seed-only `authorized_driver`) |
| s2 second same-date session | SKIP (must not start a session on a date that already has one; known 409 `ALREADY_CONSUMED`) |
| RCC snapshot of …201 | PASS 200, no start |

Draft demo script: `evidence/test-runs/2026-11-24-P2-129b/DEMO_SCRIPT.md`.

## Hard limits honored
No initdb, no `pg_resetwal`, no reset/wipe/seed, no plain `npm run migrate`, no writes on the original data dir except read-only checksums, no product code fixes, no QR bypass, no push, loopback only, `SIGNAL_ACTUATION_ENABLED=false`, demo helpers unset, p2089 / `rideguard-tools` tree / other agents' worktrees and PGs not cleaned. Tokens and the mock control-file nonce are redacted. No Canvas. No external messages.

## GO / residual
**Rehearsal: complete.** Prep for a later live cutover is ready, pending **Chandra's own yes**. Until then the original cluster stays down, `in production`, with `postmaster.pid` left in place.

Update the draft DEMO_SCRIPT (and any operator run of k-dv / j) to send the **recorded pickup person** as `driverPersonId`, not the P2-109 placeholders.

## Evidence
- This handoff.
- `evidence/test-runs/2026-11-24-P2-129b/` (README, rehearsal logs, journey probes, health, original re-verify, prepared live script, draft DEMO_SCRIPT).
- Backups (not in git): `/workspace/rideguard-backups/2026-11-24-p2-129b/`.
