# Engineering handoff

Task ID and requirement IDs: **TASK-W1-025** — remediate **SEC-006** (teacher-web next/postcss **high** advisories GHSA-6g55-p6wh-862q, GHSA-r28c-9q8g-f849; related GHSA-qx2v-qp2m-jg93, GHSA-fxqj-rqcc-2cmp). Advisory severity kept **high** until `npm audit` cleared (not downgraded).
Author and reviewer: RG Teacher (implementer); reviewer: RG Security (independent re-audit / finding close), RG Coordinator
Repository branch and commit: `task/W1-025-teacher-sec006-postcss` — implementation `d3459dc17b497a4c6e63ff6c7d6ff5c7b0515045`; tip after stamp (branch HEAD); base `main` @ `b91d927`
Specification and contract revisions read: `docs/security/findings.md` SEC-006, `docs/security/dependency-review.md`, W1-024 security re-check note (SEC-006 left open), Next.js 16 upgrade guide (async request APIs / Turbopack default), TASK-W1-018 handoff template

## Objective
Clear vulnerable nested `postcss@8.4.31` (via `next`) from the lockfile for `apps/teacher-web` so `npm audit` no longer reports SEC-006 **high** postcss findings on that path. Prefer smallest safe bump; stay D02 local — no cloud-api/RCC/production/G1 claims.

## Versions before / after

| Package | Before | After |
|---------|--------|-------|
| `next` (teacher-web direct) | 15.5.25 (`^15.5.3`) | **16.3.5** (`^16.3.0`) |
| nested `next/node_modules/postcss` | **8.4.31** (vulnerable ≤8.5.22) | **8.5.23** (clears GHSA-fxqj incomplete fix floor) |
| top-level `postcss` | 8.5.28 | 8.5.28 (other consumer; unchanged) |

## Research / versions tried
- Queried `npm view next@… dependencies.postcss` for 15.5.25, 15.6.0-canary.0, 16.0.0, 16.1.0, 16.2.0, 16.3.0–16.3.5, 16.4 canary.
- **No published next@15.x** ships postcss >8.5.22; latest 15.5.25 still pins 8.4.31. Vercel PR [#97336](https://github.com/vercel/next.js/pull/97336) (15.x backport to postcss 8.5.23) closed/locked without a released 15.5.x containing the bump.
- First official clear: **next@16.3.0** → postcss@8.5.23. Lock resolved to **16.3.5** (latest 16.3.x patch).
- **npm overrides** for postcss on 15.x: considered per task; **not used**. Prefer official Next bump over override hacks. Residual risk of override would be Next’s compiled CSS pipeline expecting pinned 8.4.31 behavior + need for Security re-audit of a non-official tree — avoided by shipping Next’s own 16.3 pin.

## Tradeoffs (next@16 major)
- **Required:** major bump 15 → 16; no smaller non-major path clears nested postcss.
- Teacher-web already on **App Router + React 19**; no `middleware.ts`; pages are client components without sync `params` / `searchParams` / `cookies()` / `headers()` — so Next 16 async-request breaking change did not require app source edits.
- Turbopack is default for `next build` (observed in build log: “Next.js 16.3.5 (Turbopack)”) — build succeeded without `--webpack`.
- Next 16 auto-updated `tsconfig.json` (`jsx: react-jsx`, include `.next/dev/types/**/*.ts`) and `next-env.d.ts` route/root-params type imports — kept as required tooling churn.
- React peer remains `^19.x` (already satisfied). Did **not** bump React beyond existing `^19.1.1`.
- Scope limited to teacher-web + root lockfile; RCC does not depend on next.

## What is implemented
- Bumped `apps/teacher-web` `next` to `^16.3.0`; regenerated root `package-lock.json` via `npm install`.
- Minimal Next-generated tsconfig / next-env adjustments only — **no** TeacherView feature code changes.
- Evidence under `evidence/test-runs/2026-09-17-w1-025-teacher-sec006/`.

## Files changed
- `apps/teacher-web/package.json`
- `apps/teacher-web/tsconfig.json` (Next 16 build auto-adjust)
- `apps/teacher-web/next-env.d.ts` (Next 16 types)
- `package-lock.json`
- `evidence/test-runs/2026-09-17-w1-025-teacher-sec006/*`
- `evidence/handoffs/TASK-W1-025.md`

**Not edited (lease / out of scope):** `services/cloud-api`, `apps/rcc`, `docs/security/findings.md` (Security closes SEC-006 on independent re-audit), production deploy configs, other apps.

## Exact verification commands
```bash
cd /workspace/rideguard-wt-teacher3
npm audit --package-lock-only
npm audit
npm run typecheck -w @rideguard/teacher-web
npm run test -w @rideguard/teacher-web
npm run test:integration -w @rideguard/teacher-web   # optional; needs :4000
npm run build -w @rideguard/teacher-web
```

## Observed pass / fail / blocked / not run
- `npm audit --package-lock-only` **before**: **FAIL** — 1 high (postcss), 1 moderate (next via postcss)
- `npm audit --package-lock-only` **after**: **PASS** — **0 vulnerabilities** (SEC-006 high postcss path cleared)
- `npm audit` (installed tree) **after**: **PASS** — 0 vulnerabilities
- Typecheck: **PASS**
- Unit: **9 pass / 0 fail**
- Integration live (local cloud-api `:4000` sqlite): **4 pass / 0 fail**
- Build: **PASS** (routes `/`, `/classroom`, `/pickup`)
- Playwright browser journey: **not run**

## Screenshots logs and test artifacts
- `evidence/test-runs/2026-09-17-w1-025-teacher-sec006/audit-before.{txt,json}`
- `evidence/test-runs/2026-09-17-w1-025-teacher-sec006/audit-after.{txt,json}`
- `evidence/test-runs/2026-09-17-w1-025-teacher-sec006/audit-after-installed.txt`
- `evidence/test-runs/2026-09-17-w1-025-teacher-sec006/research-versions.txt`
- `evidence/test-runs/2026-09-17-w1-025-teacher-sec006/typecheck.txt`
- `evidence/test-runs/2026-09-17-w1-025-teacher-sec006/unit-npm-test.txt`
- `evidence/test-runs/2026-09-17-w1-025-teacher-sec006/integration-live.txt`
- `evidence/test-runs/2026-09-17-w1-025-teacher-sec006/build.txt`
- `evidence/test-runs/2026-09-17-w1-025-teacher-sec006/health.json`
- `evidence/test-runs/2026-09-17-w1-025-teacher-sec006/SUMMARY.txt`

## Residual risks
- **SEC-006 finding status in `docs/security/findings.md` still open** until Security independent re-audit closes it — this task remediates the lockfile path only.
- Next **16** major: future Next 16.x behavior/Turbopack regressions possible; pin line is `^16.3.0` — CI should re-run teacher-web build/tests on lock refreshes.
- Nested postcss is now 8.5.23 (exact Next pin); top-level 8.5.28 remains for another package — fine if audit stays clean.
- No production deploy; local remediation only.
- Other security findings (non-SEC-006) unchanged by this task.

## Readiness
**Remediated locally** for SEC-006 teacher-web next/postcss path. **Not** production-ready. **Not** G1 / live-readiness. No claim that Security has closed the finding.

## Rollback and compatibility
- Revert branch commit(s) under `apps/teacher-web` + `package-lock.json` + evidence paths; restore `next@^15.5.3` / lock to prior nested postcss@8.4.31 if needed.
- No schema / cloud-api / RCC changes.
