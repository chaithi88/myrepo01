# AB-PD-11 / PD-T6 leakage checklist vs **live** CloudClaimClient mint (tip 5f427c9)

| Control | Evidence | Result |
|---------|----------|--------|
| Referrer-Policy: no-referrer | `next.config.mjs` `/d/:path*` + global; `layout.tsx` meta + metadata.referrer; `/d/[token]/layout.tsx` referrer | **PASS** (code) |
| Cache-Control: no-store on token routes | `next.config.mjs` `/d/:path*` `no-store, no-cache, must-revalidate, private` | **PASS** (code) |
| Fetch cache: no-store for claim/mint | `cloudClaimClient.ts` health/requestJson/validate use `cache: 'no-store'` | **PASS** (code) |
| No service worker / no SW cache of active QR | `SERVICE_WORKER_FORBIDDEN`; `ensureNoServiceWorker` unregister-only; `NoServiceWorker` mounted on pass view; unit `noServiceWorker.test.ts` | **PASS** (code + unit) |
| No analytics / ads scripts | Root layout body has no third-party scripts; README + page copy; rg finds no gtag/segment/plausible | **PASS** (code review) |
| Screenshot / forward guidance | Default instructions + footer: do not forward/screenshot; screenshot-after-expiry must not remain scannable | **PASS** (UX copy; TTL enforced server-side) |
| Secrets not in document title | `/d/[token]/layout.tsx` title `RideGuard Pickup Pass` — no student name/token | **PASS** (code) |
| Error UI redaction (SEC-015 overlap) | `sanitizeErrorMessage` redacts Bearer / synth-claim / opaque-ish | **PASS** (code; related SEC-015) |
| CSP | No Content-Security-Policy header in next.config | **PARTIAL** — soft residual (no third-party scripts observed; CSP still recommended) |
| End-to-end browser header assert | Not run (synthetic code+unit+live client smoke only) | **not-run** (browser) |

**Live mint path exercised:** `live-smoke-p2-011.ts` vs `http://127.0.0.1:4011` → LIVE_SMOKE_OK (`mockMint=false`, renew rotate, validate≠consume).
