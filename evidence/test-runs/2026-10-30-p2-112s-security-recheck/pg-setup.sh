#!/bin/bash
# P2-112s throwaway pg: private /tmp copy of the embedded-postgres binaries, scram user rgsec, 127.0.0.1:55883 only.
set -e; E=$(dirname $(readlink -f $0))
S=/workspace/rideguard-wt-devops-p2089/infra/tcp-postgres/node_modules/@embedded-postgres/linux-x64/native
[ -d "$S" ] || { echo "no source"; exit 1; }
T=/tmp/pg-p2112s; [ -e $T ] && { echo "$T exists"; exit 1; }
ss -ltn | grep -q '127.0.0.1:55883 ' && { echo "55883 busy"; exit 1; }
(cd "$S" && find . \( -type f -o -type l \) | LC_ALL=C sort | xargs sha256sum) > $E/source-manifest-before.sha256
mkdir -p $T && cp -a "$S" $T/native && echo $T > /tmp/p2112s-pgdir
umask 077; head -c 24 /dev/urandom | base64 | tr -dc A-Za-z0-9 > $T.pw; chmod 600 $T.pw
$T/native/bin/initdb -D $T/cluster -U rgsec --auth=scram-sha-256 --pwfile=$T.pw > $E/pg-initdb.log 2>&1
$T/native/bin/pg_ctl -D $T/cluster -l $T/server.log -o "-c listen_addresses=127.0.0.1 -c port=55883 -c max_connections=200 -c unix_socket_directories=$T" start > /dev/null
sleep 2
{ echo "PG-SETUP $(date '+%F %T %Z')"
  echo "binaries: private copy $T/native of $S (manifest before $(wc -l < $E/source-manifest-before.sha256) entries, sha $(sha256sum $E/source-manifest-before.sha256 | cut -c1-16))"
  echo "cluster: $T/cluster user=rgsec auth=scram pw=[0600 file, masked] listen=127.0.0.1:55883 max_connections=200"
  $T/native/bin/postgres --version; ss -ltn | grep ':55883 '; } | tee $E/pg-setup.log
