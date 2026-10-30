# P2-095d evidence (base main 1db6e61; Parent-owned paths only)

Throwaway only: TCP Postgres 18 (embedded-postgres binaries) in /tmp/pg-p2095d on 127.0.0.1:55495;
cloud-api :4197 (pg driver), parent-web :3197, delegate-web :3198. Demo :3003/:4000 (and its DB on :5432) untouched.
Synthetic data only. Claim tokens are redacted in all outputs (sha256 prefix + length only).

## Setup commands (fresh worktree)
    git worktree add -b task/P2-095d-parent-suites /workspace/rideguard-wt-parent-p2095d 1db6e61
    cd /workspace/rideguard-wt-parent-p2095d && npm ci --no-audit --no-fund            # npm-ci.log, exit 0
    (cd infra/tcp-postgres && npm ci --no-audit --no-fund)                               # embedded-postgres binaries
    npm run build -w @rideguard/domain        # build-domain.log
    npm run build -w @rideguard/api-client    # build-api-client.log
    npm run build -w @rideguard/ui            # build-ui.log
    npm run build -w @rideguard/device-adapters   # build-device-adapters.log
    (packages/contracts has no build script)

## Suites (per app; same commands at base and after fix)
    npm test -w @rideguard/<app>          # node --import tsx --test test/*.test.ts
    npm run typecheck -w @rideguard/<app> # tsc -p tsconfig.json --noEmit
| app | base 1db6e61 (base-*.log) | after fix ae8ac65 (fix-*.log) |
|---|---|---|
| parent-web | 73/73 pass, 0 fail, 0 skip; tsc 0 errors | 79/79 pass, 0 fail, 0 skip; tsc 0 errors |
| parent-mobile | 20/20, 0 fail, 0 skip; tsc 0 errors | 20/20, 0 fail, 0 skip; tsc 0 errors |
| delegate-web | 53/53, 0 fail, 0 skip; tsc 0 errors | 53/53, 0 fail, 0 skip; tsc 0 errors |

## Throwaway stack
    B=infra/tcp-postgres/node_modules/@embedded-postgres/linux-x64/native/bin
    $B/initdb -D /tmp/pg-p2095d -U rideguard --pwfile=<tmp> -A scram-sha-256
    $B/pg_ctl -D /tmp/pg-p2095d -o "-p 55495 -k /tmp -c listen_addresses=127.0.0.1" -l /tmp/p2095d/postgres.log -w start
    node -e "...pg Client... CREATE DATABASE rideguard_cloud"   # via infra/tcp-postgres node_modules/pg
    export CLOUD_DATABASE_URL=postgresql://rideguard:rideguard@127.0.0.1:55495/rideguard_cloud
    (cd infra/tcp-postgres && node migrate.mjs)                  # explicit target only; tables=48
    CLOUD_DB_DRIVER=pg npm run seed -w @rideguard/cloud-api
    CLOUD_DB_DRIVER=pg SIGNAL_ACTUATION_ENABLED=false PORT=4197 HOST=127.0.0.1 npm start -w @rideguard/cloud-api
    (apps/parent-web)   NEXT_PUBLIC_API_MODE=cloud NEXT_PUBLIC_CLOUD_API_URL=http://127.0.0.1:4197 npx next dev --webpack -p 3197 -H 127.0.0.1
    (apps/delegate-web) NEXT_PUBLIC_API_MODE=cloud NEXT_PUBLIC_CLOUD_API_URL=http://127.0.0.1:4197 npx next dev --webpack -p 3198 -H 127.0.0.1
    node evidence/test-runs/2026-10-30-p2-095d/live-p2095d.mjs <label>   # headless Chrome, device zone Asia/Tokyo
Teardown: dev servers + cloud-api killed (own PIDs only), `pg_ctl -D /tmp/pg-p2095d -m fast stop`, /tmp/pg-p2095d removed.

## Files
- live-before-fix.json / live-after-fix.json: (a) first 201, (b) UI replay, (c) delegate-web resolve/approve/mint/renew
- db-idempotency-check.txt: 3 POST /v1/delegations idempotency rows, 0 contain claimToken; 3 P2095d delegations (replays created none)
- cloud-api-4197.log (Bearer lines stripped), initdb.log
