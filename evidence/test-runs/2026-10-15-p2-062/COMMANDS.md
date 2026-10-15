# TASK-P2-062 — commands

Worktree: `/workspace/rideguard-wt-qa-p2062` at `d703edd1a4af62889d48e5625598720be1b7e6d8`.

```bash
git worktree add -b task/P2-062-qa-delta /workspace/rideguard-wt-qa-p2062 d703edd1a4af62889d48e5625598720be1b7e6d8
cd /workspace/rideguard-wt-qa-p2062
npm ci
npm run build -w @rideguard/domain
npm run build -w @rideguard/device-adapters
npm run build -w @rideguard/api-client
# edge build not required for cloud-api tests

export AUTH_MODE=signed-synthetic
unset CLOUD_DATABASE_URL CLOUD_SQLITE_PATH

# cloud-api sql.js (default)
unset CLOUD_DB_DRIVER
npm test -w @rideguard/cloud-api
# → 530/530  logs/R-cloud-api-full-sqljs.txt

# cloud-api pglite
CLOUD_DB_DRIVER=pglite npm test -w @rideguard/cloud-api
# → 530/530  logs/R-cloud-api-full-pglite.txt

# teacher-web unit
npm test -w @rideguard/teacher-web
# → 72/72  logs/U-teacher-web.txt

# disposable TCP Postgres 18.4 on 55462 (never 5432)
R=/tmp/p2062-pg
cp -a /workspace/rideguard-wt-security-p2058s/infra/tcp-postgres/node_modules/@embedded-postgres/linux-x64/native $R/native
# initdb -U rg_qa_p2062 -A scram-sha-256; pg_ctl -o "-p 55462 -h 127.0.0.1 -k $R/sock"

export CLOUD_DB_DRIVER=pg
export RG_QA_PG_ADMIN_URL='postgresql://rg_qa_p2062:***@127.0.0.1:55462/postgres'
export RG_QA_PG_DB_PREFIX=rg_qa_p2062 RG_QA_TASK=P2-062
export RG_QA_PG_GUARD_LOG=$PWD/evidence/test-runs/2026-10-15-p2-062/logs/pg-guard.jsonl

node --import tsx --test --test-reporter=spec tests/acceptance/tcp-pg-guard-selftest.ts
# → GUARD SELFTEST OK 10/10

node --import tsx --test --test-reporter=spec tests/acceptance/parent-enhanced/*.test.ts
# → 19/24 (5× VISIT_MISMATCH) on both sqljs and pg

# teardown
$R/native/bin/pg_ctl -D $R/cluster -m fast -w stop
rm -rf $R
```

Demo ports/DB never started or wiped. Password redacted in all committed logs.
