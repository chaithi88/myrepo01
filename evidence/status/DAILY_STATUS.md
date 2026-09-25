# Daily engineering status

Date and repository revision: **2026-09-25 CT** — local `/workspace/rideguard` tip `2c34410` (P2-019a Parent/Delegate + P2-019b Teacher + P2-019c RCC + P2-019d Edge integrated; P2-019 client mint wave complete; SEC-003 CLOSED for local raw-Bearer finding; SEC-004 is the only open high). **No remotes** (D02 stay local).

Current milestone: **M1 Standard** (G1 not claimed) + **M2 ParentView / Enhanced** in progress. Not production-ready.

## Active now
- **TASK-P2-019a** — **integrated @ `3ae1d56`** (impl `a03024b` / branch tip `31f7e63`; parent base `d2fcb94`); api-client mint compat **PASS**, Parent typecheck **PASS** + **11** tests PASS, Delegate typecheck **PASS** + **25** tests PASS, and live smokes **PARENT_LIVE_SMOKE_OK** / **LIVE_SMOKE_OK**. Parent/delegate use signed JWT Bearer; public claim and approve-before-mint preserved. P2-019 client mint wave is complete. **SEC-003 local finding is CLOSED**; OIDC/MFA/networked residual remains before pilot/production. No G1; SEC-004 remains OPEN.
- **TASK-P2-019b** — **integrated @ `0f16e00`** (impl `a6b8e01` / branch tip `6b9d5e6`); Teacher typecheck **PASS**, **18** unit tests PASS, **6** integration tests PASS, build **PASS**, and demo token mint **PASS** (raw UUID → `UNSIGNED_TOKEN_REJECTED`; minted JWT → 200 `/v1/me`). P2-019 client mint wave is complete. **SEC-003 local finding is CLOSED** on independent Security re-check; OIDC/MFA/networked residual remains before pilot/production. No G1; no SEC-004 changes.
- **TASK-P2-019c** — **integrated @ `f2edd64`** (impl `86f4f86` / branch tip `7eb3163`); RCC build **PASS**, **34** tests PASS, and smoke **PASSED** (raw UUID → `UNSIGNED_TOKEN_REJECTED`; minted JWT → 200 `/v1/me`). P2-019 client mint wave is complete. **SEC-003 local finding is CLOSED** on independent Security re-check; OIDC/MFA/networked residual remains before pilot/production. No G1; no SEC-004 changes.
- **TASK-P2-018 Security re-check** — **integrated @ `d2fcb94`** (Security tip `ca1b0d3`; audited P2-018 merge `e80eb43` / impl `f6925dc`); independent probe **8/8**, focused **7/7**, cloud-api **108/108**, typecheck/builds PASS. **SEC-003 CLOSED** for the local raw-Bearer finding. ADR-006 OIDC/MFA and networked/pilot residual remain; SEC-004 remains OPEN. No G1.
- **TASK-P2-018** — **integrated @ `e80eb43`** (impl `f6925dc` / tip `5079e52`; flake fix `e864383`); cloud-api **108/108** PASS (P2-018 ×7). SEC-003 local finding subsequently closed by the Security re-check. No G1; ADR-006 still proposed.
- No SEC-004 remediation implementation opened.

## Recently closed / integrated
- **TASK-P2-019d** Edge signed-token clients — **integrated @ `2c34410`**; Edge resolves Bearer via `@rideguard/api-client` minting, never raw UUID by default; api-client **1**, device-adapters **19**, Edge **44** tests PASS and `EDGE_SIGNED_TOKEN_SMOKE_OK`. P2-019 client mint wave complete; no G1; **SEC-004 remains the only open high**.
- **TASK-P2-018** Security SEC-003 re-check (local raw-Bearer finding) — **integrated @ `d2fcb94`**; **SEC-003 CLOSED locally**, with OIDC/MFA/networked residual explicit. SEC-004 remains OPEN; no G1.
- **TASK-P2-019b** Teacher signed-token clients (HS256 JWT HTTP Bearer; raw UUID rejected) — **integrated @ `0f16e00`**. P2-019 client mint wave is complete.
- **TASK-P2-019c** RCC signed-token clients (HS256 JWT HTTP/SSE Bearer; raw UUID rejected) — **integrated @ `f2edd64`**. P2-019 client mint wave is complete.
- **TASK-P2-018** signed synthetic auth tokens (HS256 JWT; raw Bearer → UNSIGNED_TOKEN_REJECTED; mint-token CLI) — **integrated @ `e80eb43`**. SEC-003 was subsequently **closed locally** by the Security re-check.
- **TASK-P2-017** Security SEC-005 re-check — **integrated @ `a944ab4`** (Security tip `7f0c3b3`; audited `a87d6bc` / merge `03ee85b` / impl `f1c7be2`). **SEC-005 CLOSED** (cloud-api 101 incl. P2-017 7/7; independent probe 11/11). No G1; no live SIS.
- **TASK-P2-017** synthetic CSV import (validate/preview/commit/checksum; privilege columns rejected; relationship diffs → pending_school_approval) — **integrated @ `03ee85b`**.
- **POST-P2-015 re-smoke** @ `bc46f89` — Parent Today / claim eligible / Enhanced physical API PASS; cloud-api 94/94; see `evidence/status/POST_P2-015_RESMOKE.md`. Healthy for QA P2-008 re-run (fresh tip seed). Not G1.
- **TASK-P2-015** Enhanced seed (Jordan ready_for_pickup + relative claim/window TTLs) — **integrated @ 41ebe9a**. Claim TTL regression fixed: `synth-claim-jordan` resolve → **eligible** on 2026-09-25 wall clock; cloud-api **94/94** PASS (was ~84/92 with expiry).
- **TASK-P2-008 re-verify** — **integrated @ 5fe31ff**, re-verified on `bc46f89`/P2-015 (Parent Enhanced 15/15 + AB-PD 8/8; 23/23 simulated pass). T24–T29/browser E2E not-run; G1 not claimed.
- **TASK-P2-016** delegate-web `qrcode` TS2307 residual — **integrated @ `d63469f`**; install-only closure because `qrcode`/`@types/qrcode` were already in package.json/lockfile. Root install + UI build; delegate-web typecheck **PASS**; tests **25/25**; no package/lock edits.
- SEC-001, SEC-002, SEC-005, SEC-006, SEC-007, SEC-012, SEC-013, SEC-014 closed with evidence. **TASK-P2-014** Security re-check integrated @ `425b540` (CLOSE SEC-012/013). Parent P2-000..017 wave largely integrated (Today, guardian APIs, delegate-web, Enhanced Teacher verifier, Expo shell, claim/mint/rate-limit, approve-before-mint, relationship isolation, Enhanced seed, synthetic CSV import).

## Open highs (not closed)
SEC-004 (live actuation; no remediation implementation opened) is the **only open high**. **SEC-003 is CLOSED for the local raw-Bearer finding**; networked/pilot remains blocked by OIDC/MFA and other documented residuals.

## Residuals
- **P2-016 qrcode TS2307**: **closed** via install-only dependency resolution; no package.json or lockfile edits.
- **P2-015** relative claim/window TTLs refresh on fresh seed; long-lived sqlite without re-seed can age out after 7d (`rm` local sqlite + restart API). No G1.
- **P2-017 / SEC-005**: Security CLOSE residuals (do not reopen SEC-005): SEC-004 physical; dual-control TBD; GET preview mutates under READ (cannot commit/escalate). Do not reopen SEC-012/013.
- **P2-018 / SEC-003**: **SEC-003 CLOSED** for the local raw-Bearer finding by independent Security evidence; RCC and Teacher client wiring landed via P2-019c/P2-019b. P2-019d Edge mint integration is complete; networked/OIDC/MFA residual remains. ADR-006 OIDC/MFA, non-default secret, and networked/pilot policy remain required. **SEC-004 remains OPEN.** No G1.

## Nothing waiting on Chandra for local synthetic engineering
Deferred (do not block local work): D02 remote, D04 pilot school, D05 hardware, D06/D07 live policy, D08 custody (M3), D09 SMS/SIS, store signing.

Next demo: cloud-api :4000 + parent-web :3003 + delegate-web :3004 + teacher-web Enhanced panel (synthetic Quinn Oakridge / Jordan claim; physical-after-consume unblocked). Mint signed tokens for API clients (`npm run mint-token -w @rideguard/cloud-api`).
