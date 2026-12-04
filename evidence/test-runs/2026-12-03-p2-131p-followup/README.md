# P2-131p follow-up evidence (Backend P2-131b/c tip 1902b424, NOT merged; run read-only from a detached worktree)
- Backend checkout: `git worktree add --detach /workspace/rideguard-wt-parent-p131p-api 1902b424` (committed tip only; the Backend worktree/branch was not touched. Its uncommitted edits are not used).
- Throwaway TCP pg: embedded-postgres 18 in /tmp/pg-p131p2 on 127.0.0.1:55496 (initdb + pg_ctl; CREATE DATABASE rideguard_cloud; `node infra/tcp-postgres/migrate.mjs` with explicit CLOUD_DATABASE_URL; `CLOUD_DB_DRIVER=pg npm run seed`).
  cloud-api :4199 (pg driver), parent-web (branch task/P2-131p2-parent-flag4) :3200. Stopped; /tmp/pg-p131p2 removed. :5432/:3003/:4000 untouched.
- reset-and-link.sh: reseed + link guardian Avery to Alice and Bob (synthetic roster rows, throwaway DB) so one guardian sees Alice(no plan), Bob(bus), Riley(walker), Jordan(car).
- server-probe.mjs/.json: real routes with synthetic Teacher/RCC/guardian tokens (never printed): mark-absent Alice, dismiss-other-method bus Bob, walker Riley; refusals; car-visit and plan-change probes.
- live-ui.mjs/.json: headless Chrome (Asia/Tokyo) on parent-web. Part A real server; Part B labelled mock of a STUDENT_UNAVAILABLE refusal.
- final-*.log: full suites on the merged commit.

## Final suites on merged commit a0f08d06 (7:41 PM CT, Thu 2026-12-03)
`npm test -w @rideguard/<app>` / `npm run typecheck -w @rideguard/<app>`: parent-web 108/108 (0 fail, 0 skip), parent-mobile 20/20, delegate-web 53/53; tsc 0 errors for all three.
Logs added in an evidence-only commit after a0f08d06 (code tree identical).
