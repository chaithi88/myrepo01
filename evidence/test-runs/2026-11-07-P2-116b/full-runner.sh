#!/bin/bash
set -u
unset RG_TEST_TCP_PG CLOUD_DB_DRIVER CLOUD_DATABASE_URL RG_QA_PG_ADMIN_URL RG_QA_PG_DB_PREFIX RG_QA_TASK RG_QA_PG_GUARD_LOG
cd /workspace/rideguard-wt-backend-p2116b/services/cloud-api
E=../../evidence/test-runs/2026-11-07-P2-116b
files=(test/*.test.ts); T=0;P=0;F=0;S=0
for ((i=0;i<${#files[@]};i+=3));do
 echo "CHUNK $i ${files[*]:i:3} $(date '+%F %T %Z')"
 node --import tsx --test "${files[@]:i:3}" > "$E/full-chunk-$i.txt" 2>&1
 t=$(awk '/^# tests/{print $3}' "$E/full-chunk-$i.txt");p=$(awk '/^# pass/{print $3}' "$E/full-chunk-$i.txt");f=$(awk '/^# fail/{print $3}' "$E/full-chunk-$i.txt");s=$(awk '/^# skipped/{print $3}' "$E/full-chunk-$i.txt")
 T=$((T+${t:-0}));P=$((P+${p:-0}));F=$((F+${f:-0}));S=$((S+${s:-0}))
done
echo "TOTAL tests=$T pass=$P fail=$F skip=$S $(date '+%F %T %Z')"
