# TASK-P2-012 test-run summary

Date: 2026-09-17 (America/Chicago)
Branch: `task/P2-012-backend-claims-rate-limit`
Parent main: `5f427c90e05c64385d0455e0c434d9ab85d325c3`

## Commands
```bash
npm install
npm run build -w @rideguard/domain
npm run build -w @rideguard/device-adapters
npm test
npm run typecheck -w @rideguard/cloud-api
node --import tsx --test \
  services/cloud-api/test/claim-presentation-p2-010.test.ts \
  services/cloud-api/test/claims-rate-limit-p2-012.test.ts
```

## Results
| Step | Result |
|------|--------|
| domain build | PASS |
| device-adapters build | PASS |
| npm test domain | 24 pass / 0 fail |
| npm test device-adapters | 19 pass / 0 fail |
| npm test cloud-api | 77 pass / 0 fail |
| cloud-api typecheck | PASS |
| focused P2-010 + P2-012 | 11 pass / 0 fail |

Artifacts: `npm-test.log`, `focused-claims.test.log`

## Proven
- Burst → 429 `RATE_LIMITED` + Retry-After; recovery after window (fake clock)
- Per-IP limit independent of claim key
- Mint/renew without approve → 403 `ACCESS_NOT_APPROVED`
- Approve → mint → renew OK

## Not claimed
G1, live-school, Enhanced-live, SEC-014 closed.
