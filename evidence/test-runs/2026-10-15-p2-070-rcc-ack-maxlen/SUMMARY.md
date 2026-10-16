# P2-070 RCC close-session acknowledgement 500 cap: test run 2026-10-15 (CDT)

- Base: main c4b502d (includes P2-065a contract, merge 921e917). Branch task/P2-070-rcc-ack-maxlen. Impl 313952c.
- tsc --noEmit (apps/rcc): clean (tsc.txt)
- npm run build -w @rideguard/rcc: green (build.txt)
- npm test -w @rideguard/rcc: 22 files, 209 passed (32 real-API + 177 mocked) (test.txt)
- vitest realapi: 3 files, 32 passed (realapi.txt)
- Real API in-process on 127.0.0.1, OS-assigned port; 4000/5173 untouched.
- No real-API 500/501 ack cases: the server on c4b502d does not cap these fields (Backend P2-065 not merged).
