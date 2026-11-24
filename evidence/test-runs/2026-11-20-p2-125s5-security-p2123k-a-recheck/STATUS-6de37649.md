# P2-125s5: 6de37649 legs complete (2026-11-20 04:28 CST)

Status as of Fri 2026-11-20 04:28 CST: every 6de37649 (P2-123k-a) leg has run. Control is 23f16cb2. The scope was then extended to a6827d11 (P2-123k-b); see the sibling dir evidence/test-runs/2026-11-20-p2-125s5-security-p2123k-b-recheck/.

- AR-1/2/3: PASS on 3 drivers. The control reproduces 47 gaps per driver. C7: T1–T10 10/10 ×3 drivers, 0 pg 500s; the control reproduces 5 pg 500s.
- NF-25 (new, Low): in a pg verify-vs-revoke race, a 201 verification can store the post-revoke revision (2/180 and 3/60 rounds). Handoff was still refused in every round.
- OBS-10: FIXED. UPPER keys block on the lower-case lock. 36 pg races, 0 double releases. The control shows the gap.
- C11: PARTIAL. The party-route release.reserve audit records the client-cased path studentId on pg and PGlite (pre-existing; authorizationProtocolService.ts:1264-1270 at a6827d11).
- INV-AR-TERMINAL: the Security test kills MA, MB, MC, MF and MG. The Backend C3 regex lets MB, MC and MG survive (Info).
- C14 (s4 probes): NF22 144 races, 0 violations; NF23 0; AU X/F/R/P PASS on 3 drivers. C9 is still a FINDING (policy).
- Regression ×3 drivers: NF-14, NF-18, NF-20 (full 180 rounds, 0 5xx/40P01), NF-21, NF-22, NF-23, P2-123e, samekey, recheck and E1–E18 all PASS. E7 OBS-9 and lazy-expiry are known findings only. NF-19 OPEN, unchanged (85 path / 11 body / 1 UPPER pg 500s). NF-24 OPEN (5 same-key sites).
- Backend oracles on sqljs, PGlite and pg (RG_TEST_TCP_PG=1): p2-107 33/33, p2-104 45/45 and 9/9, 123j 27/27, 123k 30/30, 123e 21/21.
- Suites: cloud-api 1523/1524 (1 skip) on sql.js and PGlite. The 8 SESSION_DATE_ACTIVE failures are gone; the control still has them (8 fail). teacher-web 357/357. parent-web, contracts and tsc OK. rcc: 1 pre-existing p2044 SESSION_DATE_ACTIVE (same as s4; test-only).
- Migration: database/ diff 23f16cb2..6de37649 is empty; 0019 is unchanged.
