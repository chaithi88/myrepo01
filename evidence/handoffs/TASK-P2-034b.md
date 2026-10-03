# Engineering handoff

Task ID and requirement IDs: **TASK-P2-034b** — publish `membership.version` on `GET /v1/me`. Contract is TASK-P2-034a (`d64145e`). Not SEC-004, not OIDC, not G1. Does not change resolve policy.
Author and reviewer: RG Backend (implementer). Contract author: RG Architect. Integrate: RG Coordinator.
Repository branch and commit: `task/P2-034b-membership-version` from main tip **`812aba5`** (`812aba54798185317a315f92cc694f4a52533cf4`, merge of contract `d64145e`). Implementation **`0019bf7`** (`0019bf7df8363c6d7a34e162799797c1e1b7a713`). This handoff commit is the branch tip — `git rev-parse HEAD`. Local only. Not pushed.

Specification and contract revisions read: `packages/contracts/openapi/openapi.yaml` `MeResponse.memberships.items.version` (integer, minimum 1). That value is `expectedVersion` for `POST /v1/memberships`. Membership row `version` already exists (default 1, migration `0011_p2_031b_exceptions_api.sql`).

What is implemented:
- `GET /v1/me` membership items include `version` from the membership row for the `X-School-Id` scope. Missing or non-integer `< 1` fails closed (`500 INTERNAL`) instead of inventing `1`.
- No other MeResponse fields were added. `apps/rcc` was not changed.
- Oak seed `userOakRcc` roles were not changed (`rcc_operator` + `pickup_staff`). `exception_operator` was not seeded onto that actor. Resolve stays `exception_operator` only. `rcc_operator` still cannot resolve or assign roles.

Files changed:
- `services/cloud-api/src/auth/actor.ts`
- `services/cloud-api/src/routes/register.ts`
- `services/cloud-api/test/exceptions-api-p2-031b.test.ts`
- `evidence/handoffs/TASK-P2-034b.md`

Interfaces and migrations:
- Response-only: `GET /v1/me` membership item `version`. No schema migration. No new route.

How to run:
```bash
cd /workspace/rideguard-wt-backend-p2034b
npm test -w @rideguard/cloud-api
```

Exact verification commands:
```bash
node --import tsx --test services/cloud-api/test/exceptions-api-p2-031b.test.ts
npx tsc -p services/cloud-api/tsconfig.json --noEmit
npm test -w @rideguard/cloud-api
```

Observed pass fail blocked or not run results:
- Focused exceptions file: **8 pass / 0 fail**. Existing Oak RCC role assertion kept. Same test reads `membership.version` and a `school_admin` `POST /v1/memberships` sends that value as `expectedVersion` while writing the same `rcc_operator` + `pickup_staff` set (no `exception_operator`).
- `@rideguard/cloud-api`: **157 pass / 0 fail**. `tsc --noEmit` clean. Domain and device-adapters were not changed; dist was not rebuilt. No G1. Shared demo ports were not restarted. Seed `--force` / `--reset` was not run.

Screenshots logs and test artifacts:
- None beyond the test runner TAP.

Negative case and side-effect evidence:
- Role assertion still requires Oak RCC roles exactly `rcc_operator` + `pickup_staff` before and after the versioned rewrite.
- Membership write still requires `school_admin`. The version check does not grant `rcc_operator` resolve or role assignment.

Security privacy and operational implications:
- `version` is the CAS token for a staff membership the caller already holds. It is not a credential. School scope is still `X-School-Id` plus membership. Synthetic only.

Known limitations and unresolved decisions (fail closed; not guessed):
- `GET /v1/me` still returns a single membership for the requested school header, not every school the actor belongs to. That shape was already shipped.
- OpenAPI still requires `authMode` on `MeResponse`. This task did not add that field (explicitly out of scope).
- A membership row with a null or invalid `version` is `500 INTERNAL`. Seeded and migrated rows are `NOT NULL DEFAULT 1`.

Ready for integration:
- Yes. Local branch only. Do not push. Do not restart ports 4000/4100/3002/5173 from this task.
