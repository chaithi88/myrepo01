# Engineering handoff

Task ID: **TASK-P2-039** — additive Postgres `idempotency_record.response_status`, and a non-destructive backfill of the P2-036b Oak exception-cover user onto a preserved sticky tenant. Supersedes the P2-038 backend branch name. Does **not** close RG-016. Does **not** close SEC-004. Not G1.

Author: RG Backend. Apply on the preserved TCP demo: RG DevOps. Integrate: RG Coordinator.

Repository branch: `task/P2-039-pg-cancel-and-staff-backfill`  
Worktree: `/workspace/rideguard-wt-backend-p2039`  
**Parent SHA:** `e6325c0660febdeff828a82233a5bd0cbeeb6157`  
**Implementation SHA:** `48779b1b35a6943eb842d8aa85eacf9e2ec9a3b7`  
**Tip SHA:** this handoff commit. Full value is `git rev-parse HEAD` on this branch after the docs commit (local only, not pushed).

Local only. Not pushed. Not merged to main.

## What DevOps should apply

Do **not** use `seed --force` or `--reset`. Do **not** rely on cloud-api startup: TCP `migrate` defaults to **false**, so `pg-compat.sql` is not applied on the preserved demo. This task did **not** apply either statement to the live demo and did not restart ports 4000, 4100, 3002, or 5173.

### 1. Migration (rideguard_cloud)

File: `database/migrations/0012_p2_039_idempotency_response_status.sql`

`npm run migrate` from `infra/tcp-postgres` lists every additive file under `database/migrations` except `0001`, so once this checkout is what DevOps migrates, that command applies the statement below. It also migrates the edge database; the statement is `ADD COLUMN IF NOT EXISTS` and is safe there. To apply **only** this statement on cloud:

```sql
ALTER TABLE idempotency_record
  ADD COLUMN IF NOT EXISTS response_status INTEGER NOT NULL DEFAULT 0;
```

SQLite already has `response_status INTEGER NOT NULL`. Fresh `database/schema.sql` now includes that column too. `DEFAULT 0` fills existing Postgres rows so the add does not drop or rewrite them. Cancel permissions and semantics are unchanged.

### 2. Backfill (rideguard_cloud only — not edge, not `npm run migrate`)

File: `database/backfill/p2_039_user_oak_exception_cover.sql`

Command (Postgres only; refuses `--force` and `--reset`; `migrate: false`):

```bash
cd /workspace/rideguard-wt-backend-p2039
npm run backfill:oak-exception-cover -w @rideguard/cloud-api
```

`CLOUD_DATABASE_URL` must be the preserved **cloud** URL. Equivalent SQL:

```sql
INSERT INTO app_user (id, display_name, email)
VALUES (
  '33333333-3333-4333-8333-3333333333a6',
  'Oak Pickup Staff (exception cover)',
  'oak-exception-cover@synthetic.invalid'
)
ON CONFLICT (id) DO NOTHING;

INSERT INTO membership (id, tenant_id, school_id, user_id, roles, version)
VALUES (
  'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa9',
  '11111111-1111-4111-8111-111111111111',
  '22222222-2222-4222-8222-222222222201',
  '33333333-3333-4333-8333-3333333333a6',
  ARRAY['pickup_staff']::text[],
  1
)
ON CONFLICT DO NOTHING;
```

Safe to run twice. Inserts only when the row is absent. Does not update other users, memberships, tenants, or sessions. Does not grant `exception_operator`. Does not change `userOakRcc` (`33333333-3333-4333-8333-333333333301`), who stays `rcc_operator` + `pickup_staff`.

Seed still skips when the tenant exists. This backfill is the apply path for the identity already defined in P2-036b. No further seed-definition change.

## Not done

- `exception_operator` was not added to `userOakExceptionCover` or `userOakRcc`.
- Resolve permissions were not changed.
- RG-016 stays open. SEC-004 stays open. No G1.
- Ports 4000 / 4100 / 3002 / 5173 were not touched. The shared demo was not restarted.
- `seed --force` and `--reset` were not run. The migration and backfill were not applied to the live demo database.
- No push. No merge to main. DevOps `evidence/handoffs/TASK-P2-038.md` was not overwritten.

## Files (implementation `48779b1b35a6943eb842d8aa85eacf9e2ec9a3b7`)

- `database/schema.sql` — `idempotency_record.response_status INTEGER NOT NULL`
- `database/migrations/0012_p2_039_idempotency_response_status.sql`
- `database/backfill/p2_039_user_oak_exception_cover.sql`
- `database/README.md`
- `services/cloud-api/src/db/pglite-store.ts` — applies 0012
- `services/cloud-api/src/db/pg-compat.sql` — comment only; shim kept for `migrate:true`
- `services/cloud-api/src/scripts/backfill-oak-exception-cover.ts`
- `services/cloud-api/package.json` — `backfill:oak-exception-cover`
- `services/cloud-api/README.md`
- `services/cloud-api/test/p2-039-pg-schema-backfill.test.ts`
- `evidence/handoffs/TASK-P2-039.md` (this file)

## Tests

In-memory PGlite / sql.js only. No listener on port 4000.

```bash
node --import tsx --test services/cloud-api/test/p2-039-pg-schema-backfill.test.ts
node --import tsx --test services/cloud-api/test/pickup-plan-cancel-p2-029a.test.ts
npx tsc -p services/cloud-api/tsconfig.json --noEmit
```

Observed:

- `p2-039-pg-schema-backfill.test.ts`: **2 pass / 0 fail**. Migration re-adds `response_status` after a test-only drop, keeps the existing idempotency row, and a second apply is a no-op. Backfill restores the deleted cover user as `pickup_staff` version 1, is idempotent, and leaves `userOakRcc` as `rcc_operator` + `pickup_staff`.
- `pickup-plan-cancel-p2-029a.test.ts`: **8 pass / 0 fail**. Cancel permissions unchanged.
- `tsc --noEmit` for `@rideguard/cloud-api`: clean. Domain packages were not changed and were not rebuilt.

## Next owner

**RG DevOps:** apply the migration SQL, then the backfill command, on the preserved cloud database. Do not `--force` the seed.

**RG Coordinator:** integrate `task/P2-039-pg-cancel-and-staff-backfill`. RG-016 remains open.
