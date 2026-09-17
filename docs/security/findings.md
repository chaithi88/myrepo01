# Security findings — W1-020 / RG-003 + P2-007 parent/delegate slice

**Input revision (P2-007):** `03d18ba279d577f39ac4fc36b451535119bad7aa`  
**Prior baseline:** `263e6d918be19a725ee9236d34a82901f4cab8b7` (W1-020)  
**Reviewer:** RG Security  
**Rule:** Do **not** downgrade high severity without remediation evidence. Unresolved high-impact authorization / isolation / physical-control defects **block** release evidence language.

Severity counts (open): **critical 0 · high 6 · medium 3 · low 2 · info 1**  
Closed since W1-020: **SEC-001** (role gates — W1-023), **SEC-007** (vitest — W1-024), **SEC-006** (next/postcss — W1-025), **SEC-002** (QR reserve→commit→consume — P2-004 / RG-011 Security re-check)  
P2-007: added **SEC-012..SEC-016** (parent/delegate). **SEC-002 closed** 2026-09-17 on independent Security re-check of integrated P2-004.

---

## SEC-001 — Missing systematic API role enforcement — CLOSED

| Field | Value |
|-------|-------|
| Severity | Was **high**. **Not downgraded** while open; closed on remediation evidence |
| Reproduction | Was: Authenticate as any school member; `resolveActor` returned `roles` but session/visit/dismissal/verification mutations lacked `requireRole`. Membership proved school presence, not operation permission. |
| Impact | Was: Role escalation — classroom-equivalent membership could invoke pickup/RCC/Enhanced verifier operations (**authorization confused with authentication+tenancy**). |
| Owner | RG Backend (remediation TASK-W1-023); independent re-check RG Security |
| Remediation evidence | Independent Security re-check 2026-09-17 on `task/W1-023-security-sec001-recheck` against integrated tip `719bef4` / merge `895dd0f` / impl `f294a9c`: `requireRole` after `resolveActor` on all session/visit/batch/dismissal/verification mutations; role sets aligned to access-matrix; independent `npm test` → domain 20 + device-adapters 19 + cloud-api 43 (9 ROLE_DENIED cases) pass; cloud-api typecheck PASS. Artifacts: `docs/security/evidence/w1-023-recheck/`, `evidence/test-runs/2026-09-17-w1-023-security-recheck/`, handoff `evidence/handoffs/TASK-W1-023-security-recheck.md` |
| Status | **closed** — per-route role gates on cited mutation classes evidenced on synthetic fixture. Residual: observation ingest still membership-only (device_adapter unused); SSE/export/jobs → SEC-008; Bearer=user-id → SEC-003. **Not** G1/live-school |

## SEC-002 — QR reservation → cloud commit → releaseCommitId protocol unimplemented — CLOSED

| Field | Value |
|-------|-------|
| Severity | Was **high**. **Not downgraded** while open; closed on remediation evidence |
| Reproduction | Was: QR/delegation consume protocol (RG-011) unimplemented; `authorizeRelease` minted local UUID `releaseCommitId` without locking/consuming a delegation grant. |
| Impact | Was: Enhanced delegated pickup could not fail-closed on replay/revoke races at cloud linearization; duplicate consumption / stale grant risks. |
| Owner | RG Backend (remediation TASK-P2-004 / RG-011); independent re-check RG Security |
| Remediation evidence | Independent Security re-check 2026-09-17 on `task/P2-004-security-sec002-recheck` against integrated tip `88295ba` / merge `8379711` / impl `1c03f3c`: `authorizationProtocolService` validate≠consume; reserve→commit with immutable `releaseCommitId`; revoke-after-commit → `already_committed` + `staffAlertRecommended`; idempotent lost-ack same commit id; role/school/mode denials. Independent `npm test` → domain 24 + device-adapters 19 + cloud-api 66 (10 P2-004) pass; AB fixtures 17 pass; focused P2-004 10 pass; cloud-api typecheck PASS. Artifacts: `docs/security/evidence/p2-004-sec002-recheck/`, `evidence/test-runs/2026-09-17-p2-004-security-recheck/`, handoff `evidence/handoffs/TASK-P2-004-security-recheck.md` |
| Status | **closed** — Enhanced reserve→commit→consume protocol evidenced on synthetic fixture. Residual: multi-connection Postgres `FOR UPDATE` not used (CAS+tx re-read only); client UX must surface staff alert; **SEC-014** presentation mint remains open (P2-005). Non-delegation Enhanced `authorizeRelease` local UUID path unchanged by design. **Not** G1/Enhanced-live/production |
| P2-007 note | Parent/delegate claim/presentation leakage remains **SEC-014**. Closing SEC-002 does **not** close SEC-014. |

## SEC-003 — Synthetic Bearer token = app_user id

| Field | Value |
|-------|-------|
| Severity | **high** (for any non-local networked deployment) |
| Reproduction | `Authorization: Bearer <app_user.id>` accepted; no OIDC/MFA (ADR-006 proposed only). |
| Impact | Trivial impersonation if API exposed beyond trusted local demo. |
| Owner | RG Backend / RG DevOps |
| Remediation evidence | OIDC integration; MFA for privileged staff; token audience/expiry |
| Status | **open — acceptable only for labeled local synthetic**; **blocks** networked/pilot evidence |

## SEC-004 — Physical signal actuation / commissioning incomplete

| Field | Value |
|-------|-------|
| Severity | **high** (physical-control) |
| Reproduction | Domain denies stale epoch/expired commands; live actuation must remain disabled (`SIGNAL_ACTUATION_ENABLED=false`) until commissioning. Hardware fail-state not evidenced here. |
| Impact | Unsafe movement if actuation enabled without interlocks/commissioning. |
| Owner | RG Edge, RG Release, traffic-safety reviewer |
| Status | **open — blocks live actuation** |

## SEC-005 — Guardian linking / malicious import controls not in running code

| Field | Value |
|-------|-------|
| Severity | **high** (design/implementation gap before those features ship) |
| Reproduction | No enforced school-reviewed linking or import validation path in current cloud-api slice. |
| Impact | Unauthorized guardianship or roster privilege if features ship without controls. |
| Owner | RG Backend / RG Integrations |
| Status | **open — blocks those features' release evidence** |
| P2-007 note | Parent invitation/self-link surfaces tracked additionally as **SEC-013**; import path remains under SEC-005. |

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

## SEC-008 — Websocket / export / job scope not evidenced

| Field | Value |
|-------|-------|
| Severity | **medium** |
| Reproduction | Specs require scope on subscriptions/jobs/exports; no Security evidence files for those channels yet |
| Impact | Cross-school data leak via non-HTTP surfaces |
| Owner | RG Backend / RG Analytics |
| Status | **open** |

## SEC-009 — Audit trail not independently tamper-evident

| Field | Value |
|-------|-------|
| Severity | **low** (known limitation specs/12) |
| Impact | DBA can modify application audit tables |
| Owner | RG DevOps / school contract |
| Status | **accepted residual for M0** — document independent sink before high-assurance claims |

## SEC-010 — Photo/media URL hardening not evidenced

| Field | Value |
|-------|-------|
| Severity | **low** |
| Impact | Capability URL leakage |
| Owner | RG Backend |
| Status | **open** |

## SEC-011 — Bot shared-credential peer model

| Field | Value |
|-------|-------|
| Severity | **info** |
| Impact | Build-time: Bots are not isolated principals |
| Owner | RG Coordinator |
| Status | **accepted** for agent workflow — not a runtime product control |


## SEC-012 — Guardian relationship isolation not in running code (P2-007)

| Field | Value |
|-------|-------|
| Severity | **high** (design/implementation gap before Parent APIs ship) |
| Reproduction | On tip `03d18ba`: no cloud-api guardian↔student relationship gate. Parent apps are scaffolds. Spec requires linked-students-only; sibling access must not imply peer sibling (specs/09). Simulated: `tests/security/parent-delegate-authz.mjs` AB-PD-01..04. |
| Impact | Cross-family or sibling over-scope read/delegation → unauthorized guardianship / wrongful pickup path. |
| Owner | RG Backend (P2-002), RG Parent (P2-001/005); Security owns fixtures |
| Remediation evidence | API denials for unlinked student, sibling over-scope, cross-school relationship; Parent E2E negative suite |
| Status | **open — blocks Parent M2 relationship-dependent release evidence** |

## SEC-013 — Invitation / linking abuse (unauthorized guardianship) — Parent surface (P2-007)

| Field | Value |
|-------|-------|
| Severity | **high** (before onboarding/linking ships) |
| Reproduction | Specs require school-issued invitation or school-reviewed linking; verified phone ≠ guardianship. No enforced invitation state machine in cloud-api on this tip. Fixture AB-PD-08 encodes `LINK_REVIEW_REQUIRED`. |
| Impact | Attacker self-links to student → plans + delegation SMS capability. |
| Owner | RG Backend / RG Integrations / RG Parent |
| Remediation evidence | Invitation single-use + school review; recovery cannot bypass relationship approval; negative API tests |
| Status | **open** — related to SEC-005; Parent-specific tracking ID |
| Note | Do not downgrade SEC-005; SEC-013 scopes the Parent invitation UX/API gap |

## SEC-014 — Delegate opaque claim / presentation QR abuse controls missing (P2-007)

| Field | Value |
|-------|-------|
| Severity | **high** (before delegate-web ships). **Not downgraded.** P2-011 follow-up **kept open** |
| Reproduction | Was: claim/presentation APIs missing. **Progress:** P2-010 backend mint + **P2-011** integrate (`5e87ad0` / mark `5f427c9`) flips default `delegate-web` path to live `CloudClaimClient` when cloud-api health OK (mock only as labeled fallback). AB-PD-11 referer/SW/no-analytics/no-store/screenshot guidance **code-reviewed vs live mint** (PASS with soft CSP residual). **Still open:** no rate-limit on public claim (P2-012 residual); approve-access optional before mint; claim token in URL path. |
| Impact | Forwarded/screenshot QR or leaked claim URL enables wrong adult to present valid-looking pass; wrongful release risk reduced by closed SEC-002 consume path but mint/claim leakage + brute-force claim URL risk remains. |
| Owner | RG Backend (P2-012 rate-limit / possession gate), RG Parent (CSP / residual client hardening), RG Security (re-check after rate-limit) |
| Remediation evidence (partial) | (1) P2-010 Security re-check @ `2ea2f5f` — backend mint behaviors. (2) **P2-011 Security follow-up** 2026-09-17 on `task/P2-011-security-sec014-followup` @ tip `5f427c9`: factory auto→`CloudClaimClient`; live-smoke LIVE_SMOKE_OK (`mockMint=false`); AB-PD-11 checklist vs live path; npm test domain 24 + device-adapters 19 + cloud-api 73; delegate-web 22; P2-010 7/7; AB-PD 8/8. **Insufficient to close** (rate-limit absent on tip). Artifacts: `docs/security/evidence/p2-011-sec014-followup/`, `evidence/test-runs/2026-09-17-p2-011-security-sec014-followup/`, handoff `evidence/handoffs/TASK-P2-011-security-sec014-followup.md` |
| Status | **open — KEEP OPEN** after P2-011 Security follow-up — client live mint + AB-PD-11 code controls progressed; **rate-limit (P2-012) + possession-before-mint + URL-path** residuals keep finding open |
| Separation | **SEC-002** = consume protocol (**closed** P2-004). SEC-014 = claim/presentation leakage & opacity. P2-010 + P2-011 together do **not** close SEC-014 while rate-limit residual remains. |

## SEC-015 — Parent/delegate privacy (identifiers, logs, photos) not evidenced (P2-007)

| Field | Value |
|-------|-------|
| Severity | **medium** |
| Reproduction | Design forbids student names in titles/referers and requires minimization on claim pages; no implemented redaction evidence for parent/delegate paths. |
| Impact | PII in browser history, logs, support exports, or shared screenshots. |
| Owner | RG Parent / RG Backend (related SEC-010 media URLs) |
| Remediation evidence | Logging redaction tests; URL/title audit; media TTL/capability URLs |
| Status | **open** |
| Note | No FERPA/COPPA certification claimed; retention remains school/contract TBD |

## SEC-016 — Parent session / token storage and CSRF not evidenced (P2-007)

| Field | Value |
|-------|-------|
| Severity | **medium** (networked parent-web) |
| Reproduction | parent-web / parent-mobile are scaffolds; no evidenced HttpOnly/SameSite/CSRF or native secure storage design in running code. Risk of copying staff Bearer=user-id (SEC-003). |
| Impact | Session theft / fixation / CSRF → unauthorized delegation create/revoke. |
| Owner | RG Parent (P2-001), RG Backend |
| Remediation evidence | Auth session design review + CSRF tests on cookie flows; mobile secure storage; **must not** ship Bearer=user-id for guardians |
| Status | **open** |

---

Individual copies also under `docs/security/findings/` for tracking.
