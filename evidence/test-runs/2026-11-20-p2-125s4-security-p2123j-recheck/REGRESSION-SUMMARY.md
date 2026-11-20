# P2-125s4 item 5/7 — regression on 23f16cb2 (3 drivers) — recorded 2026-11-20 03:48 CST
Target product code = 23f16cb2 (branch head d4c57244 adds only tests/evidence). Baseline for comparison = P2-125s3 fixed run on 86c7b76f (same probes).
Harness note: first pg legs (03:30-03:37 CST) INVALID-harness (inherited RG_QA_PG_DB_PREFIX tripped root probe-db name guard; 13 orphan throwaway DBs dropped); pg rerun as *-pgR-pg.log.

| probe | pg | pglite | sqljs | vs s3 (86c7b76f) |
|---|---|---|---|---|
| NF-14 (p2-125s-r2-nf14) | 5/5 | 5/5 | 5/5 | same |
| NF-18 oracle VERBATIM | 24/24 | 24/24 | 24/24 | same |
| NF-20 races (p2-125s-r2-races, 16) | 16/16 | 16/16 | 16/16 | same |
| NF-20 delegate | 2/2 | 2/2 | 2/2 | same |
| NF-20 mixed stress lockstress 180 rounds (+UPPER lock-key races = OBS-10) | 2/2, 0 5xx/40P01, 0 violations | 2/2 | 2/2 | same (90-round reduced run: 0 violations/0 5xx, only the >=160 min-round gate tripped — superseded by full 180) |
| NF-21 repro + consistency | 1/1 + 8/8 | 1/1 + 8/8 | 1/1 + 8/8 | same |
| samekey | 8/8 | 8/8 | 8/8 | same |
| P2-123e races | 5/5 | 5/5 | 5/5 | same |
| P2-125s recheck | 12/12 | 12/12 | 12/12 | same |
| E1-E18 original p2-125s-r2-elines | BAD(2) | BAD(2) | BAD(2) | E2 + E14 now differ BY DESIGN of P2-123j (see below) |
| E1-E18 p2-125s4-elines-p2123j (2 lines adapted, stricter) | BAD(0), E1-E18 PASS; OBS-9 E7 finding only | BAD(0) + OBS-9 E7 | BAD(0) | OBS-9 E7 pre-existing in s3 (pg/pglite) |

E2 (original): asserted 4xx for revoke of a consumed grant; P2-123j NF-22 contract answers 200 revocationStatus=already_committed. Adapted check: 200 + already_committed + releaseCommitId == consumption id + state consumed + version unchanged + empty DB diff (except idempotency_record) + no audit. PASS x3 fixed; control 86c7b76f -> REPRODUCED-GAP (409 VERSION_CONFLICT) x3.
E14 (original): allowDiff guardian_invitation only; AU-2 now writes guardian_invitation.expired. Adapted: allow audit_event AND require delta==1, that row action guardian_invitation.expired for THIS invitation, state expired. PASS x3; control REPRODUCED-GAP (delta 0) x3.

Item 7 recheck (pg unless noted):
- NF-19 sweep: 85 5xx (s3: 85), 0 writes; OBS-9 UPPER delegationId reserve-release 500 (s3: same 1). NF-19 body: 11 5xx (s3: 11), 0 writes. pglite same; sqljs 0. NF-19 UNCHANGED (OPEN Low).
- NF-24 cisites same-key x2: sessions-create 7/7 dup-effect, changereq 9/9, exceptions 8/8, invitations-create 7 5xx, visits-create 8 5xx (s3: 10/10, 9/9, 12/12, 6, 12): same class, counts vary with timing — UNCHANGED (OPEN Low).
  CHANGE (improvement): delegations-revoke same-key x2 5xxRounds 10 -> 0, dupAudit 0, exactly 1 audit row per round (row lock from NF-22 fix).
- OBS-10: lock-key UPPER races 24: 0 5xx/40P01, 0 violations; UPPER reserve sequential 200 — UNCHANGED (Info, harmless).
- Lock-order review (code read): commit path RR -> delegation; revoke/mint/lazy-expiry take delegation (then qr_presentation); no path takes delegation then RR => no new lock cycle.
