#!/bin/bash
# usage: counts.sh db   (read-only: SELECT count(*) per public table)
export PGPASSWORD=rideguard; P="/usr/lib/postgresql/18/bin/psql -h 127.0.0.1 -U rideguard -X -A -t -d $1"
for t in $($P -c "select tablename from pg_tables where schemaname='public' order by 1"); do echo "$t=$($P -c "select count(*) from \"$t\"")"; done
