# TASK-P2-021 — Full integrated QA gate (RG QA)

Date (America/Chicago): **2026-09-25 16:39 CDT**  
Worktree: `/workspace/rideguard-wt-qa-p2021`  
Branch: `task/P2-021-integrated-qa`  

## Named gate tip (ONLY)

| Field | Value |
|-------|-------|
| **Named gate tip** | **`30aa595`** (`30aa5951ad7f69fa7a6e0d2a82c7e9f829a7a823`) |
| QA run HEAD | `c9f45cc39689bb828e97f1458580f9c6bea9e17a` |
| QA parent | `11a36ee` → `30aa595` (Teacher E2E then gate evidence on tip) |
| Prior tips | `f759b71` / `633eaff` are **ancestors only** — **not** the gate tip for this evidence |

Stage: **simulated**. **G1 NOT claimed** (see blockers).

## Exact env / commands

```bash
cd /workspace/rideguard-wt-qa-p2021
git rev-parse HEAD   # must be on 30aa595 + QA cherry-pick
export AUTH_MODE=signed-synthetic   # or omit (default)
export DISPLAY=:12
export E2E_TEACHER_URL=http://localhost:3002
export E2E_PARENT_URL=http://localhost:3003
export E2E_RCC_URL=http://localhost:5173

# Fresh sqlite under this worktree — never stale :4000 @ 330a2a1
CLOUD_SQLITE_PATH=$PWD/evidence/test-runs/2026-09-25-p2-021-gate/rideguard-qa-p2021-gate.sqlite \
  PORT=4010 npm start -w @rideguard/cloud-api

NEXT_PUBLIC_API_BASE_URL=http://127.0.0.1:4010 npm run dev -w @rideguard/teacher-web
NEXT_PUBLIC_CLOUD_API_URL=http://127.0.0.1:4010 NEXT_PUBLIC_API_MODE=live \
  npm run dev -w @rideguard/parent-web
VITE_CLOUD_API_URL=http://127.0.0.1:4010 npm run dev -w @rideguard/rcc

# Inject suites
node --import tsx --test tests/acceptance/parent-enhanced/*.test.ts
node --import tsx --test tests/acceptance/hold-retain-snapshot.test.ts
node --import tsx --test tests/acceptance/t01-standard-single-child.test.ts
node --import tsx --test tests/acceptance/t08-partial-pickup.test.ts
node --import tsx --test tests/acceptance/priority-failures.test.ts
node --import tsx --test tests/security/parent-delegate-authz.mjs
node --import tsx --test tests/security/attack-fixtures.test.ts
node --import tsx --test tests/simulation/reconnect-no-replay.test.ts

# Browser
npm run test:e2e:harness
# Default skip Enhanced/Jordan:
npm run test:e2e
# Required journeys (fresh sqlite):
E2E_TEACHER_ENHANCED=1 npx playwright test -c tests/e2e/playwright.config.ts \
  tests/e2e/specs/teacher-enhanced-smoke.spec.ts \
  tests/e2e/specs/zz-jordan-shared-outcome.spec.ts
```

## Matrix — signed-synthetic inject

| Suite | Result | Notes |
|-------|--------|-------|
| parent-enhanced | **fail** 14/15 | **T18** wrong-window oracle: actual `expired` vs expected `wrong-window` (`t17-t23-protocol.test.ts`) |
| hold-retain | **passed** 5/5 | cross-school / stale version denials |
| t01 | **passed** 1/1 | Standard happy path |
| t08 | **passed** 2/2 | partial pickup |
| priority-failures | **passed** 7/7 | duplicate, wrong-school, stale version, bay forbidden, hold |
| parent-delegate-authz | **passed** 8/8 | cross-family / school isolation |
| attack-fixtures | **passed** 17/17 | replay / consume-once / expired-revoked |
| reconnect-no-replay | **passed** 7/7 | INV-09/10 |

Logs: `suite-matrix-signed-synthetic.txt`, `smoke-*.txt`.

## Matrix — browser E2E (DISPLAY=:12, Chrome)

| Case | Result | Log |
|------|--------|-----|
| @harness Chrome | **passed** | `playwright-harness-run.txt` |
| Parent Today shell | **passed** | `playwright-shells-default-skip.txt` |
| RCC live shell | **passed** | same |
| Teacher shell (no flag) | **passed** | same |
| Teacher Enhanced journey (flag off) | **skipped** (blocked reason clear) | same |
| Jordan journey (flag off) | **skipped** | same |
| Teacher Enhanced verify vs physical (`E2E_TEACHER_ENHANCED=1`) | **passed** | `playwright-teacher-jordan-e2e.txt` |
| Jordan Parent create → Teacher validate/consume/physical → Parent+RCC same outcome | **passed** | `playwright-teacher-jordan-e2e.txt` |

Journey asserts electronic validate/consume distinct from physical handoff (ModeBadge, Validate QR does not consume, HandoffConfirmDialog “Physical handoff is separate from consume”), then Parent Today **Completed** + RCC **Handed over** (P2-024 label-parity) for Jordan/Avery.

## Blockers / non-claims

1. **T18 parent-enhanced fail** — claim mint wrong-window returns status `expired` not `wrong-window`. Product/oracle mismatch on tip `30aa595`. **Blocks clean gate / G1.**
2. **G1 NOT claimed.** Full gate evidence incomplete while any required suite fails.
3. Stage remains **simulated** (local sqljs + signed-synthetic).

## Coordinator ping

**Can ping with results** — tip `30aa595`, honest matrix above. **Do not claim G1** until T18 resolved (oracle or product).
