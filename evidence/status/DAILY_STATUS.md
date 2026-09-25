# Daily engineering status

Date and repository revision: **2026-09-25 CT** — local `/workspace/rideguard` tip after P2-024 label-parity integrate (merge `03063a6` / impl `a43aaf4`; board stamp follows). **Stream A + Teacher/RCC tip moved past `f759b71`** — Coordinator must rename named QA gate tip. **No remotes** (D02 stay local).

Current milestone: **M1 Standard** (G1 not claimed) + **M2 ParentView / Enhanced** — **P2-020 / P2-021 / P2-022 integrated demo wave** active. Not production-ready. **G1 not claimed.**

## Active now
- **P2-020 wave (Streams A/B/C)** — plan `evidence/status/WAVE_P2-020_PLAN.md`. **Stream A + Teacher/RCC tip moved** after P2-024 label-parity merge `03063a6` (prior candidate was Parent `857d95d` + Teacher `58a3e0f` + RCC `301f969` @ `f759b71`). **Rename named QA gate tip.** No G1; QA not started; **SEC-004 remains the only open high**.
- **TASK-P2-020c** (Security SEC-015/016 re-check) — **ready**; Parent P2-020 + Backend P2-020a remediation on main — Security may start re-check; close only with evidence.
- **TASK-P2-021** (Stream B Integrated QA) — **harness_ready / in_progress @ `d9cf3fd`**; prior tip candidate `f759b71` **superseded** by P2-024 label-parity `03063a6` — **rename QA gate tip** before starting full gate. Full integrated gate **NOT started** (Coordinator did not run QA). **G1 NOT claimed.** Branch: `task/P2-021-integrated-qa`.

## Recently closed / integrated
- **TASK-P2-020** Stream A ParentView completion — **integrated @ `857d95d`** (impl `18d2e35`, tip `25361fd`); parent-web unit **17/17** PASS; live smoke claimed; pickup-plan/delegation/onboarding + SEC-015/016 local-demo patterns; unblocks named QA gate tip; **G1 NOT claimed**.
- **TASK-P2-023** Teacher freshness + Jordan shared outcome — **integrated @ `58a3e0f`** (impl `73b8d88`, tip `af11323`); teacher-web unit **30/30** PASS; SSE live board + FreshnessBanner; no G1.
- **TASK-P2-021b** SSE/snapshot staff live-read role gate — **integrated @ `a61966d`** (impl `79b5689`, tip `c655e68`); cloud-api **129/129** PASS; focused **6/6**; W1-017 **4/4**; LIVE_SESSION_READ_ROLES excludes guardian/device_adapter; **SEC-008 remains OPEN** pending Security re-check; no G1.
- **TASK-P2-021** Playwright harness + signed-synthetic mint — **harness_ready @ `d9cf3fd`** (tip `a3614b5`); acceptance inject mint + Playwright shell smokes; **full gate not started**; tip candidate ready (Parent `857d95d` + Teacher/RCC); **G1 NOT claimed**.
- **TASK-P2-021a** SEC-008 scope review — **integrated @ `511d50d`** (tip `1b8ef86`); decision **KEEP OPEN** (medium); SSE exists school-scoped without requireRole; WS/export/async absent; opened P2-021b/c/d; no G1; **SEC-008 remains OPEN**.
- **TASK-P2-020a** Backend Parent pickup-plan + delegation status/expiry — **integrated @ `958fd3a`** (impl `0cc9149`, tip `e1e2a8b`); cloud-api **123/123** PASS post-merge; unblocks Parent P2-020; no G1; **SEC-004 remains open**.
- **TASK-P2-020b** Parent design state gap-fill — **integrated @ `d03fbf2`** (tip `6b59b17`); docs-only pickup-plan view / delegation lifecycle / onboarding; no G1.
- **TASK-P2-022** Stream C + follow-ups — TCP Postgres **integrated @ `59fda78`** (impl `c0255d3`); Edge support docs/evidence **@ `be76c84`**, runbook align **@ `9217833`**, Backend seed-cli **@ `730f52b`** (impl `c429aa6`, tip `cd999b8`), DevOps seed runbook **@ `332091d`**; cloud-api **123/123 PASS**; **L01 mitigated on box (TCP)**; no G1/prod.
- **TASK-P2-024** RCC shared authorized/handoff outcome — **integrated @ `301f969`** (impl `6048dc8`); **label-parity follow-up integrated @ `03063a6`** (impl `a43aaf4`); `domainOutcomeLabel` exact Parent chips (Ready for pickup / Release authorized / Handed over); rcc unit **44/44** PASS; tip moved past `f759b71` — rename QA gate tip; no G1; **SEC-004 remains open**; do not start RG-016.
- **TASK-P2-019d** Edge signed-token clients — **integrated @ `2c34410`** (docs tip `7a5b3e2`); Edge resolves Bearer via `@rideguard/api-client` minting; P2-019 client mint wave complete; no G1; **SEC-004 remains the only open high**.
- **TASK-P2-019a/b/c** Parent/Teacher/RCC signed-token clients — integrated; SEC-003 local CLOSED.
- **TASK-P2-018** Security SEC-003 re-check — **SEC-003 CLOSED** for local raw-Bearer; OIDC/MFA/networked residual explicit.
- Prior: P2-000..017 wave (Today, guardian APIs, delegate-web, Enhanced Teacher verifier, Expo shell, claim/mint/rate-limit, approve-before-mint, relationship isolation, Enhanced seed, synthetic CSV import); SEC-001/002/005/006/007/012/013/014 closed with evidence.

## Open highs (not closed)
**SEC-004** (live actuation; no remediation implementation opened) is the **only open high**. **SEC-003 is CLOSED** for the local raw-Bearer finding; networked/pilot remains blocked by OIDC/MFA and other documented residuals. **G1 not claimed.**

## Decision housekeeping
- **D08** remains Guardian/carpool custody (unresolved, M3).
- **D16** = accepted Parent-web stack (Next.js) / ADR-010 (formerly also labeled under a D08 section title; history preserved).

## Residuals
- **P2-018 / SEC-003**: local close stands; ~~Edge raw Bearer~~ superseded by **P2-019d**; OIDC/MFA/networked residual remains. **SEC-004 remains OPEN.**
- **SEC-015 / SEC-016**: open mediums — Parent P2-020 remediation integrated; re-check **P2-020c** ready to start.
- **SEC-008**: open medium — **KEEP OPEN**; P2-021b remediation **integrated** (SSE/snapshot staff live-read role gate) — **awaiting Security re-check** before any subscription-slice close; P2-021c/d deferred (export/async when built).
- Roadmap not started: **RG-016** Exceptions/Admin, displays, website, analytics, native beyond Expo shell.

## Nothing waiting on Chandra for local synthetic engineering
Deferred (do not block local work): D02 remote, D04 pilot school, D05 hardware, D06/D07 live policy, D08 custody (M3), D09 SMS/SIS, store signing.

Next demo target (wave acceptance): same student/school/session/authorization throughout — Jordan Oakridge Enhanced seed preferred — Parent creates delegation → delegate no-app QR → Teacher validates → backend authorizes release → staff confirms physical handoff → ParentView **and** RCC show same outcome. Mint signed tokens (`npm run mint-token -w @rideguard/cloud-api`). `SIGNAL_ACTUATION_ENABLED=false`.
