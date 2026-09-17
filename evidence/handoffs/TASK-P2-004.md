# Engineering handoff

Task ID and requirement IDs: **TASK-P2-004** / **RG-011** / **SEC-002** — Enhanced reservation → cloud commit → consume authorization protocol (ADR-008, specs/05)
Author and reviewer: RG Backend (implementer); reviewer: RG Security (SEC-002 re-check) / RG Coordinator / RG Architect (contracts)
Repository branch and commit: `task/P2-004-backend-rg011-commit` — implementation `1c03f3c2e68b9175ba02b0de4279aeceb55cdba6` (parent `076b7f8234949d34cfd7161fceb5d51d759a73bb`)
Specification and contract revisions read: ADR-008; `docs/source-package/specs/05_Authorization_QR_and_Offline.md`, `04_Data_Model_and_API.md`; `docs/security/findings/SEC-002.md`; `tests/security/qr-reservation-protocol.ts`; OpenAPI `/delegations*` + additive reserve/commit

## What is implemented
- Domain helpers: `decideReserve` / `decideCommit` / `decideRevoke` in `@rideguard/domain` (`states/releaseCommit.ts`).
- Persistence: `release_reservation` table (PG `schema.sql` + SQLite mirror + migration `0004_p2_004_release_reservation.sql`); SQLite also gains `delegation` + `qr_presentation`.
- HTTP `/v1`:
  - `/delegations` GET/POST, `/delegations/:id` GET, `/delegations/:id/revoke`
  - `/qr-presentations/validate` (does **not** consume)
  - `/delegations/:id/reserve-release` (short-lived reservation; Enhanced-only)
  - `/delegations/:id/commit-consumption` (linearization; immutable `releaseCommitId`; idempotent)
- Revoke after commit → `revocationStatus: already_committed` + `staffAlertRecommended: true` (not silent cancel).
- Seed: Oak Enhanced session, active Jordan delegation, hashed QR presentation (`IDS.qrOpaqueTokenJordan`).
- Standard dismissal authorize-release / handoff paths unchanged (do not require this protocol).
- **No G1. No live SMS/actuation. No bay fields.**

## Role → operation map (new)
| Operation | Allowed roles |
|-----------|---------------|
| GET/POST delegations; revoke | `guardian` (create needs `create_delegation` relationship perm) |
| POST qr-presentations/validate | `enhanced_verifier` \| `pickup_staff` |
| POST reserve-release / commit-consumption | `pickup_staff` |

## Files changed
- `packages/domain/src/states/releaseCommit.ts`, `packages/domain/src/index.ts`
- `tests/state-machine/releaseCommit.test.ts`
- `database/schema.sql`, `database/sqlite/schema.sqlite.sql`, `database/migrations/0004_p2_004_release_reservation.sql`
- `packages/contracts/openapi/openapi.yaml` (additive reserve/commit + `staffAlertRecommended`; fixed broken Conflict quote)
- `services/cloud-api/src/db/{ids,seed,pglite-store}.ts`
- `services/cloud-api/src/auth/roles.ts`
- `services/cloud-api/src/services/{delegationService,authorizationProtocolService}.ts` (new)
- `services/cloud-api/src/routes/register.ts`
- `services/cloud-api/src/services/verificationService.ts` (comment only)
- `services/cloud-api/test/authorization-protocol-p2-004.test.ts` (new)
- `services/cloud-api/README.md`
- `evidence/test-runs/2026-09-17-p2-004-rg011-commit/*`
- `evidence/handoffs/TASK-P2-004.md`

## Interfaces and migrations
- Migration `0004_p2_004_release_reservation.sql` wired in PGlite `MIGRATION_FILES`.
- OpenAPI additive paths aligned to specs/04 names; Architect still owns wholesale contract evolution.

## How to run / exact verification
```bash
cd /workspace/rideguard-wt-backend-rg011
npm install
npm run build -w @rideguard/domain
npm run build -w @rideguard/device-adapters
npm test
npm run typecheck -w @rideguard/cloud-api
```

## Observed results
- domain build: **PASS**
- device-adapters build: **PASS**
- `npm test`: **PASS** — domain 24, device-adapters 19, cloud-api 66 (10 P2-004)
- cloud-api typecheck: **PASS**

## Negative / concurrency evidence
- Validate ×2 → grant remains `active` / unconsumed
- Expired reservation → `RESERVATION_EXPIRED`
- Revoke-before-commit → `GRANT_REVOKED`
- Commit-before-revoke → `already_committed` + `staffAlertRecommended`
- Idempotent commit replay → same `releaseCommitId`
- Stale revision → `STALE_AUTHORIZATION`; stale epoch → `STALE_EPOCH`
- Classroom reserve / guardian commit → `ROLE_DENIED`
- Cross-school membership → `CROSS_SCHOOL_DENIED`; Pine-scoped Oak grant → `NOT_FOUND`
- Standard session reserve → `MODE_NOT_ENHANCED`

## Security residual (SEC-002 not closed by Backend alone)
Security still needs for SEC-002 close:
1. Independent re-check that AB-01..04 fixtures / attack cases pass against **real** cloud-api routes (not only in-memory security model).
2. Confirm production-path concurrency story (multi-connection `FOR UPDATE` / Postgres races) — sql.js/PGlite single-connection races are covered sequentially.
3. Confirm no silent cancel on revoke-after-commit in client/event UX (`already_committed` + staff alert field).
4. Keep SEC-014 (presentation leakage / claim mint) separate — P2-005.

## Known limitations
- Presentation **mint/renew** for delegate-web is **not** in this task (P2-005).
- Enhanced dismissal `authorizeRelease` still uses `authorized_driver` for non-delegation Enhanced path; delegation consume is via commit-consumption.
- Synthetic Bearer = `app_user.id` (SEC-003 still open).
- No SMS delivery adapter (D09).

## Rollback
- Revert branch; migration additive (`IF NOT EXISTS`).

## Next owner
- **RG Security**: SEC-002 re-check vs AB-01..04 + this evidence; do not close from Backend handoff alone.
- **RG Parent (P2-005)** / **RG Teacher (P2-006)**: consume validate + reserve/commit APIs.
- **RG Coordinator**: integrate when Security green; **do not mark G1**.

## Readiness stage
**simulated** — protocol + concurrency tests green on synthetic fixture; **not** live-school / G1; SEC-002 remains **open** pending Security re-check.
