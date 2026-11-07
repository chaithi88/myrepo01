# TASK-P2-123c — Standard C1 and RF-5

P2-123c — Standard C1 / RF-5 completion
Recorded: 2026-11-07 16:47:56 CST
Branch task/P2-123c-standard-rf5; worktree /workspace/rideguard-wt-backend-P2-123c.
Base: stacked on P2-123b 1d64954e, descendant of required main ce96cb41. Dependency: canonical pickup identity and replay binding.
Final tested source: 22c12a2a. Final evidence commit follows this source; see git log -1 for delivery SHA.
Repro: 1b830f67 committed 37-case corrected failing baseline before product fix 6adfda44. Supplemental repro commits 24ff0f59,95f73e7c,bf32dd2b,c9da346a precede their fixes.
Final same-45-case comparison, pristine B source, fail-loud migrated TCP pg:
  sql.js: before 18 pass /27 fail; after 45 pass /0 fail.
  PGlite: before 15 pass /30 fail; after 45 pass /0 fail.
  TCP pg: before 15 pass /30 fail; after 45 pass /0 fail.
  Total before 135 tests,48 pass,87 fail; after 135/135.
Canonical comparison: before-comparable-final-base-3drivers.txt; after-final-3drivers.txt includes C45+B9+P115b23 per driver =231/231.
Initial invalid fixtures are archived and excluded from counts (missing creator membership / nonexistent restriction table). Corrected baseline uses real restriction_ref and guardian membership.
Verification ended 2026-11-07 16:47:10 CST; baseline started 16:41:23 CST.
Full cloud-api sql.js/PGlite suites, chunks of 3 files: 1472 tests,1471 pass,0 fail,1 skip,0 cancelled (full-summary.txt).
Focused E11-E15:162/162; E14-E17:126/126, both all 3 drivers.
P108d real TCP HTTP journey/create concurrency:14/14;24 same-key create race rounds.
C pg Standard handoff/Hold race:12 rounds; one CAS winner, no physical handoff. Embedded:4 rounds each. Controlled restriction between fail-fast and write transaction covered on all drivers.
Contracts:253 pass,0 fail. cloud-api tsc --noEmit:exit0. Domain build:exit0. Plain npm ci:exit0.
No migrations, contract edits, domain edits, role expansion, seed/demo modifications, or delegate-without-QR path.
QA-owned tests/state-machine: NO EDITS. Positive cloud-api fixtures now record a legitimate per-child party; assertions preserved. P084 by-id expectation changes to fail-closed404. B expired-grant verification accepts only refusal, never201.
C1: Standard requires current recorded target-child party eligibility, authorization, restrictions and holds. No ID/QR requirement added. Guardian verification observation can match an eligible sibling but cannot authorize a restricted child; both DB row orders covered.
RF-5: current eligibility on fresh and cached use paths; no history auto-void/deletion. By-id GET/revoke now opaque404 for ineligible creator; school/owner checks preserved, malformed UUID safe before pg casts. Current ineligibility cached-create response retains existing issuance403/409 ordering.
Q-RF5-A/B: FAIL-CLOSED WORKING RULE pending Chandra, per P2-120a; supersedes preserve-replay direction. Historical legitimate success records retained; current authority rechecked without mint/re-record writes. Eligible historical create acknowledgment unchanged.
Item10: existing pickup_staff/rcc_operator Hold/Retain unchanged; no role edits. Hold remains NOT_READY at handoff. No policy expansion.
Contract alignment: no edits. Global P120a fail-closed rule supersedes older ungated by-id / verbatim replay prose. Architect follow-ups: revoke response list lacks existing neutral404; document current verification/confirm AUTHORIZATION_INVALID conditions; B driverPersonId free-text prose remains stale. PF2 foot write path pending: no authorized_driver API. Independent Security PASS still needed.
RF-5 E-line mapping is in TASK-P2-123c.md.
PG: own loopback55331, migrated temporary DBs only; HTTP45331. Safe metadata and sanitized guard included. No demo ports/rideguard_cloud accessed.
Teardown and credential scan recorded separately below/in teardown.txt and credential-scan.txt.

## Security inventory E1–E18 → tests
- E1/E2: standard-rf5-p2-123c by-id read/revoke, fresh/replay, restricted/unlinked/other guardian, no writes.
- E3: same file claim resolve/approve/mint/renew; security-fixes-p2-086 regression.
- E4: same file fresh/replay QR restriction/revocation/expiry/rotation/removed-party/read-only; qr-validate-student-visit-p2-111 and qr-validate-visitid-case-p2-112c.
- E5/E6: same file delegation and party-neutral reserve, fresh/replay after ineligibility.
- E7: same file both commit variants, fresh/replay; student-once-per-date-p2-115b.
- E8: same file Enhanced handoff/confirm and cached refusal, preserving commit history; release-commit-race-p2-088 and security-fixes-p2-086 in full runs.
- E9: same file Standard positive guardian/delegate with no ID/QR, missing/wrong-child/restricted/revoked party, Hold/version precedence, write-transaction recheck and CAS race.
- E10: same file cached create/claim/QR/reserve/commit/verification/handoff/confirm fail-closed; P108d HTTP cached-create concurrency regression.
- E11: session-recovery-p2-123d return-to-class invalidation and physical-handoff protection (focused 3 drivers).
- E12/E13: stale-party-arrival-p2-116b O2/Q3/live reservation/physical protection (focused 3 drivers).
- E14: invitation-decide-atomic-p2-107 stale-token/race tests (focused 3 drivers).
- E15: invitation-accept-required-p2-123a (focused 3 drivers).
- E16: pickup-person-binding-p2-123b plus C matching-party current eligibility and sibling row-order controls (3 drivers).
- E17: C malformed UUID/school/other guardian; P111/P112c scope/case controls (3 drivers).
- E18: student-once-per-date-p2-115b including pg races/closed-session accounting (3 drivers).

## Delivery notes
No edits under QA-owned tests/state-machine; QA review requested for the cloud-api positive-fixture updates and changed P084 fail-closed expectation. No migrations. This branch depends on P2-123b 1d64954e. Do not merge independently without that dependency. Stop after C; no further wave task begun.
