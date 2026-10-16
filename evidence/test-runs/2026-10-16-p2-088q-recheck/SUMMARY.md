# P2-088q integrated recheck — scratch/P2-088q-integrated (Backend 3018c9b + Architect P2-088c ba2c85f + QA 67e2e84, then QA AMB tightening)
Sequential sqljs → PGlite → TCP pg (throwaway 127.0.0.1:55480, fresh DB per pass, /health persistence checked before each API start: logs/health-all.txt). All passed.
| Suite | sqljs | PGlite | TCP pg |
|---|---|---|---|
| contracts | 169/169 | 169/169 | 169/169 |
| cloud-api full | 825/825 | 825/825 | not-run (suite pins drivers per file) |
| acceptance (incl T21) | 127/127 (incl p2-080 sqljs) | not-run (harness refuses pglite by design) | 120/120 |
| p2-080 (incl C4) | 7/7 | 7/7 | not-run (sqljs/pglite-only file) |
| p2-088q oracle | 11/11 | 11/11 | 11/11 |
| handoff-r1-r2 | 7/7 | 7/7 | 7/7 |
| p2-035 | 3/3 | 3/3 | 3/3 |
| zz + harness-chrome | 2/2 | 2/2 | 2/2 |
| p2-085 gaps | 8/8 | 8/8 | 8/8 |
| G-HOLD-XSCHOOL | 1/1 | not-run (no pglite fixture path) | 1/1 |
| fail-loud / guard self-tests | — | — | 3/3, 1/1 |
expiresAt (bodies-*.jsonl): ISO 8601 UTC on every driver for guardian reserve, its same-key replay, delegation reserve and its replay.
