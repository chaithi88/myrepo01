#!/bin/bash
# usage: demo-counts-readonly.sh <db>  READ-ONLY count(*) per public table on the DEMO (:5432); session forced read-only.
export PGPASSWORD=rideguard PGOPTIONS='-c default_transaction_read_only=on'
P="/usr/bin/psql -h 127.0.0.1 -p 5432 -U rideguard -X -A -t -d $1"
for t in $($P -c "select tablename from pg_tables where schemaname='public' order by 1"); do echo "$t=$($P -c "select count(*) from \"$t\"")"; done
