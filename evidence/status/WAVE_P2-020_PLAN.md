# WAVE P2-020 — Integrated demo plan

**Date:** 2026-09-25 CT
**Base tip:** `6cc288f` (named P2-021 gate tip; local main, no remotes)
**Integrator:** RG Coordinator
**G1:** **claimed (simulated stage only)** via the clean P2-021 full re-matrix on `6cc288f`; not production/OIDC/pilot
**Open high:** **SEC-004 only** (live actuation remains off; `SIGNAL_ACTUATION_ENABLED=false`)

## Intent

Close the ParentView completion gap and prove one **same-identity** Enhanced path end-to-end: Parent → delegate (no-app QR) → Teacher validate → backend authorize release → staff physical handoff → **ParentView and RCC show the same outcome**. Prefer **Jordan Oakridge Enhanced** seed throughout (same student / school / session / authorization).

## Streams

### Stream A — Parent completion (+ Backend / Design / Security re-check)

| Task | Owner | Status | Branch |
|------|-------|--------|--------|
| **TASK-P2-020a** Backend APIs (expiry, pickup-plan, delegation CRUD/status, demo seed) | RG Backend | **in_progress / ready** | `task/P2-020a-backend-parent-apis` |
| **TASK-P2-020** ParentView completion + SEC-015/016 remediation w/ Security | RG Parent | **ready** (waits API handoff) | `task/P2-020-parent-completion` |
| **TASK-P2-020b** Design: apply P2-003 matrices; gap fill only if missing | RG Design | **ready** | optional `task/P2-020b-design-parent-states` |
| **TASK-P2-020c** SEC-015/016 re-check (close only with evidence) | RG Security | **ready**; start close **after** remediation handoff | (docs/security evidence branch as needed) |

**Dependencies:** tip `7a5b3e2`; Design matrices from P2-003; Parent **blocked on P2-020a** API handoff. Teacher **P2-023** and RCC **P2-024** support Shared demo outcome after A lands (soft deps).

**ETA assumptions (local eng days, if no API gaps):**
- Backend P2-020a ≈ **1–2** days
- Parent P2-020 ≈ **2–3** days **after** API handoff
- Security re-check P2-020c ≈ **0.5** day after integrate
- **Integrated demo target ≈ 4–6 local eng days from assign** if no API gaps

### Stream B — Integrated QA

| Task | Owner | Status | Branch |
|------|-------|--------|--------|
| **TASK-P2-021** Integrated QA on Coordinator-integrated tip | RG QA | **integrated — CLEAN; G1 claimed (simulated stage only)** | `task/P2-021-integrated-qa` |
| **TASK-P2-021a** SEC-008 scope review (+ support 015/016) | RG Security | **ready**; **can start immediately** (parallel to A) | (security evidence) |

**Gate:** Full browser + G1-bar run completed **CLEAN** on named tip `6cc288f`; browser E2E, Teacher Enhanced, and Jordan are required and passed. This records **G1 for simulated stage only**; it is not a staging, OIDC, pilot, or production claim.

**Coverage (minimum):** Standard + Enhanced; cross-family / cross-school; expired / revoked / duplicate consume; hold / retain / partial; stale version/UI; disconnect / restart / reconnect with **no unsafe replay**; physical ≠ electronic auth. Record commands, env, results, and artifact paths.

### Stream C — Disposable TCP Postgres + reproducible local startup

| Task | Owner | Status | Branch |
|------|-------|--------|--------|
| **TASK-P2-022** TCP Postgres in agent workspace/box + startup procedure | RG DevOps (+ Backend/Edge) | **ready** / investigate | `task/P2-022-devops-tcp-pg-startup` |

**Constraints:** Inspect permitted ways **in the agent workspace/box** (Docker one option; userland postgres, podman, nix, etc.). **Do not** install on Chandra personal Mac; **no paid cloud**. Validate multi-connection tx / locking / migrations / isolation. Keep **PGlite / sql.js** evidence **SEPARATE**. Provide tested startup: required services + fresh synthetic data + mint tokens; preserve existing data unless explicit scoped reset. Continue sim signal tests with actuation **off**.

**ETA:** investigate **same day**; TCP Postgres **contingent on box capability**.

## Support tasks (shared demo outcome)

| Task | Owner | Notes |
|------|-------|-------|
| **TASK-P2-023** | RG Teacher | Freshness indicators; Enhanced path same dismissal/auth outcome as Parent/RCC for Jordan demo |
| **TASK-P2-024** | RG RCC | Live view same authorized/handoff outcome; **do not** start RG-016 Exceptions/Admin |

## Demo acceptance (Stream A integrate)

Same student / school / session / authorization throughout (Jordan Oakridge Enhanced seed preferred):

1. Parent creates delegation
2. Delegate no-app QR
3. Teacher validates
4. Backend authorizes release
5. Staff confirms physical handoff
6. **ParentView AND RCC** show the **same** outcome

This demo alone is not a production/OIDC/pilot claim; the simulated-stage G1 claim is grounded in the full P2-021 re-matrix evidence.

## Explicitly not started (roadmap / backlog)

- **RG-016** Exceptions / Admin
- Indoor displays, public website, analytics
- Native beyond Expo shell

## Decision ID note

- **D08** = Guardian/carpool custody (unresolved, M3) — retained
- **D16** = accepted Parent-web stack (Next.js) / ADR-010 — was previously also labeled under a D08 section title; history preserved

## Related docs

- `docs/delivery/BACKLOG.md` (P2-020 wave table)
- `docs/delivery/tasks.csv`
- `docs/delivery/OPEN_DECISIONS.md` (D08 / D16)
- `evidence/status/DAILY_STATUS.md`
