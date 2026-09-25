# TASK-P2-021e — T18 focused re-run on tip a1bf220 (RG QA)

Date (America/Chicago): **2026-09-25 ~16:47 CDT**  
Worktree: `/workspace/rideguard-wt-qa-p2021`  
Branch: `task/P2-021-integrated-qa`  
Auth: default **signed-synthetic** (`AUTH_MODE` unset — NOT legacy-user-id)

## Named tip under test

| Field | Value |
|-------|-------|
| **Tip** | **`a1bf220`** (`a1bf22002437b7afa5cefb4de934d897a0ad1650`) |
| Suite-run HEAD | `a1bf220` (reset hard before suite; evidence commits after) |
| Message | `docs(status): stamp P2-021e board update` |
| Context | P2-021e T18 oracle fix integrated on `/workspace/rideguard` main |

Stage: **simulated**. **G1 NOT claimed** (focused re-run alone ≠ full gate clean G1).

## Required: parent-enhanced

| Suite | Result | Notes |
|-------|--------|-------|
| `tests/acceptance/parent-enhanced/*.test.ts` | **15/15 PASS** | **T18 PASS** (`wrong-window grant cannot mint presentation`) |

Log: `parent-enhanced-acceptance.txt`

## Optional mini-matrix (inject)

| Suite | Result |
|-------|--------|
| hold-retain | **5/5** PASS |
| t01 | **1/1** PASS |
| t08 | **2/2** PASS |
| priority-failures | **7/7** PASS |
| parent-delegate-authz | **8/8** PASS |
| attack-fixtures | **17/17** PASS |
| reconnect-no-replay | **7/7** PASS |

Logs: `smoke-*.txt`

## Optional Jordan / Teacher Enhanced browser

| Case | Result |
|------|--------|
| `E2E_TEACHER_ENHANCED=1` Jordan + teacher-enhanced smoke | **not-run** (expensive multi-service; skipped for focused re-run) |

## G1 claim status

**NOT claimed.** This is a focused T18 / parent-enhanced confirmation on tip `a1bf220` plus a cheap inject mini-matrix. Full gate (browser harness, shells, Jordan on fresh sqlite, complete matrix) was last recorded against tip `30aa595` with T18 fail; this re-run does **not** by itself satisfy G1.

## Coordinator

Safe to ping: parent-enhanced **15/15 including T18** on integrated tip `a1bf220`; G1 still not claimed pending Coordinator decision on whether full gate re-matrix is required.
