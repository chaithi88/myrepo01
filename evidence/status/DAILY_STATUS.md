# Daily engineering status

Date and repository revision: **2026-09-25 CT** — local `/workspace/rideguard` main has P2-021e integration merge `e2b92ac`, focused QA evidence `895053b` on `a1bf220`, and this board update; full-gate re-matrix is pending. **No remotes** (D02 stay local).

Current milestone: **M1 Standard** (G1 not claimed) + **M2 ParentView / Enhanced** — **P2-020 / P2-021 / P2-022 integrated demo wave** active. Not production-ready. **G1 not claimed.**

## Active now
- **P2-020 wave (Streams A/B/C)** — plan `evidence/status/WAVE_P2-020_PLAN.md`. Prior P2-021 gate evidence is recorded on named tip `30aa595`; browser E2E + Jordan/Teacher Enhanced passed there, but T18 failed (14/15 parent-enhanced). Focused re-run evidence is now integrated @ `895053b` on `a1bf220` with parent-enhanced **15/15 incl. T18 PASS**; Jordan browser was **not-run on a1bf220** (prior result from `30aa595`). Full-gate re-matrix pending. **No G1; SEC-004 remains the only open high**.
- **TASK-P2-021** (Stream B Integrated QA) — prior gate evidence **integrated @ `18ab881`** on named tip `30aa595`; browser E2E + Jordan/Teacher Enhanced **PASS** there; parent-enhanced **14/15 with T18 FAIL** (actual `expired`, expected `wrong-window`). Focused re-run evidence **integrated @ `895053b`** on `a1bf220`; parent-enhanced **15/15 incl. T18 PASS**; Jordan browser **not-run on a1bf220** (prior browser result from `30aa595`). Full-gate re-matrix pending. **G1 NOT claimed.** Branch: `task/P2-021-integrated-qa`.

## Recently closed / integrated
- **TASK-P2-021e** T18 wrong-window oracle/product alignment — implementation **integrated @ `e2b92ac`** (impl `115a4ba`, branch tip `694991a`); focused QA evidence **integrated @ `895053b`** on `a1bf220`, parent-enhanced **15/15 incl. T18 PASS**. Jordan browser **not-run on a1bf220** (prior browser result from `30aa595`); full-gate re-matrix pending. **G1 NOT claimed.**
- **TASK-P2-020c** Security SEC-015/016 re-check — **integrated @ `d7b52bc`** (Security tip `89bf6e2` on branch `task/P2-020c-sec015-016-recheck`; audited `633eaff`); **SEC-015 CLOSED**, **SEC-016 CLOSED** (local parent-web/delegate-web demo). Residuals: ADR-006 OIDC/MFA; claim plaintext once; claim-in-URL; parent-mobile raw Bearer follow-up. **SEC-004 OPEN**. No G1.
- **TASK-P2-021** Integrated QA gate — prior evidence **integrated @ `18ab881`** on named tip `30aa595`; browser E2E + Jordan/Teacher Enhanced **PASS** there; parent-enhanced **14/15**, with **T18 FAIL** (wrong-window oracle mismatch: actual `expired`, expected `wrong-window`). P2-021e focused re-run evidence is integrated @ `895053b` on `a1bf220`; parent-enhanced **15/15 incl. T18 PASS**; Jordan browser **not-run on a1bf220** (prior browser result from `30aa595`). **Full-gate re-matrix pending / G1 NOT claimed.**
- **TASK-P2-021b Security SEC-008 re-check** — **integrated @ `d7b52bc`** (Security tip `ff61a66`; co-located on same branch); **SEC-008 CLOSED** (SSE/snapshot live-read slice). Export/async **deferred P2-021c/d** (surfaces still absent). **SEC-004 OPEN**. No G1.
- **TASK-P2-020** Stream A ParentView completion — **integrated @ `857d95d`** (impl `18d2e35`, tip `25361fd`); parent-web unit **17/17** PASS; live smoke claimed; pickup-plan/delegation/onboarding + SEC-015/016 local-demo patterns; **G1 NOT claimed**.
- **TASK-P2-023** Teacher freshness + Jordan shared outcome — **integrated @ `58a3e0f`** (impl `73b8d88`, tip `af11323`); teacher-web unit **30/30** PASS; SSE live board + FreshnessBanner; no G1.
- **TASK-P2-021b** SSE/snapshot staff live-read role gate — **integrated @ `a61966d`** (impl `79b5689`, tip `c655e68`); cloud-api **129/129** PASS; focused **6/6**; W1-017 **4/4**; LIVE_SESSION_READ_ROLES excludes guardian/device_adapter; subscription slice subsequently closed by Security re-check; no G1.
- **TASK-P2-021** Playwright harness + signed-synthetic mint — prior **harness_ready @ `d9cf3fd`** (tip `a3614b5`); acceptance inject mint + Playwright shell smokes. Superseded by the integrated gate evidence above; **G1 NOT claimed**.
- **TASK-P2-021a** SEC-008 scope review — **integrated @ `511d50d`** (tip `1b8ef86`); decision then KEEP OPEN; remediations P2-021b/c/d; SEC-008 subscription slice later closed on P2-021b Security re-check; no G1.
- **TASK-P2-020a** Backend Parent pickup-plan + delegation status/expiry — **integrated @ `958fd3a`** (impl `0cc9149`, tip `e1e2a8b`); cloud-api **123/123** PASS post-merge; unblocks Parent P2-020; no G1; **SEC-004 remains open**.
- **TASK-P2-020b** Parent design state gap-fill — **integrated @ `d03fbf2`** (tip `6b59b17`); docs-only pickup-plan view / delegation lifecycle / onboarding; no G1.
- **TASK-P2-022** Stream C + follow-ups — TCP Postgres **integrated @ `59fda78`** (impl `c0255d3`); Edge support docs/evidence **@ `be76c84`**, runbook align **@ `9217833`**, Backend seed-cli **@ `730f52b`** (impl `c429aa6`, tip `cd999b8`), DevOps seed runbook **@ `332091d`**; cloud-api **123/123 PASS**; **L01 mitigated on box (TCP)**; no G1/prod.
- **TASK-P2-024** RCC shared authorized/handoff outcome — **integrated @ `301f969`** (impl `6048dc8`); **label-parity follow-up integrated @ `03063a6`** (impl `a43aaf4`); `domainOutcomeLabel` exact Parent chips; rcc unit **44/44** PASS; tip moved past `f759b71`; no G1; **SEC-004 remains open**; do not start RG-016.
- **TASK-P2-019d** Edge signed-token clients — **integrated @ `2c34410`**; P2-019 client mint wave complete; no G1; **SEC-004 remains the only open high**.
- **TASK-P2-019a/b/c** Parent/Teacher/RCC signed-token clients — integrated; SEC-003 local CLOSED.
- **TASK-P2-018** Security SEC-003 re-check — **SEC-003 CLOSED** for local raw-Bearer; OIDC/MFA/networked residual explicit.
- Prior: P2-000..017 wave; SEC-001/002/005/006/007/012/013/014 closed with evidence.

## Open highs (not closed)
**SEC-004** (live actuation; no remediation implementation opened) is the **only open high**. **SEC-003 / SEC-008 / SEC-015 / SEC-016 are CLOSED** on evidenced local slices (with documented residuals). **G1 not claimed.**

## Decision housekeeping
- **D08** remains Guardian/carpool custody (unresolved, M3).
- **D16** = accepted Parent-web stack (Next.js) / ADR-010 (formerly also labeled under a D08 section title; history preserved).

## Residuals
- **P2-018 / SEC-003**: local close stands; ~~Edge raw Bearer~~ superseded by **P2-019d**; OIDC/MFA/networked residual remains. **SEC-004 remains OPEN.**
- **P2-020c / SEC-015 / SEC-016**: local closes stand. Residuals (do not reopen local closes): ADR-006 OIDC/MFA/HttpOnly cookies before networked/pilot; claim plaintext shown once; claim token in URL path (no-referrer); parent-mobile still stores raw demo Bearer (follow-up); no FERPA/COPPA cert. **SEC-004 untouched.**
- **SEC-008**: subscription (SSE/snapshot) slice **CLOSED**. Accepted residual / deferred: export APIs (**P2-021c**) and async workers (**P2-021d**) when built (still absent); future WebSocket must match school+role rules.
- Other open (non-high): SEC-010 (media URL, low); SEC-009 accepted residual M0; SEC-011 accepted agent workflow.
- Roadmap not started: **RG-016** Exceptions/Admin, displays, website, analytics, native beyond Expo shell.

## Nothing waiting on Chandra for local synthetic engineering
Deferred (do not block local work): D02 remote, D04 pilot school, D05 hardware, D06/D07 live policy, D08 custody (M3), D09 SMS/SIS, store signing.

Next demo target (wave acceptance): same student/school/session/authorization throughout — Jordan Oakridge Enhanced seed preferred — Parent creates delegation → delegate no-app QR → Teacher validates → backend authorizes release → staff confirms physical handoff → ParentView **and** RCC show same outcome. Mint signed tokens (`npm run mint-token -w @rideguard/cloud-api`). `SIGNAL_ACTUATION_ENABLED=false`.
