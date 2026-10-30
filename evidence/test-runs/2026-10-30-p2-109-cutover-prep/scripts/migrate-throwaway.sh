#!/bin/bash
# P2-109: migrate.mjs from the p2109 worktree (66775d3) against ONLY the throwaway cloud DB on :55432.
set -u
unset PGOPTIONS EDGE_DATABASE_URL PGPORT RG_PG_PORT PGHOST RG_PG_HOST PGHOSTADDR PGSERVICE
DB=${1:-rideguard_cloud}
export CLOUD_DATABASE_URL="postgresql://rideguard:rideguard@127.0.0.1:55432/$DB"
cd /workspace/rideguard-wt-devops-p2109/infra/tcp-postgres
node /workspace/rideguard-wt-devops-p2109/evidence/test-runs/2026-10-30-p2-109-cutover-prep/scripts/url-guard-throwaway.mjs || exit 9
node migrate.mjs; rc=$?; echo "[migrate-throwaway] migrate.mjs exit=$rc"; exit $rc
