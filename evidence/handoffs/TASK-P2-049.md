# Handoff: TASK-P2-049 (RG QA): parent-enhanced T24–T29 on real TCP Postgres

- Branch / worktree: `task/P2-049-t24-t29-tcp-pg` @ `/workspace/rideguard-wt-qa-p2049` (local only, not pushed or merged)
- Tested product commit: `1a47a2fa0fb973ba5f721c5a0eae8805c52a6732` (main 1a47a2f)
- Evidence: `evidence/test-runs/2026-10-09-p2-049/SUMMARY.md`, `COMMANDS.md`, `logs/`, `pg-instance/`

## Outcome
- parent-enhanced on **TCP PostgreSQL 18.4 @ 127.0.0.1:55449** (disposable initdb/pg_ctl cluster, since removed): **24/24 PASS**, 0 fail, 0 skip.
  T24–T29 is 10/10 (T24 ×2, T25 ×2, T26, T27, T28 ×2, T29). Of these, only T25-API and the T29 fixture read or write Postgres. The rest are protocol, simulator, or auth-level and are driver-independent.
- Guard: driver pg/PgStore, pool and URL 127.0.0.1:55449, inet_server_addr 127.0.0.1/32, inet_server_port 55449, current_database = fresh rg_qa_p2049_*, version() "PostgreSQL 18.4 …". It refuses 5432, rideguard_cloud, non-loopback or unix-socket hosts, pglite, and unknown drivers (10/10 self-test). With pglite the suite fails outright (0 pass, exit 1).
- sql.js default unchanged: 24/24 (before and after), plus the other helper consumers at 20/20.
- No failures, so no RG Backend owner items.

## How to run on TCP pg
`CLOUD_DB_DRIVER=pg RG_QA_PG_ADMIN_URL=postgresql://<user>:<pw>@127.0.0.1:<non-5432 port>/postgres node --import tsx --test tests/acceptance/parent-enhanced/*.test.ts`
The harness creates and drops `rg_qa_p2049_<hex>` per file and ignores CLOUD_DATABASE_URL.

## Not claimed / open
Simulated stage. Not multi-connection race evidence. G1 not expanded. RG-016, SEC-004 open. userOakRcc not elevated. Demo (4000/4100/3002/5173/5432) untouched.
