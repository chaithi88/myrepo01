# Engineering handoff — TASK-P2-021 (harness-ready)

Task ID and requirement IDs: **TASK-P2-021 / RG QA** — Integrated QA gate prep → harness-ready (Playwright + signed-synthetic mint).  
Author and reviewer: RG QA; reviewer: RG Coordinator  
Repository branch and commit: `task/P2-021-integrated-qa` @ see `git rev-parse HEAD` after evidence commit  
Specification / prior evidence read: `evidence/test-runs/2026-09-25-p2-021-prep/`, `evidence/test-runs/2026-09-25-p2-021-playwright-auth/`

## Objective

Wire Playwright browser E2E under QA paths and align acceptance inject helpers to default `AUTH_MODE=signed-synthetic` so gate suites run without legacy. **Do not claim G1. Do not start full integrated gate** until Coordinator names Stream A + Teacher/RCC integrated tip.

## Status

**status=harness-ready**  
Playwright + mint helpers: **ready** (Coordinator may be pinged).  
Full gate: **pending** integrated tip.  
Stage: **simulated**. **G1 NOT claimed.**

## Tip / worktree

| Field | Value |
|-------|-------|
| Rebase base | `0d87037` |
| Worktree | `/workspace/rideguard-wt-qa-p2021` |
| Branch | `task/P2-021-integrated-qa` |
| Prep after rebase | `427ee79` |

## Capability (post harness)

| Capability | Result |
|------------|--------|
| Signed-synthetic acceptance inject | **passed** — mint via cloud-api `mintSyntheticToken` |
| parent-enhanced / hold / t01 / t08 / priority / security / reconnect | **passed** under default AUTH |
| Playwright + Chrome 151 + DISPLAY=:12 | **passed** harness + Parent/Teacher/RCC shell smokes |
| Teacher Enhanced vs physical journey | **blocked** until tip named |
| Full integrated gate / G1 | **not-run** / **not claimed** |

Detail: `evidence/test-runs/2026-09-25-p2-021-playwright-auth/SUMMARY.md`

## Explicit statement

**G1 is not complete. Full integrated gate is not started.** Harness-ready only. Stage = simulated at best.

## Next owner

**RG Coordinator** — may treat Playwright+mint as ready; name Stream A + Teacher/RCC integrated tip when full P2-021 gate should run.
