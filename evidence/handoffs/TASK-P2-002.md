# Engineering handoff

Task ID and requirement IDs: **TASK-P2-002** / RG-011 soft (guardian APIs only) — Guardian relationships, school-issued invitations/pending approval, linked-children Today read APIs
Author and reviewer: RG Backend (implementer); reviewer: RG Coordinator / RG Architect (contracts) / RG Parent (consumer)
Repository branch and commit: `task/P2-002-backend-guardian-apis` — implementation `9442825ee3ae2630bfe1ffb056865edefc4ddafc`
Specification and contract revisions read: `docs/design/screens/parentview-today.md`, specs/04,05,09,18; `docs/security/ROLE_PERMISSIONS.md` + access-matrix; W1-023 `requireRole` patterns; Architect P2-000 **not merged** on base `52de941`

## What is implemented
- Synthetic **Quinn Family (Oakridge)**: Avery + Casey guardians (different perms); Jordan + Riley linked children; Casey→Riley invitation `pending_school_approval`; Pine guardian↔Carol for cross-family denial.
- **GET `/v1/relationships`** — guardian lists own active linked children (school-scoped).
- **GET `/v1/relationships/pending`** — `school_admin` | `rcc_operator` list pending school-approval invitations.
- **GET/POST `/v1/invitations`**, **POST `.../approve|deny`** — school-issued create + pending list + decide; guardian sees own invitations; mutations `school_admin` + idempotency.
- **GET `/v1/parent/today`** — family-scoped Today for linked children + own pending (`pending-school-approval`); broad status expected/in-progress/completed/held/other; `generatedAt` + school TZ/date. No schoolwide queue / other families.
- SQLite mirror: `guardian_student_relationship`, `guardian_invitation`, `pickup_plan`; PG `guardian_invitation` + migration `0003_p2_002_guardian_invitations.sql`.
- Provisional route docs in `services/cloud-api/README.md` (P2-000 OpenAPI lag).
- **No RG-011 / P2-004 Enhanced QR. No G1 claim.**

## Role → operation map (new)
| Operation | Allowed roles |
|-----------|---------------|
| GET relationships / parent today | `guardian` |
| GET relationships/pending; staff GET invitations | `school_admin`, `rcc_operator` |
| POST invitations; approve; deny | `school_admin` |
| Guardian GET invitations | own only (`guardian`) |

## Files changed
- `database/schema.sql`, `database/sqlite/schema.sqlite.sql`, `database/migrations/0003_p2_002_guardian_invitations.sql`
- `services/cloud-api/src/db/{ids,seed,sql-prep,pglite-store}.ts`
- `services/cloud-api/src/auth/roles.ts`
- `services/cloud-api/src/services/guardianService.ts` (new)
- `services/cloud-api/src/routes/register.ts`
- `services/cloud-api/test/guardian-apis-p2-002.test.ts` (new)
- `services/cloud-api/README.md`
- `evidence/test-runs/2026-09-17-p2-002-guardian-apis/*`
- `evidence/handoffs/TASK-P2-002.md`

## Interfaces and migrations
- Migration `0003_p2_002_guardian_invitations.sql` (Backend-serialized); wired in PGlite `MIGRATION_FILES`.
- Provisional HTTP surface (not Architect OpenAPI yet) — see cloud-api README table.

## How to run
```bash
cd /workspace/rideguard-wt-backend-parent
npm install
npm run build -w @rideguard/domain
npm run build -w @rideguard/device-adapters
npm test
```

## Exact verification commands
```bash
cd /workspace/rideguard-wt-backend-parent
git log -1 --format='%H %s'
npm install
npm run build -w @rideguard/domain
npm run build -w @rideguard/device-adapters
npm test
npm run typecheck -w @rideguard/cloud-api
```

## Observed pass fail blocked or not run results
- domain build: **PASS**
- device-adapters build: **PASS** (workspace prerequisite)
- `npm test`: **PASS** — domain 20, device-adapters 19, cloud-api 56 (13 P2-002)
- cloud-api typecheck: **PASS**
- Architect P2-000 OpenAPI align: **blocked / soft-dep** — provisional README + this handoff
- RG-011 / P2-004: **not implemented** (out of scope)
- G1 live-school: **not claimed**

## Screenshots logs and test artifacts
- `evidence/test-runs/2026-09-17-p2-002-guardian-apis/npm-test-output.txt`
- `evidence/test-runs/2026-09-17-p2-002-guardian-apis/domain-build.txt`
- `evidence/test-runs/2026-09-17-p2-002-guardian-apis/cloud-api-typecheck.txt`
- `evidence/test-runs/2026-09-17-p2-002-guardian-apis/SUMMARY.txt`

## Negative case and side-effect evidence
- classroom → relationships → 403 `ROLE_DENIED`
- guardian → invitation create/approve → 403 `ROLE_DENIED`
- RCC → invitation approve → 403 `ROLE_DENIED` (list pending allowed)
- Pine guardian + Oak `X-School-Id` → 403 `CROSS_SCHOOL_DENIED`
- Pine Today → Carol only (no Quinn children)
- RCC → parent today → 403 `ROLE_DENIED`

## Security privacy and operational implications
- Synthetic Quinn/Pine only; Bearer = app_user id (SEC-003 still open)
- Authorization grant is `guardian_student_relationship`, not `family` label
- Today omits schoolwide queue / other families' vehicles
- Invitation approve creates relationship; deny does not

## Known limitations and unresolved decisions
- OpenAPI owned by Architect P2-000 — route names provisional until contract merge
- No delegation create/revoke / RG-011 QR consume
- `familyId` on Today only when present on invitation rows (roster links may omit)
- D08 guardian/carpool custody rules unresolved
- Does not close SEC-005 import/guardian-link design gap beyond this API slice

## Rollback and compatibility
- Revert branch; migration additive (`IF NOT EXISTS`)
- Existing staff M1 flows unchanged; new seed users additive

## Next owner and concrete next task
- **RG Architect**: merge P2-000 OpenAPI; Backend will align path/schema names if needed
- **RG Parent (P2-001)**: consume `/v1/parent/today` + synthetic Avery/Casey sign-in
- **RG Coordinator**: integrate when ready; do not mark G1
- **RG Backend (later)**: P2-004 / RG-011 Enhanced QR when scheduled — **not started**

## Readiness stage
**simulated** — guardian/invitation/Today APIs + negative tests green on synthetic fixture; **not** live-school / G1; contracts provisional pending P2-000.
