#!/bin/bash
# P2-112s runner. Usage: [PROBES="..."] bash run.sh <sqljs|pglite|pg> <b2e01c1f|efce4fd> [suffix]. Sequential, one probe file at a time.
D=$1; T=$2; S=${3:-}; E=$(dirname $(readlink -f $0))
case $T in b2e01c1f) W=/workspace/rideguard-wt-security-p2112s; M=post;; efce4fd) W=/workspace/rideguard-wt-security-p2111s; M=pre;; e87e7be9) W=/workspace/rideguard-wt-security-p2112s-e87; M=post;; *) echo bad tree; exit 2;; esac
H=$(git -C $W rev-parse HEAD); PD=$(git -C $W diff --name-only $T HEAD -- . ':(exclude)evidence' | wc -l)
for p in ${PROBES:-p2112s}; do
  f=$E/probe-$p.test.mts; mkdir -p $E/${OUT:-.}; L=$E/${OUT:-.}/probe-$p-$T$S-$D.log
  echo "# product=$T (worktree HEAD=$H, non-evidence diff vs $T: $PD files) tree=$W driver=$D mode=$M probe=$(basename $f) PROBE_CASE_EXPECT=${PROBE_CASE_EXPECT:-claim}" > $L
  (cd $W/services/cloud-api && PROBE_ROOT=$W/services/cloud-api PROBE_DRIVER=$D PROBE_MODE=$M PROBE_NF16=fixed PROBE_NF13=fixed PROBE_FIXED=1 node --import tsx --test --test-concurrency=1 $f >> $L 2>&1); x=$?
  echo "$p $T$S $D exit=$x $(grep -E '^# (pass|fail) ' $L | tr '\n' ' ')"
done
