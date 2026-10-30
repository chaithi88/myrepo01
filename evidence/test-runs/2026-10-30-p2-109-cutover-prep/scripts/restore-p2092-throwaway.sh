#!/bin/bash
# P2-109 rev3: restore the P2-092 cloud dump into a NEW db on the :55432 throwaway (never :5432), then 0018 via migrate.mjs.
set -euo pipefail
DB=$1; case "$DB" in p2109_arr*_cloud) ;; *) echo "REFUSE: db must be p2109_arr*_cloud"; exit 9;; esac
D=/workspace/rideguard-backups/2026-10-25-p2-092
unset PGOPTIONS PGHOST PGPORT PGHOSTADDR PGSERVICE; export PGPASSWORD=rideguard
H="-h 127.0.0.1 -p 55432 -U rideguard"
[ "$(psql $H -X -At -d postgres -c 'show data_directory')" = /workspace/rideguard-rehearsal/p2092f-cluster ] || { echo "REFUSE: not the throwaway"; exit 9; }
(cd $D && sha256sum -c SHA256SUMS)
psql $H -X -d postgres -v ON_ERROR_STOP=1 -c "create database $DB"
/usr/bin/pg_restore $H --no-owner --exit-on-error -d $DB $D/rideguard_cloud.dump
"$(dirname "$0")/migrate-throwaway.sh" $DB
psql $H -X -At -d $DB -c "select 'visit_party …11', id, guardian_user_id, delegation_id, recorded_at from visit_party where visit_id='bbbb2222-2222-4222-8222-222222222211'"
