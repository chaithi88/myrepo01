#!/bin/bash
# Usage: [PROBES="..."] bash run-p2.sh <driver> <tree: 66775d3|d8a7a17> [suffix]. Sequential. Logs probe-<p>-<tree><suffix>-<driver>.log
D=$1; T=$2; S=${3:-}; E=$(dirname $(readlink -f $0)); P0=$(dirname $E)
case $T in 66775d3) W=/workspace/rideguard-wt-security-p2108s-66775d3; M=post;; d8a7a17) W=/workspace/rideguard-wt-security-p2108s-demo; M=pre;; *) echo bad tree; exit 2;; esac
H=$(git -C $W rev-parse HEAD)
for p in ${PROBES:-p2110s-deleg}; do
  f=$E/probe-$p.test.mts; [ -f $f ] || f=$P0/probe-$p.test.mts
  L=$E/probe-$p-$T$S-$D.log
  echo "# product=$H tree=$W driver=$D mode=$M probe=$(basename $f) PROBE_N2=${PROBE_N2:-default} PROBE_N3=${PROBE_N3:-default} NF16=fixed NF13=fixed FIXED=1" > $L
  (cd $W/services/cloud-api && PROBE_ROOT=$W/services/cloud-api PROBE_DRIVER=$D PROBE_MODE=$M PROBE_NF16=fixed PROBE_NF13=fixed PROBE_FIXED=1 node --import tsx --test --test-concurrency=1 $f >> $L 2>&1); x=$?
  echo "$p $T$S $D exit=$x $(grep -E '^# (pass|fail) ' $L | tr '\n' ' ')"
done
