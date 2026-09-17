# Daily engineering status

Date and repository revision: **2026-09-17 CT** — local `/workspace/rideguard` tip `ddd3a5b` (W1-024 + SEC-007 re-check). **No remotes** (D02 stay local).

Current milestone and release gate: **M1 Standard vertical slice** / **G0→G1** (not G1 complete). Not production-ready.

## Just integrated
- **SEC-001** closed (Security W1-023 re-check).
- **TASK-W1-022** cloud-api DbClient + SqliteDb/PgliteStore/PgStore; cloud-api tests **34/34**.
- **TASK-W1-024** RCC vitest `3.2.7` → `4.1.11`: GHSA-82fw-gwwq-j7x9 cleared; RCC tests **28/28**; merge `990c0d9`.
- Repo `npm audit`: **0 critical**, **1 high** (postcss via next in teacher-web), **1 moderate** (next via postcss). Vitest moderates gone.

## Active
- **TASK-P2-013** Parent approve-before-mint — **integrated @ ddd3a5b** (delegate-web 25/25).
- **SEC-014** **CLOSED** on P2-012 Security re-check (`task/P2-012-security-sec014-recheck` @ `ff7335b` / merge `1f5d785`). Rate-limit + possession-before-mint evidenced; claim-in-URL accepted residual. No G1.
- **TASK-P2-009** Expo parent-mobile shell — **integrated @ 381771e** (16/16; not store-ready).
- **TASK-P2-001** ParentView Today — **integrated @ 012fab8** (Next :3003; live Today; tests 11/11).
- **TASK-P2-004 / SEC-002** — **closed** on Security re-check (`89cbac3`). Residuals: CAS+tx (not multi-conn FOR UPDATE); client staff-alert UX; SEC-014 mint → P2-005.
- **TASK-P2-005** Parent delegate-web — **integrated @ 575492d** (14/14; SEC-014 mint labeled mock).
- **TASK-P2-010 / SEC-014** — Backend mint **integrated**; Security re-check **KEEP OPEN** (`2c84d9c`). Blockers: P2-011 client flip, rate-limit (P2-012 queued), approve-access optional, claim-in-URL residual.
- **TASK-P2-011** Parent live mint flip — **integrated @ 5e87ad0** (22/22).
- **TASK-P2-012** Backend claims rate-limit + possession-before-mint — **integrated @ 1f5d785**; Security re-check **CLOSED SEC-014** (cloud-api 77/77; focused 11/11; probe PASS).
- **TASK-P2-006** Teacher Enhanced verifier — **integrated @ 5324a60** (16/16 unit; simulated).
- **TASK-P2-003** Design Parent matrices — **integrated @ 6de698b**.
- **TASK-P2-000** Architect contracts + ADR-010 Next.js — **integrated @ 74f2203** (contracts 19/19).
- **TASK-P2-002** guardian/Today APIs — **integrated @ f48db10** (cloud-api 56/56). Parent P2-001 can drop mocks.
- **TASK-P2-007** Parent/delegate threat — **integrated @ e9c39a5**. New open findings SEC-012..016; SEC-002 still open.
- **ParentView activation (M2):** RG Parent + RG Architect created. First wave **P2-000** (Architect contracts), **P2-001** (Parent Today web), **P2-002** (Backend guardian APIs). Scaffold-only apps today. SEC-002/RG-011 blocks Enhanced E2E until P2-004.
- **TASK-W1-023 / SEC-001** — **closed** on Security re-check (merge tip `028f619`). Residual: observations membership-only noted.
- **TASK-W1-025** Teacher SEC-006 — **integrated @ b875e10** (next 16.3.5 / postcss 8.5.23). npm audit 0 vulns on main; SEC-006 closed on Security re-check.
- **TASK-W1-022** Backend PGlite/pg DbClient — **integrated** (sql.js default; PGlite/pg optional). Residual: multi-connection FOR UPDATE / RLS need TCP Postgres.
- **SEC-007** closed on main (Security re-check `82eddb2`).

## Recently integrated (this wave)
W1-012/015/017/018/014/016/019/021 + W1-020 threat model (findings remain open except vitest path).

## Still open for G1
Browser E2E not-run; live hardware/messaging/SIS out of scope; Postgres production-path validation via W1-022; teacher-web next/postcss (SEC-006) not remediated.

Actual integrations vs simulations: sql.js default demo DB; PGlite available under `infra/`; synthetic bearer auth; simulated edge devices; **no** production deploy, SIS, SMS, or live hardware.

Next runnable demonstration: cloud-api :4000 + RCC :5173 + teacher-web :3002 (Oakridge synthetic).
