# Engineering handoff

Task ID and requirement IDs: **TASK-P2-020c** — independent Security re-check of **SEC-015** (Parent/delegate privacy) + **SEC-016** (Parent session / token storage / CSRF) after Parent P2-020 + Backend P2-020a
Author and reviewer: RG Security (independent of implementers RG Parent / RG Backend)
Repository branch and commit: `task/P2-020c-sec015-016-recheck` — docs/evidence on this Security branch; audited tip **`633eaff6448bb26ad8b90d0eb9462b69307bd642`** (`633eaff`); prior code-audit base **`f759b71`** (P2-024 RCC UI label-parity only on top); confirmed merge **`a61966d`** (P2-021b) is ancestor of both
Worktree: `/workspace/rideguard-wt-security-p2020c` (local only; no remotes/push)
Specification and contract revisions read: `evidence/handoffs/TASK-P2-020.md`, `TASK-P2-020a.md`, `TASK-P2-020b.md`; `docs/security/findings.md` SEC-015/016; `docs/security/findings/SEC-015.md`, `SEC-016.md`; parent-web `errors.ts` / `sessionStore.ts` / `cloudClient.ts` / DelegationPanel / SignInPanel / layouts; delegate-web claim layouts + `errors.ts` + DelegatePassView; Backend `claimPresentationService.minimizeChildLabel` + delegation create claim mint/hash; `packages/api-client` mint

## Objective

Independently re-verify local-demo privacy + session controls after P2-020 Parent completion. Code review + tests run on `f759b71`; Coordinator tip renamed to `633eaff` (P2-024 RCC label-parity UI strings only — SEC surfaces unchanged). Decide **CLOSE vs KEEP OPEN** per finding without downgrading severity, without touching SEC-004, and without G1 / networked / production claims.

## Decision

| Finding | Decision |
|---------|----------|
| **SEC-015** | **CLOSE** |
| **SEC-016** | **CLOSE** |

Severity was **not** downgraded while open; closed on remediation evidence for the **local parent-web / delegate-web demo** surfaces. **SEC-004 untouched** (remains open). **No G1.**

## Verification table — SEC-015 (privacy)

| # | Control | Evidence | Result |
|---|---------|----------|--------|
| 1 | `sanitizeErrorMessage` redacts Bearer / Authorization / Idempotency-Key / claim / QR / invite / long hex | Code `apps/parent-web/src/api/errors.ts`; unit `sanitize.test.ts`; independent probe **8/8** | **PASS** |
| 2 | Delegate-web error redaction of Bearer / claim / QR / hex | `apps/delegate-web/src/api/errors.ts` | **PASS** |
| 3 | Claim page document titles generic (no student names/secrets) | `apps/delegate-web/src/app/d/[token]/layout.tsx` title `RideGuard Pickup Pass`; root layout synthetic title | **PASS** |
| 4 | Claim URL is opaque `/d/{claimToken}` — no studentId/name in path | `delegatePassPath`; Parent create shows opaque path only | **PASS** |
| 5 | Referrer-Policy `no-referrer` on claim surfaces | delegate-web root + token layouts + meta | **PASS** |
| 6 | Claim presentation `childLabel` minimized (`First L.`) | Backend `minimizeChildLabel` in `claimPresentationService.ts` | **PASS** |
| 7 | Parent chrome titles generic | parent-web layout title `RideGuard ParentView Today (synthetic)` | **PASS** |
| 8 | Privacy footer labels synthetic demo | `PrivacyFooter` | **PASS** |
| 9 | Hash-only claim at rest; plaintext mint once on create | P2-020a `delegationService` + handoff | **PASS** (residual: UI shows plaintext once) |
| 10 | SEC-004 / G1 / FERPA-COPPA cert not claimed | Scope | **CONFIRMED** |

## Verification table — SEC-016 (session / CSRF)

| # | Control | Evidence | Result |
|---|---------|----------|--------|
| 1 | sessionStorage holds **actorId + schoolId only** (labeled `local-demo-signed-synthetic`) | `sessionStore.ts`; static probe `SESSION_STORE_PROBE_OK` | **PASS** |
| 2 | Bearer **not** written to sessionStorage / localStorage | Code review + probe; `CloudGuardianApi` keeps bearer in memory only | **PASS** |
| 3 | Bearer minted per client construction via `resolveLocalSyntheticBearer` (signed HS256 JWT) — not raw user-id | `cloudClient.ts` + `@rideguard/api-client` | **PASS** |
| 4 | Mutations send `Idempotency-Key` (cookie-less Bearer CSRF-safe pattern) | create/revoke delegation, invite accept, plan-change | **PASS** |
| 5 | Sign-in UI documents local-demo signed-synthetic (not OIDC) | `SignInPanel.tsx` | **PASS** |
| 6 | No service-worker auth cache on delegate path | `NoServiceWorker` + tests | **PASS** |
| 7 | ADR-006 OIDC remains proposed (not required for local close) | Prior SEC-003 residual policy | **CONFIRMED** |
| 8 | SEC-004 untouched | Findings | **CONFIRMED** |

## Independent test re-run

| Step | Result |
|------|--------|
| tip lineage `633eaff` (audit base `f759b71`); `a61966d` ancestor | **CONFIRMED** |
| domain / device-adapters / api-client / ui build | **PASS** |
| npm test domain | **24 pass / 0 fail** |
| npm test device-adapters | **19 pass / 0 fail** |
| npm test cloud-api | **129 pass / 0 fail** |
| cloud-api typecheck | **PASS** |
| parent-web tests | **17 pass / 0 fail** |
| delegate-web tests | **25 pass / 0 fail** |
| parent-web + delegate-web typecheck | **PASS** |
| independent sanitize probe | **8 pass / 0 fail** |

Artifacts: `evidence/test-runs/2026-09-25-p2-020c-security-recheck/`, `docs/security/evidence/p2-020c-sec015-016-recheck/`

## Residuals (do not reopen local SEC-015/016 closes; track for networked/pilot)

| Residual | Finding | Status |
|----------|---------|--------|
| Networked OIDC / MFA / HttpOnly cookie session (ADR-006) | SEC-016 | **Required before networked/pilot** — local signed-synthetic ≠ networked-ready |
| Claim plaintext shown once in Parent UI for delegate deep-link | SEC-015 | **Accepted local residual** (hash at rest; path opaque; no-referrer) |
| Claim token remains in URL path `/d/{token}` | SEC-015 | **Accepted** (Coordinator-allowed; mitigated by no-referrer; same as SEC-014 residual) |
| Minimized `childLabel` shown on eligible pass after approve | SEC-015 | **Accepted minimization** — not full name in title/URL |
| parent-mobile still stores `bearerToken` (raw actorId demo path) | SEC-016 | **Follow-up** — does not block parent-web local close; align to mint-per-request like parent-web |
| No FERPA/COPPA certification; retention school/contract TBD | SEC-015 | Explicit non-claim |
| Media URL TTL / capability hardening | SEC-010 | Separate open finding |
| Physical signal actuation | SEC-004 | **Untouched / open** |

## Explicit non-claims

- **Not** G1 / Enhanced-complete / production / networked pilot.
- **Not** a severity downgrade while open.
- **Did not** modify SEC-004 status or wording beyond confirming untouched.
- Synthetic / local only.

## Next owner

- **RG Coordinator:** Integrate Security close docs for SEC-015/016; do **not** mark G1.
- **RG Parent (mobile):** Align parent-mobile Bearer mint + storage to parent-web pattern (residual).
- **RG Backend / DevOps:** ADR-006 OIDC before networked exposure.
