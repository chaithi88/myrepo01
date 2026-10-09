#!/usr/bin/env bash
# TASK-P2-057 section 1 (API on sql.js, PGlite, TCP pg). Usage: bash evidence/test-runs/2026-10-09-p2-057/scripts/run-api.sh
source "$(dirname "$0")/lib.sh"
export P2045_EVIDENCE_DIR=$EVID P2054_EVIDENCE_DIR=$EVID
export P2045_API_PORT=4281 P2045_BYPASS_PORT=4282 P2045_PG_PORT=4283 P2054_API_PORT=4284
# ---------- guards
run G1-harness-guard-selftest pg node --import tsx tests/acceptance/p2-054/harness-pg-guard-selftest.ts
run G2-p2049-guard-selftest pg node --import tsx tests/acceptance/tcp-pg-guard-selftest.ts
# ---------- p2048b-api (P2-054 + P2-057 a-f)
for d in sqljs pglite pg; do run A-p2048b-api-ext $d env CLOUD_DB_DRIVER=$d $NT tests/acceptance/p2-054/p2048b-api.test.ts; done
# ---------- P2-045 QA API tests
for t in closure-matrix disassociation-bypass pg-path-cases; do
  for d in sqljs pglite pg; do run R-$t $d env CLOUD_DB_DRIVER=$d $NT tests/acceptance/p2-045/$t.test.ts; done
done
# ---------- parent-enhanced (helpers.ts: sqljs | pg; pglite refused by design)
run R-parent-enhanced sqljs env -u CLOUD_DB_DRIVER $NT tests/acceptance/parent-enhanced/*.test.ts
run R-parent-enhanced pg env CLOUD_DB_DRIVER=pg $NT tests/acceptance/parent-enhanced/*.test.ts
# ---------- cancel / classroom / membership-version (+ the new P2-048d/f, P2-050b/d/e, P2-056 files)
for f in pickup-plan-cancel-p2-029a classroom-assignment-p2-030a exceptions-api-p2-031b exceptions-api-p2-036 disassoc-owner-p2-048b \
         past-owner-approval-p2-048d eligible-owners-p2-048f dismissal-hold-detail-p2-050b retain-staff-audit-txn-p2-050d \
         deactivated-owner-reviewer-p2-050e security-fixes-p2-056; do
  run R-$f sqljs env CLOUD_DB_DRIVER=sqljs $NT services/cloud-api/test/$f.test.ts
  run R-$f pglite env CLOUD_DB_DRIVER=pglite $NT services/cloud-api/test/$f.test.ts
  run R-$f pg pgfile R-$f $NT services/cloud-api/test/$f.test.ts
done
run R-teacher-classroom-filter none $NT apps/teacher-web/test/classroom-filter.test.ts
# ---------- cloud-api full suite
run R-cloud-api-full sqljs env CLOUD_DB_DRIVER=sqljs npm test -w @rideguard/cloud-api
run R-cloud-api-full pglite env CLOUD_DB_DRIVER=pglite npm test -w @rideguard/cloud-api
# ---------- cloud-api on TCP pg: every test file, one fresh guarded DB per file (npm suite has no pg mode)
for f in services/cloud-api/test/*.test.ts; do
  b=$(basename "$f" .test.ts)
  run X-cloudapi-perfile-$b pg pgfile X-$b $NT "$f"
done
proof "end run-api"
echo DONE-API
