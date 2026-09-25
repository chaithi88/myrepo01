# Engineering handoff

Task ID and requirement IDs: **TASK-P2-020** (Stream A ParentView completion) — pickup-plan view + change requests; parent delegation create/status/expiry/revoke; status chips; guardian onboarding beyond demo actor selector; SEC-015/016 local-demo patterns
Author and reviewer: RG Parent (implementer); reviewers: RG Coordinator, RCC (shared Avery→Jordan outcome labels), Design (P2-020b screens on main)
Repository branch and commit: `task/P2-020-parent-completion` — implementation `18d2e3593ade7a21f9b66cce16fb903e278da4cb` (API/UI); docs stamp commits follow — use `git rev-parse HEAD` on branch for integrate tip
Worktree (local only, no push): `/workspace/rideguard-wt-parent-p2020`
Rebased onto main tip: **`5a5f844`** (Backend P2-020a `958fd3a`, Design P2-020b, RCC P2-024, DevOps P2-022)
Specification / contracts read: `evidence/handoffs/TASK-P2-020a.md`; Design parent pickup-plan + status-chips + onboarding screens on main; `GuardianTodayApi` / cloud-api `/v1/pickup-plans*` + delegations `parentStatus` + create `claimToken`

## What is implemented (shipped locally)

### Parent-web UI (tabs)
- **Today** — existing Today shell; ChildCard shows `dismissalLabel` (Ready for pickup / Release authorized / Handed over) beside broadStatus.
- **Pickup plan** — `PickupPlanPanel`: list plans, submit change requests (`car`/`walker`/`bus`), show disposition chips (`applied` / `pending_school_review` / …) + `policyNote`.
- **Delegations** — `DelegationPanel`: list/create/revoke; chips use **`state`** to distinguish Active vs Completed(used) while `parentStatus` remains chip vocabulary; create shows opaque `/d/{claimToken}` path (no student PII).
- **Onboarding** — `OnboardingPanel`: invitation list/accept (SEC-013 accessGranted=false until school approval), self-link denial UX (`LINK_REVIEW_REQUIRED`), phase labels beyond actor selector.

### API client
- `CloudGuardianApi`: list/create/revoke delegations (Idempotency-Key); list/get pickup plans; list/create plan change requests; invitations/self-link; create preserves `claimToken`.
- `SyntheticGuardianApi`: stubs for offline/demo fallback.
- Mapping: `mapParentToday` + `parentViewDismissalLabel` for Enhanced chain parity with RCC.

### SEC-015 / SEC-016
- Error redaction for Bearer / claim / invite tokens (`sanitizeErrorMessage`).
- sessionStorage stores **actorId + schoolId only** — Bearer minted per request, not persisted.
- Mutations use Idempotency-Key (cookie-less Bearer demo CSRF-safe pattern).
- Networked residuals: still synthetic HS256 local demo (not OIDC); claim plaintext shown once in UI for delegate deep-link (hash at rest on server).

## Shared Avery→Jordan Enhanced path (same IDs)

| Key | Value |
|-----|-------|
| schoolOak | `22222222-2222-4222-8222-222222222201` |
| guardian Avery | `33333333-3333-4333-8333-333333333306` |
| studentJordan | `44444444-4444-4444-8444-444444444404` |
| sessionOakEnhanced | `bbbb2222-2222-4222-8222-222222222201` |
| dismissalJordanEnhanced | `bbbb2222-2222-4222-8222-222222222221` |
| delegationJordanActive | `cccc3333-3333-4333-8333-333333333301` |
| claimTokenJordanLive | `synth-claim-jordan` |

Parent portion verified live (2026-09-25 CT): Today shows Jordan `dismissalState=handed_over` → label **Handed over**, `broadStatus=completed`; pickup-plan list; bus/change past cutoff → `pending_school_review`; create delegation → `state=active` + `parentStatus=completed` + `claimToken`; claim resolve `eligible` for new token. Seeded `delegationJordanActive` is `consumed`/`completed` (prior E2E) — UI chip **Completed (used)**.

Delegate-web path unchanged (resolve GET → approve-access → mint). Teacher validate / reserve / commit / physical handoff / RCC board remain other streams — Parent+delegate portions ready for integrate ping.

## Explicit non-claims
- **Not G1 / Enhanced-complete / production-ready.**
- No real SMS; no pickup-bay UI; no `AUTH_MODE=legacy-user-id`.
- Did **not** push; local worktree only.

## Files changed (high level)
- `apps/parent-web/src/app/page.tsx`, `globals.css`
- `apps/parent-web/src/components/{Delegation,PickupPlan,Onboarding,StatusChip,ChildCard}.tsx`
- `apps/parent-web/src/api/{types,cloudClient,syntheticAdapter,mapParentToday,demoActors,errors}.ts`
- `apps/parent-web/src/lib/{delegationChips,dismissalLabels}.ts`, `hooks/useTodayView.ts`
- `apps/parent-web/test/{delegationChips,dismissalLabels}.test.ts`, `live-smoke-p2-020.ts`
- `evidence/handoffs/TASK-P2-020.md`
- `evidence/test-runs/2026-09-25-p2-020-parent-completion/`

## How to run / verification
See `evidence/test-runs/2026-09-25-p2-020-parent-completion/COMMANDS.md`.

## Observed results (this tip)
- parent-web typecheck PASS
- delegate-web typecheck PASS (unchanged)
- parent-web unit tests **17 PASS**
- live smoke `PARENT_P2_020_LIVE_SMOKE_OK` against cloud-api `:4000`

## Shipped vs scaffolded vs blocked
| Area | Status |
|------|--------|
| Pickup-plan view + change request UI | **Shipped** (cloud + synthetic) |
| Delegation create / list / revoke + chips | **Shipped** |
| Dismissal labels on Today | **Shipped** |
| Onboarding invite accept + self-link denial | **Shipped** (synthetic + cloud routes) |
| Full Teacher→RCC physical handoff UI | **Out of scope** (other streams); IDs/labels documented for parity |
| Live OIDC / SMS / bay | **Blocked / out of scope** |

## Residuals / effort remaining
- ~1–2h polish: richer plan-change history UX; wire ChildCard “request change” deep-link into Pickup tab; optional cancel change-request if Backend adds it.
- Networked SEC-003/016 residuals remain (synthetic Bearer demo).
- Integrate: Coordinator rebases/merges this tip; ping RCC with tip SHA for Jordan outcome label parity (`release_authorized` / `handed_over`).

## Constraints honored
Synthetic only · Standard + Enhanced · signed-synthetic mint (P2-019) · no bay · no real SMS · no G1 claim · local no push.
