# Engineering handoff

Task ID and requirement IDs: **TASK-P2-014** / **SEC-012** + **SEC-013** — Relationship isolation + invitation/linking hardening (PD-T1..T3)
Author and reviewer: RG Backend (implementer); reviewer: **RG Security** (re-check / close ownership) / RG Coordinator
Repository branch and commit: `task/P2-014-backend-sec012-013` — implementation commit = `git rev-parse HEAD` on this branch (parent main tip `2f54127ac44c1cb9d74cf7ece0ff80d987316fd2`)
Specification and contract revisions read: `docs/security/findings/SEC-012.md`, `SEC-013.md`; `docs/security/parent-delegate-threat-slice.md` PD-T1..T3; `tests/security/parent-delegate-authz.mjs`; P2-002 guardian APIs

## What is implemented
### SEC-012 isolation
- `requireActiveRelationship` — fail-closed per `(guardian, student, school)`; lists never expand household/siblings
- Guardians see **own** relationships / invitations / Today children only
- Cross-school denials unchanged (`CROSS_SCHOOL_DENIED`)
- Sibling over-scope: Casey→Jordan active ≠ Riley until school approve; Avery ≠ Alice/Bob/Carol
- Pending Today children expose chip only: `accessGranted: false`, empty permissions, null plan/dismissal
- Negative API tests: cross-family read/mutation, wrong guardian invitations, sibling over-scope, cross-school

### SEC-013 invitation / linking
- School-issued create mints opaque `acceptToken` (`inv_` + 24 random bytes); **hash-only** persistence; TTL (`INVITATION_TTL_MS`, default 7d)
- `POST /v1/invitations/accept` — one-time guardian accept; **does not** create relationship / grant Today access
- `POST /v1/relationships/self-link` — always `403 LINK_REVIEW_REQUIRED` (verified phone ≠ guardianship)
- Approve/deny remain `school_admin`; **self-approve forbidden** even if dual-roled (`SELF_APPROVE_FORBIDDEN`)
- Lazy expire of open invites past `expires_at`; reuse → `INVITATION_TOKEN_CONSUMED`; cross-tenant → `CROSS_TENANT_DENIED`
- Migration `0006_p2_014_invitation_accept_token.sql` (accept_token_hash, expires_at, accepted_at)

### Explicit non-claims
- **No G1 claim.** Do **not** mark SEC-012 / SEC-013 closed (Security re-check owns close).
- SEC-003 synthetic Bearer=`user-id` unchanged. SEC-005 import path unchanged.

## Role → operation map (delta)
| Operation | Allowed |
|-----------|---------|
| POST `/v1/invitations/accept` | `guardian` (own token; school/tenant scoped) |
| POST `/v1/relationships/self-link` | `guardian` → always deny `LINK_REVIEW_REQUIRED` |
| POST invitations create/approve/deny | `school_admin` (unchanged); self-approve blocked |

## Files changed
- `database/schema.sql`, `database/sqlite/schema.sqlite.sql`, `database/migrations/0006_p2_014_invitation_accept_token.sql`
- `services/cloud-api/src/db/{ids,seed,pglite-store}.ts`
- `services/cloud-api/src/services/guardianService.ts`
- `services/cloud-api/src/routes/register.ts`
- `services/cloud-api/test/guardian-isolation-p2-014.test.ts` (new)
- `services/cloud-api/README.md`
- `packages/contracts/openapi/openapi.yaml` (additive accept + self-link)
- `evidence/test-runs/2026-09-17-p2-014-sec012-013/*`
- `evidence/handoffs/TASK-P2-014.md`

## How to run / exact verification
```bash
cd /workspace/rideguard-wt-backend-sec012
git rev-parse HEAD
git rev-parse main
npm install
npm run build -w @rideguard/domain
npm run build -w @rideguard/device-adapters
npm test
npm run typecheck -w @rideguard/cloud-api
node --test tests/security/parent-delegate-authz.mjs
```

## Observed results
- domain build: **PASS**
- device-adapters build: **PASS**
- `npm test`: **PASS** — domain **24**, device-adapters **19**, cloud-api **92**
- cloud-api typecheck: **PASS**
- AB-PD fixtures: **PASS** 8/8

## Negative evidence (API)
- Cross-family / sibling over-scope / cross-school reads and delegation creates denied
- Self-link → `LINK_REVIEW_REQUIRED`; accept alone → no relationship / `accessGranted: false`
- Token reuse → `INVITATION_TOKEN_CONSUMED`; expired → `INVITATION_EXPIRED`; cross-tenant → `CROSS_TENANT_DENIED`
- Dual-role self-approve → `SELF_APPROVE_FORBIDDEN`; raw accept token never stored (hash assert)

## Residuals for Security re-check
1. Independent SEC-012/013 re-check against this evidence — **Backend does not close findings**.
2. SEC-003 networked Bearer=`user-id` still open.
3. SEC-005 roster/import linking path still open (distinct from Parent invitation surface).
4. School-admin single-approver linking — dual-control TBD (PD-T3 residual).
5. OpenAPI additive only; Architect wholesale contract ownership unchanged.

## Rollback
- Revert branch; migration additive (`IF NOT EXISTS` / ADD COLUMN IF NOT EXISTS).

## Next owner
- **RG Security**: re-check SEC-012/013; close only with independent evidence.
- **RG Parent**: wire accept + self-link denials in onboarding UX.
- **RG Coordinator**: integrate when Security green; **do not mark G1**.

## Readiness stage
**simulated** — isolation + invitation hardening green on synthetic fixture; **not** live-school / G1; SEC-012/013 remain **open** pending Security re-check.
