# Engineering handoff

Task ID and requirement IDs: **TASK-P2-025** (parent-mobile SEC-016 Bearer residual) and optional **TASK-P2-026** polish included on the same branch
Author and reviewer: RG Parent (implementer); reviewer: RG Coordinator; Security re-check after integrate
Repository branch and commit: `task/P2-025-parent-mobile-bearer`
- Parent tip (base): `bdc8122d2974764ab7aaae887916b17acb36594d` — Board: queue P2-025 parent-mobile residual wave (docs-only stamp after `37cd457`)
- P2-025 implementation: `9f60aa3d3c45e0bc7f7a5a82767f80392d73e468`
- P2-026 polish: `e6b0222b3b0b6af18cad76873707330b63c9d977`
- First docs commit: `086837838d20609868589da123a26472400bd3fa`
- **Integrate tip:** `git rev-parse HEAD` on `task/P2-025-parent-mobile-bearer` (evidence correction sits on `0868378`)
Worktree (local only, no push): `/workspace/rideguard-wt-parent-mobile-p2025`
Specification read: Coordinator assignment P2-025/P2-026; parent-web `sessionStore` + `CloudGuardianApi` (`resolveLocalSyntheticBearer`); `packages/api-client` mint helper; P2-020 handoff polish note

## What is implemented

### P2-025 parent-mobile (required)
- Local demo session stores **actor id + school id only** (`ACTOR_KEY` / `SCHOOL_KEY`), label `local-demo-signed-synthetic`.
- **No raw `bearerToken` and no long-lived JWT** in `MemoryTokenStore` or `SecureStoreTokenStore`. AsyncStorage is not used.
- Legacy key `rideguard.parent.localDemoBearer` is **deleted** on set and clear and is never written. A leftover bearer key alone does not restore a session.
- `fetchParentToday` mints a signed synthetic Bearer **per request** via `localSyntheticBearer` → `@rideguard/api-client` `resolveLocalSyntheticBearer` (same helper as parent-web). Optional `EXPO_PUBLIC_SYNTHETIC_BEARER` override is request-scoped, not stored.
- Expo shell scope unchanged: SecureStore stubs, `rideguard-parent://` deep links, signing blockers still documented in README. Not a store build. Synthetic only. No `AUTH_MODE=legacy-user-id`.

### P2-026 parent-web polish (included)
- Change-request history is newest-first with disposition counts, plan date, cutoff, requested/decided times, and reason (`planChangeHistory.ts` + `PickupPlanPanel`).
- ChildCard **Request plan change** switches to the Pickup tab and focuses that student (`focusStudentId`). Button stays disabled when high-impact actions are disabled or no handler is wired.
- Not done: cancel-change-request (needs a Backend API). Not ported to parent-mobile.

## Files changed
- `apps/parent-mobile/src/auth/tokenStore.ts`
- `apps/parent-mobile/src/api/client.ts`
- `apps/parent-mobile/src/screens/SignInScreen.tsx`
- `apps/parent-mobile/src/screens/TodayScreen.tsx`
- `apps/parent-mobile/test/tokenStore.test.ts`
- `apps/parent-mobile/test/bearerMint.test.ts`
- `apps/parent-mobile/package.json` (`@rideguard/api-client`)
- `apps/parent-mobile/README.md`, `.env.example`
- `package-lock.json` (workspace dep edge)
- `apps/parent-web/src/lib/planChangeHistory.ts`
- `apps/parent-web/src/components/{PickupPlanPanel,ChildCard,TodayContent}.tsx`
- `apps/parent-web/src/app/page.tsx`
- `apps/parent-web/test/planChangeHistory.test.ts`
- `evidence/handoffs/TASK-P2-025.md`
- `evidence/test-runs/2026-10-02-p2-025-parent-mobile-bearer/` (`SUMMARY.txt`, `VERIFICATION.txt`; raw `*.log` is gitignored)

## Interfaces and migrations
- Storage keys removed from the write path: `rideguard.parent.localDemoBearer`.
- New keys: `rideguard.parent.localDemoActorId`, existing `rideguard.parent.localDemoSchoolId`.
- HTTP: `Authorization: Bearer <signed synthetic JWT>` + `X-School-Id`. Raw app_user id is not sent.
- No cloud-api / OpenAPI edits. No OIDC.

## How to run
```bash
cd /workspace/rideguard-wt-parent-mobile-p2025
npm install
npm run build -w @rideguard/api-client
npm test -w @rideguard/parent-mobile
npm run typecheck -w @rideguard/parent-mobile
npm test -w @rideguard/parent-web
```

## Exact verification commands
Same as How to run. Logs under `evidence/test-runs/2026-10-02-p2-025-parent-mobile-bearer/`.

## Observed pass fail blocked or not run results
- parent-mobile `npm test`: **PASS** — 18 tests / 0 fail (token store does not persist bearer; JWT mint `sub` is actor id; deep links; synthetic Today; SEC-015 redact)
- parent-mobile `typecheck`: **PASS**
- parent-web `npm test`: **PASS** — 19 tests / 0 fail (includes plan-change history sort/summary)
- parent-web `typecheck`: **FAIL pre-existing on base `bdc8122`** (not introduced here): `ScreenStateBanner.tsx` `copy` possibly undefined; `screenState.ts` cannot find `@rideguard/ui` types. Confirmed by typechecking with P2-026 changes stashed.
- Expo device / store / EAS: **not run** (signing blockers unchanged)
- Live cloud-api smoke of parent-mobile: **not run** this turn (unit mint test only)
- BACKLOG status: **not updated** (coordinator-owned)

## Negative case and side-effect evidence
- SecureStore fake map: legacy bearer key removed; stored values are actor id and school id only; no `eyJ` payload
- Session object has no `bearerToken` field
- Empty actor/school rejected
- Leftover bearer key without actor id → `getSession()` null

## Security privacy and operational implications
- SEC-016 local pattern aligned with parent-web: identifiers in SecureStore/memory, Bearer minted per request, not persisted.
- SEC-015 `redactBearer` kept.
- Networked residual: still the documented insecure local HMAC secret when `SYNTHETIC_AUTH_HMAC_SECRET` is unset. Not OIDC. Not production. Not a store binary.
- Explicit env Bearer override, if set, is still a secret in the process environment only.

## Known limitations and unresolved decisions
- P2-026 cancel of a change request: deferred until Backend exposes it. Effort if API exists: ~1h UI.
- parent-web `tsc` workspace typecheck remains red for the pre-existing `@rideguard/ui` / `noUncheckedIndexedAccess` issues above. New P2-026 files were not in that error list.
- Native SecureStore on a real device was not exercised (Node stub + memory fallback).
- parent-mobile Today is still a shell, not full ParentView parity.

## Rollback and compatibility
- Local branch only (D02). No push. Revert the two commits. Old installs drop the legacy bearer key on next sign-in/out; they must sign in again to store actor id.

## Next owner and concrete next task
- **RG Coordinator**: integrate `task/P2-025-parent-mobile-bearer` tip.
- **RG Security**: re-check parent-mobile SEC-016 after integrate.
- Do **not** treat this as a G1 re-claim or a store-ready build.

## Readiness stage
**implemented (simulated)** local demo only — **not** store-ready; **not** production; **not** G1 re-claim; **not** OIDC.

## Effort remaining
- P2-025: done.
- P2-026 requested polish: done on parent-web (~included). Cancel-request UI: ~1h after an API exists. parent-web full `tsc` green: separate, not this task.
