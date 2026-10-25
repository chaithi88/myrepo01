# apps/display

**Status (TASK-P2-098, 2026-10-25): NOT BUILT.** This directory is still the M0 scaffold. There is no
display application, no display account role on the server, and no display-scoped endpoint.
PRD-006.4 ("Indoor displays show scoped staging information") is **blocked** on those, not on this app alone.

What is here:
- `test/scope.ts` — pure helpers that check a staging payload is scoped to one school + session,
  contains no forbidden student PII keys, and classify freshness from the server's freshness fields.
- `test/display-gap.test.ts` — pins the current gaps (no app source, no `display_account` role,
  no display path in OpenAPI, access matrix says `specified-not-built`). These fail when the gap
  closes, so whoever builds the display must replace them with real display tests.
- `test/integration-display-scope.test.ts` — live run against a throwaway cloud-api (temp port,
  isolated DB; never :4000/:3002) proving the server data a display would consume is scoped
  (Oak session A vs Oak session B vs Pine), and that no display credential exists.

Run (from repo root):
```
npm test -w @rideguard/display
npm run typecheck -w @rideguard/display
DISPLAY_LIVE_API_BASE_URL=http://127.0.0.1:<temp-port> npm run test:integration -w @rideguard/display
```
See `evidence/handoffs/TASK-P2-098.md` for what a real display needs (spec 08 "Indoor displays").
