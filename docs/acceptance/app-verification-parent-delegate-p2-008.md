# App verification notes — Parent / Delegate / Teacher Enhanced (TASK-P2-008)

Owner: RG QA. Synthetic Oakridge/Pinecrest only.  
Stage: **simulated**. **G1 not complete. M2 Enhanced not claimed complete.**  
Date: 2026-09-17 (America/Chicago).

## Purpose

Scripted API + documented UI steps for Parent Enhanced acceptance after P2-004/005/006/010/011/012/013. Prefer API harness evidence. Do not fabricate screenshots or browser automation results.

## What WAS automated (this task)

| Area | Method | Suite / command | Result recorded under |
|------|--------|-----------------|------------------------|
| T17–T23 protocol (wrong-school, window, expiry, rotate, consume-once, revoke races) | cloud-api Fastify inject | `tests/acceptance/parent-enhanced/t17-t23-protocol.test.ts` | `evidence/test-runs/2026-09-17-p2-008-qa-parent-acceptance/` |
| P2-007 priority negatives + approve-before-mint + validate→reserve→commit | same harness | `tests/acceptance/parent-enhanced/priority-negatives.test.ts` | same |
| AB-PD-01..08 security model re-run | node:test model fixture | `tests/security/parent-delegate-authz.mjs` | same |

## What WAS NOT browser-automated

| Area | Status | Notes |
|------|--------|-------|
| Playwright / Cypress parent-web Today UI | **not-run** | Documented steps only |
| Playwright delegate-web live mint / QR display | **not-run** | Approve-before-mint order verified via API only |
| Playwright Teacher Enhanced verifier UI | **not-run** | Chip semantics covered by Teacher unit tests (supporting, non-authoritative) |
| Visual regression / screenshot capture | **not-run** | Do not invent screenshots |
| Referer / service-worker / analytics token leakage (AB-PD-11) | **not-run** | Needs browser header + network assert |
| CSRF cookie session (AB-PD-12) | **not-run** | SEC-016 |
| Physical hardware / live SMS | **not-run** | Synthetic only |
| Postgres multi-connection races | **not-run** | SQLite inject harness |

## Supporting unit / smoke (optional, non-authoritative for G1/M2)

```bash
npm test -w @rideguard/cloud-api   # includes P2-004 / P2-010 / P2-012 suites
npm test -w @rideguard/teacher-web
# optional local UI (not evidence of browser automation):
# npm run start:parent-web / delegate-web / start:teacher with CLOUD_API_URL
```

## Scripted API journey (Parent Enhanced)

Use synthetic IDs from `services/cloud-api/src/db/ids.ts`.

### Preconditions

1. `npm run build` (domain, device-adapters, edge, cloud-api).
2. Harness: `node --import tsx --test tests/acceptance/parent-enhanced/*.test.ts`  
   OR start API: `npm start -w @rideguard/cloud-api` → `http://127.0.0.1:4000`.
3. Auth: Guardian `Bearer <userOakGuardianAvery>` + `X-School-Id: <schoolOak>`; staff verifier/RCC similarly; mutations need `Idempotency-Key`.
4. Public claim routes: **no** staff Bearer; mint requires prior `approve-access`.

### Journey A — Parent Today isolation

1. GET `/v1/parent/today?schoolDate=2026-09-17` as Avery → Quinn children only.
2. GET same as Pine guardian with Oak header → `CROSS_SCHOOL_DENIED`.
3. GET `/v1/relationships` as Avery → no Alice/Carol.

### Journey B — Delegate claim mint (approve-before-mint)

1. GET `/v1/claims/synth-claim-jordan` → `eligible`, `presentation: null`, `accessApproved: false`.
2. POST mint **without** approve → `403 ACCESS_NOT_APPROVED`.
3. POST `/v1/claims/.../approve-access` → minimized `childLabel` only.
4. POST presentations → opaque token; renew → prior opaque fails staff validate.

### Journey C — Teacher Enhanced staff path

1. POST `/v1/qr-presentations/validate` with opaque → `valid:true`, `consumed:false`; **no** `driverPersonId` in response (forwarded QR ≠ identity).
2. POST reserve-release as pickup_staff → `reservationId`, `releaseCommitId: null`.
3. POST commit-consumption → durable `releaseCommitId`; grant `consumed`.
4. Second reserve → `ALREADY_CONSUMED`.
5. UI (manual): Teacher Enhanced panel shows separate chips for QR validated vs driver verified; do not mark driver verified solely from QR validate.

### Journey D — Negatives

1. Wrong-school validate → `WRONG_SCOPE`.
2. Expired presentation → `QR_EXPIRED`.
3. Revoke-before-commit → `GRANT_REVOKED`.
4. Commit-before-revoke → `already_committed` + `staffAlertRecommended`.

## Explicit claims

- **G1 not complete.**
- **M2 Enhanced not claimed complete.**
- Stage supported by evidence: **simulated**.
