# TASK-P2-125s7 — RG Security independent recheck of Backend P2-123m (NF-24c, NF-29, R-RAW-2)

Local synthetic only. No production claims, no G1. America/Chicago (CST, UTC-6), Mon 2026-11-23.
Worktree `/workspace/rideguard-wt-security-p2125s7`, branch `task/P2-125s7-security-p2123m-recheck`, created from board `17ba855d` (= `main`, did not move during the run).
Target runtime `a826b8c1` (board `17ba855d` adds only `docs/delivery/tasks.csv`). Control `276e8fbd` (runtime identical to `c5874ffa`: `git diff c5874ffa..276e8fbd` outside evidence/docs/tests-security is empty).
Product delta `276e8fbd..a826b8c1` is exactly 3 files: `services/cloud-api/src/services/idempotency.ts` (+38/-9), `services/cloud-api/src/util/rawAudit.ts` (1 line), new `services/cloud-api/test/p2-123m-s6-followup.test.ts`.
No product code changed by Security. Commits only under `evidence/`, `tests/security/`. Commit identity via env vars; no `git config`, no push, no PR. Ports 5432 / demo ports / `rideguard_cloud` never touched.

Evidence: `evidence/test-runs/2026-11-23-p2-125s7-security-p2123m-recheck/` · probes/tools: `tests/security/p2-125s7/`.

## Hygiene
- No `npm install`. Root `node_modules` = a real dir of per-entry symlinks into my own s5 worktree with `@rideguard/*` re-linked to this worktree's packages; `services/cloud-api`, `apps/rcc`, `apps/parent-mobile` node_modules symlinked. Workspace packages built locally (`dist`, ignored). All removed at finish.
- Scratch worktrees `rideguard-wt-security-p2125s7-control` (276e8fbd) and `-mutant` (17ba855d) created, mutants restored (0 changes) and both removed with `git worktree remove --force`.
- Throwaway TCP pg 18.4 on `127.0.0.1:55898`, private copy `/tmp/pg-p2125s7`, scram password file 0600, guard log masks passwords, every leg asserts the driver in use (fail loud, no fallback; probe-db refuses 5432/55432/demo ports/`rideguard_cloud`). Started 22:38:17 CST. Pre-teardown 23:08:04 CST: 0 `rg_` DBs, `pg_stat_database.deadlocks`=0, 0 `deadlock detected` lines in server log. Teardown 23:08:09 CST: port 55898 closed, `/tmp/pg-*` gone, source binary manifest UNCHANGED.
- `df -i /`: before 1,589,271 used / 458,729 free (78%); peak 1,642,272 / 405,728 (81%) with 3 worktrees; after cleanup (23:10 CST) 1607045 used / 440955 free (79%) — the remaining delta is this worktree's own checkout (~17.8k files).

## 1. NF-24c (same-key overlap) — CLOSED (Low)
Probe `p2-125s7-nf24c` (A/B/C), pg N=48 same-body rounds per route, M=24 different-body rounds per route; sql.js/PGlite N=8/M=6.

| Leg (throwaway TCP pg) | Target a826b8c1 | Control 276e8fbd |
|---|---|---|
| A invitations same-key same-body x48 | 48/48 both 201 same id, 0 domain-409, 0 5xx, 1 row, 1 idem, 1 created-audit | **6/48 `409 INVITATION_OPEN` leaks** |
| B visits same-key same-body x48 | 48/48 both 201 same id, 0 domain-409, 0 5xx, 1 visit + 1 dismissal | **7/48 `409 DISMISSAL_EXISTS` leaks** |
| C invitations same-key different-body x24 | 24/24 one 201 + one `409 IDEMPOTENCY_KEY_REUSE`, 1 row, 0 5xx | 24/24 (held) |
| C visits same-key different-body x24 | 24/24 one 201 + one `409 IDEMPOTENCY_KEY_REUSE`, 1 row, 0 5xx, 0 `IDEMPOTENCY_CONFLICT` | **9/24 `DISMISSAL_EXISTS` instead of KEY_REUSE** |
sql.js / PGlite: all PASS on target and control (serialized drivers). Security s6 `p2-125s6-nf24` (A/B/C/D, N=24) PASS 3 drivers on target; control pg reproduced A 1/24, B 3/24, C 3/12 visits.
Backend `p2-123l-s5-hardening` on throwaway pg: target **7/7 pass**; control 6/7 (fails "NF-24 residual: POST /v1/invitations same-key overlap") → the P2-123l pg failure is gone. Backend `p2-123m-s6-followup`: sql.js+PGlite 10/10, pg 5/5.
Other `createIdempotentInTx` sites (sessions, change-requests, exceptions, revoke, reserve, verification, etc.): `p2-125s3-cisites` pg 16/16, `p2-125s-r2-samekey` 8/8 on 3 drivers — no regression.
NF-20: `p2-125s3-lockstress` pg 180 rounds mixed order incl. reserve/takeover **0 5xx / 0 40P01**, 0 hangs; UPPER lock-key races 24 0 violations; `p2-125s-r2-races` 16/16, `nf20-delegate` 2/2 on 3 drivers. Code audit: the new catch path runs after the transaction has rolled back (no locks held), adds no advisory lock and no retry of the create, so lock order is unchanged.

## 2. NF-29 (different-key conflicts) — CLOSED (Low)
| Leg (pg, 48 rounds per route = 96) | Target | Control |
|---|---|---|
| invitations | 48/48 `201 + 409 INVITATION_OPEN`, 0 5xx, 1 row | **35/48 500 INTERNAL** |
| visits | 48/48 `201 + 409 DISMISSAL_EXISTS`, 0 5xx, 1 dismissal | **22/48 500 INTERNAL** |
| loser latency inv (min/med/p95/max ms) | 38 / 41 / 43 / 47 | 1 / 797 / 801 / 806 |
| loser latency vis | 37 / 39 / 46 / 84 | 1 / 4 / 797 / 808 |
| 5xx latency | none | n=57, med 797 ms (the ~800 ms poll stall) |
Never both 2xx (0 masking), 0 duplicates on either commit. sql.js / PGlite: 0 5xx, exact codes; loser 36–48 ms.
Non-masking (E, direct `createIdempotentInTx`, 3 drivers): FK (pg 23503), CHECK (23514), NOT NULL (23502), plain `Error`, `ApiError 422` → rethrown unchanged, never 409/replay, 0 idempotency rows, row unchanged (rollback). Domain 409 with no same-key record → same domain 409. Domain 409 + same-key same-body record → replay (intended); different body → `409 IDEMPOTENCY_KEY_REUSE`. Non-domain unique (PK collision) → generic `409 CONFLICT` (control: raw 500). Code audit agrees: only `IdempotencyKeyTaken`, unique violations and non-`IDEMPOTENCY_*` `ApiError` 409 enter the peek; everything else is rethrown first.

## 3. R-RAW-2 — CLOSED (Low)
- `release.commit.after_state` pin now = reservationId, partyType, visitPartyId, studentId, visitId, delegationId, route, **releaseCommitId, delegationVersion**.
- Pin vs live emission (audit dump over 30 sql.js probe runs): 14/30 pin entries exercised live (release.commit 553 rows, release.reserve 1,212, RTC before/after 273, qr_validate_record 787, guardian_arrival_confirm 533, guardian_takeover 137, driver_verification 823, create_session 580, hold_dismissal 263), **0 unpinned keys**. The other 16 entries reviewed statically (`regr/PIN-STATIC.txt`): no-state or scalar-string emitters, qr_validate_replace shares the live-verified builder, pickup-plan outbox literal = the 21 pinned keys. 0 violations.
- Mutants (each applied alone in the scratch worktree, restored, never committed; sql.js+PGlite for Backend tests):

| Mutant | Backend p2-123m R-RAW-2 (target) | Backend p2-123l R-RAW/NF-27 (target) | Security s6-rraw / s6-nf27 (target) | Control 276e8fbd Backend p2-123l |
|---|---|---|---|---|
| R0 none | pass | pass | pass | pass |
| RA unpinned RTC key | **KILLED** | survives | killed | **survives** |
| RB guard no-op | KILLED | KILLED | killed | killed |
| RC no recursion | **KILLED** | survives | killed | **survives** |
| RD bypass writer | **KILLED** | survives | killed | **survives** |
| RE RTC whole row | KILLED | KILLED | killed | killed |
| RF pin adds key | survives | KILLED | killed (nf27) | killed |
| RG no normalize | **KILLED** | survives | killed | **survives** |
| RH outbox unguarded | **KILLED** | survives | killed | **survives** |
| RI no JSON-string walk | **KILLED** | survives | killed | **survives** |
| RJ (new) drop releaseCommitId from pin | **KILLED** (live drift) | survives | finding | n/a |
All 6 previously surviving mutants (RA, RC, RD, RG, RH, RI) are now killed by Backend's own test; the combined Backend suite kills 9/9 (RA–RI) + RJ; control lets RA/RC/RD/RG/RH/RI survive.
- R-RAW-1 no regression: `p2-125s6-rraw` S/K/D/A/L 5/5 on 3 drivers (0 unguarded writers, 17+3 call sites, core 23 keys recursive incl. UPPER/nested/JSON-string, 0 writes on reject, AU 26-key guard intact), `p2-125s5-c10/au3/rawrow` unchanged vs s6.
- Idempotency mutants (target, pg + sql.js): IA (drop domain-409 peek) killed by Backend + Security (A/B/C leaks reappear); IB (long poll on unique) killed (loser median 804 ms); IC (drop unique→409 map) killed (500s); **ID (mask all errors as 409) survives Backend's test, killed only by Security E** → Info S7-OBS-2.

## 4. Scope, regressions, suites
- NF-28 untouched (`verificationService.ts` 0 diff; `reason: body.evidenceReference ?? null` still at line 117). 0 migrations, 0 routes/roles, 0 contracts/OpenAPI, `auditEvent.ts` 0 diff; no existing test files modified (only the new Backend test). Migration 0019 sha256 `fda1e2f1712d52cf783f426cd715f3c118f266597d022dd5db9c8107cf06cbdf` at c5874ffa/276e8fbd/a826b8c1/17ba855d; 19 migrations; throwaway apply/refuse/atomic-fail/rollback probe all PASS.
- Regression (3 drivers, 26 probes + s6 set): identical to P2-125s6 — all PASS except the known-open legs: s4-audit C9 (FINDINGS 1), s4-elines E7 OBS-9 (BAD 1, UPPER visitId/reservationId fold on pg/PGlite), s2 lazy-expiry (known BAD 4), s5-c10 near-miss (FINDING 1), s5-rawrow NF-28 (FINDING 1), s6-c11 C11-OBS-1 + E7-OBS-9 (FINDINGS). NF-14 5/5, NF-18 VERBATIM 24/24, NF-19 sweep/body, NF-21 repro + consistency 8/8, NF-22 2/2, NF-23 1/1, NF-25 3/3, NF-26 4/4, NF-27 2/2, C3 inv-ar-terminal 2/2, C11 1/1, AU-3 4/4, AR 8/8 + authz-revision 10/10, P2-123e 5/5, E18 matrix 14/14, recheck 12/12.
- Backend oracles 3 drivers: p2-123m 10/10 + pg 5/5; p2-123l 14/14 + pg 7/7; ar-au-obs 20/20 + 10/10; c10 4/4 + 2/2; au3 22/22 + 11/11.
- Suites (sequential): tsc cloud-api/rcc/teacher-web/parent-web EXIT 0; cloud-api sql.js **1584 / 1583 pass / 0 fail / 1 skip**; cloud-api PGlite **1584 / 1583 / 0 / 1**; teacher-web TAP 357/357; parent-web 79/79; contracts passed=258 failed=0; rcc 338 / 337 / **1 fail** — `realapi/p2044` SESSION_DATE_ACTIVE (hard-coded seed date = today), identical on control 276e8fbd and in P2-125s6 → pre-existing, not P2-123m.

## New observations (Info, not blocking)
- **S7-OBS-1** every genuine domain-409 refusal on all 11 `createIdempotentInTx` routes now waits the fixed `[0,10,25]` peek: sequential refusal latency ~1–4 ms → 37–41 ms (+3 SELECTs). No security impact; Backend may limit the peek to the overlap case later.
- **S7-OBS-2** Backend's P2-123m test does not assert non-masking (mutant ID "every error → 409 CONFLICT" passes it); Security E covers it. Suggest Backend adds an FK/CHECK/plain-error oracle.
- **S7-OBS-3** non-domain unique violations inside `createIdempotentInTx` now map to generic `409 CONFLICT` (was 500). Acceptable (4xx, no replay, no write, constant message).
- **S7-OBS-4** pin entries for scalar emitters (exception_* `status`, `ownerUserId`, assign_role / visit_disassociate `from,to`) are over-pins; harmless.

## Closure verdicts
| Item | Verdict |
|---|---|
| NF-24 overall (incl. NF-24b, NF-24c) | **CLOSED** (pg 0 domain-409 / 0 5xx / 0 dup; control reproduces) |
| NF-24c | **CLOSED** |
| NF-29 | **CLOSED** (0/96 5xx, loser p95 43/46 ms vs control 801/797 ms) |
| R-RAW-2 | **CLOSED** (6/6 survivors killed; 9/9 + RJ by Backend suite; pin = live) |
| R-RAW-1, NF-20, NF-25, NF-26, NF-27, C3, C10, C11 | remain CLOSED (no regression) |
| NF-28 evidenceReference | OPEN (untouched; Architect/Chandra) |
| S4-OBS-1 | OPEN (unchanged) |
| C11-OBS-1 | OPEN Info (unchanged) |
| C9 / Q-AUD-READ | OPEN (held) |
| Audit retention / purge | OPEN (no policy) |
| E7 OBS-9 | OPEN Low (UPPER reservationId/visitId folded on pg/PGlite) |
| RG-016, SEC-004 | OPEN |
| S7-OBS-1..4 | NEW Info |

## Local synthetic demo GO/NO-GO
**GO (conditional)** for `a826b8c1` / `17ba855d` + `0019` as the local synthetic demo SHA; it **supersedes** `c5874ffa` / `a6b68304` + `0019`. Production: **NO-GO**.
GO condition 3 relaxed further: concurrent `POST /v1/invitations` and `POST /v1/visits` (same-key retries and different-key conflicts) are now safe on all 3 drivers. What remains: demo scripts must keep **lower-case `reservationId` on commit** and lower-case `visitId` on visit-scoped release routes (E7 OBS-9), and the other standing GO conditions (synthetic data only, throwaway/local ports, free-text reasons PII-free for C9/NF-28) are unchanged.
