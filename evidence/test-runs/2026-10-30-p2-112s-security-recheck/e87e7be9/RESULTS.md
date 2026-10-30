# P2-112s retarget — e87e7be9 (P2-112c merged) final recheck results (2026-10-30, CDT)

Reviewed tree: /workspace/rideguard-wt-security-p2112s-e87 (git worktree add --detach, HEAD e87e7be9, non-evidence diff 0). Pre-fix controls: b2e01c1f (P2-112s worktree, evidence-only commits) and efce4fd.
Diff: diff-b2e01c1f-e87e7be9.md (product: authorizationProtocolService.ts :518-521 gate → isCanonicalLowerUuid, :1020-1023 CANONICAL_LOWER_UUID_RE; teacher-web WRONG_SCOPE copy; **no migration / schema change**).
Sequential; pg = throwaway 127.0.0.1:55883 (private /tmp binaries, manifest unchanged, unique DB per probe, masked guard log); never 5432 / rideguard_cloud / demo ports.

| Probe | b2e01c1f control | e87e7be9 sql.js | PGlite | pg |
|---|---|---|---|---|
| probe-p2112s (NF-17 lower-case matrix, OBS-7/8, malformed) | 16/16 (earlier) | 16/16 | 16/16 | 16/16 |
| probe-p2112s-case `reject422` (38 tests: 12 setups × lower/UPPER/mixed + other-ids + twin compare) | 11/31 (earlier) | **38/38** | **38/38** | **38/38** |
| probe-p2112s-case `claim` on b2e01c1f (control twins) | sqljs 38/38, PGlite 32/38, pg 32/38 (fails = P0 / P0-unbound / seeded UPPER+mixed are accepted exactly like lower — expected pre-fix) | — | — | — |
| probe-p2113s-uuidcase (P2-113 regexes, 19 tests) | pg 19/19 | 19/19 | 19/19 | 19/19 |
| 12 regression probes (NF-9/10/11/13/15/16, P2-106/108 tokens+inv, qr-wrongchild, P2-110, P2-111 nf17) | — | all pass | all pass | all pass |

e87e7be9 case matrix: every UPPER/mixed visitId on every setup → **422 VALIDATION, domainSql=0, writes=[], idem=0, no visit_party**; same Idempotency-Key then lower → normal lower outcome (no poisoned idem record). Lower-case unchanged (P0 valid + party/audit; refused cases neutral WRONG_SCOPE with only an idem record; downstream reserve/commit/handoff as before). TWINS bypass=[] on all 3 drivers.

Other uuid inputs (reserve/commit/driver-verifications/handoff; unchanged by P2-112c): sql.js refuses non-lower (404/409); PGlite/pg case-fold for the correct ids (commit reservationId 200, driver-verifications path visitId 201, handoff verificationId 200) and JS compares fail closed (reserve delegationId/sessionId/visitId 409); release_reservation and visit_party store lower; ii-a downstream case combos all refused. No bypass → OBS-9 (P2-113 scope).

Root-cause check (Backend: "pg/PGlite uuid columns fold case → same row, same outcome as lower; not a binding bypass") on b2e01c1f, every setup incl. seeded Jordan pass + bound dismissal (PGlite & pg) and P0-unbound: UPPER/mixed outcome **SAME** as lower twin in every pair (0 DIFF), TWINS bypass=[]; stored visit_party.visit_id lower-case (uuid column canonicalises). **Confirmed**: no case where lower refuses and UPPER is valid or writes; reserve :732 / :145 are JS `!==` compares that fail closed.

Full suites on e87e7be9: tsc 0 errors; npm sql.js 1210 / 1209 pass / 0 fail / 1 skip; npm PGlite 1210 / 1209 / 0 / 1; teacher-web 285/285; parent-web 79/79; contracts 225 passed / 0 failed.
pg teardown: 0 leftover DBs; guard log 34/34 on 55883, 0×5432, 0×rideguard_cloud, 34/34 masked, 0 literal pw; server stopped, 55883 free; /tmp/pg-p2112s* removed; manifest before=after 5a7749a46df632d6 (1037). (pg-teardown.log)
