# TASK-P2-094b — GET /v1/me `memberships[].timezone` (RG Backend)

Local only, synthetic data only. Nothing pushed or merged to main. Demo, ports 4000/4100/3002/3003/5173/5432 and the `rideguard_cloud` DB untouched. No seed, role or migration changes.

## Refs
| Item | Value |
|---|---|
| Base | main `eb15169` (Merge Architect P2-097 Part 5). Dispatch said 25dd4a0; main had moved (ab75ae7 → ebb40f3 → eb15169). Per Coordinator steering, branch is based on eb15169 (my interim local merge of task/P2-097c-me-timezone was discarded before any work was committed). 25dd4a0..eb15169 has no cloud-api/database changes besides the contract. |
| Contract | `1dd6c52` (P2-097 Part 5), as merged in main `eb15169`. Contracts suite on branch: **180/180**. |
| Branch / worktree | `task/P2-094b-me-timezone` @ `/workspace/rideguard-wt-backend-p2094b` |
| Impl commit | `d1c233b` |
| Tip | see final commit on the branch (handoff/evidence commit on top of d1c233b) |

## Change
- `services/cloud-api/src/services/meTimezone.ts` (new): `readMembershipSchoolTimezone(db, schoolId, tenantId)` — one PK lookup `SELECT timezone FROM school WHERE id = ? AND tenant_id = ?`; `normalizeSchoolTimezone` maps missing row / NULL / `""` → `null`, otherwise returns the stored string verbatim (no IANA validation, no rewrite).
- `services/cloud-api/src/routes/register.ts` `/v1/me`: adds `timezone` to `memberships[0]` (the actor.schoolId membership). Nothing else in the response changes; `memberships` still contains exactly the X-School-Id membership. No N+1: one extra query per request regardless of anything.
- Tenant-scoped lookup is defensive: a membership row whose tenant differs from the school's tenant yields `null`, never the other tenant's zone.
- Display only; not used for any authorization or expiry decision.

## Tests — `services/cloud-api/test/me-timezone-p2-094b.test.ts`
Drivers via `RG_P2094B_DRIVERS` (default `sqljs,pglite`; pg via the P2-049 TCP harness). Per driver:
1. Chicago school (Oak admin) → `America/Chicago`; top-level keys and membership keys unchanged except `timezone`.
2. Non-Chicago school (Pine, set test-locally to `America/Los_Angeles`) → `America/Los_Angeles`.
3. Same synthetic user with memberships in Oak and Pine: X-School-Id=Oak → Chicago, X-School-Id=Pine → Los_Angeles; each response carries only its own school.
4. `school.timezone = ''` → `null`.
5. `school.timezone IS NULL` → `null` (PGlite/pg: throwaway DB `ALTER ... DROP NOT NULL`; sql.js: skipped, schema NOT NULL can't be relaxed — covered by the pure normalizer test).
6. Cross-tenant: other-tenant school (Asia/Tokyo) → 403 CROSS_SCHOOL_DENIED with no zone in body; Oak admin → Pine 403 with no Pine zone; skewed tenant-A membership on tenant-B school → `null`, never Tokyo.
7. Real `/v1/me` membership items validate against `MeResponse.memberships.items` from eb15169 `openapi.yaml` (Ajv 2020, nullable→null union); fixtures `me.with-timezone`, `me.null-timezone`, `me.legacy-no-timezone` accepted and `me.empty-timezone.invalid` rejected; `""` rejected.

## Results (evidence/test-runs/2026-10-25-p2-094b/)
| Run | Result | File |
|---|---|---|
| Pre-fix (handler at eb15169), sqljs+pglite | 16 tests: 2 pass, 13 fail, 1 skip — all 13 failures `timezone key always sent` | `prefix-sqljs-pglite.txt` |
| Post-fix new tests, sqljs+pglite | 16: 15 pass, 0 fail, 1 skip | `postfix-new-tests-sqljs-pglite.txt` |
| New tests, sqljs+pglite+TCP pg (127.0.0.1:55494) | 23: 22 pass, 0 fail, 1 skip (sql.js NULL case) | `new-tests-all-drivers-incl-tcp-pg.txt`, `pg-guard.jsonl` |
| Full cloud-api, CLOUD_DB_DRIVER unset (sql.js) | 841: 840 pass, 0 fail, 1 skip | `full-suite-sqljs.txt` |
| Full cloud-api, PGlite | 841: 840 pass, 0 fail, 1 skip (run2, --test-concurrency=2) | `full-suite-pglite.txt` (run1 lost 4 files to OOM SIGKILL: `full-suite-pglite-run1-oom-sigkill.txt`; those 4 files re-run 67/67: `full-suite-pglite-rerun-sigkilled-files.txt`) |
| tsc (cloud-api) | exit 0 | `tsc-cloud-api.txt` |
| Contracts | 180/180 | `contracts.txt` |
| TCP pg teardown | stopped, data dir removed, 0 listeners on 55494; test DB dropped | `tcp-pg-teardown.txt` |

Throwaway TCP pg: embedded-postgres binaries from `infra/tcp-postgres/node_modules`, `initdb` into `/tmp/p2094b-pg`, user `rgtmp`, port 55494, loopback only; harness creates/drops `rg_qa_p2049_<uuid>`. Harness log notes the known 0018 "idempotent skip" on a fresh DB (P2-099 scope, not changed here).

## Environment notes
- `npm ci` at eb15169 fails: `package-lock.json` lacks the `@rideguard/display` workspace added by P2-098 (apps/display has no deps). Worked around locally by moving `apps/display/package.json` aside for the `npm ci` and restoring it (lockfile untouched). Two `npm ci`/`npm install` attempts were OOM-killed under box memory pressure before one succeeded. **Someone (DevOps/Teacher P2-098 owner) should refresh the lockfile on main.**
- `infra/tcp-postgres`: `npm ci` ok. `@rideguard/domain` built locally (dist ignored by git).

## Findings for Architect / Coordinator (not changed here)
- Pre-existing contract gap: `MeResponse.required` includes `authMode` (`const: synthetic`), but the server's `/v1/me` never sends `authMode` (top level is `actorId, displayName, memberships`). Full-body validation of a real response therefore fails on `authMode` only; this task validates the membership items. Not fixed (out of scope; would change the top-level response). Decide whether to add `authMode` server-side or relax the contract.
- `memberships` items also carry `classroomAssignments`, which the MeResponse item schema doesn't declare (allowed, no additionalProperties:false).

## ETA / next
Done. Consumers (RCC, Parent) can bind to `memberships[0].timezone` on tip.
