# P2-088q summary — tested SHA 3487425 (Backend) — see evidence/handoffs/TASK-P2-088q.md
| Suite | sqljs | PGlite | TCP pg (55480) |
|---|---|---|---|
| cloud-api full | 819/819 passed | 819/819 passed | not-run (suite pins drivers per file) |
| acceptance (incl. updated T21) | 127/127 passed (incl p2-080 sqljs) | not-run (harness refuses pglite); p2-080 7/7 passed | 120/120 passed |
| p2-080 incl. updated C4 | 7/7 passed | 7/7 passed | not-run (file is sqljs/pglite only) |
| p2-088q oracle (new, 11) | 11/11 passed | 10 passed, 1 failed (Q1 expiresAt) | 10 passed, 1 failed (Q1 expiresAt) |
| handoff-r1-r2 | 7/7 | 7/7 | 7/7 |
| p2-035 | 3/3 | 3/3 | 3/3 |
| zz + harness-chrome | 2/2 | 2/2 | 2/2 |
| p2-085 gaps | 8/8 | 8/8 | 8/8 |
| G-HOLD-XSCHOOL | 1/1 | not-run (pglite on-disk fixture path) | 1/1 |
| fail-loud / guard self-tests | — | — | 3/3, 1/1 |
