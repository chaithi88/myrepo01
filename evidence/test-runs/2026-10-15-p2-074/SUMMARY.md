# P2-074 QA delta — SUMMARY

> Tip tested: **549cb87** (`549cb87e42ee2dd8ae3ba02045e78b6f270bda3a`) — product tip tested *before* the Backend P2-073 merge (f3d39a9). P2-073 is not covered by this run.

Tip: `549cb87e42ee2dd8ae3ba02045e78b6f270bda3a` (main; includes merge 06939da Backend P2-065/066). AUTH_MODE=signed-synthetic, synthetic data only.

| Suite | Driver | Result | Status |
|---|---|---|---|
| cloud-api full | sql.js | 591/591 | passed |
| cloud-api full | PGlite | 591/591 | passed |
| teacher-web unit (incl. Hold on /pickup) | n/a | 85/85 | passed |
| parent-enhanced T17–T29 | sql.js | 24/24 | passed |
| parent-enhanced T17–T29 | TCP pg | — | not-run (optional) |
| close-ack-cap-p2-065 (close-session 500/501 VALIDATION) | sql.js / PGlite | 14/14 / 14/14 | passed |
| session-date-validation-p2-066 (calendar-date 422) | sql.js / PGlite | 47/47 / 47/47 | passed |

cloud-api delta vs prior 530: +61 = 14 (P2-065) + 47 (P2-066); no removed tests. Both new files are in the full suite.
teacher-web 72 → 85 (+13, Teacher P2-067 wave).
No pg driver claimed anywhere; no silent pg fallback. Demo untouched. RG-016 and SEC-004 remain OPEN. G1 not expanded.
