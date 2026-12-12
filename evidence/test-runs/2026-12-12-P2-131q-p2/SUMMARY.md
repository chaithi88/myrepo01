# P2-131q Phase 2 sweep — 2026-12-12 (America/Chicago, CST)

**Target:** local main `5a892535` (merge of Architect a7 `8b9df20f`; contains `730f537c`). Coordinator re-targeted from `730f537c` at 12:13 AM CT; the 730f537c dev runs (`/tmp/qa-p2/dev1.*`) are discarded as evidence.
**Branch:** `task/P2-131q-qa-p2-1212` (kept name; rebased onto `5a892535`). Test commit `7af092b3`. All suites below ran on `7af092b3`.

## Dec 3 partial work
No branch `task/P2-131q-qa-p2`, no `evidence/test-runs/2026-12-03-P2-131q-phase2/`, no stray throwaway PG. QA worktree was on `task/P2-131q-qa-a6` (`2ea355a4`), clean. Nothing to reuse.

## Range
`5a892535` vs `730f537c`: contracts/docs only (DECISIONS.md, architect handoff §14, openapi.yaml, two hold-dismissal fixtures, validate-schemas.mjs). No apps/services/database runtime change. Migrations end at 0020 (canonical guard lists ceiling `0020_p2_131_dismissal_other_method.sql`).

## Results (CST)

| suite | SHA | window | passed/failed/skipped/not-run | exit |
|---|---|---|---|---|
| P2-131q scaffold (TCP pg 18.4 `:55612`) | 7af092b3 | 00:22:17–00:22:23 | **63/19/14/19** (115) | 1 |
| closed-port control (`:55699`, no listener) | 7af092b3 | 00:22:23–00:22:24 | setup failed loud: `ECONNREFUSED 127.0.0.1:55699` | 1 |
| official3 (headless, run-p2091.sh, `:55480`) | 7af092b3 | wrapper 00:21:17–00:22:07; journeys 00:21:39–00:22:05 | **138/0/5/0** (143) | 0 |
| canonical 11-file set (`--test-concurrency=1`, `:55612`) | 7af092b3 | 00:22:30–00:22:43 | **123/0/0/0** (tests 123; 121 + 2 new §14.6 cases) | 0 |
| contracts (`npm test -w @rideguard/contracts`) | 7af092b3 | 00:22:43–00:22:44 | **313/0** (Coordinator figure verified) | 0 |

Catalog: 115 = 91 run / 10 awaiting / 14 blocked. The 14 BLOCKED-ON-CONTRACT rows stay skipped.

## Failures
All 19 scaffold failures are NF-33, classified **expected-fail: NF-33 awaiting Backend c3** in `scaffold/failure-classification.md`. They remain failed in the raw counts; the exit policy and allowlist are unchanged. Classes close-precedence, T01, p2048b and new: **0**.
- 16 matrix cells: expected 409 `INVALID_TRANSITION`; actual STUDENT_UNAVAILABLE / ALREADY_CONSUMED / 201 / 200 QR_UNKNOWN / NOT_READY / NOT_AUTHORIZED (oracle: handoff §13.2 + §14.7 :452; design §15).
- `13.2.2-stale-link`, `13.2.4-C2W-STALE-PARTY`: reserve on a cancelled visit returned 200 and wrote.
- `13.2.3a-revert-party-cancelled`: expected 409 `INVALID_STATE` / `visit_party_on_cancelled_visit`; actual 200.
- `confirmGuardianArrival` ×3 and `guardianTakeover` ×3 passed.
NF-30 / NF-31 (Security ruling `TASK-P2-131bc-security-probe-ruling.md:62-63`): no failure in these suites.

## §14.6 status (handoff `evidence/handoffs/TASK-P2-131a-architect.md:442-448`)
1. **Applied** (:444). Roster settled via classroom_staff `mark-absent` on `expected` rows, before the close under test: J4.11, closure-matrix 1a (second assertion), 1b, 1c, 1d, 2/3 (before the 200 close), P2-045 pg named-held close and unnamed control, p2048b B-close. The direct `UPDATE vehicle_visit SET state='exited'` fixtures in 1d and both pg cases were removed: the held row is now the provisioned unbound row, so no queued visit remains and no manual DB write is needed. Original oracle codes unchanged.
2. **Applied** (:445). Added `P2-131a7 DISPOSITION_INCOMPLETE` (fresh session; remainingCount = expected rows; all remaining `expected`; session unchanged; no closure report) and `P2-131a7 precedence` (held unnamed + one expected → `DISPOSITION_INCOMPLETE`). Extra precedence cell: 1a asserts `DISPOSITION_INCOMPLETE` while other rows are still expected, then settles and asserts `HELD_STAFF_REQUIRED`. J4.12–J4.15 passed. Precedence order: openapi.yaml:221-232, handoff :404-409.
3. **Applied** (:446). T01 reads dismissal versions from the stage response and each transition response, including the premature confirm-physical-handoff.
4. **Differing — followed the handoff: no change.** :447 says "p2048b e1: no change"; §14.3 :432 "QA: no fixture change". The Coordinator summary said to update the schema oracle. The contract now allows it: openapi.yaml:8219-8222 (`otherMethod` `enum: [null]`). e1 passed unchanged.
5. **Applied** (:448, :452). `confirmGuardianArrival` in scope; its cells stayed strict and passed. NF-33 failures classified, not weakened, not allowlisted.

## Coverage limits (not-run, product-route fixture limits)
10.5.3d, 10.5.7, 10.5.12b, 11.2.5, C-TV-01 (browser), external-suite rows, NF-33 fixture-limit cells, 13.2.5. 10.5.8b passed on guardian-arrival only; QR validate/mint/renew not covered (no date-aligned presentation). 10.5.2b: commit and confirm-physical on an absent student not covered.
