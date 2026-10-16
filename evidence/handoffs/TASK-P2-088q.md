# TASK-P2-088q — QA acceptance for the Enhanced guardian reserve/commit path (NF-1 fix)
- **Owner:** RG QA. Branch `task/P2-088q-qa` (worktree /workspace/rideguard-wt-qa-p2088q), local only, no push/merge.
- **Tested SHA:** Backend `3487425` (rebased from a32397a → e4899f6 → 79dcd0e → 3487425 per Coordinator updates).
- **Oracle source:** docs/architecture/ENHANCED_GUARDIAN_RESERVE_COMMIT_PROPOSAL.md (APPROVED D1–D9 (a)); Architect round-2 answer B and Coordinator UPDATE 2/3 (NF-4 race code, delegation replay:true) as relayed. No implementation copied.
- Synthetic only. RG-016, SEC-004, NF-1 status unchanged. Statuses: passed/failed/blocked/not-run.

## Test changes
- `tests/acceptance/p2-080/guardian-arrival-qa.test.ts` C4: delegation-route reserve stays 409 VISIT_MISMATCH after guardian arrival (§2 inv 2, §9 NF-1, D4a); guardian unlock now via `POST /v1/visits/{v}/students/{s}/reserve-release` (§3 R-A) → 200 partyType guardian, delegationId null, no guardianUserId (D7a).
- `tests/acceptance/parent-enhanced/t17-t23-protocol.test.ts` T21: party is now the QR-recorded delegate (c2); second reserve 409 (ALREADY_CONSUMED|VISIT_MISMATCH, AMB-1); new-key commit 409 ALREADY_CONSUMED (§7); grant consumed.
- New `tests/acceptance/p2-088q/guardian-reserve-commit.test.ts` (P2088Q_DRIVER sqljs|pglite|pg): Q1 happy path + handoff 200 + audit rows + revision 0 + expiresAt ISO; Q2 same-key replay:true (reserve+commit), new key 409, reserve after commit 409; Q3 NF-1 delegation-route denial; Q4 delegate on R-A route; Q5 cross-school/other session; Q6 roles/no party/client-chosen party 422/unknown reservation 404; Q7 restricted party / restricted before commit 409; Q8 restricted after commit → handoff 403, reservation kept (D3a/D9a); Q9 concurrent commit race guardian + delegate (one 200, loser 409 ALREADY_CONSUMED, NF-4); Q10 delegation-route same-key replay:true.

## Results — evidence/test-runs/2026-10-16-p2-088q/SUMMARY.md
Only failure: **Q1 expiresAt on PGlite and TCP pg** — party-neutral reserve returns `"expiresAt":"Fri Oct 16 2026 12:23:41 GMT-0500 (Central Daylight Time)"` (JS Date.toString) instead of ISO 8601 UTC; sql.js returns `2026-10-16T17:08:05.484Z`; delegation-route reserve is ISO on all drivers (OpenAPI ReserveRelease `format: date-time`). Same on replay bodies. Likely owner: **Backend** (PG timestamp → string serialization on the new route).

## Ambiguities (for Architect/Coordinator)
- AMB-1: second reserve on a consumed grant (delegation route): §6 "already committed → ALREADY_CONSUMED" vs D4 party check; observed VISIT_MISMATCH. Both accepted.
- AMB-2: guardian reservation committed via a delegation route: no §6 row; observed 409 DELEGATION_MISMATCH (existing code). Accepted as fail-closed.
- AMB-3: cross-school on R-A reserve: §6 says 403 ROLE_DENIED/CROSS_SCHOOL_DENIED; observed 404 NOT_FOUND "Session not found" (opaque, nothing written). Accepted; exact code for OpenAPI (Q-A).
- Q-C (refusal audits, §8) still open for Chandra; oracle asserts refusals write nothing (frozen rule).
- Guardian `authorization_revision = 0` is asserted from Architect answer B (relayed), not from the proposal text.

## Demo
Not touched. Box restarted ~11:39 CT (not QA-caused); DevOps restored the demo. Before my final run (12:06 CT) only 5432 pid 34180 was up; after (12:16 CT): 5432 34180, 4000 36168, 5173 36143, 3002 36212, 3003 36213 (DevOps recovery). Pre-restart (10:5x CT): 5432 123222, 4000 504515, 5173 504459, 3002 504533, 3003 504566. All QA servers (4185, 3185-3187, 5185-5186) and throwaway PG 55480 torn down; /tmp/p2085-* removed.

## Integrated recheck (12:31–12:41 CT) — evidence/test-runs/2026-10-16-p2-088q-recheck/
- Scratch branch `scratch/P2-088q-integrated` = QA 67e2e84 + `--no-ff` merge Backend **3018c9b** + `--no-ff` merge Architect P2-088c **ba2c85f** (no conflicts) + QA ec2b0a1 (AMB tightening) + evidence.
- AMB-1..3 **decided by P2-088c** (TASK-P2-088c.md "QA P2-088q ambiguities"; OpenAPI): AMB-1 → 409 VISIT_MISMATCH (T21 tightened); AMB-2 → 409 DELEGATION_MISMATCH (Q3 tightened); AMB-3 → opaque 404 NOT_FOUND for another school's session on reserveVisitRelease, 403 CROSS_SCHOOL_DENIED only for X-School-Id membership, 404 RESERVATION_UNKNOWN on commit (Q5 tightened).
- Previous failure (Q1 expiresAt on PGlite/pg) now **passed**: ISO 8601 UTC on all drivers incl. replays and delegation reserve replay.
- All suites passed on sqljs, PGlite, TCP pg (SUMMARY.md); contracts 169/169. No failures. Q-C (refusal audits) still open for Chandra.
- Demo untouched; PIDs unchanged across recheck (5432 34180, 4000 36168, 5173 36143, 3002 36212, 3003 36213). All QA servers + throwaway PG torn down.
