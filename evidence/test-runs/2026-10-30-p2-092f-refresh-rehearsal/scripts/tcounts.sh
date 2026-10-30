#!/bin/bash
# usage: tcounts.sh <db>  read-only count(*) per public table on the THROWAWAY (55432); same format as P2-092 counts.sh
T=/workspace/rideguard-wt-devops-p2092f/evidence/test-runs/2026-10-30-p2-092f-refresh-rehearsal/scripts/tpsql.sh
for t in $($T -A -t -d "$1" -c "select tablename from pg_tables where schemaname='public' order by 1"); do echo "$t=$($T -A -t -d "$1" -c "select count(*) from \"$t\"")"; done
