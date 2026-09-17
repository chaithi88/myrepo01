# P2-010 / SEC-014 independent Security re-check — SUMMARY

**Date:** 2026-09-17 (America/Chicago)
**Reviewer:** RG Security
**Branch:** `task/P2-010-security-sec014-recheck`
**Audited tip:** `2ea2f5f` (merge `b156ef1` / impl `780e89c`)
**Decision:** **KEEP OPEN** SEC-014 (severity remains **high**)

## Independent commands + results

```bash
cd /workspace/rideguard-wt-security-sec014
npm install
npm run build -w @rideguard/domain          # PASS
npm run build -w @rideguard/device-adapters # PASS
npm test                                    # domain 24 + device-adapters 19 + cloud-api 73 PASS
npm run typecheck -w @rideguard/cloud-api   # PASS
node --import tsx --test services/cloud-api/test/claim-presentation-p2-010.test.ts  # 7/7 PASS
node --test tests/security/parent-delegate-authz.mjs  # 8/8 PASS (incl AB-PD-05..07)
```

## Backend behaviors verified (synthetic)

| # | Behavior | Result |
|---|----------|--------|
| 1 | Public claim resolve (opaque possession; no Bearer) | PASS |
| 2 | approve-access → minimized childLabel only | PASS |
| 3 | mint/renew; renew invalidates prior opaque | PASS |
| 4 | Hash-only storage (claim `token_hash`, presentation `nonce_hash`) | PASS |
| 5 | validate ≠ consume (2× validate; grant stays active; SEC-002 still closed independently) | PASS |

## Blockers keeping SEC-014 open

1. **Client leakage residual (Parent P2-011):** `apps/delegate-web` still routes claim/mint/renew through SYNTHETIC `MockClaimClient` / `CloudHybridClient` mock path — not live `/v1/claims/*` mint. AB-PD-11 referer/SW/analytics against live cloud mint **not-run** end-to-end.
2. **Rate-limit residual (Backend):** No rate-limit / brute-force posture on public `GET/POST /v1/claims/:claimToken*`.
3. **Possession-before-mint optional:** `approve-access` not required before mint (childLabel gate only) — weaker than PD-T4 “possession/identity step before mint”.

**Not claimed:** G1, Enhanced-live, production, live SMS.

Artifacts: this directory + `docs/security/evidence/p2-010-sec014-recheck/` + handoff `evidence/handoffs/TASK-P2-010-security-recheck.md`
