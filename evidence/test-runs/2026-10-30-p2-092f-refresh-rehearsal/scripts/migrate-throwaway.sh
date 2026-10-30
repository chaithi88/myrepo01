#!/bin/bash
# usage: migrate-throwaway.sh <runN>   Runs migrate.mjs from the p2092f worktree against ONLY the throwaway cloud DB.
set -u
unset EDGE_DATABASE_URL PGPORT RG_PG_PORT PGHOST RG_PG_HOST PGHOSTADDR PGSERVICE
export CLOUD_DATABASE_URL='postgresql://rideguard:rideguard@127.0.0.1:55432/rideguard_cloud'
cd /workspace/rideguard-wt-devops-p2092f/infra/tcp-postgres
node /workspace/rideguard-wt-devops-p2092f/evidence/test-runs/2026-10-30-p2-092f-refresh-rehearsal/scripts/url-guard.mjs || exit 9
node migrate.mjs; rc=$?
echo "[migrate-throwaway $1] migrate.mjs exit=$rc"
exit $rc
