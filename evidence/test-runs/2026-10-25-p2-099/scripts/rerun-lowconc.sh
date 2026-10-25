#!/usr/bin/env bash
# P2-099 re-run of the full cloud-api suites at --test-concurrency=3 after the first
# run (default concurrency = nproc 8) hit the box's global OOM killer (shared 16 GB
# box, no swap; dmesg: "Out of memory: Killed process ... (node)") -> SIGKILLed files.
set -u
cd "$(dirname "$0")/../../../.."
D=evidence/test-runs/2026-10-25-p2-099
S=$D/SUMMARY-rerun.txt
echo "HEAD $(git rev-parse HEAD) concurrency=3" > $S
run() { local f=$1; shift; echo "### $(date '+%F %T %Z') START $f :: $*" >> $S; "$@" > $D/$f 2>&1; local rc=$?; echo "    $(date +%T) END exit=$rc :: $(grep -E '^# (tests|pass|fail|cancelled|skipped)' $D/$f | tr '\n' ' ')" >> $S; }
run 12-cloud-api-sqljs-conc3.txt env -u CLOUD_DB_DRIVER bash -c 'cd services/cloud-api && node --import tsx --test --test-concurrency=3 test/*.test.ts'
run 13-cloud-api-pglite-conc3.txt env CLOUD_DB_DRIVER=pglite bash -c 'cd services/cloud-api && node --import tsx --test --test-concurrency=3 test/*.test.ts'
echo "### $(date '+%F %T %Z') ALL DONE" >> $S
