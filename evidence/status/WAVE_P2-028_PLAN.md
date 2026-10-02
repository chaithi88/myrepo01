# WAVE P2-028 — Local software completion wave

**Date:** 2026-10-02 CT
**Starting HEAD:** `22b8b70` (`22b8b70d258544d031056a3401fda4143c7c017e`), local `/workspace/rideguard` `main`
**Integrator:** RG Coordinator
**Scope:** board assignment only in this commit; no product code changed here
**Restrictions:** local main only, no remotes/push, synthetic data, simulated hardware, `SIGNAL_ACTUATION_ENABLED=false`; no public tunnel, paid service, real messaging, real student data, live actuation, or production deployment.

## Objective

Advance the next local software completion wave without treating the prior simulated G1 claim as a complete product claim. QA must execute the missing catalog rows and re-verify the final integrated commit after fixes. Cancellation, classroom filtering, RG-016, and local demo work require observable implementation and test evidence before closure.

## Assignments and dependency order

| Task | Owner | Initial state | Deliverable | Dependency / parallelism |
|------|-------|---------------|-------------|-------------------------|
| **P2-028** | RG QA | assigned | Regression suites, T24–T29, AB-PD-11/12, integrated Parent → Delegate → Teacher → RCC browser journey, catalog reconciliation, and final-tip verification | Starts at `22b8b70`; may run in parallel; re-run after all wave fixes land |
| **P2-029** | RG Architect | assigned | Cancellation contract: guardian/school scope, states/transitions, idempotency/concurrency, audit event, and consistent Parent/staff read model | Must precede P2-029a |
| **P2-029a** | RG Backend | blocked on P2-029 | Cancellation API with authorization, transitions, conflict handling, audit, and tests | Starts after semantics handoff; then unblocks P2-029b |
| **P2-029b** | RG Parent | blocked on P2-029a | Parent cancellation UI, errors, refresh/history, and tests | Starts after API contract and endpoint evidence |
| **P2-030** | RG Teacher | assigned | Authorized classroom filter plus reconnect/stale-state protections and tests | Parallel; use existing authorization/freshness contracts |
| **P2-031** | RG RCC (+ Design/Architect) | assigned | RG-016 Exceptions/Admin, role permissions, audit records, explicit dispositions, acceptance tests | Parallel; routine details resolved by support; escalate only unresolved product policy |
| **P2-032** | RG DevOps | assigned | Isolated synthetic local startup with TCP Postgres, migrations/health, access, shutdown, and process-state report | Parallel; preserve existing data; no destructive reset or external deploy |
| **P2-033** | RG Architect + Coordinator | assigned | Correct stale docs; explicit NestJS/Fastify ADR; approved vs proposed architecture split; ordered remaining-work list | Parallel docs work; use QA results and current backlog |

## Acceptance and evidence rules

- **QA:** Do not waive T24–T29 or AB-PD-11/12. Mark each pass, fail, blocked, or not-run with the exact missing capability. Reconcile the simulated G1 claim against the acceptance catalog and never extend it to a new commit without evidence.
- **Cancellation:** enforce guardian and school scope, permitted state transitions, concurrent-update handling, audit history, and identical Parent/staff final state.
- **Teacher:** authorization comes from actual classroom assignments; filter changes and reconnects must not render unauthorized or stale students.
- **RCC:** local role permissions and audit records are mandatory; no live actuation or real student data.
- **DevOps:** preserve existing data, use an isolated synthetic dataset, verify migration/health/start/shutdown instructions, and report if services are left running.
- **Architecture/docs:** distinguish accepted ADRs from proposals and local work from external decisions; do not silently rewrite unresolved custody, OIDC, hosting, or hardware policy.

## Checkpoint output

The next checkpoint must include: active owners and actual state; implementation commits; test commands and evidence paths; exact failures/blocks and missing capabilities; final integrated HEAD after fixes; measured ETA updates; decisions required from the user, if any; and local demo start/access instructions. No task is considered complete from this assignment record alone.
