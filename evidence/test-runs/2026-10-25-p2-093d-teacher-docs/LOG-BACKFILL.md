# Evidence log backfill (TASK-P2-093d follow-up), 2026-10-25 (America/Chicago)

The root `.gitignore` rule `*.log` kept the run logs out of earlier evidence commits. They were copied as-is from each task's worktree, scanned for secrets, redacted, and force-added (`git add -f`, these files only). `.gitignore` is unchanged.

## Folders (logs on disk in source worktree = logs committed)

| Folder | Source | Logs |
|---|---|---|
| `2026-10-16-p2-085t-teacher-pickup-school-scope` | `/workspace/rideguard-wt-teacher-p2085t/evidence/test-runs/2026-10-16-p2-085t-teacher-pickup-school-scope/` | 4 |
| `2026-10-16-p2-085u-teacher-live-test-guard` | `/workspace/rideguard-wt-teacher-p2085u/evidence/test-runs/2026-10-16-p2-085u-teacher-live-test-guard/` | 7 |
| `2026-10-16-p2-085v-teacher-seed-guard` | `/workspace/rideguard-wt-teacher-p2085v/evidence/test-runs/2026-10-16-p2-085v-teacher-seed-guard/` | 10 |
| `2026-10-25-p2-093-teacher-enhanced-guardian-pickup` | `/workspace/rideguard-wt-teacher-p2093/evidence/test-runs/2026-10-25-p2-093-teacher-enhanced-guardian-pickup/` | 5 |
| `2026-10-25-p2-093b-teacher-ready-card-split` | `/workspace/rideguard-wt-teacher-p2093b/evidence/test-runs/2026-10-25-p2-093b-teacher-ready-card-split/` | 14 |
| `2026-10-25-p2-093c-teacher-cross-school-copy` | `/workspace/rideguard-wt-teacher-p2093c/evidence/test-runs/2026-10-25-p2-093c-teacher-cross-school-copy/` | 17 |
| `2026-10-25-p2-098-display-staging-scope` | `/workspace/rideguard-wt-display-p2098/evidence/test-runs/2026-10-25-p2-098-display-staging-scope/` | 5 |
| **total** | | **62** |

## Secret scan
Patterns searched in every file:
- signed JWTs (`eyJ…`, including truncated ones);
- the cloud-api insecure default HMAC signing key (the literal value);
- `Bearer <token>` headers;
- DB URLs with `user:pass@`;
- `password=` / `PGPASSWORD`.

Every match was replaced with `<redacted>`.

| File | Redactions |
|---|---|
| `2026-10-16-p2-085t-teacher-pickup-school-scope/build.log` | 0 |
| `2026-10-16-p2-085t-teacher-pickup-school-scope/integration-4285.log` | 0 |
| `2026-10-16-p2-085t-teacher-pickup-school-scope/typecheck.log` | 0 |
| `2026-10-16-p2-085t-teacher-pickup-school-scope/unit.log` | 0 |
| `2026-10-16-p2-085u-teacher-live-test-guard/build.log` | 0 |
| `2026-10-16-p2-085u-teacher-live-test-guard/integration-4000.log` | 0 |
| `2026-10-16-p2-085u-teacher-live-test-guard/integration-4286.log` | 0 |
| `2026-10-16-p2-085u-teacher-live-test-guard/integration-empty.log` | 0 |
| `2026-10-16-p2-085u-teacher-live-test-guard/integration-unset.log` | 0 |
| `2026-10-16-p2-085u-teacher-live-test-guard/typecheck.log` | 0 |
| `2026-10-16-p2-085u-teacher-live-test-guard/unit.log` | 0 |
| `2026-10-16-p2-085v-teacher-seed-guard/build.log` | 0 |
| `2026-10-16-p2-085v-teacher-seed-guard/integration-4289.log` | 0 |
| `2026-10-16-p2-085v-teacher-seed-guard/integration-unreachable-46383.log` | 0 |
| `2026-10-16-p2-085v-teacher-seed-guard/probe-selfcheck.log` | 0 |
| `2026-10-16-p2-085v-teacher-seed-guard/seed-refuse-demo-3002-flag.log` | 0 |
| `2026-10-16-p2-085v-teacher-seed-guard/seed-refuse-demo-4000-env.log` | 0 |
| `2026-10-16-p2-085v-teacher-seed-guard/seed-refuse-no-url.log` | 0 |
| `2026-10-16-p2-085v-teacher-seed-guard/seed-temp-4289.log` | 0 |
| `2026-10-16-p2-085v-teacher-seed-guard/typecheck.log` | 0 |
| `2026-10-16-p2-085v-teacher-seed-guard/unit.log` | 0 |
| `2026-10-25-p2-093-teacher-enhanced-guardian-pickup/build.log` | 0 |
| `2026-10-25-p2-093-teacher-enhanced-guardian-pickup/live-guardian.log` | 0 |
| `2026-10-25-p2-093-teacher-enhanced-guardian-pickup/live-regression.log` | 0 |
| `2026-10-25-p2-093-teacher-enhanced-guardian-pickup/typecheck.log` | 0 |
| `2026-10-25-p2-093-teacher-enhanced-guardian-pickup/unit.log` | 0 |
| `2026-10-25-p2-093b-teacher-ready-card-split/api-4295-db1.log` | 0 |
| `2026-10-25-p2-093b-teacher-ready-card-split/api-4296-db2.log` | 0 |
| `2026-10-25-p2-093b-teacher-ready-card-split/build.log` | 0 |
| `2026-10-25-p2-093b-teacher-ready-card-split/live-guardian-pg.log` | 0 |
| `2026-10-25-p2-093b-teacher-ready-card-split/live-integration-pg-SHARED-DB-after-guardian-run.log` | 0 |
| `2026-10-25-p2-093b-teacher-ready-card-split/live-integration-pg.log` | 0 |
| `2026-10-25-p2-093b-teacher-ready-card-split/migrate-db1.log` | 1 (db_url_credentials 1) |
| `2026-10-25-p2-093b-teacher-ready-card-split/migrate-db2.log` | 1 (db_url_credentials 1) |
| `2026-10-25-p2-093b-teacher-ready-card-split/pg-initdb.log` | 0 |
| `2026-10-25-p2-093b-teacher-ready-card-split/pg-server.log` | 0 |
| `2026-10-25-p2-093b-teacher-ready-card-split/seed-db1.log` | 0 |
| `2026-10-25-p2-093b-teacher-ready-card-split/seed-db2.log` | 0 |
| `2026-10-25-p2-093b-teacher-ready-card-split/typecheck.log` | 0 |
| `2026-10-25-p2-093b-teacher-ready-card-split/unit.log` | 0 |
| `2026-10-25-p2-093c-teacher-cross-school-copy/api-4395-db-g.log` | 0 |
| `2026-10-25-p2-093c-teacher-cross-school-copy/api-4396-db-l.log` | 0 |
| `2026-10-25-p2-093c-teacher-cross-school-copy/build.log` | 0 |
| `2026-10-25-p2-093c-teacher-cross-school-copy/defect-commit-build.log` | 0 |
| `2026-10-25-p2-093c-teacher-cross-school-copy/defect-commit-typecheck.log` | 0 |
| `2026-10-25-p2-093c-teacher-cross-school-copy/defect-commit-unit.log` | 0 |
| `2026-10-25-p2-093c-teacher-cross-school-copy/domain-build.log` | 0 |
| `2026-10-25-p2-093c-teacher-cross-school-copy/live-guardian-pg.log` | 0 |
| `2026-10-25-p2-093c-teacher-cross-school-copy/live-integration-pg.log` | 0 |
| `2026-10-25-p2-093c-teacher-cross-school-copy/migrate-db-g.log` | 1 (db_url_credentials 1) |
| `2026-10-25-p2-093c-teacher-cross-school-copy/migrate-db-l.log` | 1 (db_url_credentials 1) |
| `2026-10-25-p2-093c-teacher-cross-school-copy/pg-initdb.log` | 0 |
| `2026-10-25-p2-093c-teacher-cross-school-copy/pg-server.log` | 0 |
| `2026-10-25-p2-093c-teacher-cross-school-copy/seed-db-g.log` | 4 (bearer_jwt 4) |
| `2026-10-25-p2-093c-teacher-cross-school-copy/seed-db-l.log` | 4 (bearer_jwt 4) |
| `2026-10-25-p2-093c-teacher-cross-school-copy/typecheck.log` | 0 |
| `2026-10-25-p2-093c-teacher-cross-school-copy/unit.log` | 0 |
| `2026-10-25-p2-098-display-staging-scope/build.log` | 0 |
| `2026-10-25-p2-098-display-staging-scope/live-integration.log` | 0 |
| `2026-10-25-p2-098-display-staging-scope/throwaway-api.log` | 0 |
| `2026-10-25-p2-098-display-staging-scope/typecheck.log` | 0 |
| `2026-10-25-p2-098-display-staging-scope/unit.log` | 0 |
| **total** | **12** |

Notes:
- **Bearer JWTs:** the cloud-api seed CLI prints truncated synthetic Bearer JWTs (header plus the start of the payload). They are redacted as `Bearer <redacted>`.
- **DB URLs:** `migrate.mjs` already masked the password as `***`. The username was redacted as well (`postgresql://<redacted>@host:port/db`).
- **Signing key and passwords:** the signing key matched 0 times. No `password=` values were found.
- **Left as-is:**
  - Test titles that contain the word "Bearer" (for example "raw Bearer app_user.id is rejected"), since they hold no credential.
  - The seed CLI line naming the env var `SYNTHETIC_AUTH_HMAC_SECRET`, which has no value.
  - Synthetic seed ids, including the synthetic invitation fixture id `inv_synth_…` printed by seed.
- **Redaction timing:** redaction happened only in these committed copies. The source worktrees still have the originals.
