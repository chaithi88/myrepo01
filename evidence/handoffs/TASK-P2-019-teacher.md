# Engineering handoff

Task ID and requirement IDs: **TASK-P2-019b** / **SEC-003** (client follow-up) — Teacher-web signed synthetic token clients (post P2-018)
Author and reviewer: RG Teacher (implementer); reviewer: RG Coordinator / RG Security (SEC-003 close ownership unchanged)
Repository branch and commit: `task/P2-019-teacher-signed-token-clients` — implementation `a6b8e0149dbc6f140dd299fe682a5c3bb940ced4`; base `3c7ce5d` (main tip)
Specification and contract revisions read: `evidence/handoffs/TASK-P2-018.md`; `services/cloud-api/README.md` (synthetic auth); `services/cloud-api/src/auth/syntheticToken.ts`

## What is implemented
- Teacher-web `ActorAuth` / `ActorSession` carry `accessToken` (signed HS256 JWT) + `actorId`/`schoolId` for UI
- `apiRequest` sends `Authorization: Bearer ${accessToken}` — **never** raw `app_user.id`
- Browser + Node LOCAL DEMO mint: `apps/teacher-web/src/lib/mintDemoToken.ts` mirrors cloud-api algorithm with documented insecure default secret / aud / ttl (must match `SYNTHETIC_AUTH_*`)
- Sign-in (`page.tsx`) mints on actor select; `StaffProvider` remints on legacy session restore
- `authFromSession` helper used by classroom / pickup / EnhancedVerifierPanel / StaffProvider
- Seed + integration helpers mint tokens; unit tests assert Bearer ≠ raw actorId
- Live negative: raw Bearer → `UNSIGNED_TOKEN_REJECTED`; signed → `/v1/me` 200
- Script: `npm run mint-demo-tokens -w @rideguard/teacher-web` (+ README documents cloud-api `mint-token` CLI)
- **display**: scaffold only (`apps/display/README.md`) — **N/A**, no auth client code

### Explicit non-claims
- **Does NOT close SEC-003** for networked/pilot (Security re-check + residual policy).
- **No G1.** No production OIDC/MFA/SAML. ADR-006 remains proposed.
- Simulated local readiness only. Prefer mint over `AUTH_MODE=legacy-user-id`.

## Files changed
- `apps/teacher-web/src/lib/mintDemoToken.ts` (new)
- `apps/teacher-web/src/lib/api.ts`, `types.ts`
- `apps/teacher-web/src/app/page.tsx`, `classroom/page.tsx`, `pickup/page.tsx`
- `apps/teacher-web/src/components/StaffProvider.tsx`, `EnhancedVerifierPanel.tsx`
- `apps/teacher-web/scripts/seed-standard-demo.ts`, `scripts/mint-demo-tokens.ts` (new)
- `apps/teacher-web/test/api-client.test.ts`, `enhanced-verification.test.ts`, `integration-live.test.ts`
- `apps/teacher-web/README.md`, `package.json`
- `evidence/handoffs/TASK-P2-019-teacher.md`, `evidence/test-runs/2026-09-25-p2-019-teacher-signed-tokens/`

## How to run / exact verification
```bash
cd /workspace/rideguard-wt-teacher-p2019
git rev-parse HEAD
npm install
# cloud-api must be up with default AUTH_MODE=signed-synthetic
npm run typecheck -w @rideguard/teacher-web
npm test -w @rideguard/teacher-web
npm run test:integration -w @rideguard/teacher-web
npm run build -w @rideguard/teacher-web
npm run mint-demo-tokens -w @rideguard/teacher-web
```

## Observed results (2026-09-25 CT)
| Check | Result |
|-------|--------|
| typecheck | PASS |
| unit tests | PASS (18) |
| integration Standard + Enhanced | PASS (6) incl. raw Bearer reject |
| next build | PASS |
| mint-demo-tokens | PASS (3-segment JWTs) |
| curl raw vs signed | 401 UNSIGNED_TOKEN_REJECTED / 200 `/v1/me` |
| display auth | N/A (scaffold) |

Evidence: `evidence/test-runs/2026-09-25-p2-019-teacher-signed-tokens/`

## How auth mint works
1. **UI sign-in**: `mintDemoToken(actorId)` → store `accessToken` on `ActorSession` → all API calls use Bearer JWT
2. **Tests/scripts (Node)**: same `mintDemoToken` (Web Crypto / node crypto); optional `npm run mint-token -w @rideguard/cloud-api`
3. **Secret**: default `rideguard-local-insecure-synthetic-hmac-do-not-use-networked` — LOCAL DEMO ONLY; must match cloud-api `SYNTHETIC_AUTH_HMAC_SECRET`

## Residuals / blockers for Coordinator
1. SEC-003 remains **open** — Security owns close; this task is client local hardening only.
2. Other clients (parent/edge/RCC) may still send raw Bearer until their P2-019 follow-ups.
3. Do **not** mark G1; do **not** set networked/pilot readiness from this handoff.
4. display scaffold — no work.

## Rollback
- Revert branch commit(s); temporary local emergency: cloud-api `AUTH_MODE=legacy-user-id` (labeled insecure).

## Next owner
- **RG Coordinator**: integrate when ready; stamp board; do not close SEC-003 / G1 from this alone.
- **RG Security**: SEC-003 re-check remains independent.
- Sibling apps: mint signed tokens similarly.

## Readiness stage
**simulated** — local teacher-web ↔ cloud-api signed-synthetic green; **not** networked/pilot / G1; SEC-003 remains **open**.
