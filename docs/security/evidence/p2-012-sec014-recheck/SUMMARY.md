# TASK-P2-012 Security re-check — test-run summary

Date: **2026-09-17 ~15:28 CDT** (America/Chicago)
Branch: `task/P2-012-security-sec014-recheck`
Audited tip: `ff7335b` (mark) / merge `1f5d785` / impl `68a5770`
Reviewer: RG Security (independent of Backend implementer)

## Commands
```bash
cd /workspace/rideguard-wt-security-sec014-final
npm install
npm run build -w @rideguard/domain
npm run build -w @rideguard/device-adapters
npm run build -w @rideguard/ui
npm test
npm run typecheck -w @rideguard/cloud-api
npm run typecheck -w @rideguard/delegate-web
npm test -w @rideguard/delegate-web
node --import tsx --test \
  services/cloud-api/test/claim-presentation-p2-010.test.ts \
  services/cloud-api/test/claims-rate-limit-p2-012.test.ts
node --test tests/security/parent-delegate-authz.mjs
node --import tsx /tmp/probe-sec014-behaviors.mts   # artifact: probe-sec014-behaviors.json
```

## Results
| Step | Result |
|------|--------|
| domain build | **PASS** |
| device-adapters build | **PASS** |
| ui build | **PASS** |
| npm test domain | **24 pass / 0 fail** |
| npm test device-adapters | **19 pass / 0 fail** |
| npm test cloud-api | **77 pass / 0 fail** (P2-010 + P2-012 suites included) |
| cloud-api typecheck | **PASS** |
| delegate-web typecheck | **PASS** |
| delegate-web unit | **22 pass / 0 fail** |
| focused P2-010 + P2-012 | **11 pass / 0 fail** |
| AB-PD fixtures | **8 pass / 0 fail** |
| Independent probe (429 + 403 + approve→mint + live client) | **PASS** (`overall: PASS`) |

## Proven (hard blockers)
1. Public claim burst → **429** `RATE_LIMITED` + **Retry-After**; recovers after window
2. Mint/renew without prior `approve-access` → **403** `ACCESS_NOT_APPROVED`
3. Approve → mint (`mockMint:false`) → renew rotates opaque
4. P2-011 live `CloudClaimClient` default + AB-PD-11 controls still true on this tip (spot-check)

## Decision input
Hard blockers cleared with evidence → **CLOSE SEC-014** (see handoff). Claim-in-URL accepted residual. No G1.

Artifacts: this directory + `docs/security/evidence/p2-012-sec014-recheck/`
