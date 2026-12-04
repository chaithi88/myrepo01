# TASK-P2-131q — QA Phase 1 (plan + scaffolds + baseline)

**Opened:** 2026-12-03 20:04 America/Chicago (CST, UTC-6). **Phase 1 only** — wave execution waits for the Coordinator's merged Backend SHA (`211b90bc` is held).

**Worktree:** `/workspace/rideguard-wt-qa-p2131q`. **Branch:** `task/P2-131q-qa`. **Base / product SHA:** `d3c97391c4d7667830ad3955c95dbc757e0d46b0`.

## Deliverables

1. Plan: `docs/acceptance/P2-131q-PLAN.md` (71 cases; matrix from §10.5 / §11.2 / t529u; BLOCKED-ON-CONTRACT questions verbatim).
2. Scaffolds: `tests/acceptance/p2-131q/*` (pg-only harness, seed-relative fixtures, no-write helpers, runner with count-derived exit). Awaiting routes are not-run (`awaiting P2-131b/c merge` or similar), never silent passes. Scaffold run **3/0/14/54** exit 0 on TCP pg `:55480`.
3. Baseline on `d3c97391`, driver pg, ceiling **0019**: closed-port 55981 exit 1 ECONNREFUSED no fallback; official3 **138/0/5/0** exit 0 headless (20:12:06–20:12:48 CST); canonical **121/0/0/0** exit 0 (20:13:47–20:13:58 CST, `:55980`). No 0020. No runtime diff vs `12fe2808` / `a826b8c1` in database or cloud-api. No 12fe2808 isolation rerun needed.

## Constraints

QA paths only (`tests/acceptance/p2-131q/`, `docs/acceptance/P2-131q-PLAN.md`, `evidence/test-runs/2026-12-03-P2-131q-baseline/`, `evidence/handoffs/TASK-P2-131q-qa.md`). Local commits, no push, no remotes, no product/oracle weakening. Demo PIDs unchanged (5432/58104, 4000/59218, 3002/59271, 3003/59270, 5173/59170, 4100/59217, 3004/59272). Secret scan with live-password positive control. Disk vs `git ls-files` MATCH. `--no-ff` merge into main only if the tree is clean and the three-dot diff vs merge-base is QA paths only.
