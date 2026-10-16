# TASK P2-088s4: security recheck of Backend 3018c9b (ISO expiresAt on idempotency replay path)

Reviewer: RG Security. Reviewed commit: 3018c9b (branch task/P2-088s4-security-recheck). Synthetic/local only; no product code changed.
Evidence: evidence/test-runs/2026-10-16-p2-088s4-security-recheck/

## Result: PASS

Probe `probe-p2088s4.test.mts` = P2-088s3 probe (NF-5 S7 + NF-8 N1-N8) plus:
- S7: replay expiresAt must be ISO 8601 and identical to the first response.
- S8 (new): guardian/neutral route sequential replay (replay:true, same id, identical ISO expiresAt) and different body -> 409 IDEMPOTENCY_KEY_REUSE.
- NF-8 rounds: every 200 response must carry ISO expiresAt, identical across the round.

| Driver | Tests | 5xx | Foreign replays | Non-ISO / mismatched expiresAt rounds |
|---|---|---|---|---|
| sql.js | 10/10 pass (NR=4) | 0 | 0 | 0 / 0 |
| PGlite | 10/10 pass (NR=4) | 0 | 0 | 0 / 0 |
| TCP pg :55879 | 10/10 pass (NR=24) | 0 | 0 | 0 / 0 |

cloud-api `tsc --noEmit`: exit 0.

TCP pg detail (24 rounds each, every round exactly 1 reservation + 1 idempotency record):
- N1 guardian x2: 24 fresh + 24 replay. N2 guardian x3: 23 fresh + 49 replay (1 round where the creator also saw replay:true; same id, allowed and seen before).
- N3 delegation x2: 24 + 24 replay. N4 delegation x3: 24 + 48 replay.
- N5/N6 different body (edgeEpoch): 24 x 200 + 24 x 409/STALE_EPOCH on pg (same as s3; the epoch check fires first); in-process drivers give 409 IDEMPOTENCY_KEY_REUSE.
- N8 different body (extra field): 24 x 200 + 24 x 409/IDEMPOTENCY_KEY_REUSE.
- S7: replay true + same id + identical ISO expiresAt; different body -> 409 IDEMPOTENCY_KEY_REUSE without leaking the id; other staff with same key -> own reservation (no foreign replay); other staff on same target -> 409 VISIT_MISMATCH; cross-school -> 404 NOT_FOUND (pine header) / 403 CROSS_SCHOOL_DENIED (oak header).
- S8: replay true, same id, identical ISO expiresAt; different body -> 409 IDEMPOTENCY_KEY_REUSE.

## Safety / teardown
Throwaway cluster on 127.0.0.1:55879 from a private /tmp copy of QA's pg binaries (QA worktree not modified). Preconnect guard OK; guard log has 1 entry, port 55879, 0 mentions of 5432 or rideguard_cloud. Unique rg_sec_p2088s4_* DB dropped by the harness; server stopped, cluster dir, password file and copied binaries removed; port 55879 not listening afterwards. Port 5432 / demo never touched. Ran sequentially.

Not in scope: full npm regression (last done at P2-088s3, 1bc335b). SEC-004 and RG-016 remain open. AUD-R and C1 are still Chandra's decisions.
