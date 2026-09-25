# Engineering handoff

Task ID and requirement IDs: **TASK-P2-017 Security SEC-005 re-check** — independent confirmation whether integrated P2-017 synthetic CSV roster/guardian import closes **SEC-005** (malicious import / unauthorized guardianship via import)
Author and reviewer: RG Security (independent of implementer RG Backend)
Repository branch and commit: `task/P2-017-security-sec005-recheck` — docs/evidence on this Security branch; audited integrated tip `a87d6bc` / merge `03ee85b` / impl `f1c7be2`
Specification and contract revisions read: `docs/security/findings.md` SEC-005; `docs/security/findings/SEC-005.md`; `docs/integrations/synthetic-csv-import.md`; Backend `evidence/handoffs/TASK-P2-017.md`; `docs/source-package/specs/11_Integrations_and_Notifications.md`; `docs/source-package/specs/12_Security_Privacy_and_Review.md`; `importService.ts`; import routes in `register.ts`; `roles.ts`; migration `0007_p2_017_import_jobs.sql`; fixtures; `synthetic-csv-import-p2-017.test.ts`; P2-014 invitation reuse patterns

## Objective
Re-verify fail-closed synthetic CSV import controls on integrated P2-017; decide **CLOSE vs KEEP OPEN** for SEC-005 independently without downgrading severity, closing SEC-003/SEC-004, or claiming G1 / live SIS / production. Close only with independent pass evidence that the finding's abuse cases for **this import surface** are addressed.

## Commits reviewed
| Commit | Role |
|--------|------|
| `f1c7be24a1325e66db791def132ec31d71c72589` | Backend impl — synthetic CSV validate/preview/commit |
| `03ee85b9ed8d04f0802ab33f10e47056e85f45fd` | Coordinator integrate P2-017 onto mainline |
| `a87d6bca7f309df86c3c06bfbc703dd55a331d37` | Board stamp P2-017 integrate tip (branch tip at re-check start) |

## Files inspected
- `services/cloud-api/src/services/importService.ts` — allowlist columns/permissions; privilege-column reject; classify; commit → `pending_school_approval` invitations only; `loadJob` school+tenant scope; idempotent `(school_id, checksum_sha256)`; `missingRowsAreNotDeletions: true`
- `services/cloud-api/src/routes/register.ts` — `POST/GET /v1/imports`, preview, commit + `requireRole`
- `services/cloud-api/src/auth/roles.ts` — `IMPORT_MUTATION_ROLES` = school_admin; `IMPORT_READ_ROLES` = school_admin + rcc_operator
- `database/migrations/0007_p2_017_import_jobs.sql` — `import_job` / `import_row`; unique committed checksum per school
- `services/cloud-api/fixtures/imports/*` — happy + malicious privilege/unknown/permission + cross-school
- `services/cloud-api/test/synthetic-csv-import-p2-017.test.ts`
- `docs/integrations/synthetic-csv-import.md`
- Backend handoff `evidence/handoffs/TASK-P2-017.md`

## Verification table — SEC-005 import abuse cases

| # | Control / abuse case | Evidence | Result |
|---|----------------------|----------|--------|
| 1 | Privilege columns `role` / `admin` / `school_admin` / `is_admin` rejected | Focused suite + independent probe | **PASS** (`IMPORT_PRIVILEGE_COLUMN_REJECTED`) |
| 2 | Unknown columns rejected | Independent probe (`foobar`) | **PASS** (`IMPORT_UNKNOWN_COLUMN`) |
| 3 | Non-allowlist permission values rejected (`school_admin`, `rcc_operator`) | Focused + probe | **PASS** (`IMPORT_PERMISSION_INVALID`) |
| 4 | Relationship/permission diffs → `guardian_invitation` `pending_school_approval` | Focused happy path + probe commit-without-preview | **PASS** |
| 5 | **NO** auto-activate `guardian_student_relationship` on commit | Focused + probe DB assert | **PASS** |
| 6 | Idempotent commit by `(school_id, checksum_sha256)` — no duplicate students | Focused suite | **PASS** (`idempotentReplay`) |
| 7 | `missingRowsAreNotDeletions: true` (partial import ≠ delete) | Preview/commit DTO + rel count non-shrink | **PASS** |
| 8 | Role gates: school_admin mutate; guardian/classroom denied create; rcc denied commit | Focused + probe | **PASS** (403) |
| 9 | Role gates: school_admin / rcc_operator read + preview | Independent probe | **PASS** |
| 10 | Cross-school isolation on import jobs (`importId`) | Independent probe GET/preview/commit | **PASS** (404 `IMPORT_NOT_FOUND` / 403) |
| 11 | Cross-school `student_external_id` → conflict, not stolen | Focused suite | **PASS** (`IMPORT_CROSS_SCHOOL_EXTERNAL_ID`) |
| 12 | Checksum uniqueness school-scoped (Oak commit ≠ Pine student) | Independent probe | **PASS** |
| 13 | APIs: POST/GET `/v1/imports`, GET preview, POST commit | Routes + suite | **PASS** |
| 14 | Invitation reuse pattern (P2-014): pending invite, not relationship | Code review `createPendingInvitation` | **PASS** |

## Verification — independent test re-run

```bash
cd /workspace/rideguard-wt-security-sec005
git rev-parse HEAD   # a87d6bc…
npm install
npm run build -w @rideguard/domain
npm run build -w @rideguard/device-adapters
npm test
npm run typecheck -w @rideguard/cloud-api
node --import tsx --test services/cloud-api/test/synthetic-csv-import-p2-017.test.ts
node --import tsx evidence/test-runs/2026-09-25-p2-017-security-recheck/independent-probe.mjs
```

| Step | Result |
|------|--------|
| domain build | **PASS** |
| device-adapters build | **PASS** |
| npm test domain | **24 pass / 0 fail** |
| npm test device-adapters | **19 pass / 0 fail** |
| npm test cloud-api | **101 pass / 0 fail** (incl. P2-017 **7/7**) |
| cloud-api typecheck | **PASS** |
| Focused synthetic-csv-import P2-017 | **7 pass / 0 fail** |
| Independent abuse-case probe | **11 pass / 0 fail** |

Artifacts: `evidence/test-runs/2026-09-25-p2-017-security-recheck/`, `docs/security/evidence/p2-017-sec005-recheck/`

## Decision: **CLOSE** SEC-005

**Rationale:** Independent Fastify-inject evidence proves the synthetic CSV import surface fail-closes the SEC-005 abuse cases: privilege/unknown columns and non-allowlist permissions rejected; relationship/permission diffs create `pending_school_approval` invitations only (**never** auto-activate guardianship); commit idempotent by `(school_id, checksum_sha256)`; missing rows are not deletions; school_admin-only mutate with rcc/school_admin read; cross-school job and external-id isolation hold. Severity was **not** downgraded while open; closed on remediation evidence. **No G1 / live-school / live SIS / production claim.** Synthetic fixtures only.

**Not claimed / not closed:** SEC-003 (Bearer=`app_user.id`); SEC-004 (physical actuation); live SIS/OneRoster connector; G1.

## Residuals (do not reopen SEC-005)

| Residual | Status | Owner / notes |
|----------|--------|---------------|
| Synthetic Bearer = user id | **SEC-003** open | Unchanged; blocks networked/pilot evidence |
| Physical signal actuation | **SEC-004** open | Unrelated to import |
| School-admin single-approver dual-control for invitation approve | **Accepted residual** (PD-T3) | Import correctly defers to pending school approval; dual-control TBD on approve path |
| GET preview mutates job status under READ roles | **Accepted residual** | rcc can refresh classification; cannot commit or escalate privilege via CSV |
| Production roster / live SIS | Out of scope | Spec: synthetic CSV contract + simulator first; never place production roster in agent context |
| OpenAPI additive only | Note | Architect wholesale contract ownership unchanged |

## Remaining open highs after this decision
**SEC-003, SEC-004** (2). Severity counts: critical 0 · **high 2** · medium 3 · low 2 · info 1. (SEC-005 closed; was 3 highs after P2-014 SEC-012/013 close.)

## Next owner
- **RG Coordinator:** Integrate Security close docs; do **not** mark G1 from SEC-005 close alone; do **not** claim live SIS.
- **RG Integrations / Parent:** UX for import preview + pending invitation queue (school review of import-spawned invitations).
- **RG Backend / DevOps:** SEC-003 networked auth remains open.

## Readiness stage
**simulated** — SEC-005 closed on synthetic fixture evidence for the CSV import surface. **Not** live-school / G1 / production / live SIS.
