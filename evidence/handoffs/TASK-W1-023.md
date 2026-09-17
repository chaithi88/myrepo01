# Engineering handoff

Task ID and requirement IDs: **TASK-W1-023** / **SEC-001** — Systematic per-route role gates on cloud-api
Author and reviewer: RG Backend (implementer); reviewer: RG Security / RG Coordinator
Repository branch and commit: `task/W1-023-backend-sec001-role-gates` — implementation `8f30d468af0a2f764623cab4527bdc7d3724c794`
Specification and contract revisions read: `docs/security/access-matrix.csv`, `docs/security/ROLE_PERMISSIONS.md`, `docs/security/findings/SEC-001.md`, `docs/security/findings.md`

## What is implemented
- `requireRole(actor, allowedRoles)` after `resolveActor` — throws **403 `ROLE_DENIED`** (does not replace school-scope checks).
- Role constants / allowed sets in `services/cloud-api/src/auth/roles.ts` mapped to matrix roles.
- Mutation gates on session create/start/**close**; visit create/resolve; batch create/lock/stage/authorize-exit/hold; dismissal ack/ready/handoff/confirm-physical/hold/retain; Enhanced driver-verification write.
- Seed users: `school_admin` (`userOakAdmin`), `enhanced_verifier` (`userOakVerifier`); existing Oak RCC remains `rcc_operator`+`pickup_staff` (not verifier).
- Negative API suite `test/role-gates-w1-023.test.ts` (9 cases).
- Existing happy paths corrected: handoff uses pickup_staff (RCC); verification writes use enhanced_verifier.
- **No RG-011. No G1 / live-school claim. School-scope checks unchanged.**

## Role → operation map (enforced)
| Operation | Allowed roles |
|-----------|---------------|
| Session create/start/close | `school_admin`, `rcc_operator` |
| Visit create; batch lock/stage/exit/hold | `rcc_operator` |
| Visit resolve | `rcc_operator`, `exception_operator` |
| Staging ack / ready | `classroom_staff` |
| Handoff / confirm-physical | `pickup_staff` |
| Dismissal hold/retain | `pickup_staff`, `rcc_operator` |
| Driver verification write | `enhanced_verifier` only |
| Reads / observations | school membership only (unchanged) |

## Files changed
- `services/cloud-api/src/auth/{actor,roles}.ts`
- `services/cloud-api/src/routes/register.ts`
- `services/cloud-api/src/services/sessionService.ts` (closeSession)
- `services/cloud-api/src/db/{ids,seed}.ts`
- `services/cloud-api/test/{api,observations-w1-006,role-gates-w1-023}.test.ts`
- `evidence/test-runs/2026-09-17-w1-023-sec001-role-gates/*`
- `evidence/handoffs/TASK-W1-023.md`

## How to run
```bash
cd /workspace/rideguard-wt-backend3
npm install
npm run build -w @rideguard/domain
npm run build -w @rideguard/device-adapters
npm test
```

## Exact verification commands
```bash
cd /workspace/rideguard-wt-backend3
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
- `npm test`: **PASS** — domain 20, device-adapters 19, cloud-api 43 (9 new role-gate)
- cloud-api typecheck: **PASS**
- Security re-review / findings.md SEC-001 close: **not run** (owner: RG Security)
- RG-011 / QR consume: **not implemented** (out of scope)
- G1 live-school: **not claimed**

## Screenshots logs and test artifacts
- `evidence/test-runs/2026-09-17-w1-023-sec001-role-gates/npm-test-output.txt`
- `evidence/test-runs/2026-09-17-w1-023-sec001-role-gates/domain-build.txt`
- `evidence/test-runs/2026-09-17-w1-023-sec001-role-gates/cloud-api-typecheck.txt`
- `evidence/test-runs/2026-09-17-w1-023-sec001-role-gates/SUMMARY.txt`

## Negative case and side-effect evidence
- classroom → handoff/verify/session/visit/batch lock/hold/retain/close → 403 `ROLE_DENIED`
- RCC without verifier → verification write → 403 `ROLE_DENIED`
- RCC → classroom ack → 403 `ROLE_DENIED`
- Cross-school still 403 `CROSS_SCHOOL_DENIED` (membership miss precedes role gate)
- Verifier can write Enhanced verification; admin can close session

## Security privacy and operational implications
- Synthetic Oakridge/Pinecrest only; synthetic Bearer auth unchanged (SEC-003 still open)
- Role escalation via membership alone is blocked for gated mutations
- Observations remain membership-gated only (device_adapter not seeded; Edge demo uses RCC)

## Known limitations and unresolved decisions
- SEC-001 remains **open until Security re-review** — Backend provides remediation evidence only
- Close session is minimal (status→closed); full reconciliationReportId per specs/18 not built
- `exception_operator` allowed on resolve but not seeded
- UI visibility still ≠ authorization for ungated routes (reads/observations)
- Does not address SEC-002 (RG-011), SEC-003 (OIDC), etc.

## Rollback and compatibility
- Revert branch; existing clients that used classroom for handoff/verify must use pickup/verifier roles
- No remotes/push

## Next owner and concrete next task
- **RG Security**: re-review SEC-001 against this evidence; update findings status if satisfied
- **RG Coordinator**: integrate branch when ready; do not mark G1
- **RG Backend (later)**: RG-011 / SEC-002 when scheduled

## Readiness stage
**simulated** — API role gates + negative tests green on synthetic fixture; **not** live-school / G1; Security sign-off pending.
