# Daily engineering status

Date and repository revision: **2026-10-09 CT** — local `/workspace/rideguard` **main `1a47a2f`** (`1a47a2fa0fb973ba5f721c5a0eae8805c52a6732`); tested product commit **`4606f78`** (`4606f78fd2e166751f892e1154ba7a4ab8731056`); running demo serving **`25dd228`** (product tree matches `4606f78`). Board/status update authored by RG Coordinator (P2-053). Named P2-021 gate tip remains **`6cc288f`**. **No remotes** (D02 stay local).

Current milestone: **M1 Standard** + **M2 ParentView / Enhanced** + **M3 RG-016 (partial)** — prior P2-020/021/022 and SEC-010 waves remain closed. **P2-021 G1 claimed (simulated stage only)**; not production/OIDC/pilot. **SEC-004 remains the only open high.** **RG-016 is PARTIALLY COMPLETE, not closed.**

Chandra approved disassociated-visit refusal and same-school owner assignment for local synthetic build at 2:34 PM CT (tasks P2-048a/b/c).

## Current authorized wave — assigned 2026-10-09 CT (from main `1a47a2f`)
- **P2-048a Architect** — contracts for `VISIT_DISASSOCIATED` on handoff and Enhanced reserve/commit (revalidate at state-changing op), and same-school `school_admin`/`exception_operator` exception owner assignment with audit fields. No auto re-link. Local synthetic only.
- **P2-048b Backend** — enforce those contracts server-side; reject stale-version owner updates; ownership grants no extra roles or self-secondary-approval; do not elevate `userOakRcc`.
- **P2-048c RCC** — owner assignment UI bound to P2-048b.
- **P2-049 QA** — run T24–T29 on real TCP PostgreSQL; fail setup if the helper silently falls back to sql.js or PGlite.
- **P2-050 Teacher** — hold reason/disposition missing from list after refresh.
- **P2-051 DevOps** — `postgres-migrate-tcp.sh` must loop all migrations (or retire the script).
- **P2-052 Security** — commit the `4606f78` RG-016 re-check evidence into the repo; **SEC-004 stays OPEN**.
- **P2-053 Coordinator** — board hygiene (`tasks.csv` P2-034..P2-053 + this header). Docs only.

Prior P2-028–P2-047 wave is integrated on main through `1a47a2f` (see `docs/delivery/tasks.csv`). Constraints unchanged: local main only; synthetic data; simulated hardware; `SIGNAL_ACTUATION_ENABLED=false`; no remotes/push, public tunnel, paid service, real messaging, real student data, live hardware, or production deployment. Coordinator has made no product-code changes in this board assignment.

## Previous completed wave / baseline
- **TASK-P2-027 / P2-027c** SEC-010 media URL hardening and independent Security re-check are integrated on local main at merge **`853bf96`** (full `853bf9605c8fbf3840ac1ad2c7f8ee83ed212278`; Backend tip **`771d269`**, Security tip **`b02a78c`**, audited **`71e9f87`**). Scope: no photo/media fetch route, student-photo column, or media table; fetchable `http(s)`, `data:`, `blob:`, and protocol-relative `evidencePointer` values fail closed with `400 EVIDENCE_URL_FORBIDDEN`, while opaque `sim://` remains accepted and is not echoed. **SEC-010 CLOSED with accepted residuals:** no photo product yet; trim+scheme-prefix guard only; `rawPayload` metadata_json can store `https` with no read API; OpenAPI `evidencePointer` remains a free string. No remotes/push or production claim. **SEC-004 remains OPEN (high)**; no G1 re-claim.
- **P2-025 / P2-026 / P2-025c residual wave** — implementation integrated on local main merge **`f446e4b`** (impl tips `4551a47` / `e6b0222`); Security re-check integrated on **`2c5530d`** (tip `a9018bf`, audited `ea85097`). Parent-mobile tests **18/18 PASS**, typecheck **PASS**, probe **4/4 PASS**, Parent-web tests **19/19 PASS**. Parent-mobile Bearer residual **CLOSED**; SEC-016 remains closed. Synthetic/local only; no store build, no OIDC; **SEC-004 remains OPEN**; no G1 re-claim.
- **P2-020 wave (Streams A/B/C)** — plan `evidence/status/WAVE_P2-020_PLAN.md`; **closed on tip `37cd457`**. P2-021 full re-matrix is **CLEAN** on named tip `6cc288f` with signed-synthetic inject coverage plus required browser, Teacher Enhanced, and Jordan journeys passed. **G1 claimed (simulated stage only)**; not production/OIDC/pilot. Evidence: `evidence/test-runs/2026-09-25-p2-021-gate-rematrix-6cc288f/`. **SEC-004 remains the only open high.**
- **TASK-P2-021** (Stream B Integrated QA) — evidence merged onto local main via **`3627215`**. Full gate **CLEAN** on `6cc288f` (parent-enhanced **15/15 incl. T18**, remaining inject suites and required browser journeys passed). **G1 claimed (simulated stage only)**; no staging/pilot/production/OIDC claim. Evidence: `evidence/test-runs/2026-09-25-p2-021-gate-rematrix-6cc288f/`. Branch: `task/P2-021-integrated-qa`.

## Recently closed / integrated
- **TASK-P2-025c** Security parent-mobile Bearer residual re-check — **integrated @ `2c5530d`** (Security tip `a9018bf`; audited `ea85097`); decision **CLOSE** parent-mobile residual, SEC-016 finding stays **CLOSED**, SEC-004 **OPEN** and untouched. Evidence: `evidence/handoffs/TASK-P2-025c-security-recheck.md`; probe **4/4**, parent-mobile **18/18**, typecheck **PASS**. No G1 re-claim. Residuals preserved: OIDC/MFA/HttpOnly cookie session, insecure local HMAC default, env Bearer override, and native device SecureStore not exercised.
- **TASK-P2-027c** Security SEC-010 independent re-check — **integrated @ merge `853bf96`** (Security tip `b02a78c`; audited `71e9f87`). Decision **CLOSE** with accepted residuals: no photo product yet; trim+scheme-prefix guard only; `rawPayload` metadata_json can store `https` with no read API; OpenAPI `evidencePointer` remains a free string. Independent probe **10/10**, focused suite **5/5**; evidence: `evidence/handoffs/TASK-P2-027c-security-recheck.md`. **SEC-004 remains OPEN and untouched.** Synthetic/local only; no production/OIDC claim; no G1 re-claim.
- **TASK-P2-025** Parent-mobile signed synthetic Bearer follow-up — **integrated @ `f446e4b`** (impl `4551a47`; branch `task/P2-025-parent-mobile-bearer`); parent-mobile tests **18/18 PASS** and typecheck **PASS**; raw Bearer is no longer persisted. P2-025c Security re-check **integrated @ `2c5530d`**; parent-mobile residual **CLOSED**, SEC-016 remains closed; no G1, **SEC-004 OPEN**.
- **TASK-P2-026** Parent polish — **integrated @ `f446e4b`** (impl `e6b0222`, combined P2-025 handoff); parent-web tests **19/19 PASS**; newest-first plan-change history and ChildCard Pickup deep-link. Non-blocking, synthetic/local only; no G1. Residual wave closed by P2-025c.
- **TASK-P2-021e** T18 wrong-window oracle/product alignment — implementation integrated @ `e2b92ac` (impl `115a4ba`, branch tip `694991a`); focused QA evidence @ `895053b` on `a1bf220`, parent-enhanced **15/15 incl. T18 PASS**. The subsequent full P2-021 re-matrix is **CLEAN** on named tip `6cc288f`; see the rematrix evidence path. **G1 is claimed for simulated stage only; SEC-004 remains OPEN.**
- **TASK-P2-020c** Security SEC-015/016 re-check — **integrated @ `d7b52bc`** (Security tip `89bf6e2` on branch `task/P2-020c-sec015-016-recheck`; audited `633eaff`); **SEC-015 CLOSED**, **SEC-016 CLOSED** (local parent-web/delegate-web demo). Parent-mobile Bearer residual subsequently closed by P2-025c; residuals: ADR-006 OIDC/MFA, claim plaintext once, claim-in-URL, insecure local HMAC default, env Bearer override, and device SecureStore not exercised. **SEC-004 OPEN**. No G1.
- **TASK-P2-021** Integrated QA gate — prior T18 blocker is cleared by the full re-matrix: named tip **`6cc288f`**, signed-synthetic inject matrix clean, browser harness/shells clean, Teacher Enhanced and Jordan shared-outcome journeys passed. Evidence merged via **`3627215`**; **G1 claimed (simulated stage only)**, not production/OIDC/pilot. Evidence: `evidence/test-runs/2026-09-25-p2-021-gate-rematrix-6cc288f/`.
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
**SEC-004** (live actuation; no remediation implementation opened) is the **only open high**. **SEC-003 / SEC-008 / SEC-015 / SEC-016 are CLOSED** on evidenced local slices (with documented residuals). **P2-021 G1 is claimed for simulated stage only; this is not a production/OIDC/pilot claim.**

## Wave checkpoint criteria
- P2-028 must report exact executed/skipped/blocked catalog rows and the final integrated commit; the prior simulated G1 claim on `6cc288f` is not extended to the new tip automatically.
- P2-029 through P2-031 require implementation evidence and tests before any task is marked done.
- P2-032 must report whether local processes remain running; localhost is not a public preview.
- P2-033 must distinguish approved architecture, proposed ADRs, local-only work, and external-decision work.

Prior completion remains: **TASK-P2-027c** is integrated at merge **`853bf96`**; SEC-010 is **CLOSED** with accepted residuals above; **SEC-004 remains OPEN and untouched**. No G1 re-claim is made by this board update.

## RG-016 status: 2026-10-09

RG-016 is **PARTIALLY COMPLETE**, not closed. Full record: `evidence/handoffs/RG-016.md`.

- Approved by Chandra 2026-10-03 for local synthetic only: A2, B1, C3, D1, E1.
- Implemented and verified:
  - Tested product commit `4606f78fd2e166751f892e1154ba7a4ab8731056`.
  - QA P2-045 final: 0 failures, 0 skips on sql.js and pglite (`evidence/test-runs/2026-10-09-p2-045/final-4606f78.md`).
  - Security re-check: PASS on `4606f78`.
  - Demo P2-046 serving `25dd228` (product `4606f78`); real cancel probe PASS (`evidence/test-runs/2026-10-09-p2-046-demo-refresh/`).
- Supported:
  - `school_admin` session close and reopen with server reconciliation; immutable closure reports; atomic.
  - Proposal, then authenticated secondary approval by a different eligible person; server-owned revision; invalidation.
  - `mismatched_tag_plate` visit-observation disassociation. The case stays open. A disassociated visit is blocked from batch create, stage and authorize-exit.
  - D1: evidence references rejected.
  - E1: no narrative; client custody text rejected.
- Intentionally blocked:
  - `unreadable_plate` (needs D1 evidence).
  - `duplicate_active_visit`.
  - `missing_student` retain.
  - `invalid_qr` and `late_parent` (guardian-only routes).
  - Six exception types with no resolution.
  - Delegated RCC close.
- Deferred / unfinished:
  - Case owner assignment route and rule — **approved 2026-10-09 2:34 PM CT** (same-school `school_admin`/`exception_operator`); implementation P2-048a/b/c. Ownerless cases cannot be closed until that lands.
  - Handoff and Enhanced reserve/commit still accept a disassociated visit — **refusal approved 2026-10-09 2:34 PM CT**; implementation P2-048a/b.
  - No API route to mark a visit exited or a batch closed.
  - Closure report holds counts only, not held staff ids.
  - Fixed acknowledgement and reopen reason lists pending sign-off.
  - Free-text fields can carry custody text (residual).
  - Resolve-time B1 codes are unreachable because `custody_restriction` and `staff_disagreement` have no resolution.
  - Evidence registry (D1) and custody narrative source (E1, D08) deferred.
  - Outbox event envelope gap.
  - A plain visit resolve writes no audit event.
  - Batch stage and lock don't check affected rows.
  - Batch lock has no disassociation check.
  - pg concurrent batch create may return 500 (fails closed).
  - Real-Postgres txScope covered only by the fake-pool unit test plus demo smoke.

## Decision housekeeping
- **D08** remains Guardian/carpool custody (unresolved, M3).
- **D16** = accepted Parent-web stack (Next.js) / ADR-010 (formerly also labeled under a D08 section title; history preserved).

## Residuals
- **P2-018 / SEC-003**: local close stands; ~~Edge raw Bearer~~ superseded by **P2-019d**; OIDC/MFA/networked residual remains. **SEC-004 remains OPEN.**
- **P2-020c / SEC-015 / SEC-016**: prior local closes stand; **P2-025c closes the parent-mobile Bearer residual without reopening SEC-016**. Residuals remain ADR-006 OIDC/MFA/HttpOnly cookies before networked/pilot; insecure local HMAC default; optional process-env Bearer override; native device SecureStore not exercised; claim plaintext shown once; claim token in URL path (no-referrer); no FERPA/COPPA cert. **SEC-004 untouched.**
- **SEC-008**: subscription (SSE/snapshot) slice **CLOSED**. Accepted residual / deferred: export APIs (**P2-021c**) and async workers (**P2-021d**) when built (still absent); future WebSocket must match school+role rules.
- Other open (non-high): **SEC-009** accepted residual M0; **SEC-011** accepted agent workflow. SEC-010 is closed locally with the accepted residuals above.
- **RG-016** Exceptions/Admin: **PARTIALLY COMPLETE**, not closed (2026-10-09; see `evidence/handoffs/RG-016.md`).
- Roadmap not started: displays, website, analytics, native beyond Expo shell. P2-026 is only optional polish; do not expand scope.

## Chandra decisions (local synthetic)
- **2026-10-15 ~9:30 PM CT:** Chandra **OVERRIDE — Option A APPROVED** as written (staff-confirmed guardian arrival checkpoint). Prior reject widget superseded. **Option A implement integrated:** P2-076/076b contracts + P2-077/077b Backend (merge `fececc5`) + **P2-078/078b Teacher** (merge `ffad2dd`). Staff checkpoint can list + confirm guardian arrival; arrival still grants no authority/handoff. Demo without migration 0017 fails closed on guardian list (no seed catalog). Proposal `docs/architecture/RG016_GUARDIAN_ARRIVAL_PROPOSAL.md` Status: APPROVED. Local synthetic only. **RG-016** and **SEC-004** remain open.
- **2026-10-09 2:34 PM CT:** approved disassociated-visit refusal at handoff/Enhanced reserve/commit and same-school owner assignment (`school_admin`/`exception_operator` only) — see P2-048a/b/c.
Deferred (do not block local work): D02 remote, D04 pilot school, D05 hardware, D06/D07 live policy, D08 custody (M3), D09 SMS/SIS, store signing.

Next demo target (wave acceptance): same student/school/session/authorization throughout — Jordan Oakridge Enhanced seed preferred — Parent creates delegation → delegate no-app QR → Teacher validates → backend authorizes release → staff confirms physical handoff → ParentView **and** RCC show same outcome. Mint signed tokens (`npm run mint-token -w @rideguard/cloud-api`). `SIGNAL_ACTUATION_ENABLED=false`.
- **2026-10-15 CT:** merged P2-059c contracts (tip 9ee8cb4) to main at eb251be (local synthetic, contracts/docs only, 133/133). Open Chandra Qs: guardian arrival recording; delegate arrival without QR; 500 cap on close acknowledgements.
- **2026-10-15 CT:** merged P2-060 teacher hold gate (tip f5ff830) to main at be3adc5 (teacher-web only; unit 72/72, integration 6/6). Open follow-up: Hold on /pickup for pickup_staff/rcc_operator (Chandra decision).
- **2026-10-15 CT:** merged P2-058s security re-check evidence (tip 80d7d55 on 9d518a9) to main at 01a0831 (evidence/ only). D-1/D-2/D-3 PASS; D-4 FAIL (NEW-5 low). Open for Backend: NEW-4 medium (exception proposal/approval/owner ignore rowCount on real Postgres), NEW-5/NEW-6 low. RG-016 and SEC-004 stay open.
- **2026-10-15 CT:** merged P2-059b backend owner/reserve rules (impl 073eddc, tip df5c188) to main at 62bad59. cloud-api 496/496 on sql.js and PGlite; new suite 14/14 each; additive migration 0016_p2_059c_visit_party.sql; family match fail-closed (VISIT_MISMATCH) without QR/visit_party. RG-016 and SEC-004 stay open. Next: P2-061 (NEW-4/5/6) rebases from new main tip.
- **2026-10-15 CT:** merged P2-061 exception row-count guards (impl 0b861d0, tip 545c9d1) to main at 14dde57. cloud-api 520/520 on sql.js and PGlite; tsc clean; NEW-4 (CAS-first, 0 rows → 409 STALE_VERSION), NEW-5 (retain/hold non-string → 422), NEW-6 (23505 race) addressed; throwaway pg race probe 0 bad rounds. RG-016 and SEC-004 stay open. Follow-ups: hold vs retain staff-id code parity; invalid-calendar-date 500 on session create; pg full-suite harness.
- **2026-10-15 CT:** merged P2-061b hold staff-id code parity (impl 084ea9e, tip cd08e05) to main at 7a7ef42. cloud-api 530/530 on sql.js and PGlite; tsc clean; hold non-string responsibleStaffId → 422 RESPONSIBLE_STAFF_INVALID (matches retain); blank string still VALIDATION; trim normalization not done. RG-016 and SEC-004 stay open. Follow-ups still open: retain/hold trim align; invalid-calendar-date 500 on session create.
- **2026-10-15 CT:** merged P2-061s security re-check evidence (tip a34dfc4 on af41ae3) to main at d703edd (evidence/ only). NEW-4/5/6 PASS on throwaway pg (:55872); 48/48 same-version races one winner + 409 STALE_VERSION; suite 530/530 sql.js+PGlite; tsc clean; D-1 re-run PASS. RG-016 and SEC-004 stay open.
- **2026-10-15 CT:** merged P2-062 QA delta evidence (tip 4dc763a on d703edd) to main at 2ad3636a6967d70fb5f663220b36ff2120d1a2bf (evidence/ only). cloud-api **530/530** sql.js+PGlite; teacher-web **72/72**; parent-enhanced **19/24** harness debt (VISIT_MISMATCH / visit_party — QA follow-on open, not product). RG-016 and SEC-004 stay open.
- **2026-10-15 CT:** merged P2-062b parent-enhanced visit_party harness (tip 2895542 on 765a77b) to main at eac736e3320535040b80f288e9f74aa390e482b9 (tests + evidence only). parent-enhanced **24/24** sql.js and **24/24** TCP pg; owner-reserve-rules-p2-059b still 14/14 (VISIT_MISMATCH intact). RG-016 and SEC-004 stay open.
- **2026-10-15 CT:** merged P2-063 no-wipe demo refresh evidence (tip 5cad156 on 765a77b, product af41ae3) to main at ac913eda9b551aaed6a52de7086aa0635ff95927 (evidence/ only). Running demo: worktree `/workspace/rideguard-wt-devops-p2063` @ `765a77b`; cloud migrations **0015+0016**; edge **0013+0014**; cancel re-probe **PASS**. Demo processes left untouched. RG-016 and SEC-004 stay open.
- **2026-10-15 CT:** merged P2-071 snapshot-restore repair (tip c0f32e2) to main at 3da355983429db7dca507243af635c9185fcca79 (pgctl + LOCAL_DEMO + disposable evidence). Repair verified on disposable :55432 (72 cloud rows preserved). Live demo untouched.
- **2026-10-15 CT:** merged P2-072 edge migration applicability (tip 7105ed6) to main at b74e054b5a9fe9db1f58d3a7ef31153e19a8f72d (docs + isolated :55433 evidence). **Demo edge NOT migrated**; edge runtime N/A for 0012/0015/0016 (parity/CI only). Board tip after both: b74e054. RG-016 and SEC-004 stay open.
- **2026-10-15 CT:** merged P2-067 teacher-web /pickup Hold visibility (impl 80559aa, tip 6cf1d6a) to main at fff6c9aa20edf138249ec8f4bafd18398cb54f12 (teacher-web only). unit **85/85**; typecheck+build PASS; integration **6/6** vs temp :4167. Read-only Hold panel for `pickup_staff`/`rcc_operator`; no create/clear/override. **Gap:** no `heldAt` on DismissalRow/toDto — UI shows timing unavailable. Reason/staff only when server stored hold detail (P2-050b). Demo processes untouched. RG-016 and SEC-004 stay open.
- **2026-10-15 CT:** merged P2-065a close-session ack 500-char cap contracts (tip 7ef8ff7) to main at 921e9179f0556e32fc02d1c27f926091194fa30c. OpenAPI `maxLength: 500` on `reasonForRemainingOpen`/`nextFollowUp`; over 500 → 422 `VALIDATION`. Contracts 134/134. Unblocks Backend P2-065 and RCC P2-070. Live demo untouched. RG-016 and SEC-004 stay open.
- **2026-10-15 CT:** merged P2-064 guardian arrival decision proposal (tip b98cdd1 / proposal d3bf0c1) to main at 0ac164d931346dca9455407eb86fbbd90471cceb. Docs only: `docs/architecture/RG016_GUARDIAN_ARRIVAL_PROPOSAL.md` (Option A staff-confirmed checkpoint). Awaiting Chandra. No product code. Live demo untouched. RG-016 and SEC-004 stay open.
- **2026-10-15 CT:** merged P2-068 PickupPlanPanel request-loop fix + P2-069 school-tz date display (tip 7676ab6 / P2-068 90d7759) to main at 998fd7a570b17f05bc1204d66046a4a9c5fd151d (parent-web / delegate-web + evidence only). Loop: unstable `children` deps → unbounded GETs (~668/load); after stable refs + load gate → **2 GETs/load**. Dates: school timezone with zone label (plan history, delegation ends, header); delegate QR expiry uses device tz + label (pass contract has no timezone). **Architect gap:** add `timezone` to DelegatePassSnapshot. parent-web **33/33**, delegate-web **31/31**. No guardian-arrival UI. Live demo :3003/:4000 untouched. RG-016 and SEC-004 stay open.
- **2026-10-15 CT:** merged P2-070 RCC close-session ack 500-char cap UI (impl 313952c, tip 612de9c) to main at 6b08060d3982e96a9d0df20c8251c87d3d5e9770 (apps/rcc + evidence). Free-text `reasonForRemainingOpen`/`nextFollowUp`; Unicode code-point 500 cap; live N/500; over 500 disables Close (no truncation). Tests **209** (32 real-API + 177 mocked); typecheck+build PASS. **Gap:** server still awaits Backend P2-065 for 422 over 500; RCC owner panel has no client-side 500 cap yet. Live demo :5173/:4000 untouched. RG-016 and SEC-004 stay open.
- **2026-10-15 CT:** merged P2-065 close-session ack 500-cap + P2-066 strict calendar schoolDate (impls 7936508 / 05763e7, tip 42c921b) to main at 06939da4808123957fcd9568d8b25f26e804dccb (cloud-api + evidence). P2-065: `reasonForRemainingOpen`/`nextFollowUp` max 500 code points → 422 `VALIDATION` (no truncation). P2-066: invalid calendar `schoolDate` → 422 `VALIDATION` (never 500) on session create, delegation create/list, change-request list. cloud-api **591/591** sql.js+PGlite; throwaway pg calendar-date **PASS** (24/24, no 500s). Live demo :4000/:5432 untouched. RG-016 and SEC-004 stay open.
- **2026-10-15 CT:** merged P2-073 session close/reopen/start row-count guards (impl 0385a19, tip f3d39a9) to main at ddb49905859f4e816d1cd14bc52159ca9ea3aacd (cloud-api + evidence). close/reopen/start: 0-row guarded UPDATE → 409 `STALE_VERSION` (+ full rollback on close/reopen). cloud-api **601/601** sql.js+PGlite; throwaway pg race **0/12** violating. Live demo :4000/:5432 untouched. RG-016 and SEC-004 stay open.
- **2026-10-15 CT:** merged P2-074 QA delta evidence (tip 4696bb8 on 549cb87, before P2-073) to main at 1e8af3e5baca138c79626b14c1119f46ee536a43 (evidence/ only). cloud-api **591/591** sql.js+PGlite; teacher-web **85/85**; parent-enhanced **24/24** sql.js; close-ack-cap-p2-065 **14/14** both drivers; session-date-validation-p2-066 **47/47** both drivers; TCP pg parent-enhanced not-run. Demo untouched. RG-016 and SEC-004 stay open.
- **2026-10-15 CT:** merged P2-075 no-wipe demo refresh evidence (tip 6313204 on 549cb87) to main at 878386bf83edac13dd2eb29038f0d28aacb9fcd7 (evidence/ only). Running demo: worktree `/workspace/rideguard-wt-devops-p2075` @ `549cb87` (P2-065..070; **P2-073 not on running tip**); cancel probe **PASS**; Parent pickup-plan **~2 GETs/load**; Teacher /pickup Hold panel present (empty shared session). Demo processes left untouched. RG-016 and SEC-004 stay open.
- **2026-10-15 CT:** merged P2-074b optional P2-073 session-rowcount QA delta evidence (tip 837494d on f7054c2) to main at cb176eb5d3253a1df9c5f0cc4fbf7c35bb3df5a9 (evidence/ only). session-rowcount-p2-073 **10/10** sql.js+PGlite; cloud-api full **601/601** sql.js (+10 vs P2-074); PGlite full not-run. Demo untouched. RG-016 and SEC-004 stay open.
- **2026-10-15 CT:** merged P2-070b RCC real-API close-session ack 500/501 cases (tip adf3af2 on 10aacbb / P2-065) to main at 9d8eaa9865befb39591846f4b4094bf0d1d47e14 (apps/rcc realapi + evidence). RCC **216/216** (39 real-API + 177 mocked); real-API suite **39/39** (p2070b 7 new). Live demo :5173/:4000 untouched. RG-016 and SEC-004 stay open.
- **2026-10-15 ~9:30 PM CT:** board docs — Option A guardian arrival **APPROVED** (Chandra override); P2-064 proposal closed; open implement **P2-076/077/078**; no product code in this commit. RG-016 and SEC-004 stay open.
- **2026-10-15 CT:** merged P2-076 guardian arrival Option A contracts (tip 86b6198 on 3d079ac) to main at 6a75120c492d9c7f3070170f8f7713ea769864ee (contracts/docs only). **ADR-012** accepted; OpenAPI `POST /visits/{visitId}/guardian-arrival` (`confirmGuardianArrival`); codes `PICKUP_RESTRICTED` / `VISIT_PARTY_CONFLICT`; contracts **140/140**. No Backend/Teacher product code. Live demo untouched. RG-016 and SEC-004 stay open.
- **2026-10-15 CT:** merged P2-077 + P2-077b guardian arrival Option A Backend (impls 6104a91 / 326047b, tip 6bdb430 on 8f65343) to main at fececc572e6b7b60193fe9c0910ea1dc95b4a144 (cloud-api + migration 0017 + evidence). POST `/visits/{visitId}/guardian-arrival` + GET `/visits/{visitId}/students/{studentId}/guardians`; additive `visit_party.actor_role`/`source` (0017); **demo NOT migrated / processes untouched**; cloud-api **655/655** sql.js + **655/655** PGlite; arrival grants no authority/handoff/holds clear; QR overwrite unchanged. Unblocks Teacher P2-078 (list source). RG-016 and SEC-004 stay open.
- **2026-10-15 CT:** merged P2-076b staff list-guardians contracts (tip 33809f1 on a6110a4) to main at 751576255312f5fe9b00df60b0560167a853a633 (contracts/docs only). OpenAPI `GET /visits/{visitId}/students/{studentId}/guardians` (`listVisitStudentGuardians`); names only; restricted → opaque `See office`; contracts **145/145**. No Backend/Teacher product code. Live demo untouched. RG-016 and SEC-004 stay open.
- **2026-10-15 CT:** merged P2-078 + P2-078b Teacher guardian arrival Option A UI (impl 33cffb5, tip 81c2cfd on 74b73d8) to main at ffad2ddb9fefb60aeaa8b1ee5a3aabae91c472a3 (teacher-web + evidence). Enhanced checkpoint **Confirm guardian present**; live `listVisitStudentGuardians` (**seed catalog removed**); restricted → See office; confirmable-only; unit **99/99**; live integration **9/9** on temp :4179; **demo without 0017 fails closed** on list (Guardian list unavailable). No handoff enable / hold clear. Demo processes untouched. RG-016 and SEC-004 stay open.
- **2026-10-15 ~9:57 PM CT:** merged P2-080 QA Option A guardian arrival evidence (tip 400b1f0 on ff6dec7) to main at d996a7b7e7f510fa9328512c07a8475dfff29c5b (evidence/ + acceptance test only). cloud-api **655/655** sql.js + **655/655** PGlite; QA acceptance **7/7** per driver; teacher-web unit **99/99** + live integration **9/9**; Teacher browser /pickup confirm **PASS**; **no defects**. Demo untouched. RG-016 and SEC-004 stay open; ADR-012 Q1–Q4 still with Chandra.
