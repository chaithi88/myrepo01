# TASK-P2-098 — Indoor display staging scope (RG-016, PRD-006.4)

**Status:** DONE (tests + evidence). Feature itself BLOCKED — no ETA from this task; needs server display-account + display projection work (cloud-api, out of scope) and a display app (M3 per spec 16).

**PRD-006.4 verdict: BLOCKED** (server-side data scoping partially evidenced; no display exists to evidence).

## Branch / SHAs
- Branch `task/P2-098-display-staging-scope`, worktree `/workspace/rideguard-wt-display-p2098`
- Base (main tip) `ab75ae7`; tests commit `eae7359`; evidence commit: see `git log` (this file's commit)
- Not pushed, not merged. package-lock.json unchanged. services/cloud-api not edited.

## What apps/display actually is
A scaffold: one README ("Scaffold directory..."). No source, UI, routes, API client, auth or package. This task added only package.json, tsconfig.json, test/ and an honest README. `build` is a no-op that says so.

## Checks
| Check | Result |
|---|---|
| typecheck (`@rideguard/display`) | pass |
| unit (`npm test -w @rideguard/display`) | 22/22 |
| build | no-op (no app source) — exit 0 |
| live integration, throwaway API 127.0.0.1:4298, isolated DB | 11/11 |
| cleanup | port 4298 killed, /tmp/p2098-db removed; 3002/4000 never touched |

## What the live run proves (staff stand-in credentials, signed synthetic JWTs)
- Oak session A snapshot: only A rows (0 scope violations), only Alice staged (`staging_requested`); no Bob (Oak B), no Carol / Pine ids.
- Oak session B snapshot: only Bob. `/v1/dismissals` and `/v1/visits?sessionId=A`: scoped to A.
- Pine RCC → Oak A: 404 SESSION_NOT_FOUND (no leak); with Oak header 403 CROSS_SCHOOL_DENIED. Oak → Pine session 404. Pine's own session shows only Carol.
- SSE `/events` for A: hello, snapshot (scoped to A), ping ×4 heartbeat.
- Freshness: generatedAt/serverTime/recommendedStaleAfterMs=10000, Cache-Control no-store, ETag → 304. Classified fresh, then stale after 10 s (client helper).
- Disconnected: an unreachable API classifies as `disconnected` (client helper only; no UI).
- PII: no name/photo/contact/guardian/custody/medical/plate keys in snapshot A.
- Oak classroom_staff snapshot: classroomScope `{mode:"assigned", classroomId:"room-101"}`, within A.
- No display credential: signed token for unseeded subject → 401 UNAUTHENTICATED; guardian → 403 ROLE_DENIED; raw user-id Bearer → 401 UNSIGNED_TOKEN_REJECTED.

## Unit / gap pins (fail if reality changes, so the verdict must be revisited)
apps/display contents exactly the scaffold+tests; no display role in Roles; LIVE_SESSION_READ_ROLES staff-only; OpenAPI (63 paths) has no display path or display_account; access-matrix row says `specified-not-built`; no display id in seed. Plus scope/PII/freshness/SSE helper tests and the live-URL guard (refuses unset, :3002/:4000 loopback, non-http).

## Defects found / fixed
None fixed; there is no display code. Findings are gaps, not defects (below).

## Gaps (server gaps reported, not fixed)
1. **No display app**: no UI for called students, staging instructions or a freshness banner.
2. **No `display_account` role or credential** (server Roles, seed, auth). The only way to read staging data today is a staff role that also has mutation rights. That violates "read-only, no mutations".
3. **No display-scoped projection endpoint.** The snapshot over-exposes fields a display does not need: visit `familyId`, `vehicleId`, `disassociation`, `releaseCommitId`, `laneId` and versions. Allowed display fields are not defined anywhere.
4. **No display assignment to location/class.** classroomScope exists for staff only.
5. **Called-student label**: the snapshot carries only `studentId` and no display-safe name or initials. The spec's "show called students" needs a policy-approved label field.
6. **Not built**: screen clearing after dismissal, authenticated reconnect, kiosk navigation lock, transport-level delivery ack. T16 stale display can't be tested end to end.

## What is needed to unblock
- In cloud-api (separate task): add a `display_account` role and a seeded synthetic display user bound to school + location/class. Add a read-only `GET /v1/displays/{displayId}/staging` (or a session-scoped equivalent), plus SSE, returning an allowlisted projection: studentLabel per policy, state, classroomId, freshness. Make every mutation return 403 for this role. Update OpenAPI and the access matrix.
- In apps/display (M3): a kiosk UI on that endpoint with a stale/disconnected banner, clear-after-dismissal and reconnect auth. Then flip the gap pins and point the existing scope/PII/freshness assertions at the display endpoint.

## Evidence
- `evidence/test-runs/2026-10-25-p2-098-display-staging-scope/` (README, gap-check.md, typecheck/unit/build/live logs, throwaway-api.log, cleanup.txt)
