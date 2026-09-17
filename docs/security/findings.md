# Security findings — W1-020 / RG-003

**Input revision:** `263e6d918be19a725ee9236d34a82901f4cab8b7`  
**Reviewer:** RG Security  
**Rule:** Do **not** downgrade high severity without remediation evidence. Unresolved high-impact authorization / isolation / physical-control defects **block** release evidence language.

Severity counts (open): **critical 0 · high 4 · medium 1 · low 2 · info 1**  
Closed since W1-020: **SEC-001** (role gates — W1-023), **SEC-007** (vitest — W1-024), **SEC-006** (next/postcss — W1-025)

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

## SEC-002 — QR reservation → cloud commit → releaseCommitId protocol unimplemented

| Field | Value |
|-------|-------|
| Severity | **high** |
| Reproduction | `verificationService.ts` states QR/delegation consume protocol (RG-011) is **not** implemented. `authorizeRelease` mints a local UUID `releaseCommitId` without locking/consuming a delegation grant. |
| Impact | Enhanced delegated pickup cannot fail-closed on replay/revoke races at cloud linearization point; duplicate consumption and stale grant risks remain. |
| Owner | RG Backend (RG-011); fixtures owned by RG Security |
| Remediation evidence | ADR-008 implementation + concurrency tests; Security fixtures AB-01..04 green against real API |
| Status | **open — blocks Enhanced delegated pickup release evidence** |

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

---

Individual copies also under `docs/security/findings/` for tracking.
