# P2-044b RCC proposals: test run summary

- Date: 2026-10-09, about 12:38 CDT (box clock, America/Chicago).
- Worktree `/workspace/rideguard-wt-rcc-p2044b`, branch `task/P2-044b-rcc-proposals`.
- Base `db972096f7d8672d29bcf53ad8568e3b6a60d855` (Backend tip of `task/P2-042bd-events-and-b1-a2-fixes`).
- Implementation `91df875376b7282b925481c7b18281e623040522`. The logs were produced on that tree; the only difference before commit was removing temporary node_modules symlinks.
- cloud-api is in-process (`buildApp` + in-memory sql.js + `seedSyntheticFixture`) at `db97209`, listening on `127.0.0.1:0` (an OS-assigned port, asserted not 4000 and not 5173). Signed synthetic HS256 Bearer + `X-School-Id`; no tokens in query strings.

| Run | Command | Result | Log |
|---|---|---|---|
| Build | `npm run build -w @rideguard/rcc` (tsc --noEmit + vite build) | exit 0 | `build.txt` |
| Full RCC suite | `npm test -w @rideguard/rcc` | 17 files, **145 passed**, 0 failed | `test.txt` |
| Real-API only | `npx vitest run realapi --root apps/rcc --reporter=verbose` | 1 file, **12 passed**, 0 failed | `realapi.txt` |

Totals: 145 tests = **12 real-API** (`realapi/p2044.realapi.test.ts`) + **133 mocked** (jsdom / fetch stub; 33 in the new `src/lib/p2044bProposals.test.tsx`).

The two P2-044 real-API tests that failed on `db97209` (secondary approval with `proposedResolution`/`evidenceRevision` in the body, and `NO_ELIGIBLE_REVIEWER`) were rewritten for the proposal → approval contract. See the handoff for the code-by-code real vs mock table.
