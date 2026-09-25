# TASK-P2-021 prep — capability check (RG QA)

Date (America/Chicago): **2026-09-25 16:15 CDT**  
Worktree: `/workspace/rideguard-wt-qa-p2021`  
Branch: `task/P2-021-integrated-qa`  
Tip / HEAD: `7a5b3e2b14792c15099427d0f3c5aaaa93eba579` (`7a5b3e2` — docs(P2-019d): mark Edge clients integrated)  
Stage: **simulated** (smoke / capability only). **G1 NOT claimed. Full integrated gate NOT started** (Coordinator has not named an integrated tip).

Statuses below are honest: `passed` | `failed` | `blocked` | `not-run`. Smoke numbers are **capability evidence only**, not a G1 / 23/23 gate claim.

---

## 1. Worktree / build

| Step | Command | Outcome |
|------|---------|---------|
| Worktree | `git worktree add -b task/P2-021-integrated-qa /workspace/rideguard-wt-qa-p2021 7a5b3e2` (from `/workspace/rideguard` @ `7a5b3e2` on main) | **passed** |
| Deps | `npm ci` | **passed** (1075 packages, ~12s) |
| Build domain | `npm run build -w @rideguard/domain` | **passed** |
| Build device-adapters | `npm run build -w @rideguard/device-adapters` | **passed** |
| Build api-client | `npm run build -w @rideguard/api-client` | **passed** (required by edge on this tip; root `npm run build` order omits it) |
| Build edge | `npm run build -w @rideguard/edge` | **passed** (after api-client) |
| Build cloud-api | `npm run build -w @rideguard/cloud-api` | **passed** |

Env: Node `v20.19.2`, box `DISPLAY=:12`, timezone America/Chicago (CDT).

---

## 2. Acceptance / security / simulation harness capability

### How prior QA ran Parent Enhanced (P2-008 reverify @ 652a76e / tip fe42dcd era)

From `evidence/test-runs/2026-09-25-p2-008-reverify-p2015/SUMMARY.txt` and `tests/acceptance/parent-enhanced/helpers.ts`:

```bash
npm install
npm run build -w @rideguard/domain && npm run build -w @rideguard/device-adapters
npm run build -w @rideguard/edge && npm run build -w @rideguard/cloud-api
node --import tsx --test tests/acceptance/parent-enhanced/*.test.ts
node --test tests/security/parent-delegate-authz.mjs
```

Harness pattern: Fastify `app.inject` + in-memory sql.js via `openHarness()` (`SqliteDb.open({ filePath: null, seed: seedSyntheticFixture })`). Relative TTL helpers (`relativePickupWindow`, `restoreJordanSeedWindow`) from P2-008 reverify. Headers historically `Authorization: Bearer <app_user.id>` + `X-School-Id`.

### Tip `7a5b3e2` auth change (P2-018)

Default `AUTH_MODE=signed-synthetic` rejects raw user-id Bearer (`UNSIGNED_TOKEN_REJECTED` → HTTP 401). Cloud-api unit tests mint via `services/cloud-api/test/helpers/authHeaders.ts` (`mintSyntheticToken`). QA `tests/acceptance/helpers.ts` still sends raw Bearer.

| Suite | Command | Default AUTH (signed-synthetic) | `AUTH_MODE=legacy-user-id` (emergency opt-in) |
|-------|---------|----------------------------------|-----------------------------------------------|
| Parent Enhanced | `node --import tsx --test tests/acceptance/parent-enhanced/*.test.ts` | **failed** smoke 2 pass / 13 fail (mostly 401) — artifact `smoke-parent-enhanced.txt` | **passed** smoke 15/15 — `smoke-parent-enhanced-legacy-auth.txt` |
| AB-PD security model | `node --test tests/security/parent-delegate-authz.mjs` | **passed** 8/8 (no HTTP auth) — `smoke-parent-delegate-authz.txt` | n/a (same) |
| attack-fixtures | `node --import tsx --test tests/security/attack-fixtures.test.ts` | **passed** 17/17 — `smoke-attack-fixtures.txt` | n/a |
| reconnect-no-replay | `node --import tsx --test tests/simulation/reconnect-no-replay.test.ts` | **passed** 7/7 — `smoke-reconnect-no-replay.txt` | n/a |
| hold-retain-snapshot | `node --import tsx --test tests/acceptance/hold-retain-snapshot.test.ts` | **failed** 0/5 (401) | **passed** 5/5 — `smoke-hold-retain-legacy-auth.txt` |
| t01-standard-single-child | `node --import tsx --test tests/acceptance/t01-standard-single-child.test.ts` | **failed** (401 then under legacy **failed** 403 `ROLE_DENIED` classroom_staff vs pickup_staff) — `smoke-t01-legacy-auth.txt` | **failed** (role oracle drift) |
| t08-partial-pickup | same pattern | **failed** under default; under legacy still **failed** (403 ROLE_DENIED on handoff path) | **failed** |
| priority-failures | `node --import tsx --test tests/acceptance/priority-failures.test.ts` | **failed** under default; under legacy bundle **partial** (11 pass / 3 fail in combined standard file) — `smoke-standard-acceptance-legacy-auth.txt` | **failed** / partial |

**Harness capability summary:** **YES — harnesses start and execute** on tip `7a5b3e2` after build. Runnable without browser.  
**Caveats for full gate (remaining work, not done here):**

1. Align QA inject helpers with signed synthetic mint (prefer over `AUTH_MODE=legacy-user-id`).
2. Re-check Standard t01/t08/priority oracles vs current role gates / seed (ROLE_DENIED / duplicate-observation drift under legacy).
3. Do **not** burn full gate until Coordinator names integrated tip.

---

## 3. Browser E2E capability

| Check | Result |
|-------|--------|
| Google Chrome binary | **present** — `/usr/bin/google-chrome` → Chrome `151.0.7922.169`; headless `about:blank` dump **passed** |
| Display | `DISPLAY=:12` set; `xvfb-run` / `Xvfb` available |
| `@playwright/test` / `playwright` / `puppeteer` / `cypress` in workspaces | **absent** (`npm ls` empty after `npm ci`) |
| Lockfile | `@playwright/test` / `@vitest/browser-playwright` appear only as optional/transitive lock entries — **not installed** |
| App E2E scripts | **none** — parent-web / teacher-web use `node --import tsx --test` unit/integration; rcc uses `vitest` + `jsdom` + `scripts/smoke-live.mjs` (HTTP smoke, not browser driver); display is README-only placeholder (no `package.json`) |
| Can start API + UIs | Scripts exist: `npm start -w @rideguard/cloud-api` (default `:4000`), `npm run dev -w @rideguard/teacher-web` (`:3002`), parent-web `:3003`, rcc `vite` (typically `:5173`). **not-run** this prep (no browser driver to exercise UI) |

**Browser E2E capability: NO** for automated UI journeys.

**Exact missing capability:** No Playwright / Puppeteer / Cypress (or other) browser automation framework installed or wired as a project dependency, and no existing browser E2E suite under `apps/parent-web`, `apps/teacher-web`, `apps/rcc`, or `apps/display`. Chrome binary + display are available, but there is nothing to drive the UIs in-repo.

Prior catalogs already mark Teacher / Parent / RCC browser Live journeys and AB-PD-11/12 as **not-run**.

---

## 4. Fresh sqlite for cloud-api (avoid stale `:4000`)

**Do not** reuse long-lived API / DB from `/workspace/rideguard-wt-teacher-enhanced` @ `330a2a1` (Coordinator warning).

| Item | Detail |
|------|--------|
| Default path | `CLOUD_SQLITE_PATH` or `services/cloud-api/data/rideguard-local.sqlite` (relative to repo root of the process) |
| Seed | `CLOUD_SQLITE_PATH=<path> npm run seed -w @rideguard/cloud-api` → `tsx src/scripts/seed-cli.ts` with `reset: true` + `seedSyntheticFixture` |
| Prep fresh path used | `/workspace/rideguard-wt-qa-p2021/services/cloud-api/data/rideguard-qa-p2021.sqlite` |
| Seed smoke | **passed** (`smoke-seed-fresh-sqlite.txt`); file gitignored under `services/cloud-api/data/.gitignore` |
| Harness note | Acceptance `openHarness()` uses **in-memory** sql.js (`filePath: null`) — independent of on-disk sqlite. On-disk fresh DB is for live API + app smoke only. |
| Port | Default API `PORT=4000`. No listener observed on `:4000`/`:3002`/`:3003` during this prep. Prefer this worktree + fresh sqlite if starting API. |

Suggested live-API env for later (not started now):

```bash
cd /workspace/rideguard-wt-qa-p2021
export CLOUD_SQLITE_PATH=/workspace/rideguard-wt-qa-p2021/services/cloud-api/data/rideguard-qa-p2021.sqlite
export AUTH_MODE=signed-synthetic   # default; mint tokens for UIs
npm run seed -w @rideguard/cloud-api
PORT=4000 npm start -w @rideguard/cloud-api
```

---

## 5. Coverage checklist → existing tests vs gaps

| Checklist item | Existing coverage | Prep status |
|----------------|-------------------|-------------|
| Standard journeys | `tests/acceptance/t01-standard-single-child.test.ts` | **failed** smoke on tip (auth + ROLE_DENIED); suite exists; gate **not-run** |
| Enhanced journeys | `tests/acceptance/parent-enhanced/*` (T17–T23 + priority + happy path) | Harness **runnable**; legacy-auth smoke 15/15; default auth **failed**; full gate **not-run** |
| Unauthorized cross-family / cross-school | `parent-enhanced/priority-negatives` (AB-PD-01/03); `tests/security/parent-delegate-authz.mjs` AB-PD-01..03; `attack-fixtures` AB-02; `priority-failures` INV-03 | Model/security **passed** smoke; HTTP Enhanced needs auth align |
| Expired/revoked delegation + duplicate consumption | T19–T22, AB-PD-06/07/09; T21 INV-02 | Covered by parent-enhanced; smoke as above |
| Hold/retain + partial pickup | `hold-retain-snapshot.test.ts`; `t08-partial-pickup.test.ts` | hold **passed** under legacy; t08 **failed** ROLE_DENIED smoke |
| Stale versions / stale UI state | `priority-failures` stale version suite; reconnect epoch; T25 catalog **not-run** | API stale-version smoke **failed**/partial under legacy; **browser stale UI not-run** |
| Disconnect/restart/reconnect without unsafe replay | `tests/simulation/reconnect-no-replay.test.ts` (INV-09/10) | **passed** 7/7 smoke |
| Physical handoff ≠ electronic authorization | `tests/security/attack-fixtures.test.ts` INV-06 | **passed** smoke |
| Integrated path: Parent create → delegate QR → Teacher validate → authorize → physical → Parent+RCC same outcome | Partial API pieces in parent-enhanced happy path + teacher API tests; **no** end-to-end multi-app browser/API orchestration suite | **not-run** / **gap** — needs integrated tip + likely signed-auth harness + optional browser |

Catalog gaps unchanged: T24–T29 resilience, AB-PD-11/12 browser/CSRF, browser Live journeys — **not-run**.

---

## 6. Artifacts in this directory

- `CAPABILITY.md` (this file)
- `smoke-*.txt` TAP / seed outputs listed above

## Explicit

**G1 not claimed. Full P2-021 integrated gate not started.** Waiting on Coordinator for integrated tip. Stage = simulated capability/smoke only.
