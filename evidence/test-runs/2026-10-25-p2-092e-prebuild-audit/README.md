# P2-092e: fresh-worktree prebuild audit (Oct 25, 2026, ~4:20–4:25 PM CT)

Worktree `/workspace/rideguard-wt-devops-p2092e`, branch `task/P2-092e-runbook-prebuilds`, from local main `2c79d87`
(no remote fetch). Node v20.19.2, npm 11.21.0. `NEXT_TELEMETRY_DISABLED=1`. Local only; no dev servers started;
no `next start`; no demo port touched. Docs-only runbook change (no package.json change).

Files: `commands.tsv` (time, label, exit, command for every step), `logs/<label>.log` (full output),
`ports-before/after.txt`, `procs-before/after.txt` (demo comparison).

## Static audit (package.json)

| Package | main / types / exports | Needs build? |
|---|---|---|
| @rideguard/domain | dist/index.js, dist/index.d.ts | yes |
| @rideguard/api-client | exports `.` and `./mintSyntheticToken` -> dist/ | yes |
| @rideguard/device-adapters | dist/index.js, dist/index.d.ts | yes |
| @rideguard/ui | exports `.` -> dist/; `./tokens.css`, `./tokens.json` -> src/ | yes for `.`; no for tokens.css |
| @rideguard/contracts | none (docs/schemas) | no, not imported by any app |

No package depends on another `@rideguard/*` package, so the four prebuilds can run in any order.
`transpilePackages` in parent-web/delegate-web does not help: exports still point at dist/.

## Phase A: npm ci, no prebuilds (exit codes)

| App | typecheck | build | Missing modules |
|---|---|---|---|
| apps/rcc | 2 | 2 | @rideguard/ui (TS2307; build = `tsc --noEmit && vite build`) |
| apps/teacher-web | 0 | 0 | none (only `@rideguard/ui/tokens.css`, from src/) |
| apps/parent-web | 2 | 1 | tsc: @rideguard/ui + @rideguard/api-client (TS2307); next build: `Module not found: Can't resolve '@rideguard/api-client'` |
| apps/delegate-web | 2 | 1 | same as parent-web |
| services/cloud-api | 1 | 2 | @rideguard/domain (7x TS2307) |
| services/edge | 2 | 2 | @rideguard/device-adapters (10x TS2307), @rideguard/api-client (1x TS2307); also cascading TS2339/TS7006/TS18048 |

## Phase B: staged minimal prebuilds

- B1 build ui -> rcc 0/0; parent-web and delegate-web still fail on api-client only.
- B2 build api-client -> parent-web 0/0, delegate-web 0/0; edge still fails on device-adapters (10x TS2307 + cascades).
- B3 build device-adapters -> edge 0/0 (domain not built yet: edge does not need domain).
- B4 build domain -> cloud-api 0/0.

## Phase C: clean slate (all dist/.next removed), exact runbook command, then every app

`npm run build -w @rideguard/domain -w @rideguard/api-client -w @rideguard/device-adapters -w @rideguard/ui` -> exit 0 (ran in that order).

| App | Prebuilt deps it needs | typecheck | build |
|---|---|---|---|
| apps/rcc | ui | 0 | 0 |
| apps/teacher-web | none | 0 | 0 |
| apps/parent-web | ui, api-client | 0 | 0 |
| apps/delegate-web | ui, api-client | 0 | 0 |
| services/cloud-api | domain | 0 | 0 |
| services/edge | api-client, device-adapters | 0 | 0 |

## Notes

- Network: only `npm ci` used the registry/cache. No build fetched anything (no `next/font` in any web app; no network warnings in logs).
- `npm ci` warned that esbuild postinstall scripts aren't covered by allowScripts; vite and next builds still passed.
- Not covered by the prebuild list: `apps/rcc/scripts/smoke-*.mjs` import `@rideguard/cloud-api/auth/syntheticToken`,
  which resolves to `services/cloud-api/dist/`. Those Node smoke scripts need `npm run build -w @rideguard/cloud-api`
  first; rcc's typecheck/build do not (scripts/ is outside its tsconfig include).
- `apps/parent-web/tsconfig.tsbuildinfo` is tracked in git; it was restored after the clean step, so the commit has no change to it.
- Demo: ports 5432/4000/4100/5173/3002/3003 and the 19 demo processes (postgres 34180 and children; app PIDs
  36106, 36109, 36130, 36140, 36143, 36168, 36175 plus esbuild helpers) are identical before and after. Diff lines in
  procs-*.txt are only other agents' scratch Postgres clusters on ports 55881/55480/55305.
