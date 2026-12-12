#!/usr/bin/env bash
# P2-131s-d07 (d07af09b): review 0020 on the THROWAWAY pg only (127.0.0.1:55941, private /tmp binaries). Unique DB per phase, dropped at the end.
# usage: mig0020-check.sh <outlog>
set -uo pipefail
R=/workspace/rideguard; W=/workspace/rideguard-wt-security-p131s-d07; OUT=${1:?outlog}
set -a; . /tmp/pg-p2131s-d07/env; set +a
case "$RG_QA_PG_ADMIN_URL" in *127.0.0.1:55941/*) ;; *) echo "REFUSED: not the throwaway pg"; exit 97;; esac
ss -ltn | grep -q ':55941 ' || { echo "FAIL-LOUD: throwaway pg not up"; exit 97; }
base="${RG_QA_PG_ADMIN_URL%/postgres}"
Q(){ psql "$base/$1" -X -v ON_ERROR_STOP=1 -At -c "$2" 2>&1; }
F(){ psql "$base/$1" -X -v ON_ERROR_STOP=1 --single-transaction -q -f "$2" 2>&1; }
mask(){ sed -E 's#(postgresql://[^:]+:)[^@]+@#\1***@#g'; }
TMP=$(mktemp -d /tmp/mig0020-XXXXXX); trap 'rm -rf $TMP' EXIT
M20=$TMP/0020_final.sql; M20_211=$TMP/0020_211b90bc.sql
git -C $R show d07af09b:database/migrations/0020_p2_131_dismissal_other_method.sql > $M20; git -C $R show 211b90bc:database/migrations/0020_p2_131_dismissal_other_method.sql > $M20_211
{
echo "# mig0020-check $(date '+%F %T %Z')"; echo "sha256 d07af09b: $(sha256sum < $M20 | cut -c1-64)  211b90bc: $(sha256sum < $M20_211 | cut -c1-64)"
# baseline: control 12fe2808 schema + migrations (pre-0020 state)
mkbase(){ local db=$1; Q postgres "CREATE DATABASE $db" >/dev/null; git -C $R show 12fe2808:database/schema.sql > $TMP/schema.sql; F $db $TMP/schema.sql >/dev/null || echo "schema apply err"
  for f in $(git -C $R ls-tree --name-only 12fe2808 database/migrations/ | sed 's#.*/##' | grep -E '^[0-9]+_.*\.sql$' | grep -v '^0001_' | sort); do git -C $R show 12fe2808:database/migrations/$f > $TMP/m.sql; F $db $TMP/m.sql >/dev/null || echo "migration $f err"; done; }
defs(){ Q $1 "SELECT conname||' '||pg_get_constraintdef(oid) FROM pg_constraint WHERE conrelid='student_dismissal'::regclass ORDER BY 1"; Q $1 "SELECT column_name||':'||data_type||':'||is_nullable FROM information_schema.columns WHERE table_name='student_dismissal' ORDER BY ordinal_position"; }
S=$(date +%s)
A=rg_mig0020_a_$S; B=rg_mig0020_b_$S; C=rg_mig0020_c_$S
echo "== PHASE 1 clean pre-0020 DB ($A): final pre-apply query, then apply twice"
mkbase $A; echo "other_method column before: $(Q $A "SELECT count(*) FROM information_schema.columns WHERE table_name='student_dismissal' AND column_name='other_method'")"
echo "-- pre-apply final (READ ONLY) --"; psql "$base/$A" -X -v ON_ERROR_STOP=1 -f $W/tests/security/p2-131s/preapply-0020.final.sql 2>&1 | mask | head -80
echo "-- write attempt inside the pre-apply tx must fail (read-only guard) --"; psql "$base/$A" -X -c "BEGIN READ ONLY; CREATE TABLE zz_x(i int); ROLLBACK;" 2>&1 | head -2
Q $A "SELECT count(*) FROM pg_tables WHERE tablename='zz_x'" | sed 's/^/zz_x tables (want 0): /'
defs $A > $TMP/d0.txt
echo "-- apply #1 --"; F $A $M20 && echo "apply1 ok"; defs $A > $TMP/d1.txt; echo "-- apply #2 (idempotent) --"; F $A $M20 && echo "apply2 ok"; defs $A > $TMP/d2.txt
cmp -s $TMP/d1.txt $TMP/d2.txt && echo "IDEMPOTENT: catalog identical after 2nd apply" || echo "NOT IDEMPOTENT"; diff $TMP/d0.txt $TMP/d1.txt | sed 's/^/ddl-diff: /'
echo "-- semantics (replica role = FK triggers off, ROLLBACK): ids are synthetic --"
cat > $TMP/sem.sql <<'SQL'
SET session_replication_role = replica;
BEGIN;
SAVEPOINT s1; INSERT INTO student_dismissal (id,tenant_id,school_id,session_id,student_id,state,version,other_method) VALUES (gen_random_uuid(),'00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000002','00000000-0000-4000-8000-000000000003','00000000-0000-4000-8000-000000000004','dismissed_other_method',1,'bus'); SELECT 'ok: bus on dismissed_other_method, no visit' AS r; ROLLBACK TO s1;
SQL
psql "$base/$A" -X -At -f $TMP/sem.sql 2>&1 | head -5
for t in "dismissed_other_method|van|NULL|values CHECK rejects van" "expected|bus|NULL|state CHECK rejects other_method on expected" "dismissed_other_method|bus|'00000000-0000-4000-8000-000000000005'|unbound CHECK rejects other_method with visit_id" "absent|NULL|'00000000-0000-4000-8000-000000000005'|mark-absent may keep visit_id (allowed)"; do IFS='|' read st om vid label <<<"$t"; omv=$([ "$om" = NULL ] && echo NULL || echo "'$om'")
  r=$(psql "$base/$A" -X -At -c "SET session_replication_role = replica; BEGIN; INSERT INTO student_dismissal (id,tenant_id,school_id,session_id,student_id,state,version,other_method,visit_id) VALUES (gen_random_uuid(),'00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000002','00000000-0000-4000-8000-000000000003','00000000-0000-4000-8000-000000000004','$st',1,$omv,$vid); ROLLBACK;" 2>&1 | grep -iE "violat|ERROR|ROLLBACK" | head -1); echo "$label => ${r:-?}"; done
echo "== PHASE 2 UPGRADE path: 211b90bc revision applied first ($B), then final revision"
mkbase $B; F $B $M20_211 && echo "211b90bc 0020 applied"; echo "constraints after 211 rev: $(Q $B "SELECT string_agg(conname,',' ORDER BY conname) FROM pg_constraint WHERE conrelid='student_dismissal'::regclass AND conname LIKE '%other_method%'")"
echo "-- final pre-apply on a 211-revision DB (P1 must show 2 constraints, no *_unbound) --"; psql "$base/$B" -X -v ON_ERROR_STOP=1 -f $W/tests/security/p2-131s/preapply-0020.final.sql 2>&1 | mask | grep -E "P1_|P3_|BLOCK" | head
F $B $M20 && echo "final revision applied over 211 revision"; echo "constraints now: $(Q $B "SELECT string_agg(conname,',' ORDER BY conname) FROM pg_constraint WHERE conrelid='student_dismissal'::regclass AND conname LIKE '%other_method%'")"
echo "== PHASE 3 FAIL LOUD: 211-revision DB holds a row other_method='bus' WITH visit_id ($C); final revision must fail and roll the WHOLE file back"
mkbase $C; F $C $M20_211 >/dev/null; psql "$base/$C" -X -q -c "SET session_replication_role = replica; INSERT INTO student_dismissal (id,tenant_id,school_id,session_id,student_id,state,version,other_method,visit_id) VALUES (gen_random_uuid(),'00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000002','00000000-0000-4000-8000-000000000003','00000000-0000-4000-8000-000000000004','dismissed_other_method',1,'bus','00000000-0000-4000-8000-000000000005');" 2>&1 | head -2
echo "-- P3 on this DB must return the row --"; psql "$base/$C" -X -At -f $W/tests/security/p2-131s/preapply-0020.final.sql 2>&1 | grep -E "P3_violates" | head -2
r=$(F $C $M20 2>&1 | head -2); echo "apply final => $r"; echo "constraints after failed apply: $(Q $C "SELECT string_agg(conname,',' ORDER BY conname) FROM pg_constraint WHERE conrelid='student_dismissal'::regclass AND conname LIKE '%other_method%'") (want values,state only: whole file rolled back)"
echo "== PHASE 4 REVERSIBILITY (no down migration shipped; manual inverse tested on $A)"
cat > $TMP/down.sql <<'SQL'
ALTER TABLE student_dismissal DROP CONSTRAINT IF EXISTS student_dismissal_other_method_unbound;
ALTER TABLE student_dismissal DROP CONSTRAINT IF EXISTS student_dismissal_other_method_state;
ALTER TABLE student_dismissal DROP CONSTRAINT IF EXISTS student_dismissal_other_method_values;
ALTER TABLE student_dismissal DROP COLUMN IF EXISTS other_method;
SQL
F $A $TMP/down.sql && echo "manual inverse ok"; defs $A > $TMP/d3.txt; cmp -s $TMP/d0.txt $TMP/d3.txt && echo "REVERSIBLE (manually): catalog identical to pre-0020; NOTE data in other_method is lost on column drop" || { echo "inverse differs"; diff $TMP/d0.txt $TMP/d3.txt; }
for db in $A $B $C; do Q postgres "DROP DATABASE IF EXISTS $db" >/dev/null; done; echo "rg_mig0020 dbs left: $(Q postgres "SELECT count(*) FROM pg_database WHERE datname LIKE 'rg_mig0020_%'")"
} 2>&1 | mask | tee "$OUT"
