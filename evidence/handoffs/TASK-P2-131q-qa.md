# TASK-P2-131q — QA Phase 1 + P2-131a5 follow-up (plan + scaffolds + baseline)

**Opened:** 2026-12-03 20:04 America/Chicago (CST, UTC-6). **Phase 1 only** — wave execution waits for the Coordinator's merged Backend SHA (`211b90bc` is held).

**Worktree:** `/workspace/rideguard-wt-qa-p2131q`. **Branch:** `task/P2-131q-qa`. **Base / product SHA:** `d3c97391c4d7667830ad3955c95dbc757e0d46b0`.

## Deliverables

1. Plan: `docs/acceptance/P2-131q-PLAN.md` (71 cases; matrix from §10.5 / §11.2 / t529u; BLOCKED-ON-CONTRACT questions verbatim).
2. Scaffolds: `tests/acceptance/p2-131q/*` (pg-only harness, seed-relative fixtures, no-write helpers, runner with count-derived exit). Awaiting routes are not-run (`awaiting P2-131b/c merge` or similar), never silent passes. Scaffold run **3/0/14/54** exit 0 on TCP pg `:55480`.
3. Baseline on `d3c97391`, driver pg, ceiling **0019**: closed-port 55981 exit 1 ECONNREFUSED no fallback; official3 **138/0/5/0** exit 0 headless (20:12:06–20:12:48 CST); canonical **121/0/0/0** exit 0 (20:13:47–20:13:58 CST, `:55980`). No 0020. No runtime diff vs `12fe2808` / `a826b8c1` in database or cloud-api. No 12fe2808 isolation rerun needed.

## Constraints

QA paths only (`tests/acceptance/p2-131q/`, `docs/acceptance/P2-131q-PLAN.md`, `evidence/test-runs/2026-12-03-P2-131q-baseline/`, `evidence/handoffs/TASK-P2-131q-qa.md`). Local commits, no push, no remotes, no product/oracle weakening. Demo PIDs unchanged (5432/58104, 4000/59218, 3002/59271, 3003/59270, 5173/59170, 4100/59217, 3004/59272). Secret scan with live-password positive control. Disk vs `git ls-files` MATCH. `--no-ff` merge into main only if the tree is clean and the three-dot diff vs merge-base is QA paths only.

## P2-131a5 follow-up (Coordinator, 2026-12-03 8:24 PM CT)

**Opened:** 2026-12-03 20:24 America/Chicago (CST, UTC-6). Folded `09e297d4` (Merge P2-131a5 contracts) into the plan and scaffolds. Wave execution still waits on Backend's merge. Q-A1 / Q-VC2 stay OPEN.

**Worktree:** `/workspace/rideguard-wt-qa-p2131q`. **Branch:** `task/P2-131q-qa-a5` from `09e297d40eec9b9140b3e53d14c89e98e6d4e639` (ancestor check: at 09e297d4; contains `52874dce`).

**§12 (8:19 PM CST):** discard of a `held` batch is 409 `INVALID_TRANSITION` (no writes; hold unchanged; `held` is not a source). Cancel of a visit in a `held` batch is 409 `INVALID_STATE` / `batch_held` (whole cancel refused; no partial unbind). Combined with a held student lists `student_held` then `batch_held`. Session-close details use `hold_resolution_required` (not `discard_or_complete_required`). RCC `NOT_OFFERED` is correct. S1 grants unchanged; Security S4-BATCH-HOLD "discard from held is allowed" is stale.

**Cases:** added `Q131q-12.2.1a`/`1b`, `12.2.2a`/`2b`/`2c`, `12.2.3`, `12.2.4`, `12.2.5` (oracles: OpenAPI discardBatch :5949-5964, cancelVisit :5808 / :5835-5859, VisitCancelBlockerCode :7844-7856, Reconciliation*BlockerCode :7887-7904; design §14 :415-423; gaps §8 :72-78; ADR-014 :298; handoff §12). Updated, never weakened: `Q131q-10.5.12a`, `Q131q-C-HOLD-01`, `Q131q-C-SESS-01`, `Q131q-10.5.7`, `Q131q-BLK-QA1` (still BLOCKED-ON-CONTRACT; verbatim question refreshed to the a5-tightened default). Catalog **79** = **7** runnable / **58** awaiting / **14** blocked.

**Counts:** contracts **303/0** exit 0 (20:27:28–20:27:29 CST, verified). Scaffold **3/0/14/62** exit 0 on TCP pg `:55490` (20:28:01 CST). tsc clean for `p2-131q/*`. Runtime diff `d3c97391..09e297d4` over `apps packages services infra database` **changed** (`apps/parent-web` + `packages/contracts`); official3 and canonical were rerun: official3 **138/0/5/0** exit 0 headless 20:28:34–20:29:20 CST (`:55480`); canonical **121/0/0/0** exit 0 20:29:49–20:30:02 CST (`:55980`). Ceiling still 0019. Evidence: `evidence/test-runs/2026-12-03-P2-131q-a5/`.

**Constraints (unchanged):** QA paths only. Local `--no-ff` merge; never push. Demo PIDs unchanged (5432/58104 and the usual app PIDs, 20:25:01 and 20:30:16 CST). Secret scan with live-password canary. Disk vs `git ls-files` MATCH.
