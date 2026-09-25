# AUTH notes — TASK-P2-021 Playwright + mint helpers

Date (America/Chicago): 2026-09-25 ~16:30 CDT  
Worktree: `/workspace/rideguard-wt-qa-p2021`  
Branch: `task/P2-021-integrated-qa`

## Default (gate / harness)

- Product default: `AUTH_MODE=signed-synthetic` (omit env; see `getAuthMode()`).
- QA `tests/acceptance/helpers.ts` `headers()` / `inject()` mint HS256 Bearer via
  `mintSyntheticToken(actorId)` imported from
  `services/cloud-api/src/auth/syntheticToken.ts`
  (same approach as `services/cloud-api/test/helpers/authHeaders.ts`).
- Preserves `x-school-id`, `Idempotency-Key`, `x-session-id`, and extra headers.
- `tests/acceptance/parent-enhanced/helpers.ts` re-exports inject/headers from `../helpers.ts`.

## Emergency only

```bash
AUTH_MODE=legacy-user-id   # accepts raw app_user.id Bearer — LOCAL DEBUG ONLY
```

Do **not** use legacy for gate runs, Playwright, or Coordinator ping evidence.
