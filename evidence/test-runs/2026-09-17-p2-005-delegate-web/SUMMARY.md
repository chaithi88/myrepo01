# TASK-P2-005 delegate-web test run — 2026-09-17 (CT)

## Commands observed

```bash
cd /workspace/rideguard-wt-delegate
npm install
npm run build -w @rideguard/ui
npm run typecheck -w @rideguard/delegate-web   # PASS → typecheck.txt
npm test -w @rideguard/delegate-web            # PASS 14/14 → test.txt
npm run build -w @rideguard/delegate-web       # PASS Next 16.3.5 → build.txt
npm start -w @rideguard/cloud-api              # :4000 (this worktree; replaced stale parent-wt API)
npm run start -w @rideguard/delegate-web       # :3004
```

## Results

| Check | Result |
|-------|--------|
| typecheck | PASS |
| unit tests | PASS — 14 tests / 0 fail |
| next build | PASS |
| live GET /health | PASS |
| live GET /v1/delegations/:id (Avery/Jordan) | HTTP 200 state=active |
| live POST /v1/qr-presentations/validate ×2 | HTTP 200 valid; grant remains active (validation ≠ consumption) |
| HTTP /d/synth-claim-jordan | 200; Referrer-Policy no-referrer; Cache-Control no-store; data-sw-forbidden |
| Browser E2E hydrate/QR render | not run this turn (client markers present in HTML shell) |

## Artifacts

- `typecheck.txt`, `test.txt`, `build.txt`
- `live-api-smoke.txt`, `delegate-web-http-smoke.txt`
- this SUMMARY

## Notes

- Claim/mint/renew remain labeled SYNTHETIC mock (Backend gap).
- Did not call reserve/commit from delegate UI (P2-006).
