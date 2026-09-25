# Synthetic CSV roster / guardian import (P2-017 / SEC-005)

**Synthetic data only.** Not a production SIS connector. **SEC-005 closed** 2026-09-25 on independent Security re-check of integrated P2-017 (see `docs/security/findings/SEC-005.md`). No G1 / live SIS. SEC-003 Bearer=`app_user.id` unchanged.

## Connector shape

`validate → preview → commit` with `checksum_sha256` + `importer_version` audit.

| Step | HTTP | Notes |
|------|------|-------|
| Upload + validate | `POST /v1/imports` | school_admin; CSV in JSON `{ csv, filename? }` |
| Get job | `GET /v1/imports/:importId` | school_admin / rcc_operator |
| Preview | `GET /v1/imports/:importId/preview` | Live counts against current roster |
| Commit | `POST /v1/imports/:importId/commit` | Idempotent by `(school_id, checksum_sha256)` |

## Allowed columns

| Column | Required | Notes |
|--------|----------|-------|
| `student_external_id` | yes | School-scoped external id |
| `student_display_name` | for creates | Display name |
| `classroom_id` | no | Classroom label |
| `guardian_external_id` | no | Synthetic guardian correlation |
| `guardian_display_name` | no | |
| `guardian_email` | no | Match / create `app_user` |
| `guardian_phone_e164` | no | |
| `permissions` | no | Default `view_today`; allowlist only |

### Allowed permissions

`view_today`, `request_plan_change`, `create_delegation`

### Rejected (fail closed)

- Privilege / role columns: `role`, `roles`, `school_admin`, `admin`, `is_admin`,
  `privilege`, staff role names, etc. → `IMPORT_PRIVILEGE_COLUMN_REJECTED`
- Unknown columns → `IMPORT_UNKNOWN_COLUMN`
- Permission values outside allowlist (incl. `school_admin`) → `IMPORT_PERMISSION_INVALID`

## Safety rules

1. **Relationship / permission diffs** create `guardian_invitation` in
   `pending_school_approval` — **never** auto-activate `guardian_student_relationship`.
2. **Missing rows in a partial import are NOT deletions.**
3. **Cross-school** `student_external_id` → `conflict` (`IMPORT_CROSS_SCHOOL_EXTERNAL_ID`).
4. Commit is **idempotent** on `(school_id, checksum_sha256)`.
5. Standard + Enhanced modes only; no pickup-bay fields.

## Fixtures

- `services/cloud-api/fixtures/imports/happy-path.csv`
- `services/cloud-api/fixtures/imports/malicious-import.csv`
- `services/cloud-api/fixtures/imports/malicious-unknown-privilege-column.csv`
- `services/cloud-api/fixtures/imports/malicious-permission-escalation.csv`
- `services/cloud-api/fixtures/imports/cross-school-abuse.csv`

## Non-claims

- SEC-005 closed on Security re-check (P2-017); this doc remains the synthetic contract.
- No G1 / live school / real SIS / SMS / vendor.
- SEC-003 synthetic Bearer unchanged.
