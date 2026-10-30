# TASK P2-114s — Security: cross-visit reservation + same-date two-session release

Tested target: e87e7be9 (sqljs, PGlite, pg 18.4 throwaway on 55883). Main 9988b283 and a062fb96 have no product-code diff from e87e7be9.
Evidence: evidence/test-runs/2026-10-30-p2-114s-security-cross-visit-reservation/ (README.md has the per-case table and file:line).

## Classification
1. **QA P2-108f observation (delegate pass reserved at VR, valid:true at VS): OBS-11.** A misleading valid:true at VS, a visit_party(VS) row, and a second live reservation (reserve VS 200) are all accepted. Release is blocked downstream on every driver, sequentially and under pg races (24x2, 12x3, commit-vs-commit). The single-use grant CAS stops it (authorizationProtocolService.ts:961-984), and handoff requires the consuming commit (dismissalService.ts:427-470). Same reasoning as the old NF-17. 0 double commits, 0 double consumes, 0 double releases via the grant.
2. **NEW NF-18 (proposed High): a student can be released twice on one school date through two ACTIVE same-date sessions.** Reproduced on all 3 drivers. Covers: same guardian (G1); two different guardians (G2); delegate at VR plus guardian at VS (G3), i.e. **different parties**; Standard mode (STD); pg races 24x2 and 12x3 (every round). The result is 2-3 commits and 2-3 handed_over per student per date, with every call 200 and no 5xx.
   - Precondition reachable via product API by rcc_operator or school_admin of that school (roles.ts:19-22). Nothing enforces one active session per school-date (sessionService.ts:43-135; schema.sql:291 is non-constraining).
   - All release uniqueness is per session or visit (schema.sql:372, :392, :395; authorizationProtocolService.ts:1034-1047).
   - Severity basis: a second release to a **different party** is possible (G2, G3). Each session's RCC/Teacher view is per session (RCC snapshot is per sessionId), so staff in SS see Riley ready_for_pickup even after SR handed Riley over. Display has no source in this tree (apps/display has only README/test). Policy on whether >1 active session per date is allowed: Chandra. Security fact only here.
3. OBS-12 (Low): on pg, a losing concurrent delegate commit returns 409 VISIT_MISMATCH instead of ALREADY_CONSUMED in 6/24 (24x2) and 4/12 (12x3) rounds. Safety holds (exactly one 200, one consumption). Cause: resolveRecordedParty requires state 'active' (authorizationProtocolService.ts:174-206) and runs after the winner commits. It is a contract-code stability issue.
4. OBS-13 (Low): malformed reservationId on POST /v1/delegations/:id/commit-consumption -> 500 on PGlite/pg (404 on sqljs). authorizationProtocolService.ts:870-876 (isUuid guards only the lock).
5. Liveness note: the stale (VR,Riley) visit_party row naming the consumed delegation cannot be used by any route probed (S). But it makes a legitimate guardian arrival at VR fail with 409 VISIT_PARTY_CONFLICT.

## Forwardable to Architect (P2-114a)
- Delegate double commit / double consume: **none**. Seq + races, 3 drivers. Invariant: authorizationProtocolService.ts:961-967 (CAS WHERE state='active'), :970-984 (confirm read), :989-997 (guarded reservation update + unique catch); party-neutral twin :1341-1349/:1362-1365. Handoff: dismissalService.ts:445 (consumption_release_commit_id = release_commit_id), :462 (commit not bound to another dismissal).
- Delegate double release: **none**. Your D result is confirmed on pg too: exactly one 200 per round. Loser code drift (VISIT_MISMATCH) on pg in 10/36 rounds, see OBS-12.
- Guardian double release (your NEW item): **confirmed independently**. Sequential and race, ENHANCED and STANDARD, same and different parties; 2 handed_over per student per date. Not enforced: session create/start sessionService.ts:43-97/:100-135; schema.sql:291; commit uniqueness per (session, student, visit) schema.sql:372 and authorizationProtocolService.ts:1034-1047; handoff per session schema.sql:395 and :392; visitService.ts:564-576 (INV-01 per session; spec 13_Test_Strategy_and_Acceptance.md:11 says "in a session").
- Stale visit_party row (S): reserve (delegate and party-neutral) 409 VISIT_MISMATCH, as you reported. Commit 409, handoff 403, confirm 409 RELEASE_COMMIT_MISMATCH, validate valid:false ALREADY_CONSUMED; read model clean. Side effect: guardian arrival 409 VISIT_PARTY_CONFLICT.
- Authority (A), code read: Teacher web maps valid:true to "Driver verified" (apps/teacher-web/src/lib/enhanced-verification.ts:103-109, :88-89). So the misleading VS valid:true shows as verified, but the release step needs a commit: guardianPickup.ts:170 `serverPastCommit` = release_authorized + releaseCommitId or handed_over. RCC treats release only on `release_authorized && releaseCommitId` (apps/rcc/src/hooks/useLiveWorkspace.ts:623; remainingStudents.ts:34). No surface found showing a reservation as authorized or released. apps/display has no source at e87e7be9.

## Demo reachability (static + throwaway only; demo never touched)
- Seed has exactly one active session (seed.ts:326, Oak, SEED_SCHOOL_DATE). infra/DEMO_REFRESH_RUNBOOK.md (a062fb96, doc) states that the live demo's only active session is bbbb2222-…01, dated 2026-09-25.
- Per persona, second ACTIVE same-date session (throwaway seeded DB, probe-p2114s-personas):
  - Oak RCC 3333…301 (rcc_operator+pickup_staff, seed.ts:96-99): YES.
  - Oak Admin …304 (school_admin, seed.ts:127-129): YES.
  - Pine RCC …303: YES for Pine only (Oak 403 CROSS_SCHOOL_DENIED, sessionService.ts:53-55).
  - Oak Teacher …302, Oak Verifier …305, guardians Avery/Casey/Pine, Oak Exception Cover …3a6: NO (403 ROLE_DENIED).
- UI: RCC "Open / start session" (apps/rcc/src/App.tsx:52-57 -> useLiveWorkspace.ts:455-472) is enabled whenever online, loaded and the school timezone is known (schoolDate.ts:54-56). There is no "session already active" guard, and it uses the actual school date (not 2026-09-25). RCC .env.example defaults the actor to Oak RCC (rcc_operator). Teacher web and display expose no create/start (teacher-web only lists sessions, api.ts:148). apps/teacher-web/scripts/seed-standard-demo.ts creates and starts a STANDARD session for today's UTC date via API (script, not UI).
- Answer: YES, the double-release precondition is reachable today by the Oak RCC and Oak Admin demo personas. Via raw API it works on any date (including 2026-09-25). Via the RCC button it works on today's date by pressing it twice or pressing it while another session is active. Static inference plus throwaway; the live demo was not exercised.

## P2-115b recheck (reusable)
`PROBE_ROOT=<worktree>/services/cloud-api PROBE_DRIVER=<d> PROBE_EXPECT=fixed [PROBE_R2=24 PROBE_R3=12] node --import tsx --test --test-concurrency=1 probe-p2114s-guardian.test.mts`. Use run.sh for logs.
Assertions in EXPECT=fixed, per student per school date over every session in the fixture:
- I1 release commits <= 1;
- I2 released dismissals (release_commit_id set or state release_authorized/handed_over) <= 1;
- I3 handed_over <= 1;
- I4 delegation consumed by <= 1 commit;
- I5 0 5xx;
- I6 the second release is refused 4xx at commit (Enhanced) or handoff (Standard), and nothing is written for it;
- I7 delegate races: one 200, the rest 409 ALREADY_CONSUMED. Note OBS-12: relax I7 to "one 200 + rest 409" if VISIT_MISMATCH is accepted.
Cases: G1 same guardian, G2 different guardians, G3 delegate+guardian, STD Standard, GR 24x2/12x3 guardian races, D 24x2/12x3, S stale row. At e87e7be9 EXPECT=fixed FAILS LOUD (G1/G2/G3/STD/GR). EXPECT=baseline asserts the double release reproduces.

## Teardown
pg leg 1 (probe-p2114s) and leg 2 (guardian): leftover rg_sec_p2114s DBs 0; port 55883 listeners 0 after stop; 5432 entries 0; rideguard_cloud 0; URL masked; literal pw hits 0; /tmp/pg-p2114s* removed; source binaries manifest unchanged (5a7749a46df632d6, 1037). The 5432 listener belongs to another process and was never connected.
Open: RG-016, SEC-004. No production claims. Policy (sessions per date) -> Chandra.
