# TASK-P2-091 harness self-tests

Overall: **passed**; leftover scratch DBs: none

| id | self-test | status | detail |
|---|---|---|---|
| F1a | probePg against closed port 55499 throws P2-091 SETUP FAILED | passed | P2-091 SETUP FAILED: throwaway Postgres unreachable at 127.0.0.1:55499 (ECONNREFUSED connect ECONNREFUSED 127.0.0.1:55499). No fallback to sql.js/PGlite. |
| F1b | main.ts with RG_QA_PG_ADMIN_URL on 55499 exits 2; all steps not-run; SUMMARY says SETUP FAILED | passed | exit 2; totals {"passed":0,"failed":0,"skipped":1,"not-run":24,"total":25} |
| F2 | startApi with CLOUD_DATABASE_URL on closed port 55499 throws P2-091 SETUP FAILED (no fallback); port freed | passed | P2-091 SETUP FAILED: cloud-api exited (code 1) before /health answered. |
| M1 | Fresh DB via real infra/tcp-postgres/migrate.mjs: exit 0, zero skips, every 0002+ migration applied (strict) | passed | exit 0; applied 19 (database/schema.sql .. 0019_p2_123d_session_release_recovery.sql); skips 0 |
| M2 | Re-run migrate.mjs on the already-migrated DB: exit 0; every 0002+ file incl. 0018 applied again (P2-099 idempotency) | passed | exit 0; 0018_p2_088_release_reservation_party.sql applied on re-run; skips on re-run: idempotent skip database/schema.sql: relation "tenant" already exists ; [migrate:rg_qa_p2091_selftest_fresh_mworz260] applied: database/schema.sql (idempotent skip), 0002_w1_006_observation_me |
| M5 | Strict check rejects an exit-0 migrate.mjs run that swallowed 'already exists' (no swallowing in the harness) | passed | P2-091 SETUP FAILED: migration reported a skipped/'already exists' step on a FRESH DB (not swallowed): [migrate:rg_qa_p2091_selftest_fresh_mworz260] idempotent skip database/schema.sql: relation "tena |
| M3 | Pre-created conflicting object (table tenant) in a scratch DB: harness setup aborts with P2-091 SETUP FAILED | passed | P2-091 SETUP FAILED: migration error (migrate.mjs exit 1); no fallback. |
| M4 | Synthetic broken migration (scratch copy root): migrate.mjs exit non-zero AND harness setup aborts | passed | P2-091 SETUP FAILED: migration error (migrate.mjs exit 1); no fallback. |

Migration log: `logs/selftest-migrate.txt`.
