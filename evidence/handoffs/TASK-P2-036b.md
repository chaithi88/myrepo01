# Engineering handoff

Task ID and requirement IDs: **TASK-P2-036b** — seed the RCC exception-cover synthetic user so `GET /v1/me` returns `membership.version`. Not a new permission model. Not SEC-004, not OIDC, not G1. Does **not** close RG-016.
Author and reviewer: RG Backend (implementer). Integrate: RG Coordinator.
Repository branch and commit: `task/P2-036b-seed-staff-user` from main tip **`0295f1f`** (`0295f1f7b210c8628f92a95bc31f4eff3b47be80`, merge of P2-036 RCC exception assignment). Implementation **`7d20174`** (`7d20174cb707f8ed3261c2729a9897da54ae27db`). This handoff commit is the branch tip — `git rev-parse HEAD`. Local only. Not pushed.

Specification and contract revisions read: existing exceptions contract only (`docs/architecture/EXCEPTIONS_CONTRACTS.md`, `docs/security/ROLE_PERMISSIONS.md`). No product policy was added. Resolve stays `exception_operator` only.

What was seeded:
- Synthetic `app_user` **`33333333-3333-4333-8333-3333333333a6`** (`IDS.userOakExceptionCover`). Display name `Oak Pickup Staff (exception cover)`. Email `oak-exception-cover@synthetic.invalid`.
- Oak membership `aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa9` at Oakridge, roles **`pickup_staff` only**, `version` **1** (explicit insert; column default is also 1).
- `GET /v1/me` for that actor returns `memberships[0].version` `1` and roles `['pickup_staff']`.
- `school_admin` `POST /v1/memberships` remains the **only** way `exception_operator` is added (test sends `expectedVersion` from `GET /v1/me`).
- Seed CLI sample token list includes `userOakExceptionCover`. No `--force` and no `--reset`. Shared demo ports were not touched.

What was not seeded and was not changed:
- **`exception_operator` is not on this user and not on `userOakRcc`.**
- `userOakRcc` stays `rcc_operator` + `pickup_staff`.
- Resolve permissions were not changed. `rcc_operator` still cannot resolve or assign roles. Membership writes stay `school_admin` only.
- No bay fields. No live-signal toggle. No new permission model.

Tests:
- `services/cloud-api/test/exceptions-api-p2-036.test.ts` no longer inserts that user id (the seed row would collide). It asserts the seeded `pickup_staff` membership and version, then the school_admin grant.
- Oak RCC role assertion kept: exactly `rcc_operator` + `pickup_staff`.

Files changed (implementation `7d20174`):
- `services/cloud-api/src/db/ids.ts`
- `services/cloud-api/src/db/seed.ts`
- `services/cloud-api/src/scripts/seed-cli.ts`
- `services/cloud-api/test/exceptions-api-p2-036.test.ts`
- `services/cloud-api/README.md`
- `apps/rcc/src/api/oakridge.ts` (comment only: id is now in the Oak seed)
- `apps/rcc/src/lib/exceptionAssign.ts` (comment only)
- `evidence/handoffs/TASK-P2-036b.md` (this file)

Interfaces and migrations:
- None. No schema change. Membership `version` default 1 already exists (migration `0011`).

How to run:
```bash
cd /workspace/rideguard-wt-backend-p2036b
node --import tsx --test services/cloud-api/test/exceptions-api-p2-036.test.ts
npm test -w @rideguard/cloud-api
```

Exact verification commands:
```bash
node --import tsx --test services/cloud-api/test/exceptions-api-p2-036.test.ts
npm test -w @rideguard/cloud-api
npm run typecheck -w @rideguard/cloud-api
npm test -w @rideguard/rcc
```

Observed pass fail blocked or not run results:
- Focused P2-036 file: **3 pass / 0 fail**.
- `@rideguard/cloud-api`: **160 pass / 0 fail**. sql.js in-memory. `tsc --noEmit` clean.
- `@rideguard/rcc` vitest (comment-only touch): **78 pass / 0 fail** (13 files).
- Domain was not changed. No G1. Shared demo ports 4000/4100/3002/5173 were not restarted. Seed `--force` / `--reset` was not run.

Negative case and side-effect evidence:
- Missing membership `expectedVersion` on the seeded row is `409 VERSION_REQUIRED`. Stale `expectedVersion` is `409 STALE_VERSION`. Roles stay `pickup_staff`.
- `rcc_operator` membership write is `403 ROLE_DENIED`.
- After the school_admin grant, only that actor can resolve. `rcc_operator` and `school_admin` resolve stay `403 ROLE_DENIED`. Other-school id stays `404 NOT_FOUND`.
- Resolve still does not write signal state and rejects bay fields (`400 BAY_FORBIDDEN`, `422 SIGNAL_WRITE_FORBIDDEN`).

Security privacy and operational implications:
- Synthetic local seed only. No production IdP. No pickup-bay fields. The new actor is staff `pickup_staff` and cannot resolve until a school_admin grant. SEC-004 untouched.

Known limitations and unresolved decisions (fail closed; not guessed):
- RG-016 stays open. Still not implemented, and not invented here: session-close remaining-student dispositions, deferred-case blocking of clean close, a secondary-reviewer endpoint, a per-type resolution map, and a seeded `exception_operator` actor. This task seeds `pickup_staff` only on purpose.

Rollback and compatibility:
- Drop the seed user and membership inserts and restore the P2-036 test insert of `33333333-3333-4333-8333-3333333333a6`. No migration to roll back. Existing databases that already have the tenant are skipped by `seedSyntheticFixture` until an operator reseeds; this task did not reseed the shared demo.

Next owner and concrete next task:
- **RG Coordinator:** integrate `task/P2-036b-seed-staff-user`.
- **RCC:** `GET /v1/me` for `33333333-3333-4333-8333-3333333333a6` now returns `membership.version` on a fresh seed. The shared demo process does not pick this up until it is reseeded; this task did not restart it.
- **Security:** RG-016 remains open. Do not treat this handoff as closing it.

Non-claims:
- RG-016 is not closed. G1 is not claimed.
- No `exception_operator` on the seed, including this user and `userOakRcc`.
- No new permission model. No resolve-permission change. No bay fields. Resolve does not write signal state.
- No SEC-004. No production IdP. No seed `--force` or `--reset`. Ports 4000/4100/3002/5173 were not touched.

Readiness stage: **tested** local synthetic seed. Not E2E, not field-approved, no G1 claim. RG-016 remains open.
