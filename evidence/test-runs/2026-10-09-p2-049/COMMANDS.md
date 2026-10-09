# P2-049 commands (2026-10-09, CT)

```bash
# worktree off main 1a47a2f (full SHA resolved locally; no fetch needed)
cd /workspace/rideguard && git rev-parse 1a47a2f   # 1a47a2fa0fb973ba5f721c5a0eae8805c52a6732
git worktree add -b task/P2-049-t24-t29-tcp-pg /workspace/rideguard-wt-qa-p2049 1a47a2fa0fb973ba5f721c5a0eae8805c52a6732
cd /workspace/rideguard-wt-qa-p2049
npm ci --no-audit --no-fund
for w in domain device-adapters api-client ui edge cloud-api; do npm run build -w @rideguard/$w; done

# 00 baseline sql.js (before any change)
env -u CLOUD_DB_DRIVER -u CLOUD_DATABASE_URL node --import tsx --test --test-reporter=spec tests/acceptance/parent-enhanced/*.test.ts

# disposable Postgres 18.4 on 127.0.0.1:55449 (never 5432)
R=/tmp/p2049-pg
cp -a /workspace/rideguard-wt-devops-p2032/infra/tcp-postgres/node_modules/@embedded-postgres/linux-x64/native $R/native
$R/native/bin/initdb -D $R/cluster -U rg_qa_p2049 --pwfile=$R/pwfile -A scram-sha-256 -E UTF8 --no-locale
$R/native/bin/pg_ctl -D $R/cluster -l $R/postgres.log -o "-p 55449 -h 127.0.0.1 -k $R/sock" -w start

export PGA='postgresql://rg_qa_p2049:<throwaway-pw>@127.0.0.1:55449/postgres'

# 01 / 08 (FINAL) parent-enhanced on TCP pg
CLOUD_DB_DRIVER=pg RG_QA_PG_ADMIN_URL=$PGA RG_QA_PG_GUARD_LOG=$PWD/evidence/test-runs/2026-10-09-p2-049/logs/pg-guard-final.jsonl \
  env -u CLOUD_DATABASE_URL AUTH_MODE=signed-synthetic \
  node --import tsx --test --test-reporter=spec tests/acceptance/parent-enhanced/*.test.ts

# 02 guard self-test (10 cases)
RG_QA_PG_ADMIN_URL=$PGA env -u CLOUD_DATABASE_URL AUTH_MODE=signed-synthetic node --import tsx tests/acceptance/tcp-pg-guard-selftest.ts

# 03 negative: suite must refuse pglite
CLOUD_DB_DRIVER=pglite env -u CLOUD_DATABASE_URL node --import tsx --test --test-reporter=spec tests/acceptance/parent-enhanced/t24-t29-resilience.test.ts   # exit 1, 0 pass, 9 cancelled

# 04/05 kept-DB run + backend-state inspection
CLOUD_DB_DRIVER=pg RG_QA_PG_KEEP_DB=1 RG_QA_PG_ADMIN_URL=$PGA RG_QA_PG_GUARD_LOG=$PWD/evidence/test-runs/2026-10-09-p2-049/logs/pg-guard-keepdb.jsonl \
  env -u CLOUD_DATABASE_URL AUTH_MODE=signed-synthetic node --import tsx --test --test-reporter=spec \
  tests/acceptance/parent-enhanced/t24-t29-resilience.test.ts tests/acceptance/parent-enhanced/t17-t23-protocol.test.ts
RG_QA_PG_BASE_URL='postgresql://rg_qa_p2049:<throwaway-pw>@127.0.0.1:55449/' node evidence/test-runs/2026-10-09-p2-049/scripts/inspect-backend-state.cjs evidence/test-runs/2026-10-09-p2-049/logs/pg-guard-keepdb.jsonl

# 06/07 sql.js regression after change
env -u CLOUD_DB_DRIVER -u CLOUD_DATABASE_URL -u RG_QA_PG_ADMIN_URL node --import tsx --test --test-reporter=spec tests/acceptance/parent-enhanced/*.test.ts
env -u CLOUD_DB_DRIVER -u CLOUD_DATABASE_URL -u RG_QA_PG_ADMIN_URL node --import tsx --test --test-reporter=spec \
  tests/acceptance/t01-standard-single-child.test.ts tests/acceptance/t08-partial-pickup.test.ts tests/acceptance/priority-failures.test.ts \
  tests/acceptance/hold-retain-snapshot.test.ts tests/security/ab-pd-12-csrf-delegation.test.ts

# 09 bonus: same 5 files on TCP pg (CLOUD_DB_DRIVER=pg RG_QA_PG_ADMIN_URL=$PGA ...)

# teardown (only my cluster)
$R/native/bin/pg_ctl -D $R/cluster -m fast -w stop && rm -rf $R
ss -ltnp | grep -E ':55449 |:5432 '   # only demo 5432 (pid 1596321) remains
```
