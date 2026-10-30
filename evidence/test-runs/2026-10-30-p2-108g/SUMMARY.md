# P2-108g — QA regression on main f5a52e12 (Backend P2-115b NF-18 + OBS-12/13 fixes)

- **Branch:** `task/P2-108g-regression` (worktree `/workspace/rideguard-wt-qa-p2108q`); local commits only, no push/merge. HEAD: see handoff / `git log`.
- **Under test:** `f5a52e12` (Merge Backend P2-115b). Git-verified ancestors: 9988b283 (QA P2-108f merge), 44cab34b, 6084f016 (`setup/git-verify.txt`). Branch product tree identical to f5a52e12 (`git diff f5a52e12 -- services packages apps` empty).
- **Negative control:** `27c4e6de` (pre-fix), scratch worktree (removed at teardown).
- **Mode:** AUTH_MODE=signed-synthetic, synthetic seed only (no seed --force/--reset). QA throwaway TCP PG 18.4: 55591 (items 1/2/2b/5-race/6), 55593 (items 4/5), run-p2091's own 55480 (item 3). API on QA port 4185 (legacy NC API on 4186). All times CT (America/Chicago).

## Per-item table (passed / failed / skipped / not-run)

| # | Item | Commit | DB | P | F | S | NR | CT | Path |
|---|---|---|---|---|---|---|---|---|---|
| 1 | Delegate journey (HTTP) | f5a52e12 | pg 55591 `rg_qa_p2108_d_j_08199a44bc` | 10 | 0 | 0 | 0 | 16:43:32–16:43:34 | `item1-journey/` |
| 2 | NF-18 two-session journey cases (G0,G1,A–E,G2) | f5a52e12 | pg 55591 `rg_qa_p2108_g_j_*` | 8 | 0 | 0 | 0 | 16:46:58–16:47:03 | `item2-nf18/` |
| 2 | Negative control, same file | 27c4e6de | pg 55591 | 3 | 5 | 0 | 0 | 16:47:15–16:47:18 | `item2-nf18-negative-control-27c4e6de/` |
| 2 | Backend student-once-per-date-p2-115b (sqljs/PGlite/pg 23 each) | f5a52e12 | 3 drivers | 69 | 0 | 0 | 0 | 16:47:31–16:48:01 | `item2-backend-p2115b/` |
| 2 | Backend disassoc-owner-p2-048b | f5a52e12 | 3 drivers | 60 | 0 | 0 | 0 | 16:48:10–16:48:15 | `item2-backend-p2115b/` |
| 2 | Backend authorization-protocol-p2-004 (per driver) | f5a52e12 | sqljs / PGlite / pg `rg_qa_p2108_g_p004` | 30 (10×3) | 0 | 0 | 0 | 16:48:40–16:48:45 | `item2-backend-p2115b/` |
| 3 | run-p2091 J2,J2S,J3,J4 (all RG_QA_PG_* unset) | f5a52e12 | pg 55480, 4 fresh DBs | 58 | 0 | 1 (J4.19) | 0 | 16:51:26–16:51:31 | `item3-journeys/` |
| 4 | Canonical acceptance (11 files) | f5a52e12 | pg 55593 prefix `rg_qa_p2108gacc` | 121 | 0 | 0 | 0 | 16:52:48–16:52:56 | `item4-acceptance/` |
| 4 | Canonical acceptance (12 files) | f5a52e12 | sqljs | 128 | 0 | 0 | 0 | 16:52:56–16:53:04 | `item4-acceptance/` |
| 5 | P2-014 guardian-isolation | f5a52e12 | sqljs / PGlite / pg `rg_qa_p2108_g_p2014` | 45 (15×3) | 0 | 0 | 0 | 16:51:58–16:52:02 | `item5-p2014-p2088q-r1r2/` |
| 5 | p2-088q guardian-reserve-commit | f5a52e12 | sqljs / PGlite / pg 55593 | 33 (11×3) | 0 | 0 | 0 | 16:52:03–16:52:45 | `item5-p2014-p2088q-r1r2/` |
| 5 | p2-085 handoff-r1-r2 | f5a52e12 | sqljs / PGlite / pg 55593 | 21 (7×3) | 0 | 0 | 0 | 16:52:04–16:52:48 | `item5-p2014-p2088q-r1r2/` |
| 5r | P2-088 race file, alone on pg | f5a52e12 | pg 55591 | 7 | 0 | 0 | 0 | 16:49:22–16:49:25 | `item5-race-file/` |
| 5r | P2-088 race file, matrix sqljs,pglite,**pg** | f5a52e12 | 3 drivers | 14 | 7 (pg leg) | 0 | 0 | 16:49:25–16:49:34 | `item5-race-file/` |
| 5r | P2-088 race file, matrix **pg**,sqljs,pglite (control) | f5a52e12 | 3 drivers | 14 | 7 (PGlite leg) | 0 | 0 | 16:49:34–16:49:41 | `item5-race-file/` |
| 6 | p2-108f qr-validate cases | f5a52e12 | pg 55591 | 10 | 0 | 0 | 0 | 16:52:06–16:52:08 | `item6-qr-validate/` |
| 7 | teacher-web | f5a52e12 | — | 285 | 0 | 0 | 0 | 16:53:36–16:53:38 | `item7-web-contracts/` |
| 7 | parent-web | f5a52e12 | — | 79 | 0 | 0 | 0 | 16:53:38–16:53:40 | `item7-web-contracts/` |
| 7 | contracts validate / test | f5a52e12 | — | 228 / 228 | 0 | 0 | 0 | 16:53:40–16:53:42 | `item7-web-contracts/` |

## NF-18 (item 2) — oracle and results
- Oracle: f5a52e12 contract/OpenAPI/specs are unchanged from 44cab34b; specs/13 INV-01 is per-session. The per-school-date refusal is **NOT contract-pinned**, so QA asserted **409 + no writes + first release intact** and recorded the code. Observed code: `409 ALREADY_CONSUMED` "This student already has a release on this school date". ALREADY_CONSUMED is in the commitReservation 409 list but **not** in the authorizeHandoff / confirmPhysicalHandoff 409 lists (contract gap, owner Architect/Coordinator).
- A (+1 Avery S1 → Avery S2), B (+2 Avery → Casey), C (today delegate → Avery S2): second commit 409 ALREADY_CONSUMED; tablesChanged [] (13 tables), idempotency delta 0, first release intact; the follow-on Enhanced handoff with no commit → 403 AUTHORIZATION_INVALID (pinned).
- D (+3 Standard both sessions): second handoff 409 ALREADY_CONSUMED, no writes; confirm on the unauthorized dismissal → 409 RELEASE_COMMIT_MISMATCH, no writes.
- E (+5 confirm-physical guard; legacy 2nd release_authorized written by the 27c4e6de API on the same DB): confirm-physical 409 ALREADY_CONSUMED, no writes, first handed_over intact.
- G1 single-session control and G2 different student (Jordan 200/200): unchanged.
- Negative control 27c4e6de: A–E fail (second commit/handoff 200) → the test discriminates.

## Deltas
- Item 4: pg 121 vs sqljs 128 = 7 = `tests/acceptance/p2-080/guardian-arrival-qa.test.ts`, which is sqljs-only (P2080_DRIVERS=sqljs) and excluded from the pg leg by design; proof `item4-acceptance/delta-proof-p2-080-sqljs.txt` (7/0). Same as P2-108f; no fixture touched.
- Item 3: 58/0/1/0; J4.19 skipped (OPEN-RETAIN-HELD, awaiting Chandra), as expected.

## Race file (separate)
`services/cloud-api/test/release-commit-race-p2-088.test.ts`: alone pg 7/0; as third pg leg 14/7 (all pg). Root cause: module-level `gSeq` (2 hex digits, 0x10..0xff) shared across driver legs, third leg mints `…3333330881100` → invalid uuid on pg/PGlite (sql.js accepts TEXT). Control with pg first: pg passes, PGlite third fails. Test-harness defect, not product, not NF-18; file unchanged since 2026-10-16. **Owner: Backend**, severity Low; fix not applied. Repro in `item5-race-file/ROOT-CAUSE.txt`.

## OBS-11 / OBS-12 / OBS-13
- OBS-11 (= my P2-108f c3, reserved-elsewhere validate): unchanged — 200 valid:true, consumed:false, read-only (Architect: contract clarification, not a defect).
- OBS-12 (pg delegate race loser VISIT_MISMATCH): **fixed** — Backend races 24×2 and 12×3: every loser 409 ALREADY_CONSUMED on sqljs/PGlite/pg (QA run, item 2b).
- OBS-13 (malformed reservationId 500/404): **fixed** on delegation commit-consumption — 422 VALIDATION, no writes, no idempotency record, 3 drivers (QA run, item 2b). Backend-noted residual (non-uuid on the party-neutral path → 409 RESERVATION_UNKNOWN) not independently probed by QA.

## Harness / environment notes (not product failures)
- p2-004 first run inherited CLOUD_DB_DRIVER=pg with no URL (QA harness slip) → re-run per driver 10/0 ×3. Owner QA, resolved (`item2-backend-p2115b/NOTE-p2-004-harness-error.txt`).
- run-p2091 attempt 1 (16:48:59): relative evidence path → exit 2 (QA slip). Attempt 2 (16:50:08): npm ci ENOSPC — the shared box filesystem ran out of **inodes** (98%, ~49.5k free; ~250 git worktrees across roles). QA removed only its own finished scratch worktree and re-ran (attempt 3 green). Inodes stay at ~96% — environment risk, owner DevOps/Coordinator (`item3-journeys-attempt2-ENOSPC/NOTE.txt`).

## Demo PIDs
Before (16:40:49) and after (16:54:01): 5432=38233, 4000=287995, 5173=288100, 3002=288173, 3003=288174 — unchanged (`demo-pids-before.txt`, `demo-pids-after.txt`).

## Hygiene
PG-password scans (evidence-check) for roots main and acc: CLEAN; positive controls HITS=1 each (`secret-scan/`). run-p2091 redacted its own evidence (0 rewrites) and removed its PG. Teardown: PGs 55591/55593 stopped and removed, ports 55591/55593/55480/4185/4186 free, scratch worktrees removed (`teardown.txt`). Churn in 2026-10-09 p2-045/p2-054 evidence reverted; no next-env.d.ts churn; untracked AGENTS.md/CLAUDE.md untouched.
