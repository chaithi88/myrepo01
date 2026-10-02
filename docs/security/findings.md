# Security findings — W1-020 / RG-003 + P2-007 parent/delegate slice

**Input revision (P2-007):** `03d18ba279d577f39ac4fc36b451535119bad7aa`  
**Prior baseline:** `263e6d918be19a725ee9236d34a82901f4cab8b7` (W1-020)  
**Reviewer:** RG Security  
**Rule:** Do **not** downgrade high severity without remediation evidence. Unresolved high-impact authorization / isolation / physical-control defects **block** release evidence language.

Severity counts (open): **critical 0 · high 1 · medium 0 · low 2 · info 1**  
Closed since W1-020: **SEC-001** (role gates — W1-023), **SEC-007** (vitest — W1-024), **SEC-006** (next/postcss — W1-025), **SEC-002** (QR reserve→commit→consume — P2-004 / RG-011 Security re-check), **SEC-014** (claim/presentation abuse controls — P2-012 Security re-check), **SEC-012** (relationship isolation — P2-014 Security re-check), **SEC-013** (invitation/linking — P2-014 Security re-check), **SEC-005** (synthetic CSV import controls — P2-017 Security re-check), **SEC-003** (signed synthetic auth — P2-018 Security re-check), **SEC-015** / **SEC-016** (Parent privacy + session — P2-020c Security re-check), **SEC-008** (SSE/snapshot live-read roles — P2-021b Security re-check; export/async residual deferred)  
P2-007: added **SEC-012..SEC-016** (parent/delegate). **SEC-002 closed** 2026-09-17; **SEC-014 closed** 2026-09-17; **SEC-012 / SEC-013 closed** 2026-09-25 on independent Security re-check of integrated P2-014; **SEC-005 closed** 2026-09-25 on independent Security re-check of integrated P2-017; **SEC-003 closed** 2026-09-25 on independent Security re-check of integrated P2-018 (local raw-Bearer finding; networked/OIDC residual explicit); **SEC-015 / SEC-016 closed** 2026-09-25 on independent Security re-check of integrated P2-020 (SEC-016 parent-mobile Bearer residual closed 2026-10-02 on P2-025c); **SEC-008 closed** 2026-09-25 on independent Security re-check of integrated P2-021b (SSE/snapshot slice; export/async absent residual).

---

## SEC-001 — Missing systematic API role enforcement — CLOSED

| Field | Value |
|-------|-------|
| Severity | Was **high**. **Not downgraded** while open; closed on remediation evidence |
| Reproduction | Was: Authenticate as any school member; `resolveActor` returned `roles` but session/visit/dismissal/verification mutations lacked `requireRole`. Membership proved school presence, not operation permission. |
| Impact | Was: Role escalation — classroom-equivalent membership could invoke pickup/RCC/Enhanced verifier operations (**authorization confused with authentication+tenancy**). |
| Owner | RG Backend (remediation TASK-W1-023); independent re-check RG Security |
| Remediation evidence | Independent Security re-check 2026-09-17 on `task/W1-023-security-sec001-recheck` against integrated tip `719bef4` / merge `895dd0f` / impl `f294a9c`: `requireRole` after `resolveActor` on all session/visit/batch/dismissal/verification mutations; role sets aligned to access-matrix; independent `npm test` → domain 20 + device-adapters 19 + cloud-api 43 (9 ROLE_DENIED cases) pass; cloud-api typecheck PASS. Artifacts: `docs/security/evidence/w1-023-recheck/`, `evidence/test-runs/2026-09-17-w1-023-security-recheck/`, handoff `evidence/handoffs/TASK-W1-023-security-recheck.md` |
| Status | **closed** — per-route role gates on cited mutation classes evidenced on synthetic fixture. Residual: observation ingest still membership-only (device_adapter unused); SSE/snapshot live-read → SEC-008 (**closed** P2-021b Security re-check; export/async residual deferred); Bearer raw-id was SEC-003 (**closed** P2-018 Security re-check; networked residual). **Not** G1/live-school |

## SEC-002 — QR reservation → cloud commit → releaseCommitId protocol unimplemented — CLOSED

| Field | Value |
|-------|-------|
| Severity | Was **high**. **Not downgraded** while open; closed on remediation evidence |
| Reproduction | Was: QR/delegation consume protocol (RG-011) unimplemented; `authorizeRelease` minted local UUID `releaseCommitId` without locking/consuming a delegation grant. |
| Impact | Was: Enhanced delegated pickup could not fail-closed on replay/revoke races at cloud linearization; duplicate consumption / stale grant risks. |
| Owner | RG Backend (remediation TASK-P2-004 / RG-011); independent re-check RG Security |
| Remediation evidence | Independent Security re-check 2026-09-17 on `task/P2-004-security-sec002-recheck` against integrated tip `88295ba` / merge `8379711` / impl `1c03f3c`: `authorizationProtocolService` validate≠consume; reserve→commit with immutable `releaseCommitId`; revoke-after-commit → `already_committed` + `staffAlertRecommended`; idempotent lost-ack same commit id; role/school/mode denials. Independent `npm test` → domain 24 + device-adapters 19 + cloud-api 66 (10 P2-004) pass; AB fixtures 17 pass; focused P2-004 10 pass; cloud-api typecheck PASS. Artifacts: `docs/security/evidence/p2-004-sec002-recheck/`, `evidence/test-runs/2026-09-17-p2-004-security-recheck/`, handoff `evidence/handoffs/TASK-P2-004-security-recheck.md` |
| Status | **closed** — Enhanced reserve→commit→consume protocol evidenced on synthetic fixture. Residual: multi-connection Postgres `FOR UPDATE` not used (CAS+tx re-read only); client UX must surface staff alert; **SEC-014** presentation mint / claim abuse was tracked separately and is now **closed** (P2-012 Security re-check). Non-delegation Enhanced `authorizeRelease` local UUID path unchanged by design. **Not** G1/Enhanced-live/production |
| P2-007 note | Parent/delegate claim/presentation leakage was **SEC-014** (now **closed** on P2-012 Security re-check). Closing SEC-002 did not by itself close SEC-014. |

## SEC-003 — Synthetic Bearer token = app_user id — CLOSED

| Field | Value |
|-------|-------|
| Severity | Was **high** (for any non-local networked deployment). **Not downgraded** while open; closed on remediation evidence for the **local raw-Bearer** finding |
| Reproduction | Was: raw `Authorization: Bearer <app_user.id>` accepted as identity. Remediated (TASK-P2-018): default `AUTH_MODE=signed-synthetic` requires compact HS256 JWT (`sub`/`aud`/`exp`/`iat`/`syn: true`); raw user-id → `UNSIGNED_TOKEN_REJECTED`; expired/wrong aud/bad sig/wrong secret → `INVALID_TOKEN`. |
| Impact | Was: trivial impersonation if API exposed beyond trusted local demo. Local signed-synthetic closes that local defect; shared demo HMAC / no IdP still unsafe for networked exposure (residual). |
| Owner | RG Backend (remediation TASK-P2-018); independent re-check RG Security + residual policy |
| Remediation evidence | Independent Security re-check 2026-09-25 on `task/P2-018-security-sec003-recheck` against tip `3c7ce5d` / merge `e80eb43` / impl `f6925dc` (flake fix `e864383`): default signed-synthetic; raw reject; expired/aud/sig/secret fail closed; valid JWT + membership after verified `sub`; mint CLI; focused P2-018 **7/7**; independent probe **8/8**; `npm test` domain 24 + device-adapters 19 + cloud-api 108; cloud-api typecheck PASS. Artifacts: `docs/security/evidence/p2-018-sec003-recheck/`, `evidence/test-runs/2026-09-25-p2-018-security-recheck/`, handoff `evidence/handoffs/TASK-P2-018-security-recheck.md` |
| Status | **closed** — local raw-Bearer finding remediated on synthetic fixture. **Residuals (block networked/pilot; do not reopen local close):** ADR-006 OIDC + MFA still required before networked/pilot; documented insecure HMAC default is local-only; `AUTH_MODE=legacy-user-id` emergency opt-in risk; ~~Edge clients still send raw Bearer~~ **superseded by P2-019d** (Edge + all clients mint signed JWT). **SEC-004** unchanged. **Not** G1 / live IdP / production |

## SEC-004 — Physical signal actuation / commissioning incomplete

| Field | Value |
|-------|-------|
| Severity | **high** (physical-control) |
| Reproduction | Domain denies stale epoch/expired commands; live actuation must remain disabled (`SIGNAL_ACTUATION_ENABLED=false`) until commissioning. Hardware fail-state not evidenced here. |
| Impact | Unsafe movement if actuation enabled without interlocks/commissioning. |
| Owner | RG Edge, RG Release, traffic-safety reviewer |
| Status | **open — blocks live actuation** |

## SEC-005 — Guardian linking / malicious import controls not in running code — CLOSED

| Field | Value |
|-------|-------|
| Severity | Was **high**. **Not downgraded** while open; closed on remediation evidence |
| Reproduction | Was: No enforced school-reviewed linking or import validation path in current cloud-api slice. Parent invitation/self-link (**SEC-013**) closed earlier on P2-014; **import path** remained under SEC-005 until P2-017. |
| Impact | Was: Unauthorized guardianship or roster privilege if import shipped without controls. |
| Owner | RG Backend (remediation TASK-P2-017); independent re-check RG Security |
| Remediation evidence | Independent Security re-check 2026-09-25 on `task/P2-017-security-sec005-recheck` against tip `a87d6bc` / merge `03ee85b` / impl `f1c7be2`: privilege/unknown columns rejected; non-allowlist permissions rejected; relationship/permission diffs → `pending_school_approval` invitations (**no** auto-activate `guardian_student_relationship`); idempotent commit by `(school_id, checksum_sha256)`; `missingRowsAreNotDeletions: true`; school_admin mutate + school_admin/rcc_operator read; cross-school import job + external-id isolation. Independent `npm test` → domain 24 + device-adapters 19 + cloud-api 101 (P2-017 7/7) pass; focused 7/7; independent probe 11/11; cloud-api typecheck PASS. Artifacts: `docs/security/evidence/p2-017-sec005-recheck/`, `evidence/test-runs/2026-09-25-p2-017-security-recheck/`, handoff `evidence/handoffs/TASK-P2-017-security-recheck.md` |
| Status | **closed** — synthetic CSV import fail-closed controls evidenced on synthetic fixture. Residual: SEC-003 closed (P2-018; networked/OIDC residual); SEC-004 physical; school-admin dual-control on invitation approve TBD; GET preview mutates under READ roles (cannot commit/escalate). **Not** G1/live-SIS/production |
| Separation | **SEC-013** = Parent invitation/self-link (**closed** P2-014). **SEC-005** = roster/guardian **import** path (**closed** P2-017 Security re-check). |

## SEC-006 — postcss high advisories via next (teacher-web) — CLOSED

| Field | Value |
|-------|-------|
| Severity | Advisory was **high** (GHSA-6g55-p6wh-862q, GHSA-r28c-9q8g-f849; related moderate XSS / incomplete-fix advisories). **Not downgraded** while open; closed on remediation evidence |
| Reproduction | Was: `npm audit` → postcss ≤8.5.22 via `next@15.5.25` nested `postcss@8.4.31` in teacher-web |
| Impact | XSS / arbitrary .map read in Next CSS tooling path (`apps/teacher-web`) — not cloud-api authz runtime |
| Owner | RG Teacher (remediation TASK-W1-025) |
| Remediation evidence | Independent Security re-check 2026-09-17 on `task/W1-025-teacher-sec006-postcss` @ `b86b0c4` (impl `d3459dc`): lockfile `next@16.3.5`, nested `postcss@8.5.23`; `npm audit --package-lock-only` → **0 vulnerabilities**. Artifacts: `docs/security/evidence/w1-025-recheck/`, `evidence/test-runs/2026-09-17-w1-025-security-recheck/`, Teacher handoff `evidence/handoffs/TASK-W1-025.md` |
| Status | **closed** — teacher-web next/postcss path clear on audited lockfile |

## SEC-007 — vitest / @vitest/mocker path traversal (moderate) — CLOSED

| Field | Value |
|-------|-------|
| Severity | **medium** (dev/test path) — advisory severity unchanged; finding closed on remediation evidence |
| Reproduction | Was: GHSA-82fw-gwwq-j7x9 on vitest/@vitest/mocker 3.2.7 in apps/rcc |
| Impact | Arbitrary file read in test mocker redirect scenarios (test-time only) |
| Owner | RG RCC (remediation TASK-W1-024) |
| Remediation evidence | Independent Security re-check 2026-09-17 on `task/W1-024-vitest-upgrade` @ `ff1b56f` (impl `9de5036`): lockfile `vitest`/`@vitest/mocker` **4.1.11**; `npm audit --package-lock-only` — neither package in vulnerability set. Artifacts: `docs/security/evidence/w1-024-recheck/`, `evidence/test-runs/2026-09-17-w1-024-security-recheck/`, RCC handoff `evidence/handoffs/TASK-W1-024.md` |
| Status | **closed** — RCC vitest path clear (W1-024). SEC-006 teacher-web next/postcss closed separately in W1-025 |

## SEC-008 — Websocket / export / job scope not evidenced — CLOSED (subscription slice)

| Field | Value |
|-------|-------|
| Severity | Was **medium**. **Not downgraded** while open; closed on remediation evidence for SSE/snapshot live-read role gap |
| Reproduction | Was: Specs require scope on subscriptions/jobs/exports. P2-021a inventory: SSE school-scoped but **without** `requireRole` (guardian opened schoolwide live aggregate); WebSocket/export/async-workers **absent**. |
| Impact | Was: Over-scope live session data to non-staff members on SSE/snapshot; plus potential cross-school leak via non-HTTP surfaces when those exist |
| Owner | RG Backend / RG Analytics; independent re-check RG Security |
| Remediation evidence | Independent Security re-check 2026-09-25 on `task/P2-020c-sec015-016-recheck` against tip `633eaff` (prior audit base `f759b71`; delta P2-024 RCC UI label-parity only; merge `a61966d` P2-021b ancestor): `LIVE_SESSION_READ_ROLES` + route/service `requireRole` on `GET …/events` + `GET …/snapshot`; guardian → 403 `ROLE_DENIED`; staff 200; cross-school 404; focused SSE roles **6/6** + W1-017 **4/4**; npm test domain 24 + device-adapters 19 + cloud-api 129; absence inventory WS/export/outbox **0 hits**. Artifacts: `docs/security/evidence/p2-021b-sec008-recheck/`, `evidence/test-runs/2026-09-25-p2-021b-security-recheck/`, handoff `evidence/handoffs/TASK-P2-021b-security-recheck.md` |
| Status | **closed** — SSE/snapshot staff live-read gates evidenced on synthetic fixture. **Accepted residual / deferred:** export APIs (P2-021c) and async workers (P2-021d) when built (still absent); future WebSocket must match school+role rules. **SEC-004** untouched. **Not** G1/live-school/production |

## SEC-009 — Audit trail not independently tamper-evident

| Field | Value |
|-------|-------|
| Severity | **low** (known limitation specs/12) |
| Impact | DBA can modify application audit tables |
| Owner | RG DevOps / school contract |
| Status | **accepted residual for M0** — document independent sink before high-assurance claims |

## SEC-010 — Photo/media URL hardening not evidenced — CLOSED

| Field | Value |
|-------|-------|
| Severity | Was **low**. **Not downgraded** while open; closed on remediation evidence for the absent photo/media surface plus fail-closed `evidencePointer` ingest |
| Impact | Was: Capability URL leakage of student photos/media |
| Owner | RG Backend; independent re-check RG Security |
| Remediation evidence | Independent Security re-check 2026-10-02 on `task/P2-027c-sec010-recheck` against tip `71e9f87` (merge `2139550`, impl `771d269`): no photo/media/object route in `register.ts` (50 literals) or OpenAPI (40 paths); no student photo column and no `media_object` table (pg + sqlite + live sqlite); brand logos only plus delegate presentation QR `dataUrl` (not a student photo). Fetchable `http`/`https`/`data:`/`blob:`/protocol-relative pointers, including trim and case variants, rejected `400 EVIDENCE_URL_FORBIDDEN` before write, not stored, and not echoed (single + batch). `sim://` accepted, stored, and not echoed on receipt, snapshot, or parent today. Independent probe **10/10**; focused suite **5/5**. Artifacts: `docs/security/evidence/p2-027c-sec010-recheck/`, `evidence/test-runs/2026-10-02-p2-027c-security-recheck/`, handoff `evidence/handoffs/TASK-P2-027c-security-recheck.md` |
| Status | **closed** — no student photo/media fetch surface, and the only pointer write path rejects fetchable URL schemes, on the synthetic fixture. **Accepted residuals (do not reopen this local close; reopen if a consumer appears):** (1) no photo product yet — a future photo/media route, student photo column, object store, or signed URL must be authenticated, school-scoped, and short-lived, not a persistent public URL; (2) the guard is trim + scheme-prefix only — a zero-width prefix before `https:` and non-fetch schemes such as `file:` are stored and are not returned by any current API; (3) `rawPayload` is not scheme-filtered and an `https` URL can sit in `observation.metadata_json`, which no read API selects; (4) OpenAPI still types `evidencePointer` as an unconstrained string (enforcement is the service guard). **SEC-004** untouched. **Not** a networked, live-school, or production claim. |

## SEC-011 — Bot shared-credential peer model

| Field | Value |
|-------|-------|
| Severity | **info** |
| Impact | Build-time: Bots are not isolated principals |
| Owner | RG Coordinator |
| Status | **accepted** for agent workflow — not a runtime product control |


## SEC-012 — Guardian relationship isolation not in running code (P2-007) — CLOSED

| Field | Value |
|-------|-------|
| Severity | Was **high**. **Not downgraded** while open; closed on remediation evidence |
| Reproduction | Was: On tip `03d18ba`: no cloud-api guardian↔student relationship gate. Parent apps scaffolds. Spec requires linked-students-only; sibling access must not imply peer sibling (specs/09). Simulated: AB-PD-01..04. |
| Impact | Was: Cross-family or sibling over-scope read/delegation → unauthorized guardianship / wrongful pickup path. |
| Owner | RG Backend (P2-014 / P2-002); independent re-check RG Security |
| Remediation evidence | Independent Security re-check 2026-09-25 on `task/P2-014-security-sec012-013-recheck` against tip `55cc4fc` / merge `c6da40a` / impl `f84517d`: `requireActiveRelationship` + own-row lists (no household expand); cross-family / sibling over-scope / cross-school denials; pending Today `accessGranted: false`; focused guardian-isolation **15/15** (SEC-012 6/6); AB-PD **8/8**. Artifacts: `docs/security/evidence/p2-014-sec012-013-recheck/`, `evidence/test-runs/2026-09-25-p2-014-security-recheck/`, handoff `evidence/handoffs/TASK-P2-014-security-recheck.md` |
| Status | **closed** — fail-closed relationship isolation evidenced on synthetic fixture. Residual: school-admin single-approver dual-control TBD; SEC-003 closed (P2-018; networked residual). SEC-005 import closed on P2-017 Security re-check. **Not** G1/live-school |

## SEC-013 — Invitation / linking abuse (unauthorized guardianship) — Parent surface (P2-007) — CLOSED

| Field | Value |
|-------|-------|
| Severity | Was **high**. **Not downgraded** while open; closed on remediation evidence |
| Reproduction | Was: Specs require school-issued invitation or school-reviewed linking; verified phone ≠ guardianship. No enforced invitation state machine on earlier tip. Fixture AB-PD-08 encodes `LINK_REVIEW_REQUIRED`. |
| Impact | Was: Attacker self-links to student → plans + delegation SMS capability. |
| Owner | RG Backend (P2-014); independent re-check RG Security |
| Remediation evidence | Independent Security re-check 2026-09-25 on `task/P2-014-security-sec012-013-recheck` against tip `55cc4fc` / merge `c6da40a` / impl `f84517d`: opaque accept-token + hash-only + TTL; accept alone ≠ relationship/Today access; self-link `LINK_REVIEW_REQUIRED`; self-approve `SELF_APPROVE_FORBIDDEN`; reuse/expire/cross-tenant/cross-school fail closed; focused SEC-013 **9/9**; AB-PD-08 PASS. Artifacts: `docs/security/evidence/p2-014-sec012-013-recheck/`, `evidence/test-runs/2026-09-25-p2-014-security-recheck/`, handoff `evidence/handoffs/TASK-P2-014-security-recheck.md` |
| Status | **closed** — Parent invitation/linking hardening evidenced on synthetic fixture. Residual: single-approver dual-control TBD; SEC-003 closed (P2-018; networked residual). SEC-005 import closed on P2-017 Security re-check. **Not** G1/live-school |
| Note | SEC-013 closed Parent invitation UX/API gap only; SEC-005 import path closed separately on P2-017 Security re-check |

## SEC-014 — Delegate opaque claim / presentation QR abuse controls missing (P2-007) — CLOSED

| Field | Value |
|-------|-------|
| Severity | Was **high**. **Not downgraded** while open; closed on remediation evidence |
| Reproduction | Was: claim/presentation APIs missing; then P2-010 mint without rate-limit/possession; P2-011 live client without Backend RL. **Remediated:** P2-010 mint + P2-011 live `CloudClaimClient`/AB-PD-11 + **P2-012** public claims rate-limit (429 `RATE_LIMITED` + `Retry-After`) and possession-before-mint (403 `ACCESS_NOT_APPROVED` without prior approve). |
| Impact | Was: Forwarded/screenshot QR or leaked claim URL / brute-force claim URL risk. Wrongful release still gated by closed SEC-002 consume path. |
| Owner | RG Backend (P2-012); prior Parent P2-011; independent re-check RG Security |
| Remediation evidence | Independent Security re-check 2026-09-17 on `task/P2-012-security-sec014-recheck` against tip `ff7335b` / merge `1f5d785` / impl `68a5770`: rate-limit + possession gate verified (focused 11/11 + independent probe PASS); P2-011 live mint + AB-PD-11 spot-check still true; npm test domain 24 + device-adapters 19 + cloud-api 77; delegate-web 22; AB-PD 8/8. Artifacts: `docs/security/evidence/p2-012-sec014-recheck/`, `evidence/test-runs/2026-09-17-p2-012-security-recheck/`, handoff `evidence/handoffs/TASK-P2-012-security-recheck.md` |
| Status | **closed** — PD-T4 hard blockers (rate-limit + possession-before-mint) + prior live-mint/AB-PD-11 evidenced on synthetic fixture. **Accepted residual:** claim token in URL path (Coordinator-allowed; mitigated by no-referrer). Soft: CSP absent; in-process limiter not multi-replica shared; Parent `resolveClaim` still mints before approve (fail-closed 403 until Parent reorders). **Not** G1/Enhanced-live/production |
| Separation | **SEC-002** = consume protocol (**closed** P2-004). SEC-014 = claim/presentation leakage & opacity (**closed** P2-012 Security re-check). |

## SEC-015 — Parent/delegate privacy (identifiers, logs, photos) not evidenced (P2-007) — CLOSED

| Field | Value |
|-------|-------|
| Severity | Was **medium**. **Not downgraded** while open; closed on remediation evidence for local parent-web/delegate-web demo |
| Reproduction | Was: Design forbids student names in titles/referers and requires minimization on claim pages; no implemented redaction evidence for parent/delegate paths. |
| Impact | Was: PII in browser history, logs, support exports, or shared screenshots. |
| Owner | RG Parent / RG Backend (related SEC-010 media URLs); independent re-check RG Security |
| Remediation evidence | Independent Security re-check 2026-09-25 on `task/P2-020c-sec015-016-recheck` against tip `633eaff` (prior audit base `f759b71`; P2-024 RCC UI labels only): `sanitizeErrorMessage` + independent probe **8/8**; claim titles generic + `no-referrer`; opaque `/d/{claimToken}` paths; Backend `minimizeChildLabel`; parent-web **17/17** + delegate-web **25/25**. Artifacts: `docs/security/evidence/p2-020c-sec015-016-recheck/`, `evidence/test-runs/2026-09-25-p2-020c-security-recheck/`, handoff `evidence/handoffs/TASK-P2-020c-security-recheck.md` |
| Status | **closed** — local privacy controls evidenced on synthetic fixture. **Residuals:** claim plaintext shown once; claim token in URL path (no-referrer); minimized childLabel after approve; no FERPA/COPPA cert; SEC-010 media URLs separate. **SEC-004** untouched. **Not** G1/networked/production |
| Note | No FERPA/COPPA certification claimed; retention remains school/contract TBD |

## SEC-016 — Parent session / token storage and CSRF not evidenced (P2-007) — CLOSED

| Field | Value |
|-------|-------|
| Severity | Was **medium**. **Not downgraded** while open; closed on remediation evidence for **local parent-web** signed-synthetic demo |
| Reproduction | Was: parent-web / parent-mobile scaffolds; risk of copying staff Bearer raw-id / unsigned synthetic; no evidenced session/CSRF pattern. |
| Impact | Was: Session theft / fixation / CSRF → unauthorized delegation create/revoke. |
| Owner | RG Parent (P2-020 / P2-001), RG Backend; independent re-check RG Security |
| Remediation evidence | Independent Security re-check 2026-09-25 on `task/P2-020c-sec015-016-recheck` against tip `633eaff` (prior audit base `f759b71`; P2-024 RCC UI labels only): sessionStorage **actorId+schoolId only**; Bearer minted per request via `resolveLocalSyntheticBearer` (not persisted); mutations use `Idempotency-Key` (cookie-less CSRF-safe); not raw user-id Bearer on parent-web. Artifacts: `docs/security/evidence/p2-020c-sec015-016-recheck/`, `evidence/test-runs/2026-09-25-p2-020c-security-recheck/`, handoff `evidence/handoffs/TASK-P2-020c-security-recheck.md`. **Parent-mobile residual:** independent re-check 2026-10-02 on `task/P2-025c-sec016-mobile-recheck` against tip `ea85097` / merge `f446e4b`: SecureStore or memory stores actor id + school id only; legacy bearer key deleted; `localSyntheticBearer` → `resolveLocalSyntheticBearer` (HS256, `syn: true`, `sub` = actor, not raw user-id); no AsyncStorage API. Probe **4/4**; `npm test` parent-mobile **18/18**; typecheck PASS. Artifacts: `docs/security/evidence/p2-025c-sec016-mobile-recheck/`, `evidence/test-runs/2026-10-02-p2-025c-security-recheck/`, handoff `evidence/handoffs/TASK-P2-025c-security-recheck.md` |
| Status | **closed** — local parent-web session/CSRF demo controls evidenced (P2-020c). **Parent-mobile raw-demo Bearer residual closed** 2026-10-02 (TASK-P2-025c, tip `ea85097`): actorId+schoolId only; mint-per-request via `resolveLocalSyntheticBearer`; no AsyncStorage bearer. **Residuals (block networked/pilot; do not reopen local close):** ADR-006 OIDC/MFA/HttpOnly cookies still required; documented insecure local HMAC default; optional env Bearer override is process-env only; native device SecureStore not exercised in this re-check. **SEC-004** untouched. **Not** G1/networked/production |

---

Individual copies also under `docs/security/findings/` for tracking.
