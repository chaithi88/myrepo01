# TASK-P2-057 — commands (run from `/workspace/rideguard-wt-qa-p2057`, HEAD f19e4a7)

## Setup
```bash
git worktree add -b task/P2-057-qa-final /workspace/rideguard-wt-qa-p2057 f19e4a7d3cb33b72720b0c6680a3ffd7e9bb7e51
# disposable PostgreSQL 18.4 (binaries copied from rideguard-wt-devops-p2032 embedded-postgres native)
initdb -D /tmp/p2057-pg/cluster -U rg_qa_p2057 --pwfile=/tmp/p2057-pg/pwfile -A scram-sha-256   # log: logs/initdb-55449.txt
pg_ctl -D /tmp/p2057-pg/cluster -l /tmp/p2057-pg/postgres.log -o "-p 55449 -h 127.0.0.1 -k /tmp/p2057-pg/sock" -w start
```
`scripts/lib.sh` exports `AUTH_MODE=signed-synthetic`, `RG_QA_PG_ADMIN_URL=postgresql://rg_qa_p2057:***@127.0.0.1:55449/postgres`, `RG_QA_PG_DB_PREFIX=rg_qa_p2057`, `RG_QA_PG_GUARD_LOG=logs/pg-guard.jsonl`, and unsets `CLOUD_DATABASE_URL`/`CLOUD_SQLITE_PATH`. Its `proof()` writes the timestamped `git rev-parse HEAD` line and runs the product-diff check before every `run`.

## Section 1 — API
```bash
bash evidence/test-runs/2026-10-09-p2-057/scripts/run-api.sh            # G1/G2 guard self-tests, A/R suites x drivers, full cloud-api, per-file pg
RESUME_FROM="R-past-owner-approval-p2-048d [pglite]" bash .../run-api.sh # resumed after the next-env.d.ts guard stop
```
Representative invocations (see the `# cmd:` header of each log):
```bash
CLOUD_DB_DRIVER=sqljs|pglite|pg node --import tsx --test --test-reporter=spec tests/acceptance/p2-054/p2048b-api.test.ts
CLOUD_DB_DRIVER=<drv> node --import tsx --test ... tests/acceptance/<closure-matrix|disassociation-bypass|pg-path-cases>...
npm test -w @rideguard/cloud-api   (sqljs; CLOUD_DB_DRIVER=pglite for pglite)
pgfile <id> node --import tsx --test services/cloud-api/test/<file>.test.ts   # per-file fresh guarded pg DB (create/verify/drop)
```

## Section 2 — browser (Playwright, channel chrome, DISPLAY=:12)
```bash
S=evidence/test-runs/2026-10-09-p2-057/scripts
bash $S/browser-stack.sh fe-up                      # RCC 5281-5285, teacher localhost:3265, parent 3266, delegate 3267
bash $S/browser-stack.sh api-up <tag>               # real cloud-api on guarded TCP pg, fresh DB, PRESENTATION_TTL_MS=600000, 4290/4294
bash $S/run-browser.sh p2035-journey tests/e2e/specs/p2-035-delegate-journey.spec.ts
bash $S/run-browser.sh p2045-rcc-closure tests/e2e/specs/p2-045-rcc-closure.spec.ts
bash $S/run-browser.sh p2057-owner-picker tests/e2e/specs/p2-057-rcc-owner-picker.spec.ts E2E_P2057_RESULTS=$PWD/evidence/.../logs/browser-owner-picker.jsonl
bash $S/run-browser.sh p2057-teacher-hold tests/e2e/specs/p2-057-teacher-hold-reason.spec.ts E2E_P2057_TEACHER_RESULTS=$PWD/evidence/.../logs/browser-teacher-hold.jsonl
bash $S/browser-stack.sh api-down                   # between specs (fresh stack per spec)
bash $S/browser-stack.sh fe-down                    # plus kill of leftover children whose cwd is this worktree
```
Each run executes `npx playwright test -c tests/e2e/playwright.p2057.config.ts <spec> --reporter=list`.

## Section 3 — unit
```bash
bash evidence/test-runs/2026-10-09-p2-057/scripts/run-unit.sh
#  cd apps/rcc && npx vitest run                                   (21 files incl. realapi on sqljs)
#  cd apps/rcc && CLOUD_DB_DRIVER=pglite npx vitest run realapi/<f>.realapi.test.ts
#  pgfile rcc-realapi-<f> bash -c "cd apps/rcc && npx vitest run realapi/<f>.realapi.test.ts"
#  npm test -w @rideguard/teacher-web | parent-web | delegate-web | contracts
```

## Teardown / checks
```bash
pg_ctl -D /tmp/p2057-pg/cluster -m fast -w stop; cp /tmp/p2057-pg/{postgres,initdb}.log logs/; rm -rf /tmp/p2057-pg
git checkout f19e4a7 -- apps/*/next-env.d.ts; rm apps/{parent,delegate}-web/{AGENTS,CLAUDE}.md
git diff --name-only f19e4a7 -- . ':!tests' ':!evidence'      # empty
git log --oneline f19e4a7..main; git show --name-only <c>      # product changes after the tested commit
```
