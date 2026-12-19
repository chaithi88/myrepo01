#!/bin/bash
# usage: counts.sh port db outfile  (read-only; REPEATABLE READ READ ONLY)
port=$1; db=$2; f=$3
export PATH=/usr/lib/postgresql/18/bin:$PATH PGHOST=127.0.0.1 PGUSER=rideguard PGPASSWORD=rideguard PGOPTIONS='-c default_transaction_read_only=on'
q=""
while read -r t; do q="$q select '$t', count(*) from \"$t\" union all "; done < <(psql -X -At -p $port -d $db -c "select tablename from pg_tables where schemaname='public' order by 1")
q="${q% union all }"
{ echo "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;"; echo "$q order by 1;"; echo "COMMIT;"; } | psql -X -At -F $'\t' -p $port -d $db -v ON_ERROR_STOP=1 | awk -F'\t' 'NF==2 && $2 ~ /^[0-9]+$/' > "$f"
