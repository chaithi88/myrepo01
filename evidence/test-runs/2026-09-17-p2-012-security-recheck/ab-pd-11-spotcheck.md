# AB-PD-11 / PD-T6 leakage checklist — spot-check on tip `ff7335b` (P2-012 Security re-check)

Re-confirmed still true after P2-012 integrate (merge `1f5d785` / impl `68a5770`). No regression observed vs P2-011 follow-up.

| Control | Evidence on tip `ff7335b` | Result |
|---------|---------------------------|--------|
| Referrer-Policy: no-referrer | `apps/delegate-web/next.config.mjs` `/d/:path*` + global; layouts metadata/meta | **PASS** (code) |
| Cache-Control: no-store on `/d/*` | `next.config.mjs` | **PASS** (code) |
| Fetch `cache: 'no-store'` on claim/mint | `cloudClaimClient.ts` health/requestJson/validate | **PASS** (code) |
| No SW / no SW cache of active QR | `noServiceWorker.ts` forbid + unregister; unit suite | **PASS** (code + unit) |
| No analytics / ads scripts | `rg` no gtag/segment/plausible/facebook in delegate-web app sources | **PASS** (code review) |
| Screenshot / forward guidance | Default instructions + pass UX copy | **PASS** (UX copy) |
| Secrets not in document title | `/d/[token]/layout.tsx` title `RideGuard Pickup Pass` | **PASS** (code) |
| Error UI redaction | `sanitizeErrorMessage` (SEC-015 overlap) | **PASS** (code) |
| Default client live mint | `createDelegateApi('cloud'|'auto'+health)` → `CloudClaimClient` | **PASS** (probe + unit) |
| CSP header | Still absent in `next.config.mjs` | **PARTIAL** soft residual |
| Browser header assert E2E | Not run | **not-run** |

**Note:** `CloudClaimClient.resolveClaim` still mints on eligible resolve **before** `approve-access`. With P2-012 possession gate, that mint returns **403 ACCESS_NOT_APPROVED** until Parent reorders approve→mint. Backend abuse control is enforced; client order is a Parent residual (fail-closed).
