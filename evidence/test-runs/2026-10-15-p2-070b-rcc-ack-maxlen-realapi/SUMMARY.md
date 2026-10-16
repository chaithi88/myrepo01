# P2-070b RCC close-session acknowledgement cap, real-API cases: test run 2026-10-15 (CDT)

- Base: main 10aacbb (contains Backend P2-065 42c921b, which enforces the 500 code-point cap on reasonForRemainingOpen and nextFollowUp). Branch task/P2-070b-rcc-ack-maxlen-realapi.
- tsc --noEmit (apps/rcc): clean (tsc.txt)
- npm run build -w @rideguard/rcc: green (build.txt)
- npm test -w @rideguard/rcc: 23 files, 216 passed (39 real-API + 177 mocked) (test.txt)
- vitest realapi: 4 files, 39 passed (p2044 12, p2048c 9, p2048h 11, p2070b 7 new) (realapi.txt)
- Real API in-process on 127.0.0.1, OS-assigned port; 4000/5173 untouched.
- Setup note: the fresh worktree needed `npm ci` and builds of packages domain, api-client, device-adapters and ui (gitignored dist output) before the real-API suite could import cloud-api.
