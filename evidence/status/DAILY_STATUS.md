# Daily engineering status

Date and repository revision: **2026-09-17 CT** — local `/workspace/rideguard` tip `961ab2e` (W1-024 + SEC-007 re-check). **No remotes** (D02 stay local).

Current milestone and release gate: **M1 Standard vertical slice** / **G0→G1** (not G1 complete). Not production-ready.

## Just integrated
- **TASK-W1-022** cloud-api DbClient + SqliteDb/PgliteStore/PgStore; cloud-api tests **34/34**.
- **TASK-W1-024** RCC vitest `3.2.7` → `4.1.11`: GHSA-82fw-gwwq-j7x9 cleared; RCC tests **28/28**; merge `990c0d9`.
- Repo `npm audit`: **0 critical**, **1 high** (postcss via next in teacher-web), **1 moderate** (next via postcss). Vitest moderates gone.

## Active
- **TASK-W1-023** Backend SEC-001 role-gate hardening — assigned on `task/W1-023-backend-sec001-role-gates`.
- **TASK-W1-025** Teacher SEC-006 next/postcss remediation — assigned on `task/W1-025-teacher-sec006-postcss` (worktree `/workspace/rideguard-wt-teacher3`). Advisory severity stays high; findings-only until Security re-check.
- **TASK-W1-022** Backend PGlite/pg DbClient — **integrated** (sql.js default; PGlite/pg optional). Residual: multi-connection FOR UPDATE / RLS need TCP Postgres.
- **SEC-007** closed on main (Security re-check `82eddb2`).

## Recently integrated (this wave)
W1-012/015/017/018/014/016/019/021 + W1-020 threat model (findings remain open except vitest path).

## Still open for G1
Browser E2E not-run; live hardware/messaging/SIS out of scope; Postgres production-path validation via W1-022; teacher-web next/postcss (SEC-006) not remediated.

Actual integrations vs simulations: sql.js default demo DB; PGlite available under `infra/`; synthetic bearer auth; simulated edge devices; **no** production deploy, SIS, SMS, or live hardware.

Next runnable demonstration: cloud-api :4000 + RCC :5173 + teacher-web :3002 (Oakridge synthetic).
