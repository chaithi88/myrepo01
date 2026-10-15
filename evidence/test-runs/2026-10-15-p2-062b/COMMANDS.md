# TASK-P2-062b — commands

Worktree: `/workspace/rideguard-wt-qa-p2062` on `task/P2-062b-parent-enhanced-visit-party` at base tip `765a77b1a430420e761bdbbe7bdcc6ec66f03806`.

```bash
cd /workspace/rideguard-wt-qa-p2062
# branch already at main tip 765a77b; tests-only edits in parent-enhanced/

export AUTH_MODE=signed-synthetic
unset CLOUD_DATABASE_URL CLOUD_SQLITE_PATH CLOUD_DB_DRIVER

# sql.js (default)
node --import tsx --test --test-reporter=spec tests/acceptance/parent-enhanced/*.test.ts
# → 24/24  logs/R-parent-enhanced-sqljs.txt

# disposable TCP Postgres 18.4 on 55463 (never 5432)
R=/tmp/p2062b-pg
cp -a /workspace/rideguard-wt-security-p2058s/infra/tcp-postgres/node_modules/@embedded-postgres/linux-x64/native $R/native
# initdb -U rg_qa_p2062b; pg_ctl -o "-p 55463 -h 127.0.0.1 -k $R/sock"

export CLOUD_DB_DRIVER=pg
export RG_QA_PG_ADMIN_URL='postgresql://rg_qa_p2062b:***@127.0.0.1:55463/postgres'
export RG_QA_PG_DB_PREFIX=rg_qa_p2062b RG_QA_TASK=P2-062b
export RG_QA_PG_GUARD_LOG=$PWD/evidence/test-runs/2026-10-15-p2-062b/logs/pg-guard.jsonl

node --import tsx --test --test-reporter=spec tests/acceptance/tcp-pg-guard-selftest.ts
# → GUARD SELFTEST OK 10/10

node --import tsx --test --test-reporter=spec tests/acceptance/parent-enhanced/*.test.ts
# → 24/24  logs/R-parent-enhanced-pg.txt

# VISIT_MISMATCH not-weakened proof
(cd services/cloud-api && AUTH_MODE=signed-synthetic unset CLOUD_DB_DRIVER; \
  node --import tsx --test --test-reporter=spec test/owner-reserve-rules-p2-059b.test.ts)
# → 14/14  logs/proof-owner-reserve-rules-p2-059b-sqljs.txt

# teardown
$R/native/bin/pg_ctl -D $R/cluster -m fast -w stop
rm -rf $R
```

Demo ports/DB never wiped. Password redacted in committed logs.
