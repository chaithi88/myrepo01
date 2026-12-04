#!/usr/bin/env bash
# Reset throwaway pg (:55496) to the synthetic seed, then link guardian Avery to Alice and Bob (synthetic roster rows,
# throwaway DB only) so one guardian sees four children: Alice (no plan), Bob (bus), Riley (walker), Jordan (car, ready_for_pickup).
set -euo pipefail
W=/workspace/rideguard-wt-parent-p131p-api
export CLOUD_DATABASE_URL=postgresql://rideguard:rideguard@127.0.0.1:55496/rideguard_cloud
(cd $W && CLOUD_DB_DRIVER=pg npm run seed -w @rideguard/cloud-api -- --force >/dev/null 2>&1)
node "$(dirname "$0")/db-query.cjs" "insert into guardian_student_relationship (id, tenant_id, school_id, guardian_user_id, student_id, source, permissions, effective_from, effective_to, restriction_ref) select gen_random_uuid(), tenant_id, school_id, guardian_user_id, ('44444444-4444-4444-8444-44444444440' || n)::uuid, 'school_roster', permissions, effective_from, NULL, NULL from guardian_student_relationship, (values ('1'),('2')) v(n) where guardian_user_id='33333333-3333-4333-8333-333333333306' and student_id='44444444-4444-4444-8444-444444444405' returning student_id"
