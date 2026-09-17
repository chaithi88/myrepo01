# TASK-P2-011 delegate live mint — test run 2026-09-17 (CT)

## Default path (must be live when cloud-api up)

`NEXT_PUBLIC_API_MODE=auto` (default) or `cloud` → `CloudClaimClient`:

| Call | Endpoint |
|------|----------|
| resolve (+ auto-mint if eligible) | `GET /v1/claims/:claimToken` then `POST …/presentations` |
| approve | `POST /v1/claims/:claimToken/approve-access` |
| renew | `POST /v1/claims/:claimToken/presentations/renew` |
| validate smoke | `POST /v1/qr-presentations/validate` (≠ consume) |

SYNTHETIC `MockClaimClient` **only** when `NEXT_PUBLIC_API_MODE=synthetic` or auto health fails.

## Results

| Check | Result |
|-------|--------|
| Unit tests (`npm test -w @rideguard/delegate-web`) | **PASS** 22 |
| Typecheck / Next build | **PASS** |
| Live curl resolve/approve/mint/renew on `:4011` | **PASS** (`mockMint: false`) |
| Renew → prior opaque `QR_EXPIRED`; new validates; `consumed: false` | **PASS** |
| `CloudClaimClient` live smoke (`09-client-smoke.txt`) | **LIVE_SMOKE_OK** |
| Unknown claim → `invalid` | **PASS** |

## Artifacts

`01-health.json` … `11-unit-tests.txt`, this SUMMARY.

## SEC-014

Finding remains **OPEN** — live mint flip is Parent scope; Security still owns AB-PD-11 / leakage re-check vs live mint. Do not close from this handoff alone.
