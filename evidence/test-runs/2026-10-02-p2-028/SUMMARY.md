# TASK-P2-028 — QA current-head regression + T24–T29 / AB-PD-11/12 (RG QA)

Date (America/Chicago): **2026-10-02 ~17:30 CDT**  
Worktree: `/workspace/rideguard-wt-qa-p2028`  
Branch: `task/P2-028-qa-current-head`

## Tips (honest)

| Field | Value |
|-------|-------|
| **Product tip suites target** | **`22b8b70`** (`22b8b70d258544d031056a3401fda4143c7c017e`) |
| **Board docs tip (rebase)** | **`ebbb905`** (`ebbb905497bb7b999e48c29e9118dbf3bf5e075f`) — docs-only P2-028..033 stamp; **not** a product delta |
| Starting HEAD recorded | `22b8b70` then rebased onto `ebbb905` |
| Evidence commit HEAD | `50a7ed1` (`50a7ed1b288c41c0c85ea83bdf2b70fea5924201`) |

Stage: **simulated** (local sqljs + signed-synthetic). **Do not expand G1 beyond evidence.**

## Env

- `AUTH_MODE=signed-synthetic` (no legacy-user-id)
- Fresh sqlite: `rideguard-qa-p2028.sqlite` under this folder; API `PORT=4028`
- UIs: teacher `:3028`, parent `:3029`, delegate `:3030`, RCC `:5180` → API `127.0.0.1:4028`
- Avoided stale `:4000` / devops teacher `:3002` @ other worktrees
- Browser: `DISPLAY=:12`, Playwright channel `chrome`

## Matrix — signed-synthetic inject

| Suite | Result | Counts |
|-------|--------|--------|
| parent-enhanced (incl T17–T23 + **T24–T29**) | **passed** | **24/24** |
| hold-retain-snapshot | **passed** | 5/5 |
| t01-standard-single-child | **passed** | 1/1 |
| t08-partial-pickup | **passed** | 2/2 |
| priority-failures | **passed** | 7/7 |
| parent-delegate-authz.mjs | **passed** | 8/8 |
| attack-fixtures | **passed** | 17/17 |
| reconnect-no-replay | **passed** | 7/7 |
| ab-pd-11-referer-sw-analytics | **passed** | 5/5 |
| ab-pd-12-csrf-delegation | **passed** | 5/5 |

## Matrix — browser E2E

| Case | Result | Log |
|------|--------|-----|
| @harness Chrome | **passed** | playwright-harness-run.txt |
| Parent Today shell | **passed** | playwright-shells.txt |
| RCC live shell | **passed** | playwright-shells.txt |
| Teacher Enhanced (`E2E_TEACHER_ENHANCED=1`) | **passed** | playwright-teacher-jordan-e2e.txt |
| Jordan Parent→Teacher→physical→Parent+RCC | **passed** | playwright-teacher-jordan-e2e.txt — seeded opaque token; not the no-app Delegate journey |
| Parent → Delegate → Teacher → RCC browser | **not-run** | no spec in this run (`zz-jordan-shared-outcome` does not open delegate-web) |
| AB-PD-11 delegate headers | **passed** | playwright-ab-pd-11-headers.txt (Turbopack-dev Cache-Control soft residual vs next.config `no-store`) |

## T24–T29 / AB-PD-11/12 detail

| ID | Status | One-line |
|----|--------|----------|
| T24 | **passed** | Durable releaseCommit survives post-commit signal timeout; revoke → ALREADY_COMMITTED |
| T25 | **passed** | Epoch bump mid-reservation → STALE_EPOCH; no dual consume (protocol + API inject) |
| T26 | **passed** | Offline SimulatedSignalController rejects dispatch (WAN fail-closed) |
| T27 | **passed** | Disconnect/reconnect + epoch bump does not replay stale LAN-queued command |
| T28 | **passed** | authorizationValid=false → AUTHORIZATION_INVALID; missing Bearer → 401 |
| T29 | **passed** | Expired signed-synthetic JWT → 401 INVALID_TOKEN on validate/reserve/commit |
| AB-PD-11 | **passed** | Code checklist + Playwright Referrer-Policy/no analytics/no SW; Cache-Control no-cache in turbopack-dev (config still declares no-store) |
| AB-PD-12 | **passed** | Cookie-only mutate → 401; sessionStore actorId+schoolId only; Idempotency-Key cookie-less path |

## G1 reconcile vs tip `6cc288f` (simulated claim)

| Row | On 6cc288f | This P2-028 run | Reconcile |
|-----|------------|-----------------|-----------|
| T17–T23 / parent-enhanced core | passed | passed | **passed** |
| T24–T29 | **not-run** | **passed** | were **unmet** for full catalog completeness on 6cc288f; now executed simulated — **does not silently widen 6cc288f G1** |
| AB-PD-01..10 | passed (prior) | passed (authz/attack/priority) | **passed** |
| AB-PD-11 | **not-run** | **passed** | was **unmet** on 6cc288f catalog completeness; now passed simulated |
| AB-PD-12 | **not-run** | **passed** | was **unmet** on 6cc288f catalog completeness; now passed simulated (local demo CSRF pattern; not OIDC) |
| Browser Jordan / Teacher Enhanced | passed on 6cc288f | passed here | **passed** |
| Postgres concurrency / physical / OIDC | not-run | not-run | **later gate** |
| G1 claim scope | simulated-only on 6cc288f | **unchanged** — no G1 expansion | Keep simulated; no production/OIDC claim |

**G1:** prior simulated claim on `6cc288f` **not expanded**. This matrix is regression + catalog gap close on tip `22b8b70`/`ebbb905` simulated — **not** a new G1 elevation.

## Blockers / residuals

- Turbopack-dev serves `Cache-Control: no-cache, must-revalidate` on `/d/*` while `next.config.mjs` declares `no-store` (soft residual; Referrer-Policy verified in browser).
- Next/vite from this worktree's node_modules would not stay up (Ready-then-exit / Bus error); UIs started via devops tip binaries against same-tip trees — documented in COMMANDS.md.
- Stale `:4000` pg API (devops) deliberately unused for this evidence sqlite run.

## Coordinator

**First matrix ready to integrate.** Tip product `22b8b70` / board `ebbb905`. Evidence: `evidence/test-runs/2026-10-02-p2-028/`. No G1 expansion.
