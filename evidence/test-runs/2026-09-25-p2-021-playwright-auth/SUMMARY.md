# TASK-P2-021 — Playwright harness + signed-synthetic mint (RG QA)

Date (America/Chicago): **2026-09-25 ~16:30 CDT**  
Worktree: `/workspace/rideguard-wt-qa-p2021`  
Branch: `task/P2-021-integrated-qa`  
Rebase base: **`0d87037`** (docs tip from `/workspace/rideguard` main at task start)
Prep commit after rebase: **`427ee79`**
Stage: **simulated**. **G1 NOT claimed. Full integrated gate NOT started.**

## Status for Coordinator

**harness-ready** — Playwright installed/wired + acceptance mint helpers on signed-synthetic.  
Coordinator **can be pinged** that Playwright + mint are ready.  
**Do not** declare FULL integrated gate (Stream A + Teacher/RCC tip not named).

## Auth helper change

| Before | After |
|--------|-------|
| `Authorization: Bearer ${actorId}` (raw id → 401 under default) | `Bearer ${mintSyntheticToken(actorId)}` when `AUTH_MODE` default/`signed-synthetic` |
| — | `AUTH_MODE=legacy-user-id` still sends raw id (emergency only; see AUTH.md) |

Also fixed Standard actor roles: handoff / confirm-physical use `IDS.userOakRcc` (`pickup_staff`); classroom ack/ready stay on `IDS.userOakTeacher` (`classroom_staff`).  
`priority-failures`: `await` async `db.get` (oracle drift fix — did not weaken product auth).

## Suite matrix — default signed-synthetic (no legacy)

| Suite | Result |
|-------|--------|
| parent-enhanced `*.test.ts` | **passed** 15/15 |
| hold-retain-snapshot | **passed** 5/5 |
| t01-standard-single-child | **passed** 1/1 |
| t08-partial-pickup | **passed** 2/2 |
| priority-failures | **passed** 7/7 |
| parent-delegate-authz.mjs | **passed** 8/8 |
| attack-fixtures | **passed** 17/17 |
| reconnect-no-replay | **passed** 7/7 |

See `suite-matrix-signed-synthetic.txt` and `smoke-*.txt`.

## Playwright — exact install / run

```bash
cd /workspace/rideguard-wt-qa-p2021
npm install -D @playwright/test@1.55.0
# channel:chrome uses system Google Chrome 151; optional:
npx playwright install chromium

export DISPLAY=:12
npm run test:e2e:harness
# Full (with local apps):
# CLOUD_SQLITE_PATH=.../rideguard-qa-p2021-e2e.sqlite npm start -w @rideguard/cloud-api &
# npm run dev -w @rideguard/teacher-web &   # :3002
# NEXT_PUBLIC_CLOUD_API_URL=http://127.0.0.1:4000 npm run dev -w @rideguard/parent-web &  # :3003
# npm run dev -w @rideguard/rcc &           # :5173
npm run test:e2e
# or: npx playwright test -c tests/e2e/playwright.config.ts
```

### Playwright results

| Case | Status |
|------|--------|
| @harness Chrome fixture | **passed** |
| Parent Today / claim shell | **passed** (`parent-today`) |
| Teacher sign-in shell | **passed** (`main.app-shell`; use `localhost`) |
| Teacher Enhanced verify vs physical | **blocked**/skipped (`E2E_TEACHER_ENHANCED=1` + tip) |
| RCC live / outcome shell | **passed** (`rcc-live`, `live-header`, `signal-panel`) |
| Full integrated journey | **not-run** |

Harness smoke: **passed**. Log: `playwright-final-run.txt`.

## Blockers / non-claims

- Full integrated gate: **pending** Coordinator Stream A + Teacher/RCC tip.
- G1: **not claimed**.
