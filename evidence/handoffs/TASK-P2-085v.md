# TASK-P2-085v — teacher-web seed guard + live test fails on unreachable API
Branch task/P2-085v-teacher-seed-guard · base 5c11eab · impl afef1ed. Local only; cloud-api untouched; the seed script was never run against the demo.

## Changes
- **src/lib/apiTargetGuard.ts (new, shared, pure, not used by the app runtime):**
  - resolveApiTarget(): WHATWG URL parse. Refuses unset, empty, invalid and non-http targets, and :4000/:3002 on localhost, 127.0.0.1, 0.0.0.0 or ::1 unless allowDemo is set.
  - resolveSeedTarget(env, argv): takes `--base-url=<url>` / `--base-url <url>` (wins) or NEXT_PUBLIC_API_BASE_URL. Demo opt-in is RIDEGUARD_ALLOW_DEMO_SEED=1 (exactly "1") or `--allow-demo-seed`.
  - assertApiReachable(): GET /health. Throws ApiUnreachableError on connection refused, timeout (3s), non-2xx, non-JSON, or ok!==true.
- **test/liveTestGuard.ts:** now a thin wrapper over the shared guard. P2-085u behaviour and messages are unchanged.
- **scripts/seed-standard-demo.ts:** the 4000 fallback is removed. The target is resolved at module load, before any fetch. Refusal prints the error and exits with code 2. Opt-in prints a warning.
- **test/integration-live.test.ts:** the before hook awaits assertApiReachable(BASE) and asserts health ok, so an unreachable API fails every test (exit 1). The "skips cleanly when API is down" test is replaced by a reachability assertion.
- **README.md:23:** documents no fallback for tests and the seed script, the opt-in, and that the app runtime default stays at 4000.
- **test/seed-guard.test.ts (new):**
  - no URL fails; demo :4000/:3002 on each loopback form fails without the flag; non-"1" values don't opt in; the env or flag opt-in allows the demo (logic only); a temp port passes; --base-url beats env.
  - Reachability: connection refused on an unused port; stubbed timeout, 500, ok:false and HTML responses.
  - A subprocess runs integration-live.test.ts against an unused port and asserts a non-zero exit, no SKIP and 0 passes.

## Checks
typecheck pass · unit 137/137 · build pass · live against unused :46383 → exit 1 (0/13) · live against temp :4289 → 13/13 · seed against temp :4289 → exit 0 · seed with no URL / demo :4000 (env) / demo :3002 (flag) → exit 2, with zero network attempts under the trap probe.
Evidence: evidence/test-runs/2026-10-16-p2-085v-teacher-seed-guard/

## Gaps
- The app runtime default DEFAULT_API_BASE=http://127.0.0.1:4000 (src/lib/api.ts) is kept because the app uses it; test/api-client.test.ts still asserts the constant (no network).
- The opt-in path against a real demo was not exercised, by design.
- In the live test, each `if (!apiUp) return;` guard is now dead code (left in place to keep the diff small).
- The seed script's guard runs at import time, so it is tested through resolveSeedTarget and the CLI runs above, not by importing the script.
