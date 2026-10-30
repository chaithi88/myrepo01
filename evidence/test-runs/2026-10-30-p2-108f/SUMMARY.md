# P2-108f — QA delta run on main e87e7be9 (+ contract item on 44cab34b)

- **Branch:** `task/P2-108f-delta` (from e87e7be9; local commits only, no push/merge, no history rewrite). HEAD: see handoff / `git log`.
- **Product under test:** e87e7be9 (contains 424f39e — `setup/git-verify.txt`). Items 9 and 10 use the 44cab34b contract (P2-097r).
- **Product code:** none changed. QA edits only in `tests/` (new `tests/acceptance/p2-108f/*`; fixture fix to 3 canonical acceptance tests, assertions unchanged — item 4).
- **Auth:** AUTH_MODE=signed-synthetic; synthetic data only; no seed --force/--reset. All times are CDT (America/Chicago).
- **DBs:** throwaway TCP PG 18.4 via `throwaway-pg.sh` + `migrate.mjs`, fail loud, no fallback; one root per item group:
  55581 `/tmp/rg-qa-p2108f-pg-main` (items 1, 2), 55480 run-p2091 own root `/tmp/rg-qa-p2091-pg` (item 3, runner started with every RG_QA_PG_* unset via `env -u`),
  55582 `/tmp/rg-qa-p2108f-pg-acc` (items 4, 5), 55583 `/tmp/rg-qa-p2108f-pg-browser` (item 8). All stopped + removed (`teardown.txt`).
- **Demo:** untouched. PIDs before (15:40:53) = after (15:55:47): 5432=38233, 4000=215599, 5173=215725, 3002=215799, 3003=215800 (baseline differs from the brief because of DevOps P2-109b restart at 15:06 CT, before this task — `demo-pids-before-NOTE.txt`). No P2-108f command connected to 5432 / rideguard_cloud.

| # | Item | Commit (code) | DB / driver | Tests | Passed | Failed | Skipped | Not-run | Time (CDT) | Evidence |
|---|------|---------------|-------------|------:|------:|------:|------:|------:|-----------|----------|
| setup | git verify, lockfile unchanged (npm ci skipped), prebuilds domain/api-client/device-adapters/ui/cloud-api rc=0 | e87e7be9 | — | — | — | — | — | — | 15:41:04–15:41:10 | `setup/` |
| 1 | Delegate journey (p2-108d delegation-replay-journey) | e87e7be9 | pg 55581 (/health persistence=pg) | 10 | 10 | 0 | 0 | 0 | 15:43:48–15:43:50 | `item1-journey/` |
| 2 | QR-validate journey cases a–d over HTTP, QA API 4185 (oracle = 44cab34b contract) | e87e7be9 | pg 55581 | 10 | 10 | 0 | 0 | 0 | 15:47:29–15:47:31 | `item2-journey-cases/` |
| 2 | same, oracle = e87e7be9 contract | e87e7be9 | pg 55581 | 10 | 10 | 0 | 0 | 0 | 15:47:31–15:47:34 | `item2-journey-cases/oracle-e87e7be9-contract/` |
| 2 | **negative control**: same test vs API built from 424f39e | 424f39e | pg 55581 | 10 | 2 | 8 (expected) | 0 | 0 | 15:47:34–15:47:36 | `item2-journey-cases/negative-control-424f39e/` |
| 2 | Backend P2-112b binding / P2-112b format / P2-112c case / P2-112c route audit / P2-111 / P2-086 (RG_TEST_TCP_PG=1) | e87e7be9 | sqljs+PGlite+pg 55581 | 30/30/69/15/24/51 = 219 | 219 | 0 | 0 | 0 | 15:48:19–15:48:40 | `item2-backend-security-tests/` |
| 2 | Security P2-111s NF-17 probe (PROBE_MODE=post) | e87e7be9 | sqljs / PGlite / pg 55581 | 13 / 13 / 13 | 13 / 13 / 13 | 0 | 0 | 0 | 15:48:57–15:49:03 | `item2-backend-security-tests/security-*` |
| 3 | J2 / J2S / J3 / J4 (run-p2091.sh, RG_QA_PG_* unset) | e87e7be9 | pg 55480 (runner) | 59 | 58 (13/17/10/18) | 0 | 1 (J4.19, OPEN-RETAIN-HELD) | 0 | 15:49:42–15:50:11 | `item3-journeys/` |
| 4 | Canonical acceptance **as-is** | e87e7be9 | pg 55582 / sqljs | 121 / 128 | 118 / 125 | 3 / 3 | 0 | 0 | 15:51:44–15:52:04 | `item4-acceptance/` |
| 4 | Canonical acceptance after QA fixture fix b78051c0 | e87e7be9 (+tests) | pg 55582 / sqljs | 121 / 128 | 121 / 128 | 0 | 0 | 0 | 15:53:45–15:54:00 | `item4-acceptance/rerun-after-qa-fixture-fix/` |
| 5 | P2-014 guardian isolation | e87e7be9 | sqljs / PGlite / pg 55582 | 15 ×3 | 15 ×3 | 0 | 0 | 0 | 15:50:44–15:50:49 | `item5-p2014-p2088q-r1r2/` |
| 5 | p2-088q guardian-reserve-commit | e87e7be9 | sqljs / PGlite / pg 55582 | 11 ×3 | 11 ×3 | 0 | 0 | 0 | 15:50:49–15:51:40 | same |
| 5 | p2-085 handoff-r1-r2 | e87e7be9 | sqljs / PGlite / pg 55582 | 7 ×3 | 7 ×3 | 0 | 0 | 0 | 15:50:50–15:51:44 | same |
| 6 | teacher-web unit tests (`npm test -w apps/teacher-web`) | e87e7be9 | — | 285 | 285 | 0 | 0 | 0 | 15:51:03–15:51:05 | `item6-teacher-web/` |
| 7 | contracts validate-schemas + contract tests | e87e7be9 | — | 225 | 225 | 0 | 0 | 0 | 15:51:00–15:51:03 | `item7-contracts/` |
| 8 | parent-replay-browser (Chrome, DISPLAY=:12, parent-web 3186 → API 4185) | e87e7be9 | pg 55583 | 14 | 14 | 0 | 0 | 0 (0 findings) | 15:54:50–15:55:01 | `item8-browser/` |
| 9 | contracts validate-schemas + contract tests (worktree, no DB) | 44cab34b | — | 228 | 228 | 0 | 0 | 0 | 15:51:33–15:51:38 | `item9-contracts-44cab34b/` |
| 10 | Upper/mixed/lower visitId oracle cross-check: e87e7be9 API vs 44cab34b contract + fixtures | e87e7be9 API / 44cab34b contract | pg 55581 | 3 non-canonical + 4 canonical bodies | agree | 0 | — | — | 15:51 | `item10-oracle-crosscheck/` |

## Item notes
- **Item 2 oracle source.** Contract text and fixtures, not the implementation. (a) wrong day = cause (g); (b) disassociated = (e); (c1) pass bound to another visit's student set = (c)/(d); (c2) consumed pass at another visit, with check order step 7 ALREADY_CONSUMED. For (a)–(c), the contract pins one neutral `WRONG_SCOPE` body: message "Visit not found in school scope", ids null, consumed false. The test asserts the whole body. It also asserts no change in visit_party, audit_event, outbox_event, delegation, qr_presentation, release_reservation, student_dismissal, visit_disassociation, vehicle_visit and visit_student; that visit state and version are unchanged via the RCC API; and that idempotency_record goes up by 1. A same-key replay is identical. The pass still validates on its correct visit (F9) and lower-case VR is valid (F8). (d) upper and mixed case return 422 VALIDATION "visitId must be a uuid" with no echo, no writes and no idempotency record; reusing the key with the canonical body is not a 409.
- **(c1) fixture.** A single synthetic `INSERT visit_student (VB, Riley)`. The API cannot reach this state under INV-01, which allows one dismissal per session. This is documented in the test.
- **Report-only c3 (contract does not pin; owner Architect/Security).** A pass reserved, not committed, on visit VR and presented at VS returns 200 `valid:true`. VS is a Riley visit in a second same-date active session. 424f39e behaves the same. The result is in observations.txt; it is not counted as a pass or a fail.
- **Negative control (424f39e API).** 8 of 10 fail, as expected:
  - F2–F4 return valid:true and write visit_party and audit rows.
  - F5–F7 (upper/mixed case) return 200 valid:true and store an idempotency record.
  - F8 fails as a knock-on effect.
  - F10: after consumption, the wrong-scope visits leak ALREADY_CONSUMED and the ids.
  - The test therefore discriminates.
- **Security NF-17.** Security's cases are the evidence probe `2026-10-30-p2-111s-security-nf17-recheck/probe-p2111s-nf17.test.mts`, run unchanged in place. It gives 13/13 on each driver with VERDICT fails=[]. At efce4fd, Security had pg 12/1.
- **Item 4 delta (as-is 118/3 and 125/3).** The same 3 tests fail on both drivers: AB-PD-07 GRANT_REVOKED, AB-PD-06 QR_EXPIRED and T19 QR_EXPIRED all got `WRONG_SCOPE`. They validate a Riley pass on the default Jordan-only seeded visit. Per the e87e7be9 contract (P2-097q, "Binding before expiry and grant state"), WRONG_SCOPE is the correct answer, so the API is right and the fixtures are stale.
  - **Owner:** QA. **Repro:** the commands in `item4-acceptance/times.txt` at d67d273c.
  - **Fix b78051c0:** present the pass on a Riley visit; assertions unchanged, same pattern as the P2-108e AB-PD-10 fix.
  - **Re-run:** 121/0 and 128/0. As a control, the fixed files pass 15/15 on 424f39e code.
- **Item 6 baseline.** From P2-112t2 evidence: 283 before the change (b2e01c1f), 285 after. Today's 285 matches; the +2 are P2-112t2's tests.
- **Items 7 → 9.** 225 → 228: +3 "P2-097r" checks. `item9-contracts-44cab34b/diff-name-only-e87e7be9-44cab34b.txt` lists 10 files: contracts openapi, 5 fixtures, validate-schemas.mjs, and 3 docs/handoff files. 0 product-code paths changed.
- **Item 10.** No finding: on 422, code, exact message, ErrorBody shape {code,message,requestId}, no echo, no writes and no idempotency record, the e87e7be9 API matches the 44cab34b fixtures. The e87e7be9 contract sentence "upper-case is not a 422" is stale and superseded by P2-097r. The oracle was not changed.

## Findings
- None against product code. Item 4: 3 stale QA fixtures (owner QA), fixed in b78051c0.
- Observation c3 (report-only; Architect/Security to decide whether the contract should pin it).

## Hygiene
- Revert churn after each run: next-env.d.ts and the 2026-10-09 p2-045/p2-054 evidence files. AGENTS.md and CLAUDE.md (untracked, under apps/delegate-web and apps/parent-web) were left alone.
- PG-password scan before teardown (`scan-before-teardown/`): CLEAN for the evidence dir and tests/acceptance/p2-108f, under each of the 3 PG roots. Each positive control returned HITS=1.
- Teardown (`teardown.txt`): 3 PGs stopped and removed; worktrees for 424f39e and 44cab34b removed; QA ports 55480–55583, 4185, 3185–3187 and 5185 free.
- `evidence-check-git.txt` and `secret-scan-final.txt` are the final checks; they are run with their output files already tracked.
