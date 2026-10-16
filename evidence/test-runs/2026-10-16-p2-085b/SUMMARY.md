# P2-085b — stale expectations, G-HOLD-XSCHOOL on pg, T1/T3, full integrated regression
Base: local main **e453dc0** (includes P2-085r 5030bb8 and P2-085t c02a3cb/5b7b8d1). The branch was first cut from 696b45c and rebased onto e453dc0 (local commit, never pushed). Product code was not changed. Run 2026-10-16, about 09:50–10:45 CT.
Ports: api 4185 (p2045 fixture 4186), teacher 3185, parent 3186, delegate 3187, RCC 5185 Oak / 5186 Pine / 5187–5190; throwaway PG 18.4 on 55480; EDGE_DATA_DIR=/tmp/p2085-edge.
`/health` persistence was checked before every pass (logs/health-all.txt). A mismatch aborts the run (exit 9); there is no fallback.
The pg "fail loud" checks fired for real twice in this run, both when my shell still had CLOUD_DB_DRIVER=pg exported: once in the acceptance harness, once in the RCC realapi tests. Neither fell back to another driver.

## 1. The 8 stale acceptance expectations (QA test changes only)
| # | Test | Change | Grounding |
|---|---|---|---|
| 1 | hold-retain-snapshot "retain … foreign staff" | expected 403 CROSS_SCHOOL_DENIED changed to **422 RESPONSIBLE_STAFF_INVALID** | P2-050d Coordinator ruling (retain uses hold's staff check), see TASK-P2-056.md. TASK-P2-059c-CODES.md: "RESPONSIBLE_STAFF_INVALID \| 422 \| POST /dismissals/{id}/retain (and hold) \| … (NOT CROSS_SCHOOL_DENIED)". The rule comes from P2-050d/P2-059c, not P2-060/067 as the assignment said. |
| 2–4 | p2048b A2, A3, A3-control | **Fixture only.** newDelegation now takes the session's schoolDate. A3 and A3-control also record the delegate's arrival through a real QR validate (QR row inserted by QA). Expected codes (VISIT_DISASSOCIATED / 200) are unchanged. | P2-059c rule 2 (TASK-P2-059b.md Part B; TASK-P2-059c-CODES.md): 409 DELEGATION_DATE_MISMATCH when the delegation's school_date ≠ the session's. P2-059c rule 1 (visit_party family match): fixing the date alone exposed the next rule, 409 VISIT_MISMATCH "No arriving party recorded". |
| 5 | p2048b B9 | **Contract changed.** pickup_staff as owner now gets 422 OWNER_NOT_ELIGIBLE and the case is unchanged. school_admin (an eligible owner other than exception_operator) gets 200. "Ownership grants no roles" is kept: pickup_staff assign → 403. | P2-059a (TASK-P2-059b.md Part A): "Owner route: eligibility school_admin \| exception_operator only (OWNER_NOT_ELIGIBLE)"; TASK-P2-059a.md; TASK-P2-059c-CODES.md row OWNER_NOT_ELIGIBLE. |
| 6 | p2048b C5 | **Contract changed.** A pickup_staff owner can no longer exist, so assigning one gets 422 OWNER_NOT_ELIGIBLE. The original intent (pickup_staff gets no approve/propose/resolve power) keeps its original 403 assertions. | P2-059a, as for B9 |
| 7 | p2048b a1 | **Contract changed (population).** rcc_operator-, pickup_staff-, classroom_staff-only users and userOakRcc moved from mustList to mustNot. The parity oracle (listed ⇔ accepted) is unchanged. | P2-059a narrows both the owner route and eligible-owners (TASK-P2-059a.md "narrowed owner eligibility (owner route, eligible-owners, create)"); parity from RG016 §P2-048e |
| 8 | p2048b a3 | **Fixture only.** The temporary user is exception_operator, so it is eligible before deactivation. Assertions are unchanged. | P2-059a |
Note: the assignment's phrase "owners must be pickup_staff-eligible" is the reverse of the approved contract. Under P2-059a, pickup_staff is not eligible. The tests follow the handoffs.

## 2. Per-suite results on e453dc0
| Suite | sql.js | PGlite | TCP pg (55480) | Logs |
|---|---|---|---|---|
| cloud-api full | 757/757 | 757/757 | — (the suite runs sqljs/pglite) | R-cloud-api-*.txt |
| teacher-web unit | 106/106 | — | — | U-teacher-web.txt |
| parent-web unit | 33/33 | — | — | U-parent-web.txt |
| delegate-web unit | 31/31 | — | — | U-delegate-web.txt |
| rcc unit (vitest, incl. realapi) | 219/219 (run 2 and 3); run 1 218/219 | — | — | U-rcc-run{1,2,3}.txt |
| fail-loud unreachable pg | — | — | passed 3/3 | H-pg-unreachable-selftest.txt |
| TCP-pg guard self-test | — | — | passed (10/10 checks) | H-tcp-pg-guard-selftest.txt |
| handoff-r1-r2 | 7/7 | 7/7 | 7/7 | A-G-R1-R2-*.txt |
| acceptance (root+parent-enhanced+p2-045+p2-054 [+p2-080 on sqljs]) | **134/134** | — (harness supports sqljs/pg only) | **120/120** | A-acceptance-{sqljs,pg}.txt |
| p2-035 journey | 3/3 | 3/3 | 3/3 | E-*-p2035.json |
| zz shared outcome + harness-chrome | 2/2 | 2/2 | 2/2 | E-*-zz.json |
| gaps: CANCEL, RF, ARRIVAL, HOLD, ISO, STALE, R1-UI, XSCHOOL-QR | 8/8 | 8/8 | 8/8 | E-*-gaps.json |
| G-HOLD-XSCHOOL | 1/1 | not-run (no fixture writer for PGlite's on-disk store) | **1/1** | E-{sqljs,pg}-xschool.json, fixtures-xschool-{sqljs,pg}.json |
| teacher-web live integration | 13/13 | 13/13 | 13/13 | I-teacher-web-integration-*.txt |
| p2-045 RCC closure | 4/4 | — (p2045 stack supports sqljs/pg) | 4/4 | E-*-p2-045-rcc-closure.json |
| p2-057 RCC owner picker | 3/3 | — | 3/3 | E-*-p2-057-rcc-owner-picker.json |
| p2-057 teacher hold | 2 passed, 1 skipped | — | 2 passed, 1 skipped | E-*-p2-057-teacher-hold-reason.json |
| G-RC-STD / G-RC-ENH | 2/2 (separate DB) | — | — | E-sqljs-rc.json, G-RC-observations.txt |
| OPEN-A restricted-guardian read/revoke by id | not-run | | | open question |

RCC: the assignment expected 216/216. P2-085r added tests, so the count is now **219/219**, with the 2 previous realapi failures fixed.
Run 1 had 1 failure: `p2070AckMaxLen.test.tsx` "stored acknowledgement record over 500…", a jsdom error "'set value' called on an object that is not a valid instance of HTMLInputElement". It ran in parallel with the pg acceptance run. The file passed 9/9 alone, and the full suite passed 219/219 twice. Recorded as flaky (owner RG RCC, low).

## 3. Failures and skips (owners)
- **Skip: p2-057 T3** (sqljs and pg): "OPEN-RETAIN-HELD: held students are not on the /pickup ready list (open product question for Chandra)". Owner: product (Chandra).
- **p2-057 T1** is now a passing assertion: for classroom_staff-only users, Mark held, hold-control and retain-control are absent, and the backend is unchanged (P2-060 role gate).
- **G-HOLD-XSCHOOL on PGlite: not-run** (harness limit, owner RG QA).
- **RCC p2070AckMaxLen: flaky under load once** (RG RCC, low).
- F-T1 is fixed by P2-085t: the console shows `verifier prefill Oak: false` on sqljs and pg.

## 4. Cross-school QR validate (G-XSCHOOL-QR, all 3 drivers)
Pine pickup staff validated against Oak visit bbbb2222-…211. Response: HTTP **200**, body verbatim:
`{"valid":false,"reasonCode":"WRONG_SCOPE","message":"Visit not found in school scope","delegationId":null,"studentId":null,"state":null,"authorizationRevision":null,"consumed":false}`
Nothing was written; the Oak guardians read is unchanged. This matches TASK-P2-085t.md and the Coordinator's expectation.

## 5. Restricted creator: QR validate verbatim (R-3)
The P2-085 logs do **not** contain the body. That spec recorded `body.code`, which a validate response never has, so the P2-085 "validate 200 ok" observation was a harness artifact and is **corrected here**. I reran G-RC-STD and G-RC-ENH on a separate throwaway sqljs DB on e453dc0 (same product as 0b689d51; e453dc0 changes only RCC, Teacher and docs).
- STD: HTTP **200** `{"valid":false,"reasonCode":"GRANT_NOT_ACTIVE","message":"Grant is not currently valid","delegationId":"d0e71cdb-d356-4012-bf91-abed90cced15","studentId":"44444444-4444-4444-8444-444444444404","state":"active","authorizationRevision":1,"consumed":false}`
- ENH: HTTP **200** `{"valid":false,"reasonCode":"GRANT_NOT_ACTIVE","message":"Grant is not currently valid","delegationId":"5de98860-e0b1-40bb-b959-33d9d106b5dc","studentId":"44444444-4444-4444-8444-444444444404","state":"active","authorizationRevision":1,"consumed":false}`
In both modes the result is **valid:false with GRANT_NOT_ACTIVE (R-3)**, not valid:true. In both, reserve-release then returns 409 VISIT_MISMATCH, the delegation stays active with no consumption, the release did not succeed, and the restriction ref never appears in a response.

## 6. Status and hygiene
RG-016 and SEC-004 stay open. NF-1 stays open. G1 is not expanded.
Demo untouched: the PIDs on :5432/:4000/:3002/:3003/:5173 are the same before and after (logs/demo-ports-{before,after}.txt). Synthetic data only. No seed --force/--reset. userOakRcc not elevated.
Teardown: all temporary ports are down, the PG cluster is removed, and /tmp/p2085-db, /tmp/p2085-edge and the worktree-local infra/pglite/data are deleted. Stray run artifacts outside this directory were restored or removed.
Caveat to check: teacher-web `test:integration` defaults to http://127.0.0.1:4000, which is the demo port. In this run it was pointed at 4185 explicitly (NEXT_PUBLIC_API_BASE_URL). I cannot prove from the P2-085 logs which base the earlier P2-085 integration run used.
