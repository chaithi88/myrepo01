#!/usr/bin/env bash
# P2-099 part 1: prove 0018 is re-run safe with infra/tcp-postgres/migrate.mjs (unmodified) on a
# throwaway TCP pg (127.0.0.1:55991; never 5432 / rideguard_cloud). Synthetic rows only.
# usage: p1-proof.sh prefix|postfix
set -uo pipefail
W="$(cd "$(dirname "$0")/../../../.." && pwd)"; OUT="$W/evidence/test-runs/2026-10-25-p2-099"; H="$(dirname "$0")/p1-helper.mjs"
PHASE="$1"; cd "$W"
export RG_QA_PG_PORT=55991 RG_QA_PG_ROOT=/tmp/p2099-pg RG_QA_PG_USER=rg_p2099
export RG_QA_PG_NATIVE="$W/infra/tcp-postgres/node_modules/@embedded-postgres/linux-x64/native"
red() { sed -E 's#(postgresql://[^:]+:)[^@*]+@#\1***@#g'; }
ADMIN="$(tests/acceptance/p2-085/throwaway-pg.sh env | sed -n "s/^export RG_QA_PG_ADMIN_URL='\(.*\)'$/\1/p")"
url() { echo "${ADMIN%/postgres}/$1"; }
mig() { # label db
  echo "### $(date '+%F %T %Z') migrate.mjs -> $2 ($1)"
  env -u CLOUD_DB_DRIVER CLOUD_DATABASE_URL="$(url "$2")" node infra/tcp-postgres/migrate.mjs 2>&1 | red; local rc=${PIPESTATUS[0]}
  echo "exit=$rc"; echo "$1 $2 exit=$rc" >> "$OUT/p1-$PHASE-exit-codes.txt"; }
: > "$OUT/p1-$PHASE-exit-codes.txt"
{
  echo "0018 sha256: $(sha256sum database/migrations/0018_p2_088_release_reservation_party.sql)"
  echo "migrate.mjs vs base 6e5d500: $(git diff --quiet 6e5d500 -- infra/tcp-postgres/migrate.mjs && echo UNCHANGED || echo CHANGED)"
  echo "== (a) fresh DB: schema.sql + migrate.mjs, twice"
  node "$H" createdb "$ADMIN" p2099_${PHASE}_fresh
  mig run1 p2099_${PHASE}_fresh
  mig run2 p2099_${PHASE}_fresh
  node "$H" check "$ADMIN" p2099_${PHASE}_fresh
  echo "== (b) demo-state DB (ea95b85^ schema.sql + 0002..0017, no 0018) + synthetic rows"
  node "$H" demo-state "$ADMIN" p2099_${PHASE}_demo
  echo "-- counts BEFORE"; node "$H" counts "$ADMIN" p2099_${PHASE}_demo | tee /tmp/p2099-$PHASE-before.json
  mig demo-run1 p2099_${PHASE}_demo
  echo "-- counts AFTER run1"; node "$H" counts "$ADMIN" p2099_${PHASE}_demo | tee /tmp/p2099-$PHASE-after1.json
  mig demo-run2 p2099_${PHASE}_demo
  echo "-- counts AFTER run2"; node "$H" counts "$ADMIN" p2099_${PHASE}_demo | tee /tmp/p2099-$PHASE-after2.json
  for f in after1 after2; do cmp -s /tmp/p2099-$PHASE-before.json /tmp/p2099-$PHASE-$f.json && echo "row counts before == $f: IDENTICAL" || echo "row counts before vs $f: DIFFERENT"; done
  node "$H" check "$ADMIN" p2099_${PHASE}_demo
  echo "== exit codes"; cat "$OUT/p1-$PHASE-exit-codes.txt"
} 2>&1 | red > "$OUT/p1-$PHASE-migrate.txt"
