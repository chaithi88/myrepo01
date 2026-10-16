# P2-074b — P2-073 session row-count delta
Tip tested: `f7054c2fb1343bab0a10de465589a9f03c784d6a`.
| Suite | Driver | Result | Status |
|---|---|---|---|
| session-rowcount-p2-073 | sqljs + pglite (in-file loop) | 10/10 | passed |
| cloud-api full | sql.js | 601/601 | passed |
| cloud-api full | PGlite | — | not-run (optional) |
cloud-api 591 → 601 (+10 = P2-073 file). Demo untouched; RG-016 / SEC-004 OPEN.
