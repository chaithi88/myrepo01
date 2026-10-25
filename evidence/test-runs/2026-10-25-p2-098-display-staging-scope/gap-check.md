# P2-098 gap check (verified 2026-10-25, worktree base ab75ae7)

| Item | Finding | Source |
|---|---|---|
| apps/display | Scaffold only (README "Scaffold directory..."); no source, no package.json before this task | `git show ab75ae7:apps/display/README.md` |
| Display role | Not in `Roles`; not in `LIVE_SESSION_READ_ROLES` (staff only) | services/cloud-api (read only) |
| Display credential | No display user in seed ids; signed token for unseeded subject → 401 UNAUTHENTICATED | ids.ts; live run |
| Display endpoint | None in OpenAPI (63 paths, no `display`, no `display_account`) | packages/contracts/openapi/openapi.yaml |
| Access matrix | `display_account,read_limited_staging,assigned_display,yes,specified-not-built,no mutations / minimal PII` | docs/security/access-matrix.csv |
| Acceptance | PRD-006.4 Unverified | RG016_ACCEPTANCE_MATRIX.md |

## Spec requirements (PRD-006.4 / spec 08 / 18 / 13)
- Dedicated read-only display account scoped to location/class with allowed fields — NOT BUILT.
- Show called students, safe staging instructions, connection freshness — no UI; server exposes freshness (generatedAt/serverTime/recommendedStaleAfterMs=10000, ETag, no-store) and SSE heartbeat.
- No full-school photo grids; minimal PII — snapshot has no names/photos/contact keys, but no display projection exists.
- Screen clearing after dismissal, authenticated reconnect, kiosk navigation lock — NOT BUILT.
- T16 stale display — not testable in a UI; only the client-side classification helper is tested.
- Transport-level ack only, never "physically prepared" — no display mutation exists to test.
