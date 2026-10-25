# P2-088 post-merge confirmation: main 1fe6030 (INCOMPLETE)

The run started Oct 16 2026 at 4:22 PM CT. The QA helper was stopped partway through because the account ran out of usage, so the summary, the last teardown checks and this commit came later (committed Oct 25 2026). The logs below are all that ran; nothing was re-run when committing.

| Suite | sqljs | PGlite | TCP pg (55480) |
|---|---|---|---|
| contracts | passed 169/169 (driver-independent) | | |
| cloud-api full | passed 825/825 | passed 825/825 | not-run (by design) |
| acceptance | passed 134/134 | not-run (harness refuses PGlite) | passed 120/120 |
| p2-088q | passed 11/11 | passed 11/11 | passed 11/11 |
| handoff-r1-r2 | passed 7/7 | passed 7/7 | passed 7/7 |
| p2-035 journey (browser) | passed 3/3 | **failed** 2/3, rerun **failed** 2/3 (different test each time) | passed 3/3 |
| teacher / parent / delegate / RCC unit | passed 137 / 33 / 31 / 219 | | |

PGlite p2-035 failures:
- Run 1: "...delegation no-QR teacher denial" failed with a locator.click timeout (180 s) near the deleg-chip-revoked check, after a 3.5 min run.
- Rerun: "...staff physical → parent/RCC" failed with toBeVisible timing out after 15 s.
- The same spec passed 3/3 on sqljs and pg. Likely a PGlite timing or flakiness issue, but there's no root cause yet. Owner: QA to triage.
- Screenshots and error context are in logs/pw-output/.

Demo: the PIDs in logs/demo-before.txt match those in logs/demo-after-2026-10-25.txt. The demo was not contacted.
