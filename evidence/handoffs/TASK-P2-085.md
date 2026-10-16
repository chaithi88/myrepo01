# TASK-P2-085 handoff — integrated regression (see evidence/test-runs/2026-10-16-p2-085/SUMMARY.md)
Tested SHA: product main `0b689d51f0183bc7333109343a740c5abb141581` (contains P2-086 merge 95d3ccf; Security P2-086s pass at dfc68b5).
Run: 2026-10-16 ~07:30–09:45 CT on the QA stack: api 4185 (p2045 fixture 4186), teacher 3185, parent 3186, delegate 3187, RCC 5185 (Oak) / 5186 (Pine) / 5187–5190 (p2045 roles), throwaway PG 18.4 on 55480, EDGE_DATA_DIR=/tmp/p2085-edge.
`/health` persistence was checked before every pass (logs/api-*.txt, the `health[...]` lines in the console logs). TCP pg fails loudly (selftest 3/3, ECONNREFUSED, no fallback).
Statuses: passed | failed | blocked | not-run. A Playwright skip is treated as a finding.

## Per-suite results
| Suite | Driver | Count | Passed | Failed | Skipped | Not-run | Log |
|---|---|---|---|---|---|---|---|
| cloud-api full | sql.js | 757 | 757 | 0 | 0 | 0 | logs/R-cloud-api-sqljs.txt |
| cloud-api full | PGlite | 757 | 757 | 0 | 0 | 0 | logs/R-cloud-api-pglite.txt |
| teacher-web unit | — | 99 | 99 | 0 | 0 | 0 | logs/U-teacher-web.txt |
| parent-web unit | — | 33 | 33 | 0 | 0 | 0 | logs/U-parent-web.txt |
| delegate-web unit | — | 31 | 31 | 0 | 0 | 0 | logs/U-delegate-web.txt |
| rcc unit | — | 216 | 214 | 2 | 0 | 0 | logs/U-rcc.txt |
| fail-loud unreachable pg selftest | pg | 3 | 3 | 0 | 0 | 0 | logs/H-pg-unreachable-selftest-final.txt |
| tcp-pg guard selftest | pg | 10 | 10 | 0 | 0 | 0 | logs/H-tcp-pg-guard-selftest-final.txt |
| handoff-r1-r2 (R-1 403 AUTHORIZATION_INVALID / R-2 409 NOT_ASSOCIATED) | sqljs | 7 | 7 | 0 | 0 | 0 | logs/A-G-R1-R2-sqljs.txt |
| handoff-r1-r2 | pglite | 7 | 7 | 0 | 0 | 0 | logs/A-G-R1-R2-pglite.txt |
| handoff-r1-r2 | pg (TCP) | 7 | 7 | 0 | 0 | 0 | logs/A-G-R1-R2-pg.txt |
| acceptance (root + parent-enhanced + p2-045 + p2-054 + p2-080) | sqljs | 134 | 126 | 8 | 0 | 0 | logs/A-acceptance-sqljs.txt |
| acceptance (root + parent-enhanced + p2-045 + p2-054; p2-080 has no pg wiring) | pg (TCP) | 120 | 112 | 8 | 0 | 0 | logs/A-acceptance-pg.txt |
| p2-035 delegate journey (Parent > Delegate > Teacher > physical) | sqljs | 3 | 3 | 0 | 0 | 0 | logs/E-sqljs-p2035.json |
| zz Jordan shared outcome (Parent+RCC) + harness | sqljs | 2 | 2 | 0 | 0 | 0 | logs/E-sqljs-zz-harness.json |
| p2-035 journey | pg | 3 | 3 | 0 | 0 | 0 | logs/E-pg-journey.json |
| zz Jordan shared outcome (fresh DB) | pg | 1 | 1 | 0 | 0 | 0 | logs/E-pg-zz.json |
| gaps: G-CANCEL, G-RF, G-ARRIVAL, G-HOLD, G-ISO, G-STALE | sqljs | 6 | 6 | 0 | 0 | 0 | logs/E-sqljs-gaps1.json |
| G-R1-UI | sqljs | 1 | 1 | 0 | 0 | 0 | logs/E-sqljs-r1ui.json |
| G-HOLD-XSCHOOL | sqljs | 1 | 1 | 0 | 0 | 0 | logs/E-sqljs-xschool.json (F-T1) |
| gaps (6 + G-R1-UI, fresh DB) | pg | 7 | 7 | 0 | 0 | 0 | logs/E-pg-gaps2.json |
| G-HOLD-XSCHOOL | pg | 1 | 0 | 0 | 0 | 1 | needs the fixture seed with the API stopped; covered on sqljs only |
| G-RC-STD / G-RC-ENH (observation) | sqljs, separate DB | 2 | 2 | 0 | 0 | 0 | logs/E-sqljs-rc.json |
| teacher-web live integration | sqljs | 9 | 9 | 0 | 0 | 0 | logs/I-teacher-web-integration-sqljs.txt |
| p2-045 RCC closure (after the 7d selector fix) | sqljs | 4 | 4 | 0 | 0 | 0 | logs/E-sqljs-p2-045-rcc-closure.json |
| p2-057 owner picker | sqljs | 3 | 3 | 0 | 0 | 0 | logs/E-sqljs-p2-057-rcc-owner-picker.json |
| p2-057 teacher hold reason | sqljs | 3 | 1 | 0 | 2 | 0 | logs/E-sqljs-p2-057-teacher-hold-reason.json |
| OPEN-A restricted-guardian read/revoke by id | — | — | — | — | — | 1 | not-run (open question) |

Note on the first pg-journey run: zz failed and gaps G-ARRIVAL/G-R1-UI failed because the specs ran on a DB that p2-035 had already used (Jordan was already handed_over). This is harness ordering, not product. On fresh DBs they passed (pg-zz 1/1, pg-gaps2 7/7). Logs: E-pg-journey.json, E-pg-gaps.json.

## Findings (owner)
- **Skip S-1 / S-2 (p2-057 T1, T3), owner RG QA harness, product intent to confirm with RG Teacher.** T1: since P2-060 (b4a72c6) the classroom actor's card does not render "Mark held" (the role gate is `DISMISSAL_HOLD_RETAIN_ROLES`). T3: the pickup workspace offers no Retain for held Jordan (P2-067 makes the pickup hold panel visibility-only). Both skip honestly with a not-run record. T2 (hold via pickup staff, survives 2 reloads, matches backend) passed.
- **F-T1 (low, RG Teacher):** the Enhanced verifier panel on /pickup is prefilled client-side with the Oak Jordan visit and QR (`SYNTHETIC_IDS`, apps/teacher-web/src/app/pickup/page.tsx:92,116,332), even for a Pine actor. The server answers CROSS_SCHOOL_DENIED, so nothing leaks, but the UI is misleading. G-HOLD-XSCHOOL hold-panel isolation passed.
- **RCC unit 2 failures (RG RCC):** realapi/p2048c expects the visit-disassociated error, but now gets NOT_ASSOCIATED. P2-086 checks association before disassociation, and the fixture visits do not carry the student. The RCC fixtures (or the error mapping) need updating. Product behaviour matches the P2-086a contract order.
- **Acceptance 8 failures, same on sqljs and pg (RG QA harness, stale expectations):** hold-retain-snapshot (now 422 RESPONSIBLE_STAFF_INVALID, not 403); p2048b A2/A3/A3-control (DELEGATION_DATE_MISMATCH: the fixture delegation is dated today but the session is in 2027); B9, C5, a1, a3 (OWNER_NOT_ELIGIBLE: pickup_staff owner rule from P2-059b 073eddc). Not product defects.
- Test-only selector fixes: parent `today-date-tz` accepts ISO or en-US human date (p2-035, zz); gap-spec sign-in / cancel / RCC actor / offline banner; p2-045 7d ack fields are now free text (P2-065a/P2-070); p2-057 T1 tolerates an absent Hold control. No product code changed.
- NF-1 (medium, Security) stays open (guardian arrival lets staff consume an unrelated delegation). Not retested as fixed.
- OPEN-1: an Enhanced guardian without a delegation gets 403 (fail-closed, approved). Passed in the acceptance suites.

## Restricted-creator observations (G-RC, recorded as observed)
Setup: Avery (eligible) created a Jordan delegation through the product API (POST /v1/delegations, 201, state active) for (a) a new Standard session created and started by Oak admin, and (b) seeded Enhanced session bbbb2222-…201. QA DB steps with the API stopped: QR presentation row, fresh visit with visit_student Jordan, then restriction_ref on rel 99999999-…901. The Standard session has no Jordan dismissal row.
- STD: validate 200 → reserve-release **409 VISIT_MISMATCH**; delegation stays active, no consumption; release succeeded: **no**; restriction ref leak: no.
- ENH: validate 200 → reserve-release **409 VISIT_MISMATCH**; delegation stays active; release succeeded: **no**; leak: no. (Matches the P2-082 expectation.)
- Observation: QR validate still returns 200 after the creator is restricted. Release is blocked at reserve. Raise to Security/Backend if validate should also refuse.

## Status
RG-016 and SEC-004 stay **open**. G1 is not expanded.
Demo untouched: :5432 pid 123222, :4000 186016, :5173 185902, :3002/:3003 next-servers, the same before and after (logs/demo-ports-before.txt, logs/demo-ports-after.txt). No seed --force/--reset; userOakRcc not elevated; synthetic data only. All temp servers, the throwaway PG cluster, /tmp/p2085-db and /tmp/p2085-edge were removed.
