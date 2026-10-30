#!/bin/bash
# P2-112s pg teardown: leftover DBs, guard-log tally, stop, port check, rm /tmp, manifest-after.
E=$(dirname $(readlink -f $0)); cd $E; source pg-env.sh > /dev/null
S=/workspace/rideguard-wt-devops-p2089/infra/tcp-postgres/node_modules/@embedded-postgres/linux-x64/native
[ -d "$S" ] || { echo "no source dir"; exit 1; }
T=$(cat /tmp/p2112s-pgdir); [ "$T" = /tmp/pg-p2112s ] || { echo "bad T"; exit 1; }
echo "PG-TEARDOWN $(date '+%F %T %Z')"
node pg-admin.mjs "SELECT count(*) AS leftover FROM pg_database WHERE datname LIKE 'rg_sec_p2112s%'" "SELECT inet_server_port() AS port"
echo "guard-log lines: $(wc -l < pg-guard.jsonl)"
echo "  inet_server_port 55883: $(grep -c '"inet_server_port":55883' pg-guard.jsonl)  urlPort 55883: $(grep -c '"urlPort":55883' pg-guard.jsonl)"
echo "  5432 entries: $(grep -c '5432' pg-guard.jsonl)  rideguard_cloud entries: $(grep -c rideguard_cloud pg-guard.jsonl)"
echo "  distinct DBs: $(grep -o 'rg_sec_p2112s_[0-9a-f]*' pg-guard.jsonl | sort -u | wc -l)  non-prefixed db fields: $(grep -o '"database":"[^"]*"' pg-guard.jsonl | grep -vc rg_sec_p2112s_)"
echo "  url masked (***): $(grep -c '\*\*\*@' pg-guard.jsonl)/$(wc -l < pg-guard.jsonl)  literal pw hits: $(grep -cF "$PW" pg-guard.jsonl)"
$T/native/bin/pg_ctl -D $T/cluster stop -m fast
echo "55883 listeners after stop: $(ss -ltn | grep -c ':55883 ')"
(cd "$S" && find . \( -type f -o -type l \) | LC_ALL=C sort | xargs sha256sum) > source-manifest-after.sha256
b=$(sha256sum < source-manifest-before.sha256 | cut -c1-16); a=$(sha256sum < source-manifest-after.sha256 | cut -c1-16)
echo "manifest before=$b after=$a entries=$(wc -l < source-manifest-after.sha256) $([ $a = $b ] && echo 'source manifest UNCHANGED' || echo CHANGED)"
rm -rf /tmp/pg-p2112s /tmp/pg-p2112s.pw /tmp/p2112s-pgdir; echo "tmp removed: $(ls -d /tmp/pg-p2112s* /tmp/p2112s-pgdir 2>/dev/null | wc -l) left"
echo "5432 untouched (listener owned by another process; never connected): $(ss -ltn | grep -c ':5432 ')"
