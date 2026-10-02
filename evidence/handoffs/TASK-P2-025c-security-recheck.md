# Engineering handoff

Task ID and requirement IDs: **TASK-P2-025c** — independent Security re-check of the **SEC-016 parent-mobile raw demo Bearer residual** after Parent P2-025 (and P2-026 polish on the same merge)
Author and reviewer: RG Security (independent of implementer RG Parent)
Repository branch and commit: `task/P2-025c-sec016-mobile-recheck` — docs/evidence on this Security branch; audited tip **`ea85097bcba123a0416c31b54ec16cf3a77c8f13`** (`ea85097`); merge **`f446e4b660dc2083c306f1b90710209778d53fac`** is an ancestor (P2-025 mint-per-request + no persisted bearer; P2-026 parent-web polish)
Worktree: `/workspace/rideguard-wt-security-p2025c` (local only; no push)
Specification and contract revisions read: Coordinator assignment P2-025c; `evidence/handoffs/TASK-P2-025.md`; `evidence/test-runs/2026-10-02-p2-025-parent-mobile-bearer/`; `docs/security/findings.md` SEC-016; `docs/security/findings/SEC-016.md`; prior handoff `evidence/handoffs/TASK-P2-020c-security-recheck.md`; parent-mobile `tokenStore.ts`, `api/client.ts`, `SignInScreen.tsx`; parent-web `sessionStore.ts`, `cloudClient.ts`; `packages/api-client` `resolveLocalSyntheticBearer`

## Objective

Independently re-verify that parent-mobile aligns to the parent-web local-demo session pattern. Do not rubber-stamp the Parent handoff. Decide **CLOSE vs KEEP OPEN** for the parent-mobile residual only. Do not downgrade severity. Do not touch SEC-004. No G1 / networked / production / store-build claims. Synthetic/local only.

## Decision

| Item | Decision |
|------|----------|
| **SEC-016 parent-mobile raw-demo Bearer residual** | **CLOSE** |
| SEC-016 finding (parent-web local close from P2-020c) | remains **closed** |
| **SEC-004** | **untouched** (file sha256 `4b9d111b78489b42ec871a6b4d41017569db19c6cb8766bf123b73d9734e5a8c`) |

Severity was **not** downgraded. The residual closes on remediation evidence for the **local parent-mobile synthetic demo**. **No G1.**

## Verification table

| # | Control | Evidence | Result |
|---|---------|----------|--------|
| 1 | Storage is actorId + schoolId only (label `local-demo-signed-synthetic`) | `apps/parent-mobile/src/auth/tokenStore.ts`; probe memory + SecureStore stub | **PASS** |
| 2 | No raw Bearer / JWT persisted | Session keys are `actorId,label,schoolId,storedAtIso` only; stub map values have no `eyJ`; `bearerToken` not a field | **PASS** |
| 3 | Legacy `rideguard.parent.localDemoBearer` is deleted, never written, and not sufficient to restore a session | `setSession`/`clearSession` `deleteItemAsync`; probe leftover-key → `getSession()` null | **PASS** |
| 4 | Signed JWT minted per request via the same helper as parent-web | `localSyntheticBearer` → `resolveLocalSyntheticBearer`; called inside `fetchParentToday` for that request; not assigned to the token store | **PASS** |
| 5 | Token is HS256 JWT (`syn: true`, `sub` = actor), not raw user-id | Probe verifies signature against documented local HMAC default; `alg` HS256; not equal to actor id | **PASS** |
| 6 | No AsyncStorage (or localStorage/sessionStorage) bearer persistence | Source scan of 21 parent-mobile files: no AsyncStorage API, no `@react-native-async-storage` import, no `localStorage`/`sessionStorage` API; direct dependency absent. Only a comment that forbids caching | **PASS** |
| 7 | Sign-in writes actor + school only | `SignInScreen.tsx` `setSession(actorId, schoolId)` | **PASS** |
| 8 | SEC-004 untouched | sha256 of `docs/security/findings/SEC-004.md` unchanged | **CONFIRMED** |

## Independent test re-run

| Step | Result |
|------|--------|
| tip `ea85097`; `f446e4b` ancestor | **CONFIRMED** |
| independent probe `sec016-mobile-probe.ts` | **4/4 PASS** |
| parent-mobile `node --test test/*.test.ts` | **18 pass / 0 fail** |
| parent-mobile `tsc -p tsconfig.json --noEmit` | **PASS** |
| device SecureStore / EAS / live cloud-api / OIDC | **not run** |

Artifacts: `evidence/test-runs/2026-10-02-p2-025c-security-recheck/`, `docs/security/evidence/p2-025c-sec016-mobile-recheck/`

## Residuals (do not reopen this local close; track for networked/pilot)

| Residual | Status |
|----------|--------|
| Networked OIDC / MFA / HttpOnly cookie session (ADR-006) | **Required before networked/pilot** — local signed-synthetic is not networked-ready |
| Documented insecure HMAC default when `SYNTHETIC_AUTH_HMAC_SECRET` is unset | **Local-only** (same as parent-web / SEC-003 residual) |
| Optional `EXPO_PUBLIC_SYNTHETIC_BEARER` / `SYNTHETIC_BEARER` override | Process environment only; not written to SecureStore/AsyncStorage. If set, it is sent as-is (same explicit-token path as parent-web) |
| Minted JWT default TTL 86400s | Lives for the request only; not persisted |
| Native SecureStore on a physical device | **Not exercised** this re-check (Node stub + memory fallback). `createTokenStore` falls back to memory when the native module is absent |
| Cookie CSRF / Idempotency-Key | Parent-mobile shell has no mutating routes in this slice. Parent-web mutation `Idempotency-Key` pattern unchanged. Future cookie sessions still need CSRF |
| Physical signal actuation | **SEC-004 untouched / open** |

The prior residual "parent-mobile still stores raw demo Bearer" is **withdrawn** on the evidence above.

## Explicit non-claims

- **Not** G1 / production / networked pilot / store-ready / OIDC.
- **Not** a severity downgrade.
- **Did not** modify SEC-004 status or wording.
- Synthetic / local only.

## Next owner

- **RG Coordinator:** Integrate this Security residual-close. Do **not** mark G1. SEC-004 stays open.
