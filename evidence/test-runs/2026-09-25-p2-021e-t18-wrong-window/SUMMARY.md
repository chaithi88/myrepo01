# TASK-P2-021e — T18 wrong-window vs expired (test evidence)

Date (America/Chicago): **2026-09-25 ~16:45 CDT**  
Worktree: `/workspace/rideguard-wt-backend-p2021e`  
Branch: `task/P2-021e-t18-wrong-window`  
Parent main tip: `b9cde78`
Impl SHA: see tip-sha.txt
Named gate tip ancestor: `30aa595`  
Auth: `AUTH_MODE=signed-synthetic` (default)

## Results

| Suite | Result |
|-------|--------|
| `services/cloud-api/test/claim-presentation-p2-010.test.ts` | **10/10** PASS (incl. 2 new P2-021e cases) |
| `tests/acceptance/parent-enhanced/*.test.ts` | **15/15** PASS (T18 fixed) |
| `services/cloud-api/test/parent-apis-p2-020a.test.ts` | **15/15** PASS |
| `npm test -w @rideguard/domain` | **24/24** PASS |
| `npm test -w @rideguard/cloud-api` | **131/131** PASS |
| `npm run typecheck -w @rideguard/cloud-api` | PASS |

## Decision (product kept)

- Past `window_end` → lazy-expire → claim outcome **`expired`** (P2-020a; not wrong-window).
- Before `window_start` (grant still active) → claim outcome **`wrong-window`**.
- T18 oracle fixture corrected from past window → future window.

**G1 not claimed.** Stage: simulated.
