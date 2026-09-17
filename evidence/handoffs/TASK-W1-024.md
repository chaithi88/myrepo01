# Engineering handoff

Task ID and requirement IDs: **TASK-W1-024** — Safe vitest upgrade to clear GHSA-82fw-gwwq-j7x9 (moderate) for vitest/@vitest/mocker under apps/rcc; W1-020 / RG-003 dependency review finding (dev/test only)
Author and reviewer: RG RCC (implementer); reviewer: RG Coordinator / RG Security (re-check)
Repository branch and commit: `task/W1-024-vitest-upgrade` — implementation `9de503605641c335eb4dbfb92bad037b54402bc6`
Specification and contract revisions read: `docs/security/dependency-review.md` (vitest 3.2.7 / GHSA-82fw-gwwq-j7x9; prefer ≥4.1.11 on 4.x); main @ `35f6097` (includes W1-021)

## What is implemented
- Upgraded RCC `vitest` from `^3.0.8` (resolved **3.2.7**) to `^4.1.11` (resolved **4.1.11**).
- Transitive `@vitest/mocker` **3.2.7 → 4.1.11** (fixed range starts at 4.1.11).
- Kept **vite ^6.2.0**; vitest 4.1.11 peers include vite `^6 || ^7 || ^8` — no need to force vitest 5.
- Config typing fix for vitest 4: `defineConfig` imported from `vitest/config` so `test` is a known UserConfig key under `tsc --noEmit`.
- No production/runtime dismissal-path dependency change (dev/test only).
- Did **not** modify teacher-web / next / postcss (Teacher/Architect owns).

## Files changed
- `apps/rcc/package.json` — `vitest: ^4.1.11`
- `apps/rcc/vite.config.ts` — `vitest/config` defineConfig
- `package-lock.json` — workspace resolve for vitest 4.1.11 + @vitest/*
- `evidence/handoffs/TASK-W1-024.md`
- `evidence/test-runs/2026-09-17-rg-rcc-w1024-vitest/*`

## Interfaces and migrations
- None. Test runner only; no cloud-api / domain / UI contract changes.

## How to run
```bash
cd /workspace/rideguard-wt-rcc
npm install
npm run build -w @rideguard/rcc
npm test -w @rideguard/rcc
```

## Exact verification commands
```bash
cd /workspace/rideguard-wt-rcc
npm run build -w @rideguard/rcc
npm test -w @rideguard/rcc
npm audit --package-lock-only
npm ls vitest @vitest/mocker -w @rideguard/rcc
```

## Observed pass fail blocked or not run results
- `npm run build -w @rideguard/rcc`: **PASS**
- `npm test -w @rideguard/rcc`: **PASS** — 28 pass / 0 fail (5 files); runner v4.1.11
- `npm audit --package-lock-only`:
  - **Before:** vitest + @vitest/mocker moderate (GHSA-82fw-gwwq-j7x9); next/postcss; meta total 4
  - **After:** vitest/@vitest/mocker **cleared**; remaining next (moderate) + postcss (high) via teacher-web — **out of scope**
- Smoke / Playwright / production deploy: **not run** (not required for this dep-only task)

## Screenshots logs and test artifacts
- `evidence/test-runs/2026-09-17-rg-rcc-w1024-vitest/build-output.txt`
- `evidence/test-runs/2026-09-17-rg-rcc-w1024-vitest/npm-test-output.txt`
- `evidence/test-runs/2026-09-17-rg-rcc-w1024-vitest/audit-before-vitest-nodes.txt`
- `evidence/test-runs/2026-09-17-rg-rcc-w1024-vitest/audit-after-vitest-nodes.txt`
- `evidence/test-runs/2026-09-17-rg-rcc-w1024-vitest/npm-audit-after.txt`
- `evidence/test-runs/2026-09-17-rg-rcc-w1024-vitest/SUMMARY.txt`

## Negative case and side-effect evidence
- Plain `npm install -w @rideguard/rcc` hit arborist peer-set null (`edgesOut`) on this npm 9.2.0; resolved with `npm install vitest@4.1.11 --save-dev -w @rideguard/rcc --legacy-peer-deps` (no `.npmrc` committed; range remains `^4.1.11`).
- No test API breakages beyond config typing; suite stayed at 28/28.

## Security privacy and operational implications
- Clears GHSA-82fw-gwwq-j7x9 for RCC vitest/@vitest/mocker (path traversal via redirect mock — test-time only).
- Remaining teacher-web next/postcss advisories unchanged — owned elsewhere.
- Ready for RG Security re-check of vitest nodes.

## Known limitations and unresolved decisions
- Install on npm 9.2.0 may still need `--legacy-peer-deps` for this upgrade path; lockfile is committed so clean `npm ci` should reify 4.1.11 without re-resolving peers aggressively.
- vitest 5 not pursued (breaking; 4.1.11 sufficient with vite 6).

## Implementation commit
- `9de503605641c335eb4dbfb92bad037b54402bc6`
