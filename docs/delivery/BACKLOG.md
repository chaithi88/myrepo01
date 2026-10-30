# RideGuard delivery backlog

See also [PROGRESS_ACCOUNTING.md](./PROGRESS_ACCOUNTING.md) — do not equate row counts with product completion.

Expanded from `docs/source-package/templates/initial_backlog.csv`.  
Owners use roster names from `docs/source-package/agents/ROSTER.json`.

## Milestone overview

| Milestone | Intent | Gate |
|-----------|--------|------|
| M0 | Foundation: contracts, schema, ADRs, CI, inventory | G0 |
| M1 | Standard vertical slice (sim arrival → handoff → sim exit) | G1 partial |
| M2 | Enhanced authz + delegate + verifier | G1 Enhanced |
| M3 | Full product surfaces | G1 complete |
| M4 | Integrations, hardware bench, ops | G2 |
| M5–M6 | Shadow/pilot/production evidence | G3–G5 |

## First implementation wave (after M0 review) — max 3 non-overlapping

| Task ID | Backlog | Owner | Paths | Dependencies | Acceptance (summary) | Evidence path |
|---------|---------|-------|-------|--------------|----------------------|---------------|
| TASK-W1-001 | RG-006 | **RG Backend** | `services/cloud-api`, `packages/domain`, `database/` | M0 reviewed (RG-002/004) | **Done locally**: sql.js persistence + API tests; Postgres path documented (L01) | `evidence/handoffs/TASK-W1-001.md`, `evidence/test-runs/2026-09-17-w1-001-cloud-api/` |
| TASK-W1-002 | RG-005 | **RG Design** | `packages/ui`, `docs/design/` | RG-001 | Tokens + critical states: normal, stale, error, denied for RCC/Teacher key screens; no bay UI | `evidence/handoffs/TASK-W1-002.md`, `docs/design/` — **integrated on main @ 78fa722** |
| TASK-W1-003 | RG-007 (simulators only) | **RG Edge** | `services/edge`, `packages/device-adapters`, `tests/device-fixtures` | Soft: domain types from M0; full workflow host waits on W1-001 | Simulated RFID/LPR/loop adapters emit normalized observations; duplicate-safe fixture tests; labeled **simulated** | `evidence/handoffs/TASK-W1-003.md` — **integrated on main** (device-adapters 15/15) |

| TASK-W1-004 | Design follow-on | **RG Design** | `docs/design/screens/` | W1-002 | Enhanced verification + delegate QR state matrices (docs-first) | `evidence/handoffs/TASK-W1-004.md` — **integrated on main @ aa183cd** |
| TASK-W1-005 | Design follow-on | **RG Design** | `docs/design/screens/` | W1-002 | ParentView Today state matrix (docs-first) | `evidence/handoffs/TASK-W1-005.md` — **integrated** |
| TASK-W1-006 | Backend follow-on | **RG Backend** | `services/cloud-api` | W1-001 | Edge observation ingest + Enhanced verification write | `evidence/handoffs/TASK-W1-006.md` — **integrated** |
| TASK-W1-007 | Edge follow-on | **RG Edge** | `services/edge` | W1-006 | Durable NDJSON log + observation forwarder + Fastify host (simulated) | `evidence/handoffs/TASK-W1-007.md` — **integrated** |
| TASK-W1-008 | RG-008 | **RG RCC** | `apps/rcc` | W1-005/W1-007 | RCC Live vs real cloud-api | `evidence/handoffs/TASK-W1-008.md` — **integrated** |
| TASK-W1-009 | RG-009 | **RG Teacher** | `apps/teacher-web` | W1-008 soft | TeacherView M1 Standard staging + handoff | `evidence/handoffs/TASK-W1-009.md` — **integrated** |
| TASK-W1-011 | Design D03 doc-align | **RG Design** | `docs/design`, `packages/ui/README` | brand pack | Scrub TEMPORARY/D03-unresolved wording after Kit theme accept | `evidence/handoffs/TASK-W1-design-d03-doc-align.md` — **integrated** |
| TASK-W1-010 | RG-010 | **RG QA** | `tests/`, `evidence/test-runs/`, `docs/acceptance/` | RG-008/009 | Standard slice failure + reconnect evidence | `evidence/handoffs/TASK-W1-010.md` — **done (priority SIMULATED; T02–T11,T13–T16 not-run)** |
| TASK-W1-012 | Backend polish | **RG Backend** | `services/cloud-api` | W1-008/009 gaps | Hold/retain + GET /v1/batches + session snapshot (SSE deferred) | `evidence/handoffs/TASK-W1-012.md` — **integrated** |
| TASK-W1-013 | Design components | **RG Design** | `docs/design/components/` | brand+logo | Shared RCC/Teacher/Parent component specs | `evidence/handoffs/TASK-W1-013.md` — **integrated** |
| TASK-W1-015 | RG-008 polish | **RG RCC** | `apps/rcc` | W1-012 | Live hold/batches/snapshot + brand logo | `evidence/handoffs/TASK-W1-015.md` — **integrated** |
| TASK-W1-014 | Edge signals | **RG Edge** | `services/edge` | W1-007 | Signal journal + sim feedback | `evidence/handoffs/TASK-W1-014.md` — **integrated (SIMULATED; actuation off)** |
| TASK-W1-016 | RG-010 expand | **RG QA** | `tests/`, `docs/acceptance/` | W1-010/012 | Expanded G1 evidence | `evidence/handoffs/TASK-W1-016.md` — **integrated (SIMULATED; G1 still open)** |
| TASK-W1-017 | Backend freshness | **RG Backend** | `services/cloud-api` | W1-012 | SSE events + snapshot freshness fields | `evidence/handoffs/TASK-W1-017.md` — **integrated** |
| TASK-W1-018 | Teacher hold UI | **RG Teacher** | `apps/teacher-web` | W1-012 | Hold/retain UI | `evidence/handoffs/TASK-W1-018.md` — **integrated** |
| TASK-W1-019 | DevOps Postgres | **RG DevOps** | `infra/` | L01 | PGlite disposable PG path + CI job | `evidence/handoffs/TASK-W1-019.md` — **integrated (PGlite)** |
| TASK-W1-021 | RCC SSE | **RG RCC** | `apps/rcc` | W1-017 | Adopt SSE + freshness | `evidence/handoffs/TASK-W1-021.md` — **integrated** |
| TASK-W1-022 | Backend PG wire | **RG Backend** | `services/cloud-api` | W1-019 | PGlite/pg store swap | `evidence/handoffs/TASK-W1-022.md` — **integrated (sql.js default; PGlite/pg optional)** |
| TASK-W1-023 | Backend SEC-001 | **RG Backend** | `services/cloud-api` | SEC-001 | Per-route role gates + denial tests | `evidence/handoffs/TASK-W1-023.md` — **integrated; SEC-001 closed** |
| TASK-W1-024 | RCC vitest | **RG RCC** | `apps/rcc` | W1-020 | Safe vitest upgrade | `evidence/handoffs/TASK-W1-024.md` — **integrated @ 990c0d9** |
| TASK-W1-025 | Teacher SEC-006 | **RG Teacher** | `apps/teacher-web` | W1-020/SEC-006 | Clear next/postcss high advisories | `evidence/handoffs/TASK-W1-025.md` — **integrated; SEC-006 closed** |
| TASK-W1-020 | Security TM | **RG Security** | `docs/security/` | RG-003 | Threat model + vuln review | `evidence/handoffs/TASK-W1-020.md` — **integrated (findings open)** |

Integrator: **RG Coordinator**. Wave-1 implementation trio was W1-001..003; W1-004 is Design follow-on (docs-only). D02: stay local (user skipped remote-owner prompt).

## Full backlog (status after M0 scaffolding)

| task_id | milestone | owner | deliverable | status |
|---------|-----------|-------|-------------|--------|
| RG-001 | M0 | RG Product | Requirements and traceability | **done** (`docs/product/REQUIREMENTS_TRACEABILITY.md`) |
| RG-002 | M0 | RG Architect | Authority schema and state contracts | **done** (OpenAPI + payloads + domain transitions) |
| RG-003 | M0 | RG Security | Threat model and access matrix | **done (specified+sim)** — SEC-001..005 open for remediations |
| RG-004 | M0 | RG DevOps | Repository CI and simulation environment | **partial→PGlite done** (TCP Docker optional) |
| RG-005 | M0 | RG Design | Design tokens and critical screen states | **done** (integrated `78fa722`; tokens + state matrices; UI selfcheck 8/8) |
| W1-004 | Design | RG Design | Enhanced verification + delegate QR matrices | **done** (docs; `aa183cd`) |
| RG-006 | M1 | RG Backend | Tenant roster session and domain core | **implemented (local SQLite)** — see `evidence/handoffs/TASK-W1-001.md` |
| RG-007 | M1 | RG Edge | Device simulators and local authority | **done (simulated)** — adapters+fixtures integrated; Nest host/RCC streams next |
| RG-008 | M1 | RG RCC | Live queue and batch operations | **done (simulated local)** — Live app; hold/batches/snapshot + SSE freshness closed by W1-012/015/017/021 (simulated); residual: observed signal / live actuation (SEC-004) |
| RG-009 | M1 | RG Teacher | Classroom staging and pickup confirmation | **done (simulated local Standard)** — hold/retain UI closed by W1-012/018 (simulated); Enhanced verifier landed P2-006; residual: classroom filter polish; shared demo outcome → P2-023 |
| RG-010 | M1 | RG QA | Standard slice and failure evidence | **expanded SIMULATED** — browser E2E not-run; G1 not claimed |
| RG-011–RG-027 | M2–M6 | (see tasks.csv) | ParentView P2-000..019d integrated; **P2-020 integrated demo wave closed**; P2-025/026/025c residual wave closed; **P2-027 + P2-027c SEC-010 close integrated @ `853bf96`** | **local synthetic wave closed; SEC-004 remains open; SEC-010 CLOSED with accepted residuals** |


## ParentView / M2 activation wave (2026-09-17)

Independent of open M1/SEC-001 work. D02 local; synthetic only; Standard/Enhanced only; no pickup-bay; no real SMS/store submit.

| Task ID | Backlog | Owner | Paths | Dependencies | Acceptance (summary) | Evidence path |
|---------|---------|-------|-------|--------------|----------------------|---------------|
| TASK-P2-001 | RG-012 | **RG Parent** | `apps/parent-web` | Design W1-005; Backend P2-002 soft | Parent web shell + synthetic sign-in + Today for linked children only; brand tokens; freshness/denied/empty states | `evidence/handoffs/TASK-P2-001.md` — **integrated @ 012fab8** |
| TASK-P2-002 | RG-011 soft / guardian APIs | **RG Backend** | `services/cloud-api`, contracts | Architect P2-000 | Guardian relationships, invitations/pending, linked-children Today read APIs (family-scoped); synthetic seed family | `evidence/handoffs/TASK-P2-002.md` — **integrated @ f48db10** |
| TASK-P2-000 | contracts | **RG Architect** | `packages/contracts`, OpenAPI, ADRs | none | Parent/guardian/delegation OpenAPI + event payloads aligned with RCC/Teacher; ADR note on parent-web stack (Next vs Vite) | `evidence/handoffs/TASK-P2-000.md` — **integrated @ 74f2203** (ADR-010 Next.js) |
| TASK-P2-003 | Design | **RG Design** | `docs/design/screens/` | W1-005/013 | Mobile-first Parent onboarding, pickup-plan change, vehicles/drivers, create-delegation, settings state matrices | `evidence/handoffs/TASK-P2-003.md` — **integrated @ 6de698b** |
| TASK-P2-004 | RG-011 | **RG Backend** | `services/cloud-api` | P2-000; SEC-002 | Enhanced reservation→commit→consume protocol; concurrency tests; no live claim | `evidence/handoffs/TASK-P2-004.md` — **integrated; SEC-002 closed** |
| TASK-P2-005 | RG-012 | **RG Parent** | `apps/delegate-web` | P2-004 | Expiring opaque-token delegate page + rotating QR presentation; invalid/consumed/revoked states; no SW cache of active QR | `evidence/handoffs/TASK-P2-005.md` — **integrated @ 575492d** (SEC-014 mint still mock) |
| TASK-P2-010 | SEC-014 | **RG Backend** | `services/cloud-api`, contracts | P2-005 | Public claim resolve + presentation mint/renew HTTP; Security re-check to close SEC-014 | `evidence/handoffs/TASK-P2-010.md` — **integrated; SEC-014 KEEP OPEN** (Security re-check @ 2c84d9c) |
| TASK-P2-011 | Parent mint flip | **RG Parent** | `apps/delegate-web` | P2-010 | Replace SYNTHETIC presentation mint with live claim/mint/renew APIs | `evidence/handoffs/TASK-P2-011.md` — **integrated @ 5e87ad0** |
| TASK-P2-012 | SEC-014 rate-limit | **RG Backend** | `services/cloud-api` | P2-010 | Bound public `/v1/claims/*` abuse rate-limit; require approve-access before mint if Security mandates | `evidence/handoffs/TASK-P2-012.md` — **integrated; SEC-014 closed** |
| TASK-P2-013 | Parent approve-before-mint | **RG Parent** | `apps/delegate-web` | P2-012 | resolve=GET only; approve then mint; map ACCESS_NOT_APPROVED + RATE_LIMITED | `evidence/handoffs/TASK-P2-012-parent-approve-gate.md` — **integrated @ ddd3a5b** (board id P2-013) |
| TASK-P2-014 | SEC-012/013 | **RG Backend** | `services/cloud-api` | P2-007 | Harden relationship isolation + invitation/linking denials per SEC-012/013; Security re-check | `evidence/handoffs/TASK-P2-014.md` — **integrated; SEC-012/013 closed** (Security re-check @ 425b540) |
| TASK-P2-015 | Enhanced seed | **RG Backend** | `services/cloud-api` seed | P2-006 | Seed ready Jordan dismissal on Enhanced session for physical-after-consume live path | `evidence/handoffs/TASK-P2-015.md` — **integrated @ 41ebe9a** (relative claim/window TTLs; synth-claim eligible) |
| TASK-P2-016 | RG-012 residual closure | **RG Parent** | `apps/delegate-web` | P2-011 | Close qrcode TS2307 via install-only dependency resolution; delegate-web typecheck PASS; 25/25 tests; no package/lock edits | `evidence/handoffs/TASK-P2-016.md` — **integrated @ d63469f** (install-only; G1 not claimed) |
| TASK-P2-017 | Synthetic CSV import validate/preview/commit (SEC-005) | **RG Backend** | `services/cloud-api`, `database/`, `tests/` | SEC-005 / P2-002 | synthetic CSV schema + validate/preview/commit/checksum; school-review queue for relationship diffs; reject privilege columns; idempotent+audit; negative tests; Security re-check required before closing SEC-005; no real SIS | `evidence/handoffs/TASK-P2-017.md` — **integrated; SEC-005 closed** (Security re-check @ a944ab4) |
| TASK-P2-018 | Signed synthetic auth tokens (SEC-003 local hardening + Security re-check) | **RG Backend / RG Security** | `services/cloud-api`, `tests/`, `docs/security/` | SEC-003 | Signed synthetic token validation and independent local re-check; networked/OIDC/MFA residual explicit; no real credentials | `evidence/handoffs/TASK-P2-018.md`, `evidence/handoffs/TASK-P2-018-security-recheck.md` — **integrated @ d2fcb94**; SEC-003 CLOSED for local raw-Bearer finding; SEC-004 remains OPEN; no G1 |
| TASK-P2-019d | Edge signed synthetic-token clients | **RG Edge** | `services/edge`, `packages/device-adapters`, `tests/device-fixtures` | P2-018 | Local Edge forwarder mints signed HS256 JWT Bearer through `@rideguard/api-client`; raw UUID rejected; api-client 1, device-adapters 19, Edge 44 tests and smoke pass; no G1 | `evidence/handoffs/TASK-P2-019d.md` — **integrated @ 2c34410**; P2-019 client mint wave complete; SEC-004 remains OPEN; networked residual remains |
| TASK-P2-019c | RCC signed synthetic-token clients | **RG RCC** | `apps/rcc` | P2-018 | Local RCC HTTP/SSE demos mint HS256 JWT Bearer headers; raw UUID rejection; build, 34 tests, and smoke pass; no G1 | `evidence/handoffs/TASK-P2-019-rcc.md` — **integrated @ f2edd64**; P2-019d Edge mint integration complete; SEC-003 locally CLOSED; networked residual remains |
| TASK-P2-019b | Teacher signed synthetic-token clients | **RG Teacher** | `apps/teacher-web` | P2-018 | Local Teacher HTTP clients mint HS256 JWT Bearer headers; raw UUID rejection; typecheck, tests, integration, build, and mint checks pass; no G1 | `evidence/handoffs/TASK-P2-019-teacher.md` — **integrated @ 0f16e00**; P2-019d Edge mint integration complete; SEC-003 locally CLOSED; networked residual remains |
| TASK-P2-019a | Parent/delegate signed synthetic-token clients | **RG Parent** | `apps/parent-web`, `apps/delegate-web`, `packages/api-client` | P2-018; P2-011/013 | Local Parent/Delegate demos use signed HS256 JWT Bearer headers; public claim and approve-before-mint flows preserved; typechecks, tests, and live smokes pass; no G1 | `evidence/handoffs/TASK-P2-019.md` — **integrated @ 3ae1d56**; P2-019d Edge mint integration complete; SEC-003 locally CLOSED; networked residual remains |
| TASK-P2-006 | RG-013 | **RG Teacher** | `apps/teacher-web` | P2-004 | Enhanced verifier/scanner UI; scan ≠ consume; physical handoff separate | `evidence/handoffs/TASK-P2-006.md` — **integrated @ 5324a60** (simulated; seed gap closed by P2-015) |
| TASK-P2-007 | Security | **RG Security** | `docs/security/` | P2-000 | Parent/delegate threat slice: relationship authz, QR abuse, privacy, token handling | `evidence/handoffs/TASK-P2-007.md` — **integrated @ e9c39a5** (SEC-002/005/012/013/014/015/016 closed; SEC-003 local CLOSED; **SEC-004 remains OPEN**) |
| TASK-P2-008 | RG-014 | **RG QA** | `tests/`, `docs/acceptance/` | P2-001+ | Parent E2E/permission/concurrency plan + harness; T17–T30 mapping; not-run marked | `evidence/handoffs/TASK-P2-008.md` — **integrated @ 16e2796**; re-verify **integrated @ 5fe31ff** (23/23 simulated pass on `bc46f89`/P2-015; T24–T29/browser not-run; G1 not claimed) |
| TASK-P2-009 | RG-012 native | **RG Parent** | `apps/parent-mobile` | P2-001 | Expo app shell, secure token storage stubs, deep-link routing; document signing blockers; not a store build | `evidence/handoffs/TASK-P2-009.md` — **integrated @ 381771e** (shell only; not store-ready) |

Integrator: **RG Coordinator**. G1 claims remain stage-scoped; this board records only the P2-021 simulated-stage claim.


## P2-020 integrated demo wave (2026-09-25) — **closed** on local main tip `37cd457`

Three streams after P2-019d client mint integration are complete. **G1 claimed (simulated stage only)** from the clean P2-021 re-matrix on `6cc288f`; not production/OIDC/pilot. **SEC-004 remains OPEN.** D02 local; synthetic only; `SIGNAL_ACTUATION_ENABLED=false`. **P2-025 + P2-026 implementation is integrated on local main tip `f446e4b`; P2-025c Security re-check is integrated on local main tip `2c5530d`.** Roadmap (do **not** start now): **RG-016** Exceptions/Admin, displays, website, analytics, native beyond Expo shell — remain backlog.

| Task ID | Backlog | Owner | Paths | Dependencies | Acceptance (summary) | Evidence path |
|---------|---------|-------|-------|--------------|----------------------|---------------|
| TASK-P2-020 | RG-012 residual | **RG Parent** | `apps/parent-web`, `apps/delegate-web` | tip `7a5b3e2`; Design P2-003; Backend **P2-020a** | Stream A ParentView completion: pickup-plan view + permitted change requests; parent-side delegation create/approval-status/expiry display/revoke; clear pending/failed/expired/revoked/completed; guardian linking/onboarding beyond demo actor selector; SEC-015/016 remediation with Security. **Demo (SAME student/school/session/authorization — Jordan Oakridge Enhanced seed preferred):** Parent creates delegation → delegate no-app QR → Teacher validates → backend authorizes release → staff confirms physical handoff → ParentView **AND** RCC show same outcome. No G1. Branch: `task/P2-020-parent-completion` | `evidence/handoffs/TASK-P2-020.md` — **integrated @ 857d95d** (impl `18d2e35`; tip `25361fd`); parent-web unit **17/17** PASS; live smoke PARENT_P2_020_LIVE_SMOKE_OK claimed; SEC-015/016 local-demo patterns; no G1 |
| TASK-P2-020a | RG-011/012 APIs | **RG Backend** | `services/cloud-api`, seed/fixtures | tip `7a5b3e2` | Backend APIs for Parent completion: expiry enforced by backend time/policy (not UI-only); pickup-plan read/change-request APIs if missing; delegation create/list/revoke/status with server expiry; seed/fixture for single integrated demo identity. Parent UI waits on API handoff. Branch: `task/P2-020a-backend-parent-apis` | `evidence/handoffs/TASK-P2-020a.md` — **integrated @ 958fd3a** (impl `0cc9149`; tip `e1e2a8b`); cloud-api **123/123** PASS post-merge; unblocks Parent P2-020; no G1; SEC-004 open |
| TASK-P2-020b | Design support | **RG Design** | `docs/design/screens/` (gap fill) | P2-003 matrices | Apply existing P2-003 matrices to Parent implementation; gap fill only if matrices missing for required states. Branch optional `task/P2-020b-design-parent-states` or docs-only | `evidence/handoffs/TASK-P2-020b.md` — **integrated @ d03fbf2** (tip `6b59b17`); docs-only; no G1 |
| TASK-P2-020c | SEC-015/016 | **RG Security** | `docs/security/` | After Parent+Backend remediation integrated | SEC-015/016 re-check; close only with evidence. Do **not** start close until remediation handoff | `evidence/handoffs/TASK-P2-020c-security-recheck.md` — **integrated @ d7b52bc** (Security tip `89bf6e2`/`ff61a66`; audited `633eaff`); **SEC-015 / SEC-016 CLOSED** local-demo; parent-mobile Bearer residual closed by P2-025c; residuals OIDC, claim-in-URL; **SEC-004 OPEN**; no G1 |
| TASK-P2-021 | RG-014 | **RG QA** | `tests/`, `docs/acceptance/`, `evidence/test-runs/` | After Coordinator integrates Stream A (+ Teacher/RCC support) onto one tip | Stream B Integrated QA on THAT tip. Browser E2E **required**. Cover Standard+Enhanced; cross-family/cross-school; expired/revoked/duplicate consume; hold/retain/partial; stale version/UI; disconnect/restart/reconnect no unsafe replay; physical ≠ electronic auth. Record commands/env/results/paths. If browser unavailable, document exact missing capability and continue other tests. Do not lower G1 bar. Branch: `task/P2-021-integrated-qa` | `evidence/handoffs/TASK-P2-021.md` — **integrated via merge `3627215`**; named gate tip **`6cc288f`** (`6cc288f11e0b34d471963f32805a771573a49565`); full gate **CLEAN**; **G1 claimed (simulated stage only)**, not production/OIDC/pilot; SEC-004 remains OPEN. Evidence: `evidence/test-runs/2026-09-25-p2-021-gate-rematrix-6cc288f/` |
| TASK-P2-021a | SEC-008 (+015/016 support) | **RG Security** | `docs/security/`, evidence | Can start immediately | SEC-008 scope review: evidence what WS/export/job scope exists; file remediation tasks or close with evidence. Parallel to Stream A; support 015/016 awareness | `evidence/handoffs/TASK-P2-021a.md` — **integrated @ 511d50d** (tip `1b8ef86`); SEC-008 **KEEP OPEN** (medium); SSE school-scoped without requireRole; WS/export/async absent; remediation P2-021b/c/d opened; no G1 |
| TASK-P2-021b | SEC-008 SSE role gate | **RG Backend / RG Security** | `services/cloud-api` | **P2-021a** | SSE/snapshot staff live-read role gate: `requireRole` staff live-read set (matrix-aligned; **guardian must not** get schoolwide live stream / snapshot) on `GET …/events` and `GET …/snapshot`; negatives guardian → ROLE_DENIED; cross-school still SESSION_NOT_FOUND; allowed staff succeed. Security re-check before closing subscription slice of SEC-008. Branch: `task/P2-021b-sse-live-read-roles` | `evidence/handoffs/TASK-P2-021b.md`, `evidence/handoffs/TASK-P2-021b-security-recheck.md` — **integrated @ a61966d** + Security re-check **@ d7b52bc** (tip `ff61a66`); **SEC-008 CLOSED** (SSE/snapshot slice); export/async **deferred P2-021c/d**; **SEC-004 OPEN**; no G1 |
| TASK-P2-021c | SEC-008 export authz | **RG Backend / RG Security** | export APIs when built | When export is scheduled (after P2-021a) | Export school/role/audit authz when export API is built — do not invent export API here; when built: school/tenant bind, role gate, audit, Security evidence. Branch TBD | `evidence/handoffs/TASK-P2-021c.md` — **deferred / ready** |
| TASK-P2-021d | SEC-008 async workers | **RG Backend** | workers/outbox when landed | When async workers land (after P2-021a) | Async worker/outbox school scope when workers land — propagate school/tenant into job context; deny cross-school; Security negatives. Branch TBD | `evidence/handoffs/TASK-P2-021d.md` — **deferred** |
| TASK-P2-021e | T18 oracle/product alignment | **RG Backend / RG QA** | `tests/acceptance/parent-enhanced/`, evidence | P2-021 gate T18 failure | Product decision keeps past `window_end` as `expired`; correct T18 to test before `window_start` → `wrong-window`; focused QA re-run was green at `a1bf220`; full re-matrix subsequently clean at named tip `6cc288f`. | `evidence/handoffs/TASK-P2-021e.md` — focused re-run integrated @ `895053b`; superseded for gate status by P2-021 full re-matrix evidence at `evidence/test-runs/2026-09-25-p2-021-gate-rematrix-6cc288f/` |
| TASK-P2-022 | L01 / RG-004 | **RG DevOps** (+ Backend/Edge) | `infra/`, docs, startup scripts | tip `7a5b3e2`; L01 | Stream C: disposable TCP Postgres **in agent workspace/box** (Docker one option; userland postgres, podman, nix, etc.). Do **not** install on Chandra personal Mac; no paid cloud. Validate multi-connection tx/locking/migrations/isolation; keep PGlite/sql.js evidence **SEPARATE**. Tested startup: required services + fresh synthetic data + mint tokens; preserve existing data unless explicit scoped reset. `SIGNAL_ACTUATION_ENABLED=false`. Continue sim signal tests. Branch: `task/P2-022-devops-tcp-pg-startup` | `evidence/handoffs/TASK-P2-022.md` — **integrated @ 59fda78** (impl `c0255d3`); tcp_up embedded-postgres; L01 mitigated on box (TCP); PGlite/sql.js separate; no G1/prod |
| TASK-P2-023 | RG-013 support | **RG Teacher** | `apps/teacher-web` | Stream A integrate soft | Teacher freshness + shared demo outcome: stale/freshness indicators; Enhanced path shows same dismissal/auth outcome as Parent/RCC for integrated Jordan demo. Branch: `task/P2-023-teacher-freshness-demo` | `evidence/handoffs/TASK-P2-023.md` — **integrated @ 58a3e0f** (impl `73b8d88`; tip `af11323`); teacher-web unit **30/30** PASS; freshness SSE + Jordan shared outcome; no G1 |
| TASK-P2-024 | RG-008 support | **RG RCC** | `apps/rcc` | Stream A integrate soft | RCC shared demo outcome: Live view shows same authorized/handoff outcome for integrated Parent→Teacher→physical flow (same session/student). Do **NOT** start full Exceptions/Admin (RG-016). Branch: `task/P2-024-rcc-shared-outcome` + label-parity `task/P2-024-rcc-label-parity` | `evidence/handoffs/TASK-P2-024-rcc-label-parity.md` — **integrated @ 03063a6** (impl `a43aaf4`; prior shared-outcome `301f969`); `domainOutcomeLabel` exact Parent chips Ready for pickup / Release authorized / Handed over; rcc **44/44** PASS; tip moved past `f759b71` — rename QA gate tip; no G1; SEC-004 open; do not start RG-016 |
| TASK-P2-025 | SEC-016 follow-up | **RG Parent** | `apps/parent-mobile`, `packages/api-client` | P2-020c local close; P2-019 signed-token pattern | Align Parent-mobile auth to the Parent-web pattern: mint a signed synthetic Bearer per request; do **not** persist raw `bearerToken`/`actorId` as long-lived secrets in storage. Synthetic/local only; no store build; no OIDC; no G1 claim; **SEC-004 untouched**. Security re-check after integrate (P2-025c). Branch: `task/P2-025-parent-mobile-bearer` | `evidence/handoffs/TASK-P2-025.md` — **integrated @ f446e4b** (impl `4551a47`; mobile tests/typecheck **18/18 + PASS**); P2-025c Security re-check **integrated @ 2c5530d** (audited `ea85097`, Security tip `a9018bf`); parent-mobile Bearer residual **CLOSED**, SEC-016 remains closed; no G1; SEC-004 open |
| TASK-P2-026 | Parent polish | **RG Parent** | `apps/parent-web`, `apps/parent-mobile` | P2-020 handoff; non-blocking | Optional 1–2h polish: plan-change history UX and ChildCard deep-link into the Pickup tab. Synthetic/local only; no store build; no OIDC; no G1 claim; **SEC-004 untouched**. Branch: `task/P2-025-parent-mobile-bearer` | `evidence/handoffs/TASK-P2-025.md` (combined handoff) — **integrated @ f446e4b** (impl `e6b0222`; parent-web tests **19/19**); residual wave closed with P2-025c @ `2c5530d`; non-blocking; no G1 |
| TASK-P2-025c | SEC-016 parent-mobile residual | **RG Security** | `docs/security/`, `evidence/test-runs/` | P2-025 integrated | Independent re-check of parent-mobile raw demo Bearer residual; **CLOSE** the parent-mobile residual, keep SEC-016 closed, do not touch SEC-004; preserve OIDC, insecure local HMAC default, env Bearer override, and device SecureStore-not-exercised residual notes; no G1. Branch: `task/P2-025c-sec016-mobile-recheck` | `evidence/handoffs/TASK-P2-025c-security-recheck.md` — **integrated @ 2c5530d** (Security tip `a9018bf`; audited `ea85097`); probe **4/4**, parent-mobile **18/18**, typecheck **PASS**; SEC-016 remains CLOSED; **SEC-004 OPEN**; no G1 |
| TASK-P2-027 | SEC-010 media URL hardening | **RG Backend** | `services/cloud-api`, `packages/contracts`, `tests/`, `docs/security/` | SEC-010 open; media surface inventory | Inventory every photo/media URL producer and consumer; eliminate raw or persistent capability URLs in favor of authenticated, school/role-scoped short-lived access (signed URL or server-mediated opaque reference); cover cross-school/role, expiry/replay, and log/referrer leakage denials as applicable. Independent RG Security re-check closed SEC-010 with accepted residuals: no photo product yet; trim+scheme-prefix guard only; `rawPayload` metadata_json can store `https` with no read API; OpenAPI `evidencePointer` remains a free string. No production claim; SEC-004 untouched; no G1 re-claim. Branch: `task/P2-027-sec010-media-url-hardening` | `evidence/handoffs/TASK-P2-027.md`; `evidence/handoffs/TASK-P2-027c-security-recheck.md` — **integrated @ merge `853bf96`** (Security tip `b02a78c`; audited `71e9f87`; impl `771d269`); **SEC-010 CLOSED with accepted residuals; SEC-004 remains OPEN**; no production claim |


## P2-028–P2-033 local software completion wave (2026-10-02)

Authorized local-only wave from starting HEAD `22b8b70` (`22b8b70d258544d031056a3401fda4143c7c017e`).
Synthetic data only; simulated hardware only; no remotes, push, public tunnel, paid service, real messaging,
real student data, live actuation, or production deployment. The Coordinator changed board/status documents only;
product-code work belongs to the assigned owners.

| Task ID | Owner | Scope | Dependencies | Acceptance summary | Status | Evidence/status |
|---------|-------|-------|--------------|--------------------|--------|-----------------|
| P2-028 | **RG QA** | Current integrated regression + T24–T29 + AB-PD-11/12 | Start at `22b8b70`; re-run after fixes | Run applicable suites and the integrated Parent → Delegate → Teacher → RCC browser journey; reconcile simulated G1 with the catalog; no waiver; record final integrated commit | **assigned** | `evidence/status/WAVE_P2-028_PLAN.md` |
| P2-029 | **RG Architect** | Pickup-plan cancellation semantics | Existing contracts and current request states | Define cancel actor/school scope, permitted transitions, idempotency/concurrency behavior, audit event, and Parent/staff read model before API implementation | **assigned** | `evidence/status/WAVE_P2-028_PLAN.md` |
| P2-029a | **RG Backend** | Cancellation API | **Blocked on P2-029 semantics** | Enforce guardian/school scope, transitions, optimistic/concurrent update handling, and audit history; verify staff and Parent consistency | **blocked** | `evidence/status/WAVE_P2-028_PLAN.md` |
| P2-029b | **RG Parent** | Parent cancellation UI | **Blocked on P2-029a API contract** | Expose permitted cancellation states/errors and refresh the same request history/status as staff; test stale/conflict handling | **blocked** | `evidence/status/WAVE_P2-028_PLAN.md` |
| P2-030 | **RG Teacher** | Classroom filtering | Existing authorized classroom assignments and freshness contract | Filter by actual authorized assignments; switching filters and reconnecting must not expose unauthorized or stale students | **assigned** | `evidence/status/WAVE_P2-028_PLAN.md` |
| P2-031 | **RG RCC** (+ Design/Architect support) | RG-016 Exceptions/Admin | Approved specs; routine details resolved by Design/Architect | Local role permissions, audit records, meaningful acceptance tests, and explicit dispositions; no live operations | **assigned** | `evidence/status/WAVE_P2-028_PLAN.md` |
| P2-032 | **RG DevOps** | Reproducible local demo | Existing TCP Postgres/runbook; preserve current data | Start isolated synthetic services/TCP Postgres, verify migrations/health, document access/start/shutdown, and report whether processes remain running; no public tunnel | **assigned** | `evidence/status/WAVE_P2-028_PLAN.md` |
| P2-033 | **RG Architect + RG Coordinator** | Documentation and remaining-scope reconciliation | Current backlog, status, ADRs, and acceptance catalog | Correct stale G1/ParentView/completed-task entries; record explicit NestJS-spec/Fastify-cloud-api ADR; separate approved architecture from proposed hardware reduction; order local vs external remaining work | **assigned** | `evidence/status/WAVE_P2-028_PLAN.md` |

Dependency order: P2-029 → P2-029a → P2-029b; P2-028 starts from the current tip and re-verifies the final
integrated tip after all fixes. P2-030, P2-031, P2-032, and P2-033 can proceed in parallel, with P2-031 using
Architect/Design support for routine implementation details and escalating only unresolved product policy.


Plan: `evidence/status/WAVE_P2-020_PLAN.md`. Integrator: **RG Coordinator**.

## RG-016 status

| task_id | owner | status | evidence |
|---------|-------|--------|----------|
| RG-016 | RG RCC (+ Backend/Architect) | **PARTIALLY COMPLETE**, not closed | `evidence/handoffs/RG-016.md` |

### 2026-10-09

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
  - Case owner assignment route and rule (Chandra decision). Ownerless cases cannot be closed.
  - Handoff and Enhanced reserve/commit still accept a disassociated visit (Chandra decision).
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


## Definition of done (reminder)

Runnable implementation, meaningful tests with observed results, no fabricated evidence, simulated vs verified labeled, no production-ready claim without gate evidence.

## P2-100 refresh (2026-10-25 2:26 PM CT)

- Unassigned: NF-6 (low, pre-0018 sql.js 500 fails closed; documented caveat, not rechecked). NF-4/NF-5/NF-7/NF-8 fixed in P2-088 and rechecked in P2-088s3 (s2 handoff lost in restart) — see tasks.csv.
- Untriaged: p2-035 browser journey PGlite flake; one PGlite cloud-api flake (media-url-sec010-p2-027) on 2026-10-25.
- RG-016 not met: PRD-009.1/T41 bus & walker dismissal (decision pending); no absent/visit-exit/batch-close routes.
- Wider roadmap NOT started/complete: native apps, displays (beyond scoping test), website, integrations, analytics, deployment tooling; SEC-004 open; G1 simulated only.
- Consistency: createBatch returns 400 `VISITS_REQUIRED` for empty `visitIds`, while stageBatch (P2-097g) uses 422 `VALIDATION` for field errors. The code is frozen; kept this wave per Coordinator, Oct 25. Revisit with a versioned change if aligning.

## P2-109 refresh (2026-10-30 ~2:00 PM CT)

New follow-ups — NOT in this wave (not started, not approved):
- **Invitation decisions write no audit row** (found by Security P2-106s alongside NF-16). No audit_event for approve/deny.
- **Proposed partial unique index** on `guardian_student_relationship (school_id, guardian_user_id, student_id) WHERE effective_to IS NULL`. Needs a duplicate-row check on existing data first; **not added** (P2-107 fixes the race without it).
- **createBatch `VISITS_REQUIRED` (400) vs stageBatch 422 `VALIDATION`** — already listed (P2-100); kept.
- **RCC staging: a student with no dismissal row returns 403 `CROSS_SCHOOL_DENIED`** (fails closed, misleading code). UNVERIFIED in repo evidence (reported by agents).

Status updates:
- p2-035 PGlite browser-journey flake: triaged by QA (merge `2220ad7`); P2-091 official p2-035 3×3. The PGlite cloud-api flake (media-url-sec010-p2-027) seen 2026-10-25: no triage found in repo (**UNVERIFIED**).
- NF-6 (low, pre-0018 sql.js 500, fails closed): still open documented caveat; resolved in practice only once 0018 is applied (not applied to demo).
- RG-016 still OPEN: PRD-009.1/T41 bus & walker dismissal and absent / visit-exit / close-batch routes not built; PRD-006.4 display not built (P2-098 BLOCKED).
- Token cleanup script (P2-105/P2-105b) is dry-run by default and has **not** been run on any DB; running it on the demo DB is decision item 13.
- Wider roadmap unchanged: native apps, displays, website, integrations, analytics, deployment tooling not started/complete; SEC-004 open; G1 simulated only.

## Backlog added 2026-10-30 (Coordinator)

| ID | Item | Owner | Status | Notes |
|---|---|---|---|---|
| P2-113 | Canonical lower-case UUIDs contract-wide (remaining driver split) | Backend + Architect | Backlog (Architect recommendation; not authorized for this wave) | Only QR validate visitId is lower-case-only today (P2-112c, main e87e7be9; contract P2-097r 3158d0d3). Remaining /i regexes: exceptionsService:72, :2181; sessionService:170; batchService:290; pickupPlanService:679; dismissalService:85; guardianArrivalService:24; shared UUID_RE/isUuid authorizationProtocolService:1018-1019. Text compares: authorizationProtocolService :145 :242 :735 :850 :888 :976 :1347; dismissalService :402 :453 :531 :634; batchService:179. Commit idempotency keyed on raw id (UPPER then lower, same key, gives 409 ALREADY_CONSUMED, not replay). Not a security bypass per Backend/Architect; Security P2-112s verifying. Recommend: canonical lower-case UUIDs contract-wide, same 422 VALIDATION before any DB read on every route; key idempotency on the canonical id; then add uuid patterns to schemas. Refs: TASK-P2-112c, TASK-P2-097 Part 20, ARCHITECTURE_STATUS Future ADR items. **P2-097s residuals (Architect, Oct 30 2026, main f5a52e12; appended at Coordinator's request):** (1) party-neutral POST /v1/release-reservations/:reservationId/commit-consumption returns 404 RESERVATION_UNKNOWN for a non-uuid path id (case-insensitive isUuid, authorizationProtocolService.ts:1283, before any DB read), not 422; (2) upper-case path id is untested there, so unspecified (Architect throwaway probe, not a test: sql.js 404 RESERVATION_UNKNOWN, PGlite 200 commit); (3) a malformed delegationId path param on POST /v1/delegations/:delegationId/commit-consumption is untested, so unspecified (probe with a valid reservationId: 409 DELEGATION_MISMATCH on sql.js and PGlite). Delegation commit body reservationId is now canonical-lower-only (422 VALIDATION, P2-115b OBS-13). Refs: TASK-P2-097 Part 21; openapi P2-097s notes. |
