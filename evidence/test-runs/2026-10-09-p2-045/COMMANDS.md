# Commands — TASK-P2-045 (run on f3b249e; NOT the final product commit)

Every suite below ran with `git rev-parse HEAD` = `f3b249e02e98180fd23f3e99a9920dfc3bfe7168`
(proof with timestamps in `rev-parse-before-suites.txt`; the RCC realapi log header also prints it).
`f3b249e` is **not** the final product commit: P2-042e (`e6a53ec`) and Security fix P2-042f follow.
Nothing here was run on `e6a53ec` or later. The only tracked-file change at suite time was
`tests/e2e/playwright.config.ts` reporter/outputDir retargeted to this folder. Product code untouched.

## Setup
```bash
cd /workspace/rideguard
git worktree add -b task/P2-045-qa-closure-verify /workspace/rideguard-wt-qa-p2045 f3b249e02e98180fd23f3e99a9920dfc3bfe7168
cd /workspace/rideguard-wt-qa-p2045
npm ci --no-audit --no-fund
for w in domain device-adapters api-client ui edge cloud-api; do npm run build -w @rideguard/$w; done
export AUTH_MODE=signed-synthetic
EVID=$PWD/evidence/test-runs/2026-10-09-p2-045
```

## RE-RUN SET for the final tip (after P2-042f)
Run from a fresh worktree on the final SHA, same setup. Ports below are free non-demo ports.

### A. cloud-api suite (in-process, no ports)
```bash
npm test -w @rideguard/cloud-api                                       # 248/248 on f3b249e
```

### B. QA API tests (new, tests/acceptance/p2-045; real HTTP on 127.0.0.1, fresh sql.js file)
```bash
node --import tsx --test tests/acceptance/p2-045/closure-matrix.test.ts          # port 4072 (P2045_API_PORT)
node --import tsx --test tests/acceptance/p2-045/disassociation-bypass.test.ts   # port 4073 (P2045_BYPASS_PORT); EXPECTED FAIL on f3b249e
```

### C. RCC unit + realapi
```bash
(cd apps/rcc && npx vitest run)                                        # 17 files / 145 tests (src)
(cd apps/rcc && npx vitest run realapi/p2044.realapi.test.ts --reporter=verbose)   # 12/12, ephemeral port
```

### D. RCC UI Playwright (p2-045-rcc-closure.spec.ts) — needs its own stack
```bash
# API (real buildApp) on 4070 + QA fixture side port 4074, fresh sqlite under $EVID/db/
AUTH_MODE=signed-synthetic npx tsx tests/e2e/helpers/p2045-stack.mts &
# one RCC per signed actor (no role switcher)
cd apps/rcc
VITE_CLOUD_API_URL=http://127.0.0.1:4070 VITE_ACTOR_ID=33333333-3333-4333-8333-333333333304 npx vite --port 5199 --host 127.0.0.1 --strictPort &  # userOakAdmin (school_admin)
VITE_CLOUD_API_URL=http://127.0.0.1:4070 VITE_ACTOR_ID=33333333-3333-4333-8333-333333404503 npx vite --port 5201 --host 127.0.0.1 --strictPort &  # QA proposer
VITE_CLOUD_API_URL=http://127.0.0.1:4070 VITE_ACTOR_ID=33333333-3333-4333-8333-333333404504 npx vite --port 5202 --host 127.0.0.1 --strictPort &  # QA reviewer
VITE_CLOUD_API_URL=http://127.0.0.1:4070 VITE_ACTOR_ID=33333333-3333-4333-8333-333333333301 npx vite --port 5203 --host 127.0.0.1 --strictPort &  # userOakRcc (not elevated)
cd ../..
DISPLAY=:12 npx playwright test -c tests/e2e/playwright.config.ts tests/e2e/specs/p2-045-rcc-closure.spec.ts
# The spec mutates the seeded Enhanced session: restart p2045-stack.mts (fresh DB) before any re-run.
```

## Regression (item 8)
```bash
node --import tsx --test tests/acceptance/parent-enhanced/*.test.ts                 # 24/24 incl. T24-T29
node --import tsx --test services/cloud-api/test/pickup-plan-cancel-p2-029a.test.ts  # 8/8
node --import tsx --test services/cloud-api/test/classroom-assignment-p2-030a.test.ts # 5/5
node --import tsx --test apps/teacher-web/test/classroom-filter.test.ts             # 16/16
node --import tsx --test services/cloud-api/test/exceptions-api-p2-031b.test.ts     # 8/8
node --import tsx --test services/cloud-api/test/exceptions-api-p2-036.test.ts      # 3/3
node --import tsx --test services/cloud-api/test/session-close-resolution-p2-042.test.ts  # 17/17
node --import tsx --test services/cloud-api/test/b1-a2-fixes-p2-042d.test.ts        # 52/52
node --import tsx --test services/cloud-api/test/event-payloads-p2-042b.test.ts     # 12/12

# P2-035 delegate journey: separate fresh sqlite + API restart (the P2-045 UI run closes the seeded session)
AUTH_MODE=signed-synthetic PRESENTATION_TTL_MS=600000 CLOUD_DB_DRIVER=sqljs \
  CLOUD_SQLITE_PATH=$EVID/db/qa-delegate-journey.sqlite PORT=4070 HOST=127.0.0.1 npm start -w @rideguard/cloud-api &
(cd apps/teacher-web  && NEXT_PUBLIC_API_BASE_URL=http://127.0.0.1:4070 npx next dev -H localhost -p 3065 &)
(cd apps/parent-web   && NEXT_PUBLIC_CLOUD_API_URL=http://127.0.0.1:4070 NEXT_PUBLIC_API_MODE=auto npx next dev -H localhost -p 3066 &)
(cd apps/delegate-web && NEXT_PUBLIC_CLOUD_API_URL=http://127.0.0.1:4070 NEXT_PUBLIC_API_MODE=auto npx next dev -H localhost -p 3067 &)
(cd apps/rcc          && VITE_CLOUD_API_URL=http://127.0.0.1:4070 npx vite --port 5199 --host 127.0.0.1 --strictPort &)
DISPLAY=:12 E2E_API_URL=http://127.0.0.1:4070 E2E_TEACHER_URL=http://localhost:3065 E2E_PARENT_URL=http://localhost:3066 \
  E2E_DELEGATE_URL=http://localhost:3067 E2E_RCC_URL=http://127.0.0.1:5199 E2E_TEACHER_ENHANCED=1 \
  npx playwright test -c tests/e2e/playwright.config.ts tests/e2e/specs/p2-035-delegate-journey.spec.ts --reporter=list
```

## Hygiene
No `seed --force` / `--reset`. No `legacy-user-id`. Demo ports 4000/4100/3002/5173 and 5432 Postgres
not touched (still listening afterwards, never connected to). Only processes I started on
4070/4072/4073/4074/3065/3066/3067/5199/5201/5202/5203 were stopped at the end. sqlite files stay
untracked under `db/` (evidence-local .gitignore).

## FINAL run — 4606f78fd2e166751f892e1154ba7a4ab8731056 (see final-4606f78.md)
```bash
cd /workspace/rideguard
git worktree add --detach /workspace/rideguard-wt-qa-p2045-final 4606f78fd2e166751f892e1154ba7a4ab8731056
cd /workspace/rideguard-wt-qa-p2045-final
# QA files copied (uncommitted) from task/P2-045-qa-closure-verify
npm ci --no-audit --no-fund
for w in domain device-adapters api-client ui edge cloud-api; do npm run build -w @rideguard/$w; done
export AUTH_MODE=signed-synthetic P2045_EVIDENCE_DIR=$PWD/evidence/test-runs/2026-10-09-p2-045-final
# 1. cloud-api
npm test -w @rideguard/cloud-api                                   # sql.js 294/294
CLOUD_DB_DRIVER=pglite npm test -w @rideguard/cloud-api            # pglite 294/294
# 2-4. QA API tests (each driver: unset CLOUD_DB_DRIVER, then CLOUD_DB_DRIVER=pglite)
node --import tsx --test tests/acceptance/p2-045/closure-matrix.test.ts         # 31/31 both
node --import tsx --test tests/acceptance/p2-045/disassociation-bypass.test.ts  # 7/7 both
node --import tsx --test tests/acceptance/p2-045/pg-path-cases.test.ts          # 3/3 both (port 4075, P2045_PG_PORT)
# 5. RCC
(cd apps/rcc && npx vitest run)                                                  # 145/145
(cd apps/rcc && npx vitest run realapi/p2044.realapi.test.ts --reporter=verbose) # 12/12; also with CLOUD_DB_DRIVER=pglite 12/12
# 6. RCC UI: same stack commands as section D above (stack default driver sql.js), then
DISPLAY=:12 npx playwright test -c tests/e2e/playwright.config.ts tests/e2e/specs/p2-045-rcc-closure.spec.ts   # 4/4
# 7. Regression: same commands as "Regression (item 8)" above; cloud-api files also with CLOUD_DB_DRIVER=pglite.
#    parent-enhanced ignores CLOUD_DB_DRIVER (SqliteDb in tests/acceptance/helpers.ts) -> sql.js only.
#    P2-035 journey: fresh $P2045_EVIDENCE_DIR/db/qa-delegate-journey.sqlite, PRESENTATION_TTL_MS=600000 -> 3/3 run 1.
```
