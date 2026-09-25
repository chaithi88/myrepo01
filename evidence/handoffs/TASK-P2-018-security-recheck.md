# Engineering handoff

Task ID and requirement IDs: **TASK-P2-018 Security SEC-003 re-check** — independent confirmation whether integrated P2-018 signed synthetic auth tokens close the original **SEC-003** local finding (raw `Authorization: Bearer <app_user.id>` accepted)
Author and reviewer: RG Security (independent of implementer RG Backend)
Repository branch and commit: `task/P2-018-security-sec003-recheck` — docs/evidence on this Security branch; audited integrated tip `3c7ce5d` / merge `e80eb43` / impl `f6925dc` (flake fix `e864383`)
Specification and contract revisions read: `docs/security/findings.md` SEC-003; `docs/security/findings/SEC-003.md`; ADR-006 in `docs/architecture/DECISIONS.md` (**proposed** — OIDC not implemented); Backend `evidence/handoffs/TASK-P2-018.md`; `services/cloud-api/src/auth/syntheticToken.ts`; `src/auth/actor.ts`; mint-token CLI; `test/helpers/authHeaders.ts`; `test/signed-synthetic-auth-p2-018.test.ts`; cloud-api README Synthetic auth section; OpenAPI `bearerAuth` note

## Objective
Independently re-verify local signed-synthetic auth controls on integrated P2-018; decide **CLOSE vs KEEP OPEN** for the original raw-Bearer local finding without requiring full OIDC for local acceptance, without downgrading severity, without closing SEC-004, and without G1 / production / live IdP claims.

## Commits reviewed
| Commit | Role |
|--------|------|
| `f6925dc48a6afbc9c409f16ce6bb3e69d73071a7` | Backend impl — signed synthetic tokens + mint CLI |
| `e8643832f47432a1363a5717a86eef95d4e9c40f` | Flake fix — tampered-signature test base64url padding |
| `e80eb43d14ade948c37030b2124a0c6b7e10ad90` | Coordinator integrate P2-018 onto mainline |
| `3c7ce5d1eea2ab0f9c8100e337f7a367eb76dc4a` | Board stamp P2-018 integrate tip (branch tip at re-check start) |

## Files inspected
- `services/cloud-api/src/auth/syntheticToken.ts` — HS256 compact JWT mint/verify; default `AUTH_MODE=signed-synthetic`; raw → `UNSIGNED_TOKEN_REJECTED`; expired/aud/sig/secret → `INVALID_TOKEN`; documented insecure HMAC default
- `services/cloud-api/src/auth/actor.ts` — `resolveBearerSubject` then membership by verified `sub` + `X-School-Id`
- `services/cloud-api/src/scripts/mint-token-cli.ts` — local mint; flags insecure default secret
- `services/cloud-api/test/helpers/authHeaders.ts` — tests mint signed tokens
- `services/cloud-api/test/signed-synthetic-auth-p2-018.test.ts` — ×7 focused cases
- `services/cloud-api/README.md` (Synthetic auth tokens); `packages/contracts/openapi/openapi.yaml` `bearerAuth`
- ADR-006 (OIDC **proposed** only)
- UI/edge clients spot-check (raw Bearer residual)

## Verification table — SEC-003 local controls

| # | Control | Evidence | Result |
|---|---------|----------|--------|
| 1 | Default `AUTH_MODE=signed-synthetic` | Code `getAuthMode()` + README + focused suite | **PASS** |
| 2 | Bearer must be compact HS256 JWT (`sub`, `aud`, `exp`, `iat`, `syn: true`) | Code + independent probe payload assert | **PASS** |
| 3 | Raw user-id Bearer → 401 `UNSIGNED_TOKEN_REJECTED` | Focused + independent probe | **PASS** |
| 4 | Expired → 401 `INVALID_TOKEN` | Focused + probe | **PASS** |
| 5 | Wrong `aud` → 401 `INVALID_TOKEN` | Focused + probe | **PASS** |
| 6 | Tampered signature → 401 `INVALID_TOKEN` | Focused + probe | **PASS** |
| 7 | Wrong HMAC secret → 401 `INVALID_TOKEN` | Focused + probe | **PASS** |
| 8 | Valid signed token accepted; membership after verified `sub` | Focused + probe (`/v1/me` actorId + memberships) | **PASS** |
| 9 | Cross-school without membership still denied after verify | Independent probe `CROSS_SCHOOL_DENIED` | **PASS** |
| 10 | `AUTH_MODE=legacy-user-id` opt-in emergency only | Focused + probe; README labeled | **PASS** (residual risk documented) |
| 11 | Documented insecure HMAC default local-only | Code constant + mint-token `usingInsecureDefaultSecret: true` | **PASS** (residual — not networked-ready) |
| 12 | ADR-006 OIDC remains proposed (not required for local close) | `docs/architecture/DECISIONS.md` | **CONFIRMED** |
| 13 | SEC-004 / G1 / live IdP not claimed | Scope | **CONFIRMED** |

## Verification — independent test re-run

```bash
cd /workspace/rideguard-wt-security-sec003
git rev-parse HEAD   # 3c7ce5d… at start
npm install
npm run build -w @rideguard/domain
npm run build -w @rideguard/device-adapters
npm test
npm run typecheck -w @rideguard/cloud-api
node --import tsx --test services/cloud-api/test/signed-synthetic-auth-p2-018.test.ts
npm run mint-token -w @rideguard/cloud-api -- --sub 33333333-3333-4333-8333-333333333301
node --import tsx evidence/test-runs/2026-09-25-p2-018-security-recheck/independent-probe.mjs
```

| Step | Result |
|------|--------|
| domain build | **PASS** |
| device-adapters build | **PASS** |
| npm test domain | **24 pass / 0 fail** |
| npm test device-adapters | **19 pass / 0 fail** |
| npm test cloud-api | **108 pass / 0 fail** (incl. P2-018 **7/7**) |
| cloud-api typecheck | **PASS** |
| Focused signed-synthetic-auth P2-018 | **7 pass / 0 fail** |
| mint-token CLI | **PASS** |
| Independent probe | **8 pass / 0 fail** |

Artifacts: `evidence/test-runs/2026-09-25-p2-018-security-recheck/`, `docs/security/evidence/p2-018-sec003-recheck/`

## Decision: **CLOSE** SEC-003

**Rationale:** Independent Fastify-inject evidence proves the original local defect (raw `Bearer <app_user.id>` accepted as identity) is remediated under default `AUTH_MODE=signed-synthetic`: unsigned raw ids are rejected; expired / wrong audience / bad signature / wrong secret fail closed as `INVALID_TOKEN`; valid HS256 JWT with `sub`/`aud`/`exp`/`iat`/`syn: true` is accepted and membership resolves only after verified `sub`. Full OIDC (ADR-006) is **not** required for this local-hardening close per Coordinator policy. Severity was **not** downgraded while open; closed on remediation evidence for the **local raw-Bearer** finding. **No G1 / networked/pilot / production / live IdP claim.** Synthetic fixtures only.

**Not claimed / not closed:** SEC-004 (physical actuation); networked/pilot readiness; production OIDC/MFA.

## Residuals (do not reopen SEC-003 for local raw-Bearer; block networked/pilot until addressed)

| Residual | Status | Owner / notes |
|----------|--------|---------------|
| Real IdP / OIDC (ADR-006) + MFA for privileged staff | **Required before networked/pilot evidence** | ADR-006 remains **proposed**; signed-synthetic ≠ networked-ready |
| Documented insecure default `SYNTHETIC_AUTH_HMAC_SECRET` | **Accepted local residual** | Must never ship with networked exposure; mint CLI flags `usingInsecureDefaultSecret` |
| `AUTH_MODE=legacy-user-id` emergency opt-in | **Accepted residual / risk** | Explicit opt-in only; restores raw id accept — local emergency debug |
| UI / edge / parent clients still send raw `Bearer ${actorId}` | **Follow-up (does not block CLOSE)** | Spot-check: `apps/rcc/src/api/client.ts`, `apps/teacher-web/src/lib/api.ts`, `apps/parent-web/src/api/cloudClient.ts`, `apps/parent-mobile/src/api/client.ts`, `apps/delegate-web/src/api/cloudClaimClient.ts`, smoke/seed scripts — will get `UNSIGNED_TOKEN_REJECTED` until mint integration or temporary legacy mode |
| OpenAPI additive `bearerAuth` description only | Note | Architect wholesale contract ownership unchanged |
| Physical signal actuation | **SEC-004** open | Unrelated; unchanged |

## Remaining open highs after this decision
**SEC-004** only (1). Severity counts: critical 0 · **high 1** · medium 3 · low 2 · info 1. (SEC-003 closed on local signed-synthetic evidence; networked auth path tracked as residual above, not as a second open high under SEC-003.)

## Next owner
- **RG Coordinator:** Integrate Security close docs; do **not** mark G1; do **not** claim networked/pilot readiness from SEC-003 close.
- **RG Parent / Teacher / RCC / Edge:** Mint signed tokens in clients (or document temporary `AUTH_MODE=legacy-user-id` for local demos only).
- **RG Backend / DevOps:** ADR-006 OIDC + MFA + non-default HMAC before any networked exposure.

## Readiness stage
**simulated** — SEC-003 closed for the local raw-Bearer finding on synthetic fixture evidence. **Not** networked/pilot / G1 / production / live IdP.
