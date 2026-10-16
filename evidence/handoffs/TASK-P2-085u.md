# TASK-P2-085u — teacher-web live test guard
Branch task/P2-085u-teacher-live-test-guard · base 26cf35b (main tip) · impl 69a13b8. Local only.

## Change
- New test/liveTestGuard.ts `resolveLiveApiBase(raw)`: throws LiveTestGuardError if the URL is unset, empty or whitespace, not a valid URL, or not http(s). It also throws if the host (WHATWG URL parsing; localhost, 127.0.0.1, 0.0.0.0, ::1, case-insensitive) is loopback and the effective port is 4000 or 3002.
- test/integration-live.test.ts: `BASE = resolveLiveApiBase(process.env.NEXT_PUBLIC_API_BASE_URL)` at module load, so an invalid base fails the run loudly (exit 1). It also asserts that the API client's getApiBaseUrl() equals the guarded base, so the client can't silently use DEFAULT_API_BASE.
- **The runtime default was kept unchanged**: src/lib/api.ts DEFAULT_API_BASE = http://127.0.0.1:4000. The app itself uses it (all api.ts requests), not only tests, so per the rules it stays. The live test no longer reaches it.
- New test/live-test-guard.test.ts, added to the unit script.

## Checks
typecheck pass · unit 121/121 · build pass · live: unset, empty and :4000 → exit 1 with LiveTestGuardError · temp :4286 with an isolated DB → 13/13.
Evidence: evidence/test-runs/2026-10-16-p2-085u-teacher-live-test-guard/

## Other 4000 fallbacks found in apps/teacher-web (not changed)
- scripts/seed-standard-demo.ts:9 `NEXT_PUBLIC_API_BASE_URL ?? 'http://127.0.0.1:4000'`. This is a seed script, not a test, but it writes to the demo API by default. Recommend guarding it the same way.
- test/api-client.test.ts:43-45 asserts DEFAULT_API_BASE === http://127.0.0.1:4000. This is an assertion about the constant only; it makes no network call.
- README.md:23 documents the 4000 default.
- The other "4000" matches are UUID literals (…-4000-8000-…), not ports.

## Gap
- With a valid base but cloud-api unreachable, the live test still logs SKIP and passes. This was out of scope and is unchanged.
