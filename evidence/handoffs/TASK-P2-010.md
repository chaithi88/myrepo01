# Engineering handoff

Task ID and requirement IDs: **TASK-P2-010** / **SEC-014** — Public claim resolve + presentation mint/renew HTTP (opaque tokens, short TTL, renew invalidates prior)
Author and reviewer: RG Backend (implementer); reviewer: RG Security (SEC-014 re-check) / RG Coordinator / RG Parent (client flip off mock)
Repository branch and commit: `task/P2-010-backend-sec014-mint` — implementation commit = `git rev-parse HEAD` on this branch (parent main tip `1defa36c5bd3c257010e98a42b141074eedc3c26`)
Specification and contract revisions read: `docs/security/findings/SEC-014.md`; specs/05 + /09; design `delegate-qr.md`; Parent `apps/delegate-web` DTOs (`DelegatePassSnapshot`, `PresentationPayload`); OpenAPI `/qr-presentations/validate`; P2-004 validate/reserve/commit

## What is implemented
- **Public** claim HTTP (possession of opaque claim token; no staff Bearer):
  - `GET /v1/claims/:claimToken` — resolve snapshot; **presentation always null** until mint
  - `POST /v1/claims/:claimToken/approve-access` — possession step; minimized `childLabel` only after approve
  - `POST /v1/claims/:claimToken/presentations` — mint short-TTL QR (`mockMint: false`)
  - `POST /v1/claims/:claimToken/presentations/renew` — rotate; **prior opaque cannot validate**
- Persistence: `delegation_claim` (token **hash** only); presentations continue to store **nonce_hash** only; configurable TTL via `PRESENTATION_TTL_MS` (default 60s); renew bumps `key_version` and expires prior rows
- Seed: Oakridge Jordan claim plaintext `synth-claim-jordan` (Parent `DEMO_CLAIM_TOKENS.jordanLive`) bound to active P2-004 grant
- Outcomes: eligible / expired / revoked / consumed / wrong-window / unavailable / already-in-progress / invalid / denied
- Existing `POST /v1/qr-presentations/validate` unchanged (validate ≠ consume)
- OpenAPI additive claim paths + `DelegatePassSnapshot` schemas
- **No G1. No live SMS. No bay fields.**

## Role → operation map (new)
| Operation | Auth |
|-----------|------|
| GET claim / approve-access / mint / renew | **Public** — opaque claim token in path is the credential |
| POST qr-presentations/validate | `enhanced_verifier` \| `pickup_staff` (unchanged) |

## Files changed
- `database/schema.sql`, `database/sqlite/schema.sqlite.sql`, `database/migrations/0005_p2_010_delegation_claim.sql`
- `services/cloud-api/src/db/{ids,seed,pglite-store}.ts`
- `services/cloud-api/src/services/claimPresentationService.ts` (new)
- `services/cloud-api/src/routes/register.ts`
- `services/cloud-api/test/claim-presentation-p2-010.test.ts` (new)
- `services/cloud-api/README.md`
- `packages/contracts/openapi/openapi.yaml` (additive)
- `evidence/test-runs/2026-09-17-p2-010-sec014-mint/*`
- `evidence/handoffs/TASK-P2-010.md`

## Interfaces and migrations
- Migration `0005_p2_010_delegation_claim.sql` wired in PGlite `MIGRATION_FILES`
- OpenAPI additive under `/claims/{claimToken}*`; Architect still owns wholesale contract evolution

## How to run / exact verification
```bash
cd /workspace/rideguard-wt-backend-sec014
npm install
npm run build -w @rideguard/domain
npm run build -w @rideguard/device-adapters
npm test
npm run typecheck -w @rideguard/cloud-api
```

Smoke (after `npm start -w @rideguard/cloud-api`):
```bash
curl -s http://127.0.0.1:4000/v1/claims/synth-claim-jordan
curl -s -X POST http://127.0.0.1:4000/v1/claims/synth-claim-jordan/approve-access
curl -s -X POST -H 'Content-Type: application/json' -d '{}' \
  http://127.0.0.1:4000/v1/claims/synth-claim-jordan/presentations
```

## Observed results
- domain build: **PASS**
- device-adapters build: **PASS**
- `npm test`: **PASS** — domain **24**, device-adapters **19**, cloud-api **73** (includes 7 P2-010)
- cloud-api typecheck: **PASS**

## Negative evidence
- Unknown claim → `invalid`
- Revoked / consumed grant → cannot mint (`presentation: null`)
- Renew → prior opaque fails staff validate; new opaque validates
- Raw opaque never stored (hash-only assert)
- Staff validate still 401 without Bearer; public claim resolve works without Bearer
- Claim path has no student UUID / DOB

## Security residual (SEC-014 **not** closed by Backend alone)
Security still needs for SEC-014 close:
1. Independent re-check of AB-PD-05..07 / leakage checklist against these live routes (forwarding, renew replay, referer/analytics/SW — client side).
2. Confirm Parent flips off SYNTHETIC mock and does not put claim/presentation secrets in analytics or SW cache.
3. Rate-limit / brute-force posture on public claim resolve (not implemented here — residual).
4. Production IdP / real SMS out of scope (D09 / SEC-003).

**Explicit: no G1 claim. No live SMS.**

## Known limitations
- Resolve never returns an existing presentation (always null until mint) — Parent must call mint after resolve when leaving mock.
- Access step optional for mint (childLabel gated only) — matches Parent mock UX; possession-before-mint can be tightened later.
- Synthetic Bearer=user-id for staff validate remains (SEC-003).
- `already-in-progress` based on unexpired `release_reservation` without commit.

## Rollback
- Revert branch; migration additive (`IF NOT EXISTS`).

## Next owner
- **RG Security**: SEC-014 re-check vs leakage checklist + this evidence; do not close from Backend handoff alone.
- **RG Parent**: Point `delegate-web` cloud client at these routes; remove SYNTHETIC mint.
- **RG Coordinator**: integrate when Security green; **do not mark G1**.

## Readiness stage
**simulated** — claim/mint/renew green on synthetic fixture; **not** live-school / G1; SEC-014 remains **open** pending Security re-check.
