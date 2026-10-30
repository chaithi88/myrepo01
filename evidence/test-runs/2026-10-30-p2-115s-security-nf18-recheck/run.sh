#!/bin/bash
# P2-115s runner. Usage: [PROBES="..."] [EXTRA env] bash run.sh <f5a|ctl|e87> <sqljs|pglite|pg> [suffix]. Sequential.
case $1 in f5a) T=f5a52e12; W=/workspace/rideguard-wt-security-p2115s-f5a;; ctl) T=27c4e6de; W=/workspace/rideguard-wt-security-p2115s-ctl27c;; e87) T=e87e7be9; W=/workspace/rideguard-wt-security-p2112s-e87;; *) echo bad target; exit 2;; esac
D=$2; S=${3:-}; E=$(dirname $(readlink -f $0))
H=$(git -C $W rev-parse --short HEAD); PD=$(git -C $W diff --name-only $T HEAD -- services apps database packages | wc -l); DIRTY=$(git -C $W status --porcelain -- services apps database packages | wc -l)
for p in ${PROBES:-p2115s-oracle}; do
  f=$E/${PFX:-}probe-$p.test.mts; L=$E/${PFX:-}probe-$p-$T$S-$D.log
  echo "# product=$T (worktree HEAD=$H, product diff vs $T: $PD files, dirty product files: $DIRTY) tree=$W driver=$D probe=$(basename $f) PROBE_EXPECT=${PROBE_EXPECT:-} PATTERN=${PROBE_PATTERN:-} STRESS=${PROBE_STRESS:-} R2=${PROBE_R2:-} R3=${PROBE_R3:-}" > $L
  (cd $W/services/cloud-api && PROBE_ROOT=$W/services/cloud-api PROBE_DRIVER=$D PROBE_MODE=post PROBE_NF16=fixed PROBE_NF13=fixed PROBE_FIXED=1 timeout 1500 node --import tsx --test --test-concurrency=1 ${PROBE_PATTERN:+--test-name-pattern=$PROBE_PATTERN} $f >> $L 2>&1); x=$?
  echo "$p $T$S $D exit=$x $(grep -E '^# (pass|fail) ' $L | tr '\n' ' ')"
done
