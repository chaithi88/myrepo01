# TASK-P2-061 — Exception row-count guards (NEW-4), proposal 500 (NEW-6), retain types (NEW-5)

- **Parent:** `013d4694fe164edfd187c5a758fde868311e19bb` (local main tip; P2-059b merge `62bad59`, includes P2-060 and P2-058s evidence `80d7d55`). Branch first cut from `df5c188`, rebased onto `013d469` before commit.
- **Impl:** `0b861d02d97a21191961a54951868ecc2795d6d7`. Branch `task/P2-061-exception-rowcount`. Local only; not pushed or merged.
- Source: Security `evidence/handoffs/TASK-P2-058s-security-recheck.md` (NEW-4, NEW-5/D-4, NEW-6).
- No migration, no schema change, no seed change, no new codes, no policy change. RG-016 and SEC-004 stay open. Synthetic only.

## Fixes (line numbers on the rebased branch)
| Item | Where | Change |
|---|---|---|
| NEW-4 proposal | `exceptionsService.ts:1570` | Case CAS `UPDATE exception_case SET version=? WHERE ... version=? AND state<>'resolved'` moved to the start of the tx, right after the in-tx version check; `changes !== 1` → 409 `STALE_VERSION`, throw rolls back everything (no proposal row, supersede, approval invalidation, audit, outbox, idempotency). |
| NEW-4 secondary approval | `:1827` | Same CAS-first + `changes !== 1` → 409 `STALE_VERSION`. |
| NEW-4 owner | `:2067` | Existing owner CAS now checks `changes !== 1` → 409 `STALE_VERSION`. |
| Resolve (also checked) | `:1070` | Added `changes !== 1` → 409 `STALE_VERSION`. Was already safe in practice (read-back also required `state='resolved'`). |
| Membership assign (also checked, Security `:2497`) | `:2538` | Added `changes !== 1` → 409 `STALE_VERSION`. |
| NEW-6 | root cause, see below | Fixed by the CAS-first ordering; no error mapping needed. |
| NEW-5 retain | `dismissalService.ts:608` | Before any `.trim()`/read: non-string `responsibleStaffId` → 422 `RESPONSIBLE_STAFF_INVALID`; non-string `reason`/`safeDisposition` → 422 `VALIDATION`. |
| NEW-5 hold | `dismissalService.ts:544` | Non-string `reason` → 422 `VALIDATION` (was 500 in the length check). Hold's non-string `responsibleStaffId` was already 422 `VALIDATION`; left unchanged (parity note below). |

Codes used (all frozen, existing): `STALE_VERSION` 409 (in-tx), `RESPONSIBLE_STAFF_INVALID` 422, `VALIDATION` 422. Pre-tx checks in these functions already used `STALE_VERSION` (no `VERSION_CONFLICT` usage in exceptionsService), so that was kept for consistency.

Other exception writes reviewed: the `UPDATE exception_resolution_proposal SET superseded_at` and `UPDATE exception_secondary_approval SET valid=0` statements are set-based (0..n rows is legitimate) and now run after the case row lock, so they are serialized. Case create is an INSERT. No other `version = ?` guarded UPDATE in exceptionsService.

## NEW-6 root cause
Concurrent proposals at one version both read `MAX(revision)` before either locked the case row, computed the same revision and the second INSERT hit `23505 exception_resolution_proposal_revision` → 500. Captured on throwaway pg (`pg-new6-cause-prefix-013d469.txt`: 12/12 raw errors were that constraint). With the CAS first, the loser blocks on the row lock, sees 0 rows and gets 409 before computing a revision: post-fix 0 raw driver errors, 0 × 500.

## Tests
New `services/cloud-api/test/exception-rowcount-p2-061.test.ts` (12 per driver × sql.js + PGlite = 24): deterministic 0-row hooks (a competing write lands on the case row immediately before the guarded UPDATE) for proposal, approval, owner; controls; parallel proposal|proposal; NEW-5 retain number/object/array/boolean staff id, non-string reason/safeDisposition; hold non-string reason.

| Run | sql.js | PGlite | throwaway TCP pg 18.4 |
|---|---|---|---|
| Pre-fix new test on `013d469` | 10 fail / 12 | 10 fail / 12 | — |
| Full cloud-api `npm test` (rebased, post-fix) | 520/520 | 520/520 | not run (suite has no pg isolation; same as P2-058s) |
| Security probe item3 (x12 rounds per pair) | | | pre-fix violations 4/5/8 + 500s; post-fix 0/0/0/0, no 500 |
| NEW-6 cause probe (x12) | | | pre-fix 12 × 500 (all 23505); post-fix 0 |
| `tsc --noEmit` cloud-api | exit 0 | | |

pg race detail (Security probe `probe-p2057s-regress-dbg.test.mts`, DBG=1, 12 rounds per pair; "violations" = rounds with ≠1 winner, lost bump or duplicate audit `state_version`):
| Pair | pre-fix (`013d469`) | post-fix |
|---|---|---|
| proposal \| owner | 4 double-success | 0 |
| approval \| owner | 5 double-success | 0 |
| approval \| approval | 8 double-success | 0 |
| proposal \| proposal \| approval | double successes + 500 INTERNAL in several rounds | 0; only 201/409 |

pg instance: initdb/pg_ctl (embedded-postgres binaries from `infra/tcp-postgres`) at `127.0.0.1:55962`, temp dir under /tmp, random password in a 0600 file; QA harness guard (refuses 5432/rideguard_cloud/non-loopback) — `pg-guard.jsonl.txt` (prefix of each line redacted). Stopped; dir and password deleted (`pg-teardown.txt`). 5432 / `rideguard_cloud` never targeted; nothing listened on 5432. Demo not touched.

## Evidence (`evidence/test-runs/2026-10-15-p2-061/`)
`prefix-new-tests-013d469.txt`, `npm-test-sqljs.txt`, `npm-test-pglite.txt`, `tsc-cloud-api.txt`, `pg-race-prefix-013d469.txt`, `pg-race-postfix.txt`, `pg-new6-cause-{prefix-013d469,postfix}.txt`, `pg-env.sh`, `probe-db.mts`, `probe-p2057s-regress-dbg.test.mts` (Security's, unchanged), `pg-new6-cause.mts`, `pg-guard.jsonl.txt`, `pg-teardown.txt`.

## Notes / open
- Parity (unchanged): hold non-string `responsibleStaffId` → 422 `VALIDATION`, retain → 422 `RESPONSIBLE_STAFF_INVALID` (as tasked). Hold trims the staff id, retain does not (Security note).
- Not fixed (out of scope, Security low): session create with invalid calendar date → 500 on pg.
- Full cloud-api suite on pg still needs harness work.
