# P2-085 — integrated/browser regression: RUN PLAN (prep only; nothing run against a final tip)

- Provisional base: main `d4f4b38847324e5f6254566415a5c9ba89d7f86a` ("Board: P2-084b done_integrated; Security DENIED refs still needed").
- Final tip: **TBD after Security passes P2-084s**. Re-point: `git -C /workspace/rideguard-wt-qa-p2085 rebase <FINAL>` (QA-only commits) or recreate the worktree at FINAL and cherry-pick the prep commit. Record `git rev-parse HEAD` first.
- Worktree `/workspace/rideguard-wt-qa-p2085`, branch `task/P2-085-integrated-regression`. Local commits only; no push.
- Statuses: passed | failed | blocked | not-run. **Every Playwright skip is reported as a finding** (several existing specs `test.skip` when an env flag or URL is missing).

## Guardrails
- Demo never touched: :5432 :4000 :3002 :3003 :5173 and DB rideguard_cloud. `gap spec beforeAll` refuses demo ports; the throwaway PG script refuses 5432.
- Apps default to demo URLs if env is missing (teacher `DEFAULT_API_BASE=http://127.0.0.1:4000`; e2e defaults 3002/3003/5173). **Always export the env below and check every app's network calls hit :4185.**
- No seed --force/--reset, no userOakRcc elevation. Synthetic only. RG-016 / SEC-004 stay OPEN; G1 not expanded.
- Playwright config writes JSON to the p2-045 evidence path; override with `--reporter=list,json` and `PLAYWRIGHT_JSON_OUTPUT_NAME=$EVID/logs/<suite>.json`.

## Port plan (all checked free 2026-10-16 00:2x CT; avoid 4045)
| Component | Port | Start |
|---|---|---|
| cloud-api | 4185 | `AUTH_MODE=signed-synthetic PRESENTATION_TTL_MS=600000 PORT=4185 HOST=127.0.0.1 CLOUD_SQLITE_PATH=$EVID/stack.sqlite npm start -w @rideguard/cloud-api` (sql.js) — or pg variant below |
| teacher-web | 3185 | `cd apps/teacher-web && NEXT_PUBLIC_API_BASE_URL=http://127.0.0.1:4185 npx next dev -H localhost -p 3185` |
| parent-web | 3186 | `cd apps/parent-web && NEXT_PUBLIC_CLOUD_API_URL=http://127.0.0.1:4185 NEXT_PUBLIC_API_MODE=auto npx next dev -H localhost -p 3186` |
| delegate-web | 3187 | `cd apps/delegate-web && NEXT_PUBLIC_CLOUD_API_URL=http://127.0.0.1:4185 NEXT_PUBLIC_API_MODE=auto npx next dev -H localhost -p 3187` |
| rcc | 5185 | `cd apps/rcc && VITE_CLOUD_API_URL=http://127.0.0.1:4185 npx vite --port 5185 --host 127.0.0.1 --strictPort` |
| throwaway PG 18.4 | 55480 | `tests/acceptance/p2-085/throwaway-pg.sh start` |
| unreachable probe | 55499 | (must stay closed) |

```bash
export AUTH_MODE=signed-synthetic DISPLAY=:12 EVID=$PWD/evidence/test-runs/2026-10-16-p2-085
export E2E_API_URL=http://127.0.0.1:4185 E2E_TEACHER_URL=http://localhost:3185 E2E_PARENT_URL=http://localhost:3186 \
       E2E_DELEGATE_URL=http://localhost:3187 E2E_RCC_URL=http://127.0.0.1:5185 E2E_TEACHER_ENHANCED=1
curl -s $E2E_API_URL/health   # must show "persistence":"sqljs" or "pg" as labelled for the pass
```

## 0. Setup
```bash
git rev-parse HEAD > $EVID/logs/TIP.txt
npm ci && npm run build -w @rideguard/domain && npm run build -w @rideguard/device-adapters && npm run build -w @rideguard/api-client && npm run build -w @rideguard/edge
```

## 1. Unit / API suites (driver-labelled)
| Suite | Driver | Command | Log |
|---|---|---|---|
| cloud-api full | sql.js | `unset CLOUD_DB_DRIVER CLOUD_DATABASE_URL CLOUD_SQLITE_PATH; npm test -w @rideguard/cloud-api` | logs/R-cloud-api-sqljs.txt |
| cloud-api full | PGlite | `CLOUD_DB_DRIVER=pglite npm test -w @rideguard/cloud-api` | logs/R-cloud-api-pglite.txt |
| teacher-web unit | — | `npm test -w @rideguard/teacher-web` | logs/U-teacher-web.txt |
| parent-web / delegate-web / rcc unit | — | `npm test -w @rideguard/parent-web`, `-w @rideguard/delegate-web`, `-w @rideguard/rcc` | logs/U-*.txt |
| acceptance (all) | sql.js | `node --import tsx --test --test-reporter=spec tests/acceptance/*.test.ts tests/acceptance/parent-enhanced/*.test.ts tests/acceptance/p2-045/*.test.ts tests/acceptance/p2-054/*.test.ts tests/acceptance/p2-080/*.test.ts` | logs/A-sqljs.txt |
| p2-080 guardian arrival oracle | sql.js+PGlite | (in the line above; it loops both) | — |

cloud-api has no TCP pg mode (its tests open sql.js/PGlite themselves). TCP pg coverage = acceptance harness (step 2) + live stack on pg (step 4b).

## 2. TCP PostgreSQL (throwaway) — fail loud
```bash
node --import tsx tests/acceptance/p2-085/pg-unreachable-selftest.ts 55499   # must print FAIL-LOUD SELFTEST OK 3/3
tests/acceptance/p2-085/throwaway-pg.sh start
eval "$(tests/acceptance/p2-085/throwaway-pg.sh env)"    # CLOUD_DB_DRIVER=pg, RG_QA_PG_ADMIN_URL (never commit the pw)
export RG_QA_PG_GUARD_LOG=$EVID/logs/pg-guard.jsonl
node --import tsx --test --test-reporter=spec tests/acceptance/tcp-pg-guard-selftest.ts       # GUARD SELFTEST OK 10/10
node --import tsx tests/acceptance/p2-054/harness-pg-guard-selftest.ts
node --import tsx --test --test-reporter=spec tests/acceptance/*.test.ts tests/acceptance/parent-enhanced/*.test.ts tests/acceptance/p2-045/*.test.ts tests/acceptance/p2-054/*.test.ts  # driver pg
```
Every pg run must leave a `[P2-049 TCP-PG GUARD OK]` line with `resolvedDriver:"pg"` and port 55480; a pass without it is **failed (silent fallback)**. Redact passwords (`sed -E 's#(postgresql://[^:]+:)[^@]+@#\1***@#g'`).
Not on pg: `tests/acceptance/p2-080` (opens sql.js/PGlite directly) — gap G-PG-080 below.

## 3. Browser — sql.js stack (start all 5 components above)
| Scope item | Spec | Status today |
|---|---|---|
| Parent > Delegate > Teacher > physical handoff, Parent/RCC outcome match | `tests/e2e/specs/p2-035-delegate-journey.spec.ts` (journey + revoked + expired) and `zz-jordan-shared-outcome.spec.ts` | covered |
| Cancel real eligible request (UI) | `p2-085-gaps.spec.ts` G-CANCEL (new) ; API: cloud-api `pickup-plan-cancel-p2-029a`, `p2-042-pg-cancel-and-migration` | gap → draft spec |
| Guardian arrival Option A | `p2-085-gaps.spec.ts` G-ARRIVAL (new, from P2-080 script); API: `guardian-arrival-p2-077`, `visit-student-guardians-p2-077b`, `tests/acceptance/p2-080`, teacher `test:integration` | API covered; browser → draft spec |
| RF-1..4 restricted guardian (plans, delegations blocked; links omitted) | `p2-085-gaps.spec.ts` G-RF (new; Casey restricted on Jordan); API: `restricted-guardian-routes-p2-083`, `list-eligibility-p2-084`, `restricted-creator-p2-082`, `restricted-family-match-p2-081` | API covered; browser → draft spec |
| Hold visibility on /pickup | `p2-057-teacher-hold-reason.spec.ts` (T1–T3) + `p2-085-gaps` G-HOLD; unit `pickup-hold-visibility.test.ts` | covered (+ draft visibility check) |
| School / role isolation | cloud-api `guardian-isolation-p2-014`, `role-gates-w1-023`, `sse-live-read-roles-p2-021b`; e2e `p2-057-rcc-owner-picker` O2; `p2-085-gaps` G-ISO | API covered; browser → draft spec |
| Stale / disconnected | cloud-api `live-freshness-w1-017`; unit teacher/rcc `freshness.test.ts`; `p2-085-gaps` G-STALE (context offline) | unit covered; browser → draft spec |
| RCC closure (regression) | `p2-045-rcc-closure.spec.ts` (own fixture/stack via helpers/p2045-stack.mts, env E2E_P2045_*) | covered |

```bash
npx playwright test -c tests/e2e/playwright.config.ts --reporter=list,json \
  tests/e2e/specs/p2-035-delegate-journey.spec.ts tests/e2e/specs/zz-jordan-shared-outcome.spec.ts \
  tests/e2e/specs/p2-057-teacher-hold-reason.spec.ts tests/e2e/specs/p2-057-rcc-owner-picker.spec.ts \
  tests/e2e/specs/p2-085-gaps.spec.ts tests/e2e/specs/harness-chrome.spec.ts   2>&1 | tee $EVID/logs/E-sqljs.txt
E2E_EXPECT_DRIVER=sqljs  # for p2-085-gaps beforeAll
```
Order note: run the journey before G-ARRIVAL/G-RF on a fresh DB per pass, or restart cloud-api on a new sqlite file between groups (seeded visit state is shared). p2-045 spec: run via its own stack per its COMMANDS (E2E_P2045_*), on ports ≠ demo.

## 4b. Browser — TCP pg stack
```bash
node --import tsx tests/acceptance/p2-085/make-pg-stack-db.ts rg_qa_p2085_stack > $EVID/logs/pg-stack-db.txt   # prints CLOUD_DATABASE_URL
CLOUD_DB_DRIVER=pg CLOUD_DATABASE_URL=<that url> PORT=4185 HOST=127.0.0.1 AUTH_MODE=signed-synthetic npm start -w @rideguard/cloud-api
curl -s :4185/health  # MUST be "persistence":"pg" else stop (no fallback)
E2E_EXPECT_DRIVER=pg npx playwright test ... (same list)  | tee $EVID/logs/E-pg.txt
```
cloud-api server with `CLOUD_DB_DRIVER=pg` and no URL throws (verified); with no driver and no URL it silently uses sql.js — hence the mandatory /health check.

## 5. Teardown
Kill :4185 :3185 :3186 :3187 :5185; `tests/acceptance/p2-085/throwaway-pg.sh stop`; rm stack sqlite; `git checkout apps/*/next-env.d.ts`; confirm demo PIDs unchanged (`ss -ltnp | grep -E ':(5432|4000|3002|3003|5173) '` before/after → logs/demo-ports-{before,after}.txt).

## Gap list
| ID | Gap | Proposed / file |
|---|---|---|
| G-CANCEL | No browser test cancels a real eligible plan-change request | `tests/e2e/specs/p2-085-gaps.spec.ts` (draft) |
| G-RF | No browser test for RF-1..4 (Casey restricted: Jordan omitted, plan/delegation blocked, no ref leak) | same (draft; Casey also lacks create_delegation perm → 403 may precede 409; spec accepts non-201 and asserts no leak) |
| G-ARRIVAL | Option A browser path only as P2-080 ad-hoc script | same (draft) |
| G-ISO | No browser cross-school check | same (draft; RCC actor-picker selector to confirm) |
| G-STALE | No browser stale/disconnected check | same (draft; uses context.setOffline) |
| G-HOLD | Visibility only by P2-075 script | same (draft) |
| G-PG-080 | p2-080 oracle not on TCP pg | optional: add `pg` branch using tcp-pg-harness, or cover via live pg stack G-ARRIVAL |
| G-OPEN-A | by-id delegation read/revoke for restricted guardian is OPEN-A (Chandra) — not testable as pass/fail | report not-run |

## Prep results (on provisional base, harness only)
| Check | Result | Log |
|---|---|---|
| fail-loud unreachable pg (harness + product openCloudDb) | passed 3/3 (ECONNREFUSED 127.0.0.1:55499; no fallback) | logs/H-pg-unreachable-selftest.txt |
| throwaway PG 18.4 start → guard selftest → stop | passed (10/10; resolvedDriver pg, port 55480, migrations through 0017); cluster removed | logs/H-throwaway-pg-*.txt, H-tcp-pg-guard-selftest.txt, pg-guard.jsonl |
| gap spec lists in Playwright | 6 tests listed; not run | — |
