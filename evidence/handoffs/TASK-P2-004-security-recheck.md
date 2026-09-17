# Engineering handoff

Task ID and requirement IDs: **TASK-P2-004 Security re-check** — independent confirmation that integrated P2-004 / RG-011 closes **SEC-002** (Enhanced QR reservation → cloud commit → consume)
Author and reviewer: RG Security (independent of implementer RG Backend)
Repository branch and commit: `task/P2-004-security-sec002-recheck` — docs/evidence on this Security branch; audited integrated tip `88295ba` / merge `8379711` / impl `1c03f3c`
Specification and contract revisions read: ADR-008; `docs/source-package/specs/05_Authorization_QR_and_Offline.md`; `docs/security/findings.md` SEC-002; `docs/security/findings/SEC-002.md`; `docs/security/{threat-model,security-test-plan}.md`; `tests/security/{qr-reservation-protocol.ts,attack-fixtures.test.ts}`; Backend `evidence/handoffs/TASK-P2-004.md`; author artifacts `evidence/test-runs/2026-09-17-p2-004-rg011-commit/`

## Objective
Re-verify reserve→commit→consume linearization (`releaseCommitId`, validate ≠ consume), revoke-after-commit `already_committed` + `staffAlertRecommended`, concurrency/idempotency, and AB-01..04 mapping against **real** cloud-api routes / service tests. Decide **CLOSE vs KEEP OPEN** without downgrading severity or claiming G1/Enhanced-live/production.

## Commits reviewed
| Commit | Role |
|--------|------|
| `1c03f3c2e68b9175ba02b0de4279aeceb55cdba6` | Backend impl — domain releaseCommit, authorizationProtocolService, routes, P2-004 tests |
| `8379711a6a96dc3f7031b63aeb7df381d3b44a26` | Coordinator integrate of P2-004 onto mainline |
| `88295ba5c56ca5547d77b7f918987669b6ebf92e` | Mark P2-004 RG-011 integrated; assign P2-005/P2-006 (branch tip at start of this re-check) |

## Files inspected
- `packages/domain/src/states/releaseCommit.ts` — `decideReserve` / `decideCommit` / `decideRevoke`
- `services/cloud-api/src/services/authorizationProtocolService.ts` — validate / reserve / commitConsumption (tx + CAS re-read)
- `services/cloud-api/src/services/delegationService.ts` — revoke → `already_committed` + `staffAlertRecommended`
- `services/cloud-api/src/routes/register.ts` — `/delegations*`, validate, reserve-release, commit-consumption + `requireRole`
- `services/cloud-api/src/auth/roles.ts` — `QR_VALIDATE_ROLES`, `RELEASE_COMMIT_ROLES`
- `services/cloud-api/test/authorization-protocol-p2-004.test.ts` — 10 Fastify-inject cases
- `tests/security/{qr-reservation-protocol.ts,attack-fixtures.test.ts}` — AB-01..04 model
- `docs/security/{findings.md,findings/SEC-002.md,threat-model.md,security-test-plan.md}`
- Backend handoff + author test-run SUMMARY

## Verification 1 — Protocol behaviors (cloud linearization)

| Behavior | Evidence |
|----------|----------|
| Validate ≠ consume | `validateQrPresentation` read-only; API test leaves grant `active` / null consumption id after 2× validate |
| Reserve ≠ consume | reserve returns `releaseCommitId: null`; grant unchanged until commit |
| Commit = linearization | `commitConsumption` in `db.transaction`; CAS `UPDATE … WHERE version=? AND state='active'`; post-update re-read fail-closed |
| Immutable `releaseCommitId` | UUID bound to delegation `consumption_release_commit_id` + reservation row |
| Revoke-before-commit | API 409 `GRANT_REVOKED` |
| Commit-before-revoke | revoke returns `revocationStatus: already_committed`, `staffAlertRecommended: true`, same `releaseCommitId` (not silent cancel) |
| Lost-ack idempotency | Same Idempotency-Key → same `releaseCommitId`, `replay: true` |
| Second consume | Grant state `consumed` → decideReserve/decideCommit fail closed; model AB-01 second idem key → `ALREADY_CONSUMED` |
| Role gates | `requireRole` after `resolveActor`: validate → enhanced_verifier\|pickup_staff; reserve/commit → pickup_staff; revoke → guardian |
| Scope | School-scoped loads; Pine actor → `CROSS_SCHOOL_DENIED` / Oak grant → `NOT_FOUND` |
| Mode | Standard session → `MODE_NOT_ENHANCED` |

## Verification 2 — AB-01..04 map to live API / service tests

| Fixture | Model (`attack-fixtures`) | Real API / service (`authorization-protocol-p2-004` + domain) |
|---------|---------------------------|----------------------------------------------------------------|
| **AB-01** replay | validate×2 active; second consume denied; idempotent same commit | validate leaves active; idempotent same `releaseCommitId`; consume-once on success path |
| **AB-02** scope | WRONG_SCOPE wrong school | `CROSS_SCHOOL_DENIED` + scoped `NOT_FOUND` |
| **AB-03** role | classroom/guardian/rcc ROLE_DENIED | classroom reserve + guardian commit → 403 `ROLE_DENIED` |
| **AB-04** stale | revoke-before-commit; QR_EXPIRED; STALE_AUTHORIZATION; STALE_EPOCH | revoke-before-commit `GRANT_REVOKED`; stale rev/epoch at reserve; QR_EXPIRED covered in service code + model fixture |

## Verification 3 — independent test re-run

```bash
cd /workspace/rideguard-wt-security-sec002
npm install
npm run build -w @rideguard/domain
npm run build -w @rideguard/device-adapters
npm test
npm run typecheck -w @rideguard/cloud-api
node --import tsx --test tests/security/*.test.ts
node --import tsx --test services/cloud-api/test/authorization-protocol-p2-004.test.ts
node --import tsx --test tests/state-machine/releaseCommit.test.ts
```

| Step | Result |
|------|--------|
| domain build | **PASS** |
| device-adapters build | **PASS** |
| npm test domain | **24 pass / 0 fail** |
| npm test device-adapters | **19 pass / 0 fail** |
| npm test cloud-api | **66 pass / 0 fail** (10 P2-004) |
| cloud-api typecheck | **PASS** |
| AB fixtures | **17 pass / 0 fail** |
| Focused P2-004 API | **10 pass / 0 fail** |
| Domain releaseCommit | **4 pass / 0 fail** |

Artifacts: `evidence/test-runs/2026-09-17-p2-004-security-recheck/*`, `docs/security/evidence/p2-004-sec002-recheck/`

## Decision: **CLOSE** SEC-002

**Rationale:** Integrated P2-004 implements ADR-008 Enhanced reserve→commit→consume on real cloud-api routes with role gates, school scope, validate≠consume, immutable `releaseCommitId`, revoke-after-commit `already_committed` + staff alert field, and idempotent lost-ack replay. Independent re-run of AB-01..04 model fixtures and cloud-api protocol suite is green on synthetic fixture. Severity was **not** downgraded — finding closed on remediation evidence.

**Not claimed:** G1, live-school, production, Enhanced-live, live SMS/actuation, SEC-014 mint/claim.

## Residual risks (honest — next owners)
| Residual | Owner | Notes |
|----------|-------|-------|
| Multi-connection Postgres `SELECT … FOR UPDATE` not used | RG Backend | Current path: transaction + version CAS + post-update re-read. Evidenced on sql.js/PGlite sequential races only — harden before multi-connection production Postgres claims |
| Client/event UX for `already_committed` + `staffAlertRecommended` | RG Parent / RG Teacher / RG RCC | API field present; UI must not treat revoke-after-commit as silent cancel |
| Presentation mint / claim leakage | **SEC-014** (P2-005) | Separate finding; closing SEC-002 does **not** close SEC-014 |
| Non-delegation Enhanced `authorizeRelease` still mints local UUID | RG Backend (by design) | Authorized-driver path unchanged; delegation consume is via commit-consumption only |
| Synthetic Bearer = user id | **SEC-003** | Unchanged |

## Remaining open highs after this decision
**SEC-003, SEC-004, SEC-005, SEC-012, SEC-013, SEC-014** (6). Severity counts: critical 0 · **high 6** · medium 3 · low 2 · info 1.

## Next owner
- **RG Coordinator**: record SEC-002 closed on evidence; do **not** mark G1 / Enhanced-live.
- **RG Parent (P2-005)** / **RG Teacher (P2-006)**: consume validate + reserve/commit APIs; surface staff alert on already_committed.
- **RG Backend**: optional Postgres FOR UPDATE hardening before multi-connection production claims.

## Readiness stage
**simulated** — protocol + AB fixtures + cloud-api suite green on synthetic fixture; **not** live-school / G1 / Enhanced-live.
