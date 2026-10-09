# P2-048c RCC owner assign + handoff VISIT_DISASSOCIATED: test run summary

- Date: 2026-10-09. First run about 14:46 CDT; re-run after follow-up `b3f22ac` about 14:49 CDT (box clock, America/Chicago). The logs in this folder are from the 14:49 re-run.
- Worktree `/workspace/rideguard-wt-rcc-p2048c`, branch `task/P2-048c-rcc-owner-assign`.
- Base `a505fece8634a7dff10830d40f7bece8bb8f161c` (main merge of P2-048b; contains P2-044b `048baef`). Main has since moved to `8bbcf59` (P2-051b CI only); this slice is based on a505fec as instructed.
- Implementation `4d5fa5a36703c41c7861ab86d14e59fe04211466`, then follow-up `b3f22ac6c84419d2b91a430eada4881968c88744` (owner reason is the contract's free text, the fixed list was dropped). The current logs were produced on the `b3f22ac` tree; the only difference was removing temporary node_modules symlinks before commit.
- cloud-api is in-process at a505fec (`buildApp` + in-memory sql.js + `seedSyntheticFixture`) on `127.0.0.1:0`, an OS-assigned port asserted not 4000 and not 5173. Signed synthetic HS256 Bearer + `X-School-Id`; no tokens in query strings.

| Run | Command | Result | Log |
|---|---|---|---|
| Build | `npm run build -w @rideguard/rcc` (tsc --noEmit + vite build) | exit 0 | `build.txt` |
| Full RCC suite | `npm test -w @rideguard/rcc` | 19 files, **179 passed**, 0 failed | `test.txt` |
| Real-API only | `npx vitest run realapi --root apps/rcc --reporter=verbose` | 2 files, **21 passed**, 0 failed | `realapi.txt` |

Totals after the follow-up: 179 = **21 real-API** (12 `p2044.realapi.test.ts` unchanged + 9 `p2048c.realapi.test.ts`) + **158 mocked** (133 pre-existing + 25 in `src/lib/p2048cOwnerHandoff.test.tsx`).
At `4d5fa5a` it was 176 = 20 + 156.

Follow-up findings:
- Owner reason length limit: **none** (no `maxLength` in openapi.yaml; no length check in `exceptionsService.requireReason`). None enforced.
- Trimming: **none**. The server rejects blank/whitespace-only input but stores the reason as sent; the RCC blocks blank/whitespace-only and sends the text as typed. A real-API test verifies untrimmed storage.
Baseline at a505fec before any change: 145 total / 12 real-API, all passing.
