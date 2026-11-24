# TASK-P2-123m — Backend s6 follow-up (NF-24c, NF-29, R-RAW-2)

Local only. No push, no merge. Worktree `/workspace/rideguard-wt-backend-P2-123m`, branch `task/P2-123m-s6-followup`, created from board tip `3c6051847d0a1f6c27ff5ec007563b40573bceb1` (P2-125s6 merged at `3b42f35c`; board “Update board: P2-125s6 merged… assign QA P2-126i and Backend P2-123m”) at 2026-11-23 22:12:58 CST. npm ci 22:13:01–22:13:22 CST, 1078 packages, lockfile unchanged.

America/Chicago (UTC-6). Synthetic data only. Demo ports 4000/4100/3002/3003/5173/5432 and 55480, and `rideguard_cloud`, were not touched. No migrations, OpenAPI/contracts, roles, route templates, tests/state-machine, QA acceptance, or Security-test edits. NF-28 (`evidenceReference`) and held policy (C9, Q-RF5-A/B, PF-2, NEW-STRAND-HOLD) left unchanged. C11-OBS-1 and S6-OBS-1 are Info and were not treated as in-scope fixes.

## SHAs

| Kind | SHA | CST |
|---|---|---|
| Board / start base | `3c6051847d0a1f6c27ff5ec007563b40573bceb1` | already on main |
| Repro (failing tests first) | `ae7ed72ac95aeb1c913d5af73873725cc91e50d2` | 2026-11-23 22:15:25 |
| Fix (product + live-fixture so the pin is exercised) | `3fb266de31a557b5b82a017f5fdab302d7a08f04` | 2026-11-23 22:17:27 |
| Tally diagnostics (test log lines only) | `53a0e957aa08d7fcefa5f5d75eab0ccd4cdbfbc8` | 2026-11-23 22:18:22 |
| Evidence / tip | `08e727cf50968cd1dd4c03d38d35a844335b9fb1` | 2026-11-23 22:33 (this commit) |

Product files changed: `services/cloud-api/src/services/idempotency.ts`, `services/cloud-api/src/util/rawAudit.ts`, plus new `services/cloud-api/test/p2-123m-s6-followup.test.ts`. Security tests were only read.

## Approach

**NF-24c (Low).** Concurrent same-key same-body retries on pg could return a domain 409 instead of replaying (`INVITATION_OPEN` / `DISMISSAL_EXISTS`). Same-key different-body visits could also surface `DISMISSAL_EXISTS` instead of `IDEMPOTENCY_KEY_REUSE`. This is not a unique-violation miss: the loser’s early `beginIdempotent` runs before the winner commits; after the winner commits, the loser’s READ COMMITTED domain pre-check (`guardianService.ts` invitation open, `visitService.ts` dismissal exists) sees the winner’s row and throws a domain 409 *before* the idempotency insert. After P2-123l, `createIdempotentInTx` only waited/replayed on unique violations and `IdempotencyKeyTaken`, so a domain 409 was rethrown.

Fix: when a domain 409 (`ApiError` 409 whose code does not start with `IDEMPOTENCY_`) or a domain unique occurs inside `createIdempotentInTx`, re-check `beginIdempotent` with a short peek `[0, 10, 25]` ms. If the domain row is already visible, the winner’s transaction — including the idempotency record — has already committed, so a long poll is unnecessary. Same-key same-body replays; same-key different-body returns `409 IDEMPOTENCY_KEY_REUSE`. `IdempotencyKeyTaken` (ON CONFLICT) still uses the longer delay list. No new advisory lock was added, so NF-20 student-lock-first ordering and the existing race tests stay intact.

**NF-29 (Low).** Concurrent different-key conflicts on the same invitation pair / dismissal still hit the domain unique (`guardian_invitation_one_open`, `student_dismissal_session_id_student_id_key`). P2-123l then polled `[0, 10, 25, 50, 80, 120, 200, 300]` = 785 ms for a same-key record that will never appear, and rethrew the raw unique as 500. Fix: after the short peek finds no same-key record, map the constraint to the existing 409 code (`INVITATION_OPEN`, `DISMISSAL_EXISTS`). Other `createIdempotentInTx` domain uniques are also mapped: `dismissal_session_one_operational_date` → `SESSION_DATE_ACTIVE`, `import_job_committed_checksum` → `IMPORT_ALREADY_COMMITTED`, `visit_party_visit_student` → `VISIT_PARTY_CONFLICT`, else generic `409 CONFLICT`. Same-key races still wait/replay; different-key returns 409 quickly; still ≤1 row and 0 5xx.

**R-RAW-2 (Low).** `RAW_AUDIT_EMITTER_ALLOWED_KEYS['release.commit.after_state']` now includes `releaseCommitId` and `delegationVersion` (the emitter already wrote them). The Backend test pins the full key set, statically requires `INSERT INTO audit_event` / `outbox_event` only in `rawAudit.ts` / `auditEvent.ts`, and exercises denylist shapes that kill Security mutants RC (nested recursion), RG (normalized / UPPER / `e_mail`), RH (outbox payload), and RI (JSON-string walk), plus a live reserve→commit→verify→handoff→RTC flow that compares emitted keys to the pin (RA: extra `holdReasonCopy` on RTC after_state). Security tests were not edited. Mutants were scratch-applied, confirmed to fail this test, and restored.

## Official 3-driver before / after

Throwaway TCP pg `127.0.0.1:55933`, user `rg_p2123m`, cluster `/tmp/pg-p2123m`, started 22:14:41 CST. `RG_TEST_TCP_PG=1`, `CLOUD_DB_DRIVER` unset (fail-loud; 5432 / 55480 / `rideguard_cloud` refused). Files: `p2-123m-s6-followup.test.ts` + `p2-123l-s5-hardening.test.ts`.

**Before** 22:15:29–22:16:39 CST, 36 tests / 30 pass / 6 fail / EXIT 1 (duration 69870 ms).

- R-RAW-2: FAIL all 3 drivers — pin missing `releaseCommitId` (had `reservationId, partyType, visitPartyId, studentId, visitId, delegationId, route`).
- NF-24c invitations: sql.js / PGlite PASS; 123m pg 24/24 happened to PASS this window (flaky vs Security’s 7/24); P2-123l hardening invitations on pg FAIL first-round `INVITATION_OPEN`.
- NF-24c visits: sql.js / PGlite PASS; 123m pg FAIL `DISMISSAL_EXISTS` rounds=4/24; 123l hardening visits on pg happened to PASS this window.
- Same-key different-body: PASS all 3 this window (still fixed so `DISMISSAL_EXISTS` cannot replace `IDEMPOTENCY_KEY_REUSE`).
- NF-29: sql.js / PGlite PASS (serialized); pg FAIL `different-key 5xx rounds=81/96 loserMs=794,3,797,3,798,796,799,797` (test 65301 ms).

**After** 22:17:33–22:17:43 CST at fix `3fb266de`, 36 tests / 36 pass / 0 fail / EXIT 0. Supplemental tally run 22:18:08–22:18:18 CST (same throwaway):

| Item | sql.js | PGlite | pg |
|---|---|---|---|
| NF-24c same-key invitations | 0/8 domain 409, 0 5xx, 1 row | 0/8 | 0/24 domain 409, 0 5xx, 1 row, both 201 same id |
| NF-24c same-key visits | 0/8 | 0/8 | 0/24 domain 409, 0 5xx, 1 row, both 201 same id |
| NF-24c same-key different-body (inv+vis) | 0/8 bad | 0/8 | 0/24 bad (12+12): one 201 + one 409 `IDEMPOTENCY_KEY_REUSE`, 1 row |
| NF-29 different-key (inv+vis) | 0/16 5xx, max 40 ms | 0/16, max 55 ms | 0/96 5xx, 0 masked, 0 dups, 0 wrong codes; 96 losers; min 39 / med 41 / p95 44 / max 94 ms (well under the ~800 ms poll and the 400 ms cap) |
| R-RAW-2 pin + live + denylist | PASS | PASS | PASS |
| P2-123l hardening (incl. invitations/visits on pg) | PASS | PASS | PASS |

## Mutant-kill table (Backend `p2-123m-s6-followup` `--test-name-pattern='R-RAW-2'`, sql.js+PGlite; Security tests not edited; product restored after each)

22:18:37–22:18:57 CST, tip `53a0e957`. Logs in `evidence/test-runs/2026-11-23-P2-123m-backend/mutants/`.

| Mutant | Result | Why the Backend test fails |
|---|---|---|
| M0_none (clean) | PASS exit=0 fail=0 | baseline |
| RA_unpinned_key_rtc_after | KILLED exit=1 fail=2 | live emission drift: `dismissal_return_to_class.after_state: holdReasonCopy` |
| RC_no_recursion | KILLED exit=1 fail=2 | `nested email (RC) must be rejected` |
| RD_bypass_writer | KILLED exit=1 fail=2 | static scan: unguarded `INSERT INTO audit_event` in `visitService.ts` |
| RG_no_normalize | KILLED exit=1 fail=2 | `UPPER EMAIL (RG) must be rejected` |
| RH_outbox_unguarded | KILLED exit=1 fail=2 | `outbox nested email (RH) must be rejected` |
| RI_no_json_string_walk | KILLED exit=1 fail=2 | `json-string email (RI) must be rejected` |

`fail=2` is sql.js + PGlite. Product `services/cloud-api/src` dirty count after restore: 0. RB/RE/RF were already killed by P2-123l tests and were not required in this table.

## Full suite, tsc, contracts

- Owned tsc: cloud-api, domain, device-adapters EXIT 0 (22:19:37–22:19:38 CST).
- Contracts `validate-schemas.mjs`: passed=258 failed=0.
- Domain: 25/25/0. Device-adapters: 19/19/0.
- Full sql.js+PGlite cloud-api `test/*.test.ts` in 32 batches of 2–3 files, 22:19:42–22:22:04 CST: **1584 tests, 1583 pass, 0 fail, 1 skip, SUITE_EXIT 0**. Envelope with domain+device-adapters: **1628 tests, 1627 pass, 0 fail, 1 skip**. (10 tests above the 1574-file 123l envelope are the new P2-123m follow-up file on two drivers.)

## Security regressions (unmodified)

`PROBE_EXPECT=fixed`, this worktree as `PROBE_ROOT`, throwaway 127.0.0.1:55933, 22:22:51–22:29:41 CST. Prefix `rg_sec_p2125s` for r2 / s3 / s5-rawrow / s6 (those import r2-lib); `rg_sec_p2125s2` for s2/s4/s5 (those import s2 r2-lib). All three drivers. Security tests were not edited.

- NF-14 5/5/0, authz-revision T1–T10+NF22 10/10/0, NF-18 VERBATIM 24/24/0, NF-20 delegate 2/2/0, NF-21 repro 1/1/0, NF-20 races 16/16/0, P2-123e 5/5/0, NF-21 consistency 8/8/0, P2-125s4 NF-22 2/2/0, NF-23 1/1/0 — all EXIT 0.
- s5-ar 8/8/0, s5-c11 1/1/0, s5-inv-ar-terminal 2/2/0, s5-au3 4/4/0, s5-obs10 2/2/0 — EXIT 0.
- **P2-125s6 nf24 A/B/C/D PASS all 3 drivers, including pg:** A invitations 24/24 both 201 same id, 0 5xx, 1 row; B visits 24/24 same; C concurrent 12+12 one 201 + one 409 `IDEMPOTENCY_KEY_REUSE`, 1 row, 0 5xx; D different-key 24+24 `409 INVITATION_OPEN` / `409 DISMISSAL_EXISTS`, 0 5xx, 0 masked, 1 row (NF-24b 5xxRounds=0/48).
- **P2-125s6 rraw (S/K/D/A/L) 5/5/0 all 3 drivers**, including L live pin violations=0 (release.commit keys now pinned).
- s6-nf25 3/3/0, s6-nf26 4/4/0, s6-nf27 2/2/0 — EXIT 0 all drivers.
- s4-audit 6 tests, 5 pass, 1 fail, EXIT 1 each driver: C9 only (Q-AUD-READ still OPEN; held). C10 payload PASS.
- p2-125s2 lazy-expiry 15/14/1 EXIT 1 each driver — same known-open A1/A2/B2/B4/B5/B7/B9 findings as P2-123j; Security tests not edited.
- s5-c10 4/3/1 EXIT 1: known-open N near-miss keys (exact normalised match only); U catalog/spellings/legal/constant-message PASS.
- s5-rawrow 4/3/1 EXIT 1: W1 RTC allowlist + drift PASS; the remaining finding is **NF-28** evidenceReference in `audit_event.reason` (left untouched per brief).
- s6-c11 7/6/1 EXIT 1 each driver: the one failing check is known Info **C11-OBS-1** (re-cased same-key retry adds a second `idempotency_record` because the route target uses client-cased params). Canonical studentId/visitId and audit C11 assertions PASS. Out of scope for this task.

## Out of scope / unchanged

NF-28 waits on Architect/Chandra. C9 / Q-RF5-A/B / PF-2 / NEW-STRAND-HOLD held. C11-OBS-1 / S6-OBS-1 Info, not fixed. No schema/migration, route path, role, or contract changes. tests/state-machine and QA acceptance: no edits. Security tests: no edits.

## Delivery

Local only; no push or merge. Evidence `evidence/test-runs/2026-11-23-P2-123m-backend/` (`*.log` git add -f). Credential scan before the evidence commit; throwaway URLs redacted. Cluster `/tmp/pg-p2123m` and port 55933 torn down after this handoff; 55480 and 5432 left alone. Worktree `node_modules` removed after the evidence commit.
