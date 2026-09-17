# Engineering handoff

Task ID and requirement IDs: **TASK-P2-012** / **SEC-014** residuals — public claims rate-limit + possession-before-mint (PD-T4)
Author and reviewer: RG Backend (implementer); reviewer: RG Security (SEC-014 re-check) / RG Coordinator / RG Parent (approve-before-mint client order)
Repository branch and commit: `task/P2-012-backend-claims-rate-limit` — implementation `68a57706c370a354046cdb4f2f320ec76fb26a31` (rebased on main tip `d935fb38dc46c92e1b94e4b64031cbb250124508`)
Specification and contract revisions read: `docs/security/findings/SEC-014.md`; `evidence/handoffs/TASK-P2-010-security-recheck.md`; PD-T4; P2-010 claim routes; Parent P2-011 live mint (already integrated on main)

## What is implemented

### A. Rate limit (public claim routes)
- In-process limiter `claimsRateLimiter` on:
  - `GET /v1/claims/:claimToken`
  - `POST /v1/claims/:claimToken/approve-access`
  - `POST /v1/claims/:claimToken/presentations`
  - `POST /v1/claims/:claimToken/presentations/renew`
- **Keys (both enforced; either may trip):**
  - `claim:{sha256(claimToken)}` — opaque claim hash (plaintext never used as key material beyond hashing)
  - `ip:{request.ip}` — Fastify client IP (`127.0.0.1` under inject)
- Over limit → **429** `RATE_LIMITED` + `Retry-After` (seconds)
- Env: `CLAIMS_RATE_LIMIT_WINDOW_MS` (default 60000), `CLAIMS_RATE_LIMIT_MAX_PER_CLAIM` (30), `CLAIMS_RATE_LIMIT_MAX_PER_IP` (90), `CLAIMS_RATE_LIMIT_DISABLED=1` (debug only)
- Tests: burst → 429; fake clock past window → recovery; per-IP independent of claim key

### B. Possession gate (PD-T4)
- Mint **and** renew require prior successful `approve-access` (`delegation_claim.access_approved_at`)
- Without approve → **403** `ACCESS_NOT_APPROVED`
- Non-eligible outcomes (revoked/consumed/…) still return snapshot outcomes (not 403) once approved state is satisfied or when outcome short-circuits before the gate
- Renew continues after approve+mint; still rate-limited
- P2-010 tests updated to approve before mint; new negative possession cases

### C. Docs
- `services/cloud-api/README.md` claim section + env table
- OpenAPI additive 403/429 on claim paths
- This handoff + `evidence/test-runs/2026-09-17-p2-012-sec014-rate-limit/`
- **No G1 claim.** SEC-014 **not** closed by Backend alone.

## Files changed
- `services/cloud-api/src/util/claimsRateLimit.ts` (**new**)
- `services/cloud-api/src/util/errors.ts` (optional `headers` on `ApiError`)
- `services/cloud-api/src/routes/register.ts` (enforce limiter; propagate Retry-After)
- `services/cloud-api/src/services/claimPresentationService.ts` (possession gate)
- `services/cloud-api/test/claim-presentation-p2-010.test.ts` (approve-before-mint; 403 case)
- `services/cloud-api/test/claims-rate-limit-p2-012.test.ts` (**new**)
- `services/cloud-api/README.md`
- `packages/contracts/openapi/openapi.yaml` (additive 403/429)
- `evidence/handoffs/TASK-P2-012.md`
- `evidence/test-runs/2026-09-17-p2-012-sec014-rate-limit/*`

## How to run / exact verification
```bash
cd /workspace/rideguard-wt-backend-sec014-rl
npm install
npm run build -w @rideguard/domain
npm run build -w @rideguard/device-adapters
npm test
npm run typecheck -w @rideguard/cloud-api
node --import tsx --test \
  services/cloud-api/test/claim-presentation-p2-010.test.ts \
  services/cloud-api/test/claims-rate-limit-p2-012.test.ts
```

## Observed results
- domain build: **PASS**
- device-adapters build: **PASS**
- `npm test`: **PASS** — domain **24**, device-adapters **19**, cloud-api **77** (P2-010 suite 8 + P2-012 rate-limit 2 + possession 1)
- cloud-api typecheck: **PASS**
- focused claims tests: **11 pass / 0 fail**

## Negative evidence
- Burst resolve over `CLAIMS_RATE_LIMIT_MAX_PER_CLAIM` → 429 `RATE_LIMITED` + `Retry-After`; recover after fake clock advances past window
- Per-IP max trips across different claim tokens
- Mint/renew without `access_approved_at` → 403 `ACCESS_NOT_APPROVED`
- Approve → mint (`mockMint:false`) → renew rotates opaque

## Security residual (SEC-014 **not** closed)
1. **Parent client order residual:** integrated P2-011 `CloudClaimClient.resolveClaim` still **mints on resolve before approve-access**. With this Backend gate, that path returns **403** until Parent reorders to approve → mint (or auto-approve before mint). UI currently shows approve button *after* QR. Backend cannot close that client residual here.
2. AB-PD-11 leakage checklist vs live mint still Security/Parent.
3. In-process limiter is per-process (not shared across multi-instance / serverless replicas) — adequate for synthetic/local pilot posture; DB/Redis-backed shared limit is a future hardening if multi-replica deploy.
4. Claim token still in URL path (design residual from P2-010 re-check).
5. Staff synthetic Bearer = user id (SEC-003) unchanged.

**Explicit: no G1. No live SMS. Do not close SEC-014 from this handoff alone.**

## Rollback
- Revert branch tip; limiter + gate are additive (no migration).

## Next owner
- **RG Parent:** reorder live client to `approve-access` before `POST …/presentations` (resolve must not mint first).
- **RG Security:** re-check SEC-014 after Parent approve-before-mint + AB-PD-11 vs live mint; rate-limit/possession Backend residuals addressed here.
- **RG Coordinator:** integrate when green; **do not mark G1**; keep SEC-014 open until Security decision.

## Readiness stage
**simulated** — Backend rate-limit + possession gate green on synthetic fixture; SEC-014 remains **open** (Parent mint order + leakage checklist). **Not** live-school / G1 / Enhanced-live.
