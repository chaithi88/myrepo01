# Engineering handoff

Task ID and requirement IDs: **TASK-W1-023 Security re-check** — independent confirmation that integrated W1-023 closes **SEC-001** (systematic per-route role gates on cloud-api)
Author and reviewer: RG Security (independent of implementer RG Backend)
Repository branch and commit: `task/W1-023-security-sec001-recheck` — docs/evidence only on this Security branch; audited integrated tip `719bef4` / merge `895dd0f` / impl `f294a9c`
Specification and contract revisions read: `docs/security/findings.md` SEC-001; `docs/security/access-matrix.csv`; `docs/security/ROLE_PERMISSIONS.md`; Backend `evidence/handoffs/TASK-W1-023.md`; author test artifacts under `evidence/test-runs/2026-09-17-w1-023-sec001-role-gates/`

## Objective
Re-verify that `requireRole` is applied **after** `resolveActor` on session / visit / batch / dismissal / verification **mutations**, that role constant maps match the access matrix, that the negative ROLE_DENIED suite passes when re-run, and decide **CLOSE vs KEEP OPEN** for SEC-001 without downgrading severity or claiming G1/production.

## Commits reviewed
| Commit | Role |
|--------|------|
| `f294a9c0d6780e42cb853c8aefae103798abd0fa` | Backend impl — requireRole gates, roles.ts, seeds, role-gates tests |
| `895dd0f931e3d9213a1dc395f5c4b505acebce84` | Coordinator integrate of W1-023 onto mainline |
| `719bef4e8f58f92afe9ac6fddf852cac82e8ecbf` | Mark W1-023 integrated; await Security re-check (branch tip at start of this re-check) |

## Files inspected
- `services/cloud-api/src/auth/actor.ts` — `resolveActor`, `requireRole` (403 `ROLE_DENIED`)
- `services/cloud-api/src/auth/roles.ts` — role constants + allowed sets
- `services/cloud-api/src/routes/register.ts` — every route for gate placement
- `services/cloud-api/test/role-gates-w1-023.test.ts` — 9 negative/positive cases
- `services/cloud-api/src/db/{ids,seed}.ts` (via handoff; seed roles for admin/verifier)
- `docs/security/{findings.md,access-matrix.csv,ROLE_PERMISSIONS.md,findings/SEC-001.md}`
- Author evidence: `evidence/test-runs/2026-09-17-w1-023-sec001-role-gates/*`
- Backend handoff: `evidence/handoffs/TASK-W1-023.md`

## Verification 1 — requireRole after resolveActor on mutations

Every gated mutation calls `const actor = await resolveActor(...)` then `requireRole(actor, …)` before business logic:

| Route | Role set |
|-------|----------|
| POST `/v1/sessions` | `SESSION_MUTATION_ROLES` (school_admin, rcc_operator) |
| POST `/v1/sessions/:id/start` | same |
| POST `/v1/sessions/:id/close` | same |
| POST `/v1/visits` | `RCC_OPS_ROLES` |
| POST `/v1/visits/:id/resolve` | `VISIT_RESOLVE_ROLES` (rcc_operator, exception_operator) |
| POST `/v1/visits/:id/driver-verifications` | `VERIFICATION_WRITE_ROLES` (enhanced_verifier only) |
| POST `/v1/batches` | `RCC_OPS_ROLES` |
| POST `/v1/batches/:id/lock` | `RCC_OPS_ROLES` |
| POST `/v1/batches/:id/stage` | `RCC_OPS_ROLES` |
| POST `/v1/batches/:id/authorize-exit` | `RCC_OPS_ROLES` |
| POST `/v1/batches/:id/hold` | `RCC_OPS_ROLES` |
| POST `/v1/dismissals/:id/acknowledge-staging` | `CLASSROOM_STAGING_ROLES` |
| POST `/v1/dismissals/:id/ready` | `CLASSROOM_STAGING_ROLES` |
| POST `/v1/dismissals/:id/handoff` | `HANDOFF_ROLES` (pickup_staff) |
| POST `/v1/dismissals/:id/confirm-physical-handoff` | `HANDOFF_ROLES` |
| POST `/v1/dismissals/:id/hold` | `DISMISSAL_HOLD_RETAIN_ROLES` (pickup_staff, rcc_operator) |
| POST `/v1/dismissals/:id/retain` | `DISMISSAL_HOLD_RETAIN_ROLES` |

### GETs / reads intentionally without requireRole (membership / school scope only)
- GET `/health` (unauthenticated)
- GET `/v1/me`, `/v1/sessions`, `/v1/visits`, `/v1/batches`, `/v1/dismissals`
- GET `/v1/sessions/:id/snapshot`, GET `/v1/sessions/:id/events` (SSE)

### Mutations still without requireRole (residual — not original SEC-001 reproduction class)
- POST `/v1/observations`, POST `/v1/observations/batch` — membership only; `Roles.deviceAdapter` exists but is **not** wired. Matrix wants device_adapter for observation submit. Documented as residual follow-up (Edge demo historically uses RCC). Does **not** reopen the session/visit/dismissal/verification escalation class SEC-001 described.

## Verification 2 — roles.ts vs access-matrix / ROLE_PERMISSIONS

| Constant | Aligned? | Notes |
|----------|----------|-------|
| SESSION_MUTATION_ROLES | yes | school_admin + RCC delegated (ROLE_PERMISSIONS create/start/close) |
| RCC_OPS_ROLES | yes | visit create, batch lock/stage/exit/hold |
| VISIT_RESOLVE_ROLES | yes | RCC + exception_operator; exception_operator **not seeded** (known limitation) |
| CLASSROOM_STAGING_ROLES | yes | ack/ready only |
| HANDOFF_ROLES | yes | pickup_staff; classroom denied (matrix abuse case) |
| VERIFICATION_WRITE_ROLES | yes | enhanced_verifier only; RCC denied by default (matrix: RCC not Enhanced verifier) |
| DISMISSAL_HOLD_RETAIN_ROLES | yes / ops-extra | pickup retain in ROLE_PERMISSIONS; RCC also allowed for hold/retain (reasonable; no matrix denial) |
| device_adapter | **unused on routes** | constant present; observation routes ungated — residual |

**Stale doc notes (fixed in this re-check):** access-matrix.csv rows still said `role gate incomplete (SEC-001)`; ROLE_PERMISSIONS W1-020 paragraph still said per-operation gates incomplete. Updated to reflect W1-023 enforcement on the gated mutation set.

**No blocking role-set mismatches** relative to matrix for the SEC-001 mutation classes.

## Verification 3 — independent test re-run

```bash
cd /workspace/rideguard-wt-security3
npm install
npm run build -w @rideguard/domain
npm run build -w @rideguard/device-adapters
npm test
npm run typecheck -w @rideguard/cloud-api
```

| Step | Result |
|------|--------|
| domain build | **PASS** |
| device-adapters build | **PASS** |
| npm test domain | **20 pass / 0 fail** |
| npm test device-adapters | **19 pass / 0 fail** |
| npm test cloud-api | **43 pass / 0 fail** (9 role-gate cases all ok) |
| cloud-api typecheck | **PASS** |

Artifacts: `evidence/test-runs/2026-09-17-w1-023-security-recheck/*`, `docs/security/evidence/w1-023-recheck/`

Negative denials re-confirmed (403 `ROLE_DENIED`): classroom → session create, visit create, batch lock, handoff, confirm-physical, verify, hold, retain, session close; RCC without verifier → verification write; RCC → classroom ack; cross-school still `CROSS_SCHOOL_DENIED`.

**Test completeness note (non-blocking):** suite does not dedicate a denial case to visit resolve, batch stage, authorize-exit, or batch hold — those routes have `requireRole` in code; pattern covered by classroom→visit/lock and related denials.

## Decision: **CLOSE** SEC-001

**Rationale:** Integrated W1-023 places `requireRole` after `resolveActor` on all session/visit/batch/dismissal/verification mutations cited in SEC-001; role sets align with access-matrix/ROLE_PERMISSIONS for those operations; independent re-run of the negative ROLE_DENIED suite and full workspace tests is green. Severity was **not** downgraded — finding closed on remediation evidence.

**Not claimed:** G1, live-school, production, RG-011, OIDC.

## Residual risks / open findings
| Item | Status |
|------|--------|
| Observation ingest without device_adapter gate | Residual follow-up (Backend); outside original SEC-001 reproduction wording |
| Websocket / SSE / export / job scope | **SEC-008** remains open (medium) |
| Bearer token = app_user id | **SEC-003** remains open (high) |
| QR consume / RG-011 | **SEC-002** remains open (high) |
| Physical actuation | **SEC-004** remains open (high) |
| Guardian linking / import | **SEC-005** remains open (high) |
| exception_operator not seeded | Documented limitation; resolve gate still lists the role |
| UI visibility ≠ authz for ungated reads | Unchanged; membership-only reads |

Open severity counts after this close: **critical 0 · high 4 · medium 1 · low 2 · info 1** (highs: SEC-002..005).

## Next owners
- **RG Coordinator**: integrate this Security re-check; board SEC-001 closed; do **not** mark G1
- **RG Backend**: optional follow-up — gate observation ingest to `device_adapter` (or explicit allow-list); consider expanding denial cases for resolve/stage/authorize-exit
- **RG Backend / DevOps**: SEC-003 OIDC when scheduled
- **RG Backend**: SEC-002 / RG-011 when scheduled

## Readiness stage
**simulated** — Security sign-off for SEC-001 API role gates on synthetic Oakridge/Pinecrest only. **Not** live-school / G1 / production.
