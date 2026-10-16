# TASK-P2-088s3 — Security recheck of Backend 3487425 (NF-5 delegation route, NF-8)

Reviewer: RG Security. Reviewed commit: `3487425` (fix `a5e654e`, `d37824b`; tests `dd30905`). Synthetic/local only; no production claims; no product code changed.
Evidence: `evidence/test-runs/2026-10-16-p2-088s3-security-recheck/`. Drivers: sql.js, PGlite (in-memory), throwaway TCP Postgres on 127.0.0.1:55878 (unique `rg_sec_p2088s3_*` DB per probe file; pre-connect guard + post-open `inet_server_port()` check; 0 connections to 5432 / `rideguard_cloud`). Tests run sequentially.

Note: the P2-088s2 evidence commit `fbcfa9e` no longer exists in the repo after the ~11:39 box restart; the P2-088s2 probe files survived untracked in `/workspace/rideguard-wt-security-p2088s2` and were forward-ported from there (paths/prefix/port only; 2027 session-date fix kept).

## NF-5 (low) — delegation-route reserve idempotency key was school-wide — PASS
- **Description:** `POST /v1/delegations/:id/reserve-release` looked up an existing reservation by `(school_id, idempotency_key)` only, so a second staff member reusing a key got the first staff member's reservation (P2-088s2 probe S7).
- **Workflow:** Enhanced delegate release: QR validate → delegation-route reserve → commit → handoff.
- **Fix (3487425):** `authorizationProtocolService.ts:511` stores `p2088d:<actor>:<student>:<visit>:<key>`; lookup `:512-517` also matches delegation and student; route replay adds `replay:true` (`register.ts:1395-1401`).
- **Regression evidence (probe-p2088s3 S7, all 3 drivers PASS):** same actor/key/body → 200 replay:true, same id; same actor/key, different body → 409 IDEMPOTENCY_KEY_REUSE, no id leak; other staff, same key, other delegation/visit → 200, own delegation, replay false, no leak; same actor+key on another delegation → fresh reservation; other staff same key same delegation → 409 VISIT_MISMATCH (no leak); Pine RCC with Pine header → 404, with Oak header → 403 CROSS_SCHOOL_DENIED; stored key is namespaced and contains the actor.

## NF-8 (low) — concurrent same-key reserve could return 500 — PASS
- **Description:** two identical reserve requests racing on the same idempotency key hit a unique violation → 500.
- **Workflow:** staff double-tap / client retry on either reserve route.
- **Fix:** unique-violation catch replays the winner's row (`authorizationProtocolService.ts:607-615` delegation, `:1022-1032` neutral); `completeIdempotentOrReplay` (`idempotency.ts:88-107`, `ON CONFLICT ... DO NOTHING` at :97) used on all four reserve/commit routes (`register.ts:1410,1455,1500,1524`).
- **Regression evidence:** TCP pg, run 2 (`probe-p2088s3-pg.log`): N1 neutral x2 24 rounds, N2 neutral x3 24, N3 delegation x2 24, N4 delegation x3 24 → 0×5xx, every round exactly 1 reservation + 1 idempotency record, one id, all non-creators replay:true. Different body: N5 neutral 24, N6 delegation 24 → 200 + 409 STALE_EPOCH (body varied edgeEpoch, so the loser is refused by business validation before the key collision; still 409, 1 reservation, never 500); N8 delegation extra-field body 24 → 200 + 409 IDEMPOTENCY_KEY_REUSE. Run 1 (`probe-p2088s3-run1-strict-pg.log`, stricter judge) repeated N1–N6 (144 rounds), also 0×5xx, 1 reservation/1 record per round. sql.js and PGlite 4 rounds each per scenario, all PASS.
- **Observation NF-8a (info, not a fail):** in run 1 on pg, 8/96 same-body rounds returned replay:true to *every* caller, including the request whose insert actually created the reservation (the loser stored its replay-flagged body in `idempotency_record` first). Same id, no duplicate, no 500; only the `replay` flag is cosmetically wrong for the creator. Run 2: 0/96. Backend may choose to ignore.

## Full regression (sequential) — PASS
| Suite | sql.js | PGlite | TCP pg |
|---|---|---|---|
| probe-p2088s3 | 9/9 | 9/9 | 9/9 |
| probes P2-079s…P2-088s2 (9 files) | 120/120 | 120/120 | 122/122 |
| cloud-api npm test | 819/819 | 819/819 | n/a (probes) |

tsc (cloud-api) clean; teacher-web 137/137; parent-web 33/33; contracts 160/0.
pg teardown: `pg-teardown.log` (server stopped, cluster dir + pwfile + private binary copy removed, port 55878 not listening, guard log 11 entries all port 55878). QA's worktree not modified.

## Still open / not touched
RG-016 and SEC-004 not closed. NF-6 documented only (not rechecked here). AUD-R (refusal auditing) and C1 (Standard mode per-person restriction) remain Chandra's decisions.
