# Engineering handoff — TASK-P2-021 (prep)

Task ID and requirement IDs: **TASK-P2-021 / RG QA** — Integrated QA gate prep (capability + coverage map). Full gate pending Coordinator-named integrated tip.  
Author and reviewer: RG QA (prep); reviewer: RG Coordinator  
Repository branch and commit: `task/P2-021-integrated-qa` @ worktree tip **`7a5b3e2`** (`7a5b3e2b14792c15099427d0f3c5aaaa93eba579`); see `git rev-parse HEAD` after evidence commit  
Specification / prior evidence read: `docs/acceptance/T17-T30-catalog.md`, `traceability.md`, `evidence/test-runs/2026-09-25-p2-008-reverify-p2015/`, P2-018 signed-auth notes, Coordinator warning on stale teacher-enhanced `:4000` @ `330a2a1`

## Objective

Prepare RideGuard QA to run the integrated acceptance gate on tip **`7a5b3e2`** (checkout + harness/browser capability only). **Do not claim G1. Do not start full integrated gate** until Coordinator names an integrated tip.

## Status

**status=prep**  
Full gate: **pending** integrated tip from Coordinator.  
Stage: **simulated**. **G1 NOT claimed.**

## Tip / worktree

| Field | Value |
|-------|-------|
| Tip | `7a5b3e2` |
| Worktree | `/workspace/rideguard-wt-qa-p2021` |
| Branch | `task/P2-021-integrated-qa` |
| Created from | `/workspace/rideguard` @ `7a5b3e2` on `main` via `git worktree add -b … 7a5b3e2` |

## Capability matrix

| Capability | Result | Notes |
|------------|--------|-------|
| Worktree + `npm ci` + build domain / device-adapters / api-client / edge / cloud-api | **passed** | Root build order needs `@rideguard/api-client` before edge on this tip |
| Acceptance harnesses start (`tests/acceptance/**`, parent-enhanced, hold-retain, priority-failures, t01, t08) | **yes** (runnable) | Default `AUTH_MODE=signed-synthetic` → inject helpers 401; `AUTH_MODE=legacy-user-id` restores Parent Enhanced 15/15 + hold 5/5 smoke; t01/t08 still fail ROLE_DENIED |
| Security parent-delegate-authz + attack-fixtures | **yes** | authz 8/8; attack-fixtures 17/17 under default |
| Simulation reconnect-no-replay | **yes** | 7/7 under default |
| Browser E2E (Playwright/Puppeteer/Cypress) | **no** | **Missing:** no E2E framework package installed/wired; no browser E2E scripts in parent-web / teacher-web / rcc / display. Chrome `151` + `DISPLAY=:12` present but unused by repo |
| Fresh sqlite seed for cloud-api | **yes** | `CLOUD_SQLITE_PATH=…/rideguard-qa-p2021.sqlite` + `npm run seed -w @rideguard/cloud-api` **passed**; do not use stale teacher-enhanced `:4000` @ `330a2a1` |

Detail: `evidence/test-runs/2026-09-25-p2-021-prep/CAPABILITY.md`

## Coverage map (existing vs gaps) — no invented gate passes

| Area | Existing tests | Gap / prep note |
|------|----------------|-----------------|
| Standard + Enhanced journeys | t01, t08, parent-enhanced T17–T23 | Standard smoke drift (roles); Enhanced needs signed-token helper align |
| Cross-family / cross-school | priority-negatives, parent-delegate-authz, attack-fixtures AB-02 | Model OK; HTTP needs auth align |
| Expired/revoked / duplicate consume | T19–T22, AB-PD-06/07/09 | Covered in parent-enhanced |
| Hold/retain + partial pickup | hold-retain-snapshot, t08 | hold OK under legacy; t08 ROLE_DENIED |
| Stale versions / stale UI | priority-failures; T25 **not-run** | API partial; browser UI **not-run** |
| Reconnect no unsafe replay | `tests/simulation/reconnect-no-replay.test.ts` | Smoke **passed** |
| Physical ≠ electronic auth | attack-fixtures INV-06 | Smoke **passed** |
| Integrated Parent→delegate QR→Teacher→authorize→physical→Parent+RCC | Partial API only | **gap / not-run** until integrated tip |

## Remaining work (post-prep)

1. Wait for Coordinator **integrated tip** name (do not run full 23/23 / G1 gate on prep tip alone as final).
2. Update QA-owned inject helpers to mint signed synthetic Bearer (mirror `services/cloud-api/test/helpers/authHeaders.ts`) — prefer over permanent `AUTH_MODE=legacy-user-id`.
3. Reconcile Standard t01/t08/priority oracles with current role/seed behavior on integrated tip.
4. If browser journeys required: add Playwright (or chosen framework) + E2E scripts; Chrome/display already available.
5. Use this worktree + fresh `CLOUD_SQLITE_PATH` for any live API; never stale teacher-enhanced sqlite/`330a2a1`.
6. Prefer relative TTL patterns from P2-008 reverify (`652a76e` / helpers on tip) if touching time windows.

## Artifacts

- `evidence/test-runs/2026-09-25-p2-021-prep/CAPABILITY.md`
- `evidence/test-runs/2026-09-25-p2-021-prep/smoke-*.txt`
- This handoff: `evidence/handoffs/TASK-P2-021.md`

## Explicit statement

**G1 is not complete. Full integrated gate is not started.** Prep-only on tip `7a5b3e2`. Stage = simulated at best.

## Next owner

**RG Coordinator** — name integrated tip when ready for full P2-021 gate; accept prep capability notes.
