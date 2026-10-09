# P2-054 commands (2026-10-09, CT)

```bash
# worktree at exactly a505fec (full SHA resolved locally; no fetch needed)
cd /workspace/rideguard
git rev-parse a505fec                      # a505fece8634a7dff10830d40f7bece8bb8f161c
git merge-base --is-ancestor b147876 a505fec && echo ANCESTOR   # ANCESTOR (P2-049 merged)
git worktree add -b task/P2-054-qa-p2048b-api /workspace/rideguard-wt-qa-p2054 a505fece8634a7dff10830d40f7bece8bb8f161c
cd /workspace/rideguard-wt-qa-p2054
npm ci --no-audit --no-fund
for w in domain device-adapters api-client ui edge cloud-api; do npm run build -w @rideguard/$w; done

# disposable Postgres 18.4 on 127.0.0.1:55449 (never 5432)
R=/tmp/p2054-pg; mkdir -p $R/sock
cp -a /workspace/rideguard-wt-devops-p2032/infra/tcp-postgres/node_modules/@embedded-postgres/linux-x64/native $R/native
openssl rand -hex 16 > $R/pwfile   # throwaway, never logged
$R/native/bin/initdb -D $R/cluster -U rg_qa_p2054 --pwfile=$R/pwfile -A scram-sha-256 -E UTF8 --no-locale
$R/native/bin/pg_ctl -D $R/cluster -l $R/postgres.log -o "-p 55449 -h 127.0.0.1 -k $R/sock" -w start

# full run (rev-parse proof line before every suite; per-suite logs; results.tsv)
bash evidence/test-runs/2026-10-09-p2-054/scripts/run-all.sh
#   env: AUTH_MODE=signed-synthetic; CLOUD_DATABASE_URL unset;
#        RG_QA_PG_ADMIN_URL=postgresql://rg_qa_p2054:<pw>@127.0.0.1:55449/postgres
#        RG_QA_PG_DB_PREFIX=rg_qa_p2054 RG_QA_TASK=P2-054 RG_QA_PG_GUARD_LOG=$EVID/logs/pg-guard.jsonl
#        ports: P2045_API_PORT=4181 P2045_BYPASS_PORT=4182 P2045_PG_PORT=4183 P2054_API_PORT=4184 (guard self-test 4097-4107)
#   per driver d in sqljs|pglite|pg:
#     CLOUD_DB_DRIVER=$d node --import tsx --test --test-reporter=spec tests/acceptance/p2-054/p2048b-api.test.ts
#     CLOUD_DB_DRIVER=$d node --import tsx --test --test-reporter=spec tests/acceptance/p2-045/{closure-matrix,disassociation-bypass,pg-path-cases}.test.ts
#   parent-enhanced: (unset | CLOUD_DB_DRIVER=pg) node --import tsx --test tests/acceptance/parent-enhanced/*.test.ts
#   cloud-api files (cancel/classroom/membership/P2-048b): CLOUD_DB_DRIVER=sqljs|pglite node --import tsx --test services/cloud-api/test/<f>.test.ts
#     pg: node --import tsx tests/acceptance/p2-054/pg-file-db.ts create <id>   # fresh guarded DB, schema only
#         CLOUD_DB_DRIVER=pg CLOUD_DATABASE_URL=<that fresh DB> node --import tsx --test services/cloud-api/test/<f>.test.ts
#         node --import tsx tests/acceptance/p2-054/pg-file-db.ts verify <id>   # proves the file used that DB
#         node --import tsx tests/acceptance/p2-054/pg-file-db.ts drop <id>
#   node --import tsx --test apps/teacher-web/test/classroom-filter.test.ts
#   CLOUD_DB_DRIVER=sqljs|pglite npm test -w @rideguard/cloud-api
#   npm test -w @rideguard/contracts
#   exploratory: every services/cloud-api/test/*.test.ts via pg-file-db (fresh DB per file)
#   guards: node --import tsx tests/acceptance/p2-054/harness-pg-guard-selftest.ts ; node --import tsx tests/acceptance/tcp-pg-guard-selftest.ts

# teardown (only my cluster)
# leftover check: SELECT datname FROM pg_database WHERE datname LIKE 'rg_qa_%'  -> 0 rows
$R/native/bin/pg_ctl -D $R/cluster -m fast -w stop
cp $R/postgres.log evidence/test-runs/2026-10-09-p2-054/logs/postgres-55449.txt
cp $R/initdb.log   evidence/test-runs/2026-10-09-p2-054/logs/initdb-55449.txt
rm -rf $R; rm -rf evidence/test-runs/2026-10-09-p2-054/db
ss -ltnp | grep -E ':55449 |:5432 |:4000 |:4100 |:3002 |:5173 '   # 55449 gone; demo PIDs unchanged
```

Hygiene: no seed --force/--reset; no legacy-user-id; no connection to 5432/rideguard_cloud; no product files changed
(`git diff a505fec -- services packages apps database infra` empty); only my own processes were started/stopped.
