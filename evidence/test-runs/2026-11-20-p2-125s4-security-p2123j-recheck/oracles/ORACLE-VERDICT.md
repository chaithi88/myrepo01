# P2-125s4 item 4 — edited oracles (invitation-decide-atomic-p2-107, invitation-expiry-p2-104)
Recorded 2026-11-20 03:31 CST. Diff: `oracle-diff-86c7b76f-23f16cb2.patch`. Mutation runs: `MUTANTS-SUMMARY.txt`, per-run logs here (scratch detached worktree, restored after).

## Assertion-level review
| File / test | Before (86c7b76f) | After (23f16cb2) | Weaker? |
|---|---|---|---|
| p2-107 X1 approve vs lazy expiry | `audits() == a0` (no audit at all) | `expired audits for this invitation == 1` AND `audits − that == a0` | **No** — the total is now pinned to exactly a0+1 and the extra row must be this invitation's expiry. Same status/decided/idempotency asserts kept. |
| p2-104 "expired 1 h ago" ×3 paths | `deepEqual(writes, w0)` over {rel, idem, audit total} | rel equal, idem equal, `auditOther` (all non-expiry actions) equal, `inviteExpired(this id) == +1` | **No** for this invitation; **marginally narrower**: an expiry row for a *different* invitation is no longer counted (it is now a legitimate side effect of the school-wide sweep). |
| p2-104 backstop / boundary ×3 paths | `deepEqual(writes, w0)` | `deepEqual(writes(guardian, id), w0)` with the new 4-field shape | **No** — still full deepEqual (incl. inviteExpired unchanged = 0 extra). |
| p2-104 hook | fired after the bulk expiry UPDATE (`run`) | also fires after the expiry SELECT (`all`), once | Needed: the per-row CAS UPDATE no longer runs when nothing is overdue. Hook semantics (mutate expires_at after the sweep, before the decide check) preserved. |
No expect removed, no loop/round/concurrency count changed, no driver dropped (sqljs + PGlite, TCP pg with RG_TEST_TCP_PG=1).

## Mutation results (sqljs + PGlite unless noted)
| Mutant of guardianService.expireOpenInvitations | new p2-107 | new p2-104 | Backend audit-coverage | Security s4-audit probe |
|---|---|---|---|---|
| M0 none (23f16cb2) | 22/0 | 30/0 | 18/0; 3-driver incl. pg 105/0 | PASS |
| M1 drop expiry audit | **killed** (2) | **killed** (6) | killed (4) | — |
| M2 duplicate expiry audit | **killed** (2) | **killed** (6) | killed (4) | — |
| M3 extra non-expiry audit per sweep | **killed** (12) | **killed** (22) | killed (2) | — |
| M4 remove `changes === 1` gate | survives (single-threaded) | survives | survives on sqljs/PGlite; **killed on pg** (2) | **killed on pg** (X2: 4 rows per invitation) |
| M5 old 86c7b76f guardianService (no audit) | **killed** (2) | **killed** (6) | killed (4) | — |
Old (86c7b76f) versions of the two oracles fail on the fixed code (2 and 18 fails) because behaviour legitimately changed (expiry now audited) — the edits were necessary.

**Verdict: oracles NOT weakened.** The edits are equal-or-stronger for the invitation under test; the only narrowing (other invitations' expiry rows ignored in p2-104) matches the new legitimate sweep side effect. The row-count gate (M4) is only observable under concurrency and is caught on pg by Backend's audit-coverage test and by Security's s4-audit X2; recommend Backend keep RG_TEST_TCP_PG=1 in the official run for that file.
