# TASK-P2-028b — final re-verify on wave tip 16aa782 (RG QA)

Date (America/Chicago): **2026-10-02 ~18:06 CDT**
Worktree: `/workspace/rideguard-wt-qa-p2028b`
Branch: `task/P2-028b-qa-wave-tip`

## Tip actually executed

| Field | Value |
|-------|-------|
| `git rev-parse HEAD` at suite time | **`16aa782b8e2949aa9180de60b0e5d891823dbbe0`** |
| Equals named tip | **yes** |
| Subject | Merge commit '661db09' |
| First P2-028 product tip (not this run) | `22b8b70` |
| Prior simulated G1 tip | `6cc288f` — **not expanded** |

Stage: **simulated** (fresh sqljs + `AUTH_MODE=signed-synthetic`). Not production. Not OIDC. Not physical devices. Postgres concurrency remains a later gate. No RG-016 acceptance gate was added.

## Env

- `AUTH_MODE=signed-synthetic` only (legacy-user-id not used)
- Fresh sqlite: `/workspace/rideguard-wt-qa-p2028b/evidence/test-runs/2026-10-02-p2-028b-wave-16aa782/rideguard-qa-p2028b.sqlite` (seed on first open; no `--force` / `--reset`)
- API `127.0.0.1:4038`
- UIs: teacher `localhost:3038`, parent `localhost:3039`, delegate `localhost:3040`, RCC `127.0.0.1:5188` → API `127.0.0.1:4038`
- Shared demo **4000 / 4100 / 3002 / 5173** left running (same pids as before this run). Not seeded. Not stopped.
- Previous P2-028 ports 4028/3028/3029/3030/5180 not reused
- Browser: `DISPLAY=:12`, Playwright channel `chrome`
- Teacher URL used `http://localhost:3038` (not 127.0.0.1)

## Matrix — signed-synthetic inject

| Suite | Result | Counts |
|-------|--------|--------|
| parent-enhanced (incl T17–T23 + T24–T29) | **passed** | **24/24** |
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

| Case | Result | Counts | Log |
|------|--------|--------|-----|
| @harness Chrome | **passed** | 1/1 | playwright-harness-run.txt |
| Parent Today shell | **passed** | 1/1 | playwright-shells.txt |
| RCC live shell | **passed** | 1/1 | playwright-shells.txt |
| Teacher Enhanced (`E2E_TEACHER_ENHANCED=1`) | **passed** | 2/2 (shell + Enhanced vs physical) | playwright-teacher-jordan-e2e.txt |
| Jordan Parent → Teacher validate/consume/physical → Parent + RCC | **passed** | 1/1 | playwright-teacher-jordan-e2e.txt |
| AB-PD-11 delegate headers | **passed** | 1/1 | playwright-ab-pd-11-headers.txt |
| Parent → Delegate → Teacher → RCC browser journey | **not-run** | — | no spec |

## Explicit rows

| ID | Status | One-line |
|----|--------|----------|
| T24 | **passed** | Durable releaseCommit survives post-commit signal timeout; revoke cannot cancel (2/2 in describe) |
| T25 | **passed** | Epoch bump mid-reservation → STALE_EPOCH; no dual consume (protocol + API inject, 2/2) |
| T26 | **passed** | Offline SimulatedSignalController rejects dispatch (1/1) |
| T27 | **passed** | Disconnect/reconnect + epoch bump does not replay stale LAN-queued command (1/1) |
| T28 | **passed** | authorizationValid=false → deny; missing Bearer → 401 (2/2) |
| T29 | **passed** | Expired signed-synthetic JWT → 401 on validate/reserve/commit (1/1) |
| AB-PD-11 | **passed** | Inject checklist 5/5 + Playwright Referrer-Policy / no analytics / no SW 1/1 |
| AB-PD-12 | **passed** | Cookie-only mutate → 401; sessionStore actorId+schoolId only; Idempotency-Key cookie-less path (5/5) |
| Parent → Delegate → Teacher → RCC browser | **not-run** | Not the Jordan pass above. Gap: `tests/e2e/specs/` has no journey spec. Present specs: harness-chrome, parent-today-smoke, rcc-outcome-smoke, teacher-enhanced-smoke, zz-jordan-shared-outcome (Parent→Teacher→Parent+RCC, not via Delegate), ab-pd-11-delegate-headers (headers only). Those that exist were run. Not recorded as a pass. |

## G1

Prior simulated claim on `6cc288f` **not expanded**. This run does not elevate G1. Cancel / classroom assignment / exceptions bind are on this tip; suites were observed, not patched. No product code changes. No catalog rewrite. No RG-016 gate.

## Residuals (not fails)

- Turbopack-dev on delegate `localhost:3040` served `Cache-Control: no-cache, must-revalidate` on `/` and `/d/synth-claim-jordan` while `next.config.mjs` still declares `no-store` for `/d/*`. Referrer-Policy was `no-referrer`. The existing Playwright oracle accepts `no-store|no-cache|must-revalidate` and this run matched it. Soft residual only; the suite **passed**. See `delegate-headers-observed.txt`.
- `playwright-results.json` is the last Playwright invocation (AB-PD-11 headers) because the config overwrites one JSON file per run. Counts above come from the per-suite txt logs.

## Failures

None. No suite failed, blocked, or was waived except the missing delegate browser journey recorded **not-run**.
