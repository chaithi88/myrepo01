# Engineering handoff

Task ID and requirement IDs: **TASK-P2-017** / **SEC-005** — Synthetic CSV roster/guardian import (validate / preview / commit / checksum)
Author and reviewer: RG Backend (implementer); reviewer: **RG Security** (re-check / close ownership) / RG Coordinator
Repository branch and commit: `task/P2-017-sec005-synthetic-csv-import` — implementation `f1c7be24a1325e66db791def132ec31d71c72589`; parent tip `faa650548db6749578a7ac9ea34c1ab7b28baea7` (branch tip = `git rev-parse HEAD` after stamp commit)
Specification and contract revisions read: `specs/11_Integrations_and_Notifications.md`; `specs/04_Data_Model_and_API.md` (`/imports` preview/commit); `specs/12_Security_Privacy_and_Review.md`; `docs/security/findings.md` SEC-005; `docs/security/findings/SEC-005.md`; P2-014 invitation/review patterns; handoff style P2-014/P2-015

## What is implemented
- Documented synthetic CSV schema: `docs/integrations/synthetic-csv-import.md`
- Connector-shaped `importService`: validate → preview → commit with `checksum_sha256` + `importer_version` (`synth-csv-v1`)
- HTTP API (school_admin mutate; school_admin/rcc_operator read):
  - `POST /v1/imports` — upload JSON `{ csv, filename? }`; reject privilege/unknown columns
  - `GET /v1/imports/:importId`
  - `GET /v1/imports/:importId/preview` — creates/updates/conflicts/relationship-permission review counts; `missingRowsAreNotDeletions: true`
  - `POST /v1/imports/:importId/commit` — idempotent by `(school_id, checksum_sha256)`; student create/update only
- Relationship/permission diffs → `guardian_invitation` `pending_school_approval` (reuse SEC-013 patterns). **No auto-activate guardianship.**
- Rejects `role`/`admin`/`school_admin`/unknown privilege columns and non-allowlist permission values
- Migration `0007_p2_017_import_jobs.sql` + sqlite/PG schema tables `import_job` / `import_row`
- Fixtures: happy-path + malicious privilege/unknown/permission-escalation + cross-school
- Focused tests: `services/cloud-api/test/synthetic-csv-import-p2-017.test.ts`
- OpenAPI additive `/imports*` under Integrations tag

### Explicit non-claims
- **Does NOT close SEC-005** (Security re-check owns close).
- **No G1.** No live SIS/SMS/vendor/hardware/production deploy.
- SEC-003 synthetic Bearer=`app_user.id` unchanged.
- Standard + Enhanced only; no pickup-bay assignment.

## Files changed
- `database/schema.sql`, `database/sqlite/schema.sqlite.sql`, `database/migrations/0007_p2_017_import_jobs.sql`
- `services/cloud-api/src/services/importService.ts` (new)
- `services/cloud-api/src/routes/register.ts`, `src/auth/roles.ts`, `src/db/pglite-store.ts`
- `services/cloud-api/fixtures/imports/*`, `test/synthetic-csv-import-p2-017.test.ts`, `README.md`
- `docs/integrations/synthetic-csv-import.md`
- `packages/contracts/openapi/openapi.yaml` (additive)
- `evidence/handoffs/TASK-P2-017.md`
- `evidence/test-runs/2026-09-25-p2-017-sec005-import/` (verify logs; `*.log` may be gitignored)

## How to run / exact verification
```bash
cd /workspace/rideguard-wt-backend-import
git rev-parse HEAD
git rev-parse main
npm install
npm run build -w @rideguard/domain
npm run build -w @rideguard/device-adapters
npm test
npm run typecheck -w @rideguard/cloud-api
```

## Observed results
- domain build: **PASS**
- device-adapters build: **PASS**
- cloud-api typecheck: **PASS**
- `npm test` (2026-09-25 CT): **PASS** — domain **24**, device-adapters **19**, cloud-api **101** (incl. P2-017 ×7)
- Claim / relative TTL suites: included in cloud-api green (P2-015 seed paths unchanged)

## Negative evidence (API)
- Privilege column `role` / `is_admin` → `IMPORT_PRIVILEGE_COLUMN_REJECTED`
- Permission value `school_admin` → `IMPORT_PERMISSION_INVALID`
- Guardian role denied create (403)
- Cross-school `SYN-PINE-C1` into Oak → conflict; Pine row untouched
- Commit does not insert `guardian_student_relationship` for new guardian links (pending invitation only)
- Idempotent commit by checksum returns `idempotentReplay` without duplicating students

## Residuals for Security re-check
1. Independent SEC-005 re-check against this evidence — **Backend does not close the finding**.
2. SEC-003 networked Bearer=`user-id` still open.
3. School-admin single-approver dual-control TBD (PD-T3 residual).
4. OpenAPI additive only; Architect wholesale contract ownership unchanged.
5. No production roster files; synthetic fixtures only.

## Rollback
- Revert branch commits; migration additive (`IF NOT EXISTS` / CREATE TABLE).

## Next owner
- **RG Security**: re-check SEC-005; close only with independent evidence.
- **RG Integrations / Parent**: UX for import preview + pending invitation queue.
- **RG Coordinator**: integrate when Security green; **do not mark G1**; **do not mark SEC-005 closed** from this handoff alone.

## Readiness stage
**simulated** — synthetic CSV import + negative controls green on local fixture; **not** live-school / G1; SEC-005 remains **open** pending Security re-check.
