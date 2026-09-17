# M0 checklist

Milestone intent (specs/16): resolve scope conflicts, record assumptions, create schemas/invariants, select versions, initialize repository/CI. Deliver a reviewed design baseline and dependency lockfile — not application screenshots alone.

| Deliverable | Path | Status |
|-------------|------|--------|
| Local git repo, no remotes | `/workspace/rideguard` | **done** (verify at commit) |
| Access inventory (honest) | `docs/delivery/ACCESS_INVENTORY.md` | **done** |
| Requirements traceability | `docs/product/REQUIREMENTS_TRACEABILITY.md` | **done** |
| Architecture ADRs | `docs/architecture/DECISIONS.md` | **done** (mostly proposed) |
| OpenAPI skeleton | `packages/contracts/openapi/openapi.yaml` | **done** (draft) |
| Event/command payload schemas | `packages/contracts/events|commands/` | **done** (initial set) |
| Database schema | `database/schema.sql` | **done** (not applied to live DB) |
| Role permissions | `docs/security/ROLE_PERMISSIONS.md` | **done** |
| State-machine tests | `tests/state-machine/`, `packages/domain` | **done** (runnable) |
| `.env.example` | `.env.example` | **done** |
| Dependency lockfile | `package-lock.json` | **done** |
| CI workflow | `.github/workflows/ci.yml` | **done** (local-ready) |
| Backlog + tasks.csv | `docs/delivery/BACKLOG.md`, `tasks.csv` | **done** |
| Daily status | `evidence/status/DAILY_STATUS.md` | **done** |
| Open decisions | `docs/delivery/OPEN_DECISIONS.md` | **done** |
| Source package mirror | `docs/source-package/` | **done** |
| Directory scaffold (apps/services) | repo layout | **done** (stubs) |
| Full threat model (RG-003) | `docs/security/` | **remaining** |
| Docker Compose simulation env (RG-004) | `infra/` | **remaining** (Docker absent) |
| Architect/Security/QA formal M0 review sign-off | evidence | **remaining** |
| Design tokens (RG-005) | `packages/ui` | **remaining** (wave 1) |
| Applied Postgres migration | local DB | **blocked** (no psql/docker) |

## Readiness classification

**Specified** for contracts/permissions/schema.  
**Implemented** for domain transition library + unit tests.  
**Not** simulated end-to-end, bench-tested, field-tested, or approved for any school environment.
