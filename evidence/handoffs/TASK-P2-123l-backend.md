# TASK-P2-123l — Backend s5 hardening (NF-24 residual, NF-25/26/27, party-route C11, C3 mutants, R-RAW)

Local only. No push, no merge. Worktree `/workspace/rideguard-wt-backend-P2-123l`, branch `task/P2-123l-s5-hardening`, created from board tip `903e70e3ec8a0e9c2dc03ae0a86b384042925066` (Board sync 2026-11-23 20:58:30 CST). npm ci 21:00:07–21:00:18 CST, lockfile unchanged.

America/Chicago (UTC-6). Synthetic data only. Demo ports 4000/4100/3002/3003/5173/5432 and 55480, and `rideguard_cloud`, were not touched. No migrations, OpenAPI/contracts, roles, route templates, tests/state-machine, QA acceptance, or Security-test edits. NF-28 (`evidenceReference`) and held policy (C9, Q-RF5-A/B, PF-2, NEW-STRAND-HOLD) left unchanged.

## SHAs

| Kind | SHA | CST |
|---|---|---|
| Board / start base | `903e70e3ec8a0e9c2dc03ae0a86b384042925066` | already on main |
| Repro (failing tests first) | `eb9c7f74d69c8dc97dea65e314383bfbc51a7b03` | 2026-11-23 21:06:25 |
| Fix | `dfb8deea21097c2fd9b478cdcef75ad7e9f2467a` | 2026-11-23 21:13:41 |
| tsc typings (DbParam[], no runtime change) | `c776806e1f54e0575d18c8807081b5de66c08fbc` | 2026-11-23 21:15:19 |
| Evidence / tip |  | see SUMMARY.txt |

## Approach

**NF-24 residual (Low).** Concurrent same-key retries on `POST /v1/invitations` and `POST /v1/visits` could hit a domain unique (`guardian_invitation_one_open`, `student_dismissal_session_id_student_id_key`) before the idempotency `ON CONFLICT`, and the loser got 500. `createIdempotentInTx` now treats unique violations the same way as a lost idempotency primary-key race: the transaction has already rolled back; the loser polls `beginIdempotent` with short backoff and replays the winner’s record (or 409 `IDEMPOTENCY_KEY_REUSE` on a different body). A unique with no record for this key is rethrown (genuine different-key conflict). No new advisory lock was added, so NF-20 student-lock-first ordering and the existing race tests stay intact.

**NF-26 (Low).** Upper-case invitation ids on approve/deny committed on pg/PGlite (uuid columns) then failed a case-sensitive post-commit list compare (`Invitation updated but not readable`); sql.js text ids 404’d. The service lower-cases after the UUID check and finds the post-commit row by the tx-read `invite.id`. Approve/deny handlers lowercase the path id for the idempotency target as well. Accept uses the token; create uses a server-generated id — no same pattern there.

**NF-27 (Low).** `dismissal_return_to_class` `before_state` was `JSON.stringify(row)` from `SELECT *`. Audit-time snapshot is now the allowlist `{id, session_id, student_id, visit_id, state, version, release_commit_id}`. Excluded even when present: `hold_reason`, `retain_safe_disposition`, `hold_disposition`, staff ids, tenant/school, and any future column. `getDismissalScoped` is unchanged. Security’s unmodified rawrow W1 now PASSes (new/drift columns and free-text hold columns are not copied).

**NF-25 (Low).** A verify-vs-revoke race could store the post-revoke revision (`authorization_revision = 2`) on a 201. `recordDriverVerification` now reads `state` with the revision and refuses `revoked`/`expired` with 403 `AUTHORIZATION_INVALID` before storing. `consumed` remains allowed — that is the normal post-commit handoff verification path (revision is still 1). Official Backend 60/60 pg rounds and Security’s unmodified s5-ar probe 0/60 terminal on pg both PASS.

**Party-route C11.** `reserveVisitRelease` lower-cases path UUIDs and overwrites `studentId`/`visitId` from the `visit_student` row before INSERT and `release.reserve` audit. Security’s unmodified s5-c11 probe PASSes on all three drivers (4/4 canonical lower-case student ids; 0 upper-case UUIDs in new audit rows).

**C3 / INV-AR-TERMINAL.** Backend’s C3 static scan now uses a Security-like `UPDATE ... SET` table-expression, a concat detector, requires `state='revoked'` in the same SET, and keeps the existing revoke/expiry behavior assertions. Scratch-applied Security mutants (restored after each run; Security tests not edited): M0 2/2/0; MA, MB, MC, MG, MF each 0/2 fail 2 (all five killed) 21:14:25–21:14:39 CST.

**R-RAW-1 / R-RAW-2.** New `services/cloud-api/src/util/rawAudit.ts`. All raw `audit_event` / `outbox_event` INSERTs (session, visit, batch, verification payload/keys, dismissal, pickup-plan outbox, authorization protocol, guardian arrival, exceptions audit+outbox) go through `insertRawAuditEvent` / `insertRawOutboxEvent`. Core denylist = the 26 Architect catalog keys minus `guardianUserId`, `guardian_user_id`, `permissions`, walked recursively; rejection writes nothing and does not echo the secret (`ForbiddenCoreAuditPayloadError`, constant message). AU-1/2/3 `insertSuccessAuditEvent` keeps the full 26. `driver_verification.recorded` still stores `reason = evidenceReference` unchanged (NF-28). `RAW_AUDIT_EMITTER_ALLOWED_KEYS` pins each writer’s allowed key set, including the seven RTC before_state keys.

## Official 3-driver (throwaway TCP pg 127.0.0.1:55921)

Before (repro `eb9c7f74`, 21:06:36–21:06:43 CST): hardening 21 tests, 10 pass, 11 fail, EXIT 1; C3 3/3/0 EXIT 0.

| Item | sql.js before | PGlite before | pg before | after (all 3) |
|---|---|---|---|---|
| NF-24 invitations | PASS (8) | PASS (8) | FAIL (round 1 `201/500`) | PASS (pg 24 rounds, 0 5xx, 1 row, replay) |
| NF-24 visits | PASS (8) | PASS (8) | FAIL (replay id mismatch) | PASS (pg 24 rounds, 0 5xx, 1 row, replay) |
| NF-26 UPPER approve/deny | FAIL 404 | FAIL 500 | FAIL 500 | PASS (2xx, idempotency stored, replay) |
| NF-27 RTC allowlist | FAIL (14 keys incl. free text) | FAIL | FAIL | PASS (exactly the 7 keys) |
| R-RAW-1/2 | FAIL (module missing) | FAIL | FAIL | PASS |
| NF-25 verify-vs-revoke | PASS (12; race not hit) | PASS (12) | PASS (60/60, race not hit) | PASS (pg 60/60; Security s5-ar 0/60 terminal) |
| Party-route C11 | PASS | PASS | PASS | PASS (explicit DB-row canonicalization added) |
| C3 product scan | PASS | PASS | PASS | PASS; 5/5 mutants killed |

After (fix `dfb8deea`, 21:13:50–21:13:55 CST): hardening + AR/AU/OBS 51 tests, 51 pass, 0 fail, EXIT 0.

## Full suite, tsc, contracts

- Owned tsc: cloud-api, domain, device-adapters EXIT 0 (21:14:56–21:14:57 CST; typings commit included).
- Contracts `validate-schemas.mjs`: passed=258 failed=0.
- Domain: 25/25/0. Device-adapters: 19/19/0.
- Full sql.js+PGlite cloud-api `test/*.test.ts` in 32 batches of 2–3 files, 21:15:37–21:17:50 CST: **1574 tests, 1573 pass, 0 fail, 1 skip, SUITE_EXIT 0**. Envelope with domain+device-adapters: **1618 tests, 1617 pass, 0 fail, 1 skip**. (14 tests above the 1560-file 123k-b envelope are the new P2-123l hardening file on two drivers.)

## Security regressions (unmodified)

`PROBE_EXPECT=fixed`, this worktree as `PROBE_ROOT`, throwaway 127.0.0.1:55921, 21:18:37–21:24:36 CST. Prefix `rg_sec_p2125s` for r2 / s3 / s5-rawrow; `rg_sec_p2125s2` for s2/s4/s5 (those import s2 r2-lib). All three drivers.

- NF-14 5/5/0, authz-revision T1–T10+NF22 10/10/0, NF-18 VERBATIM 24/24/0, NF-20 delegate 2/2/0, NF-21 repro 1/1/0, NF-20 races 16/16/0, P2-123e 5/5/0, NF-21 consistency 8/8/0, P2-125s4 NF-22 2/2/0, NF-23 1/1/0 — all EXIT 0.
- s5-ar 8/8/0 including NF-25 0/60 terminal on pg. s5-c11 1/1/0. s5-inv-ar-terminal 2/2/0. s5-au3 4/4/0. s5-obs10 2/2/0.
- s4-audit 6 tests, 5 pass, 1 fail, EXIT 1 each driver: C9 only (Q-AUD-READ still OPEN; held). C10 payload PASS.
- p2-125s2 lazy-expiry 15/14/1 EXIT 1 each driver — same known-open A1/A2/B2/B4/B5/B7/B9 findings as P2-123j; Security tests not edited.
- s5-c10 4/3/1 EXIT 1: known-open N near-miss keys (exact normalised match only); U catalog/spellings/legal/constant-message PASS.
- s5-rawrow 4/3/1 EXIT 1: W1 RTC allowlist + drift PASS; the remaining finding is **NF-28** evidenceReference in `audit_event.reason` (left untouched per brief).

## Out of scope / unchanged

NF-28 waits on Architect/Chandra. C9 / Q-RF5-A/B / PF-2 / NEW-STRAND-HOLD held. No schema/migration, route path, role, or contract changes. tests/state-machine and QA acceptance: no edits.

## Delivery

Local only; no push or merge. Evidence `evidence/test-runs/2026-11-23-P2-123l-backend/` (`*.log` git add -f). Credential scan before the evidence commit; throwaway URLs redacted. Cluster `/tmp/pg-p2123l` and port 55921 torn down after this handoff; 55480 and 5432 left alone. Worktree `node_modules` removed after the evidence commit.
