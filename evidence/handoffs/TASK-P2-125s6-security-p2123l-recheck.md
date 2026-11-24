# TASK P2-125s6 — RG Security independent recheck of Backend P2-123l (s5 Low hardening)

- Owner: RG Security. Local + synthetic only. NO production claims. NO G1.
- Target: `c5874ffa` (P2-123l merge on local main); board `a6b68304` (runtime-identical, only `docs/delivery/tasks.csv` differs). Control: `c8e0662e` (runtime == `a6827d11`).
- Branch `task/P2-125s6-security-p2123l-recheck` from `a6b68304`; worktree `/workspace/rideguard-wt-security-p2125s6`. No push, no PR, no product diff (commits only under `evidence/`, `tests/security/`).
- Evidence: `evidence/test-runs/2026-11-23-p2-125s6-security-p2123l-recheck/`. Probes: `tests/security/p2-125s6/`.
- Window: 2026-11-23 21:34–22:15 CST (America/Chicago).

## Throwaway pg
PostgreSQL 18.4 from private `/tmp/pg-p2125s6` copy of `/workspace/rideguard-tools/embedded-pg-18.4/...` binaries, port 55897, started 21:34:15 CST; every probe used a unique DB; guard log masks passwords; legs FAIL LOUD (exit 97) with no driver fallback. Teardown **2026-11-23 22:07:00 CST**: 0 `rg_` DBs before `down`, port 55897 closed, `/tmp/pg-p2125s6*` gone, source manifest UNCHANGED (`source-manifest-{before,after}.sha256`), `pg-server.log` 0 × `40P01`, 0 × `deadlock`. Ports 5432/4000/4100/3002/3003/5173/55480 and `rideguard_cloud` never touched.

## Item results (target vs control)

| # | Item | Target `c5874ffa` | Control `c8e0662e` | Verdict |
|---|---|---|---|---|
| 1 | NF-24 same-key concurrent creates (pg, 24 rounds each) | invitations 0/24 5xx, visits 0/24 5xx; always 1 row/1 idem/1 audit. cisites (17 sites ×24 incl. sessions, changereq, exceptions, revoke): 0 5xx, 0 dup effect/audit | inv 14/24 5xx, visits 17/24 5xx; cisites inv 13/24, visits 11/24 5xx | **5xx CLOSED** |
| 1b | Same key, different body | sequential: 409 `IDEMPOTENCY_KEY_REUSE`, no write (inv note, inv guardian, visit laneId), 3 drivers. concurrent: inv 12/12 KEY_REUSE; visits 9/12 KEY_REUSE + 3/12 409 `DISMISSAL_EXISTS`; 0 5xx, 1 row | visits 6/12 → 500 | PASS (4xx, no write) — see NF-24c |
| 1c | Different-key genuine conflicts | sequential 409 `INVITATION_OPEN` / `DISMISSAL_EXISTS`, no write. **concurrent: 26/48 rounds 500 INTERNAL** (loser ~795–799 ms), never masked, 1 row | 31/48 rounds 500 (~3–15 ms) | **NF-29 (new label, Low, pre-existing)** |
| 1d | NF-20 lockstress | 180 rounds incl reserve/takeover: 0 5xx, 0 40P01, 0 hangs; UPPER lock-key races 24: 0 | — | PASS |
| 2 | NF-26 UPPER/Mixed invitation ids approve/deny | 3 drivers: 200, state `active`/`denied`, AU-3 audit +1, idem record w/ lower-case target, replay same body no write, fresh key 409 `INVITATION_NOT_OPEN` | pg 500 "Invitation updated but not readable", no idem record | **CLOSED** |
| 3 | NF-27 RTC audit allowlist | exactly 7 keys, no `hold_reason`/`retain_safe_disposition`, ALTER-added `s6_future_contact` not leaked, 3 drivers | 14–15 keys incl. hold_reason, retain_safe_disposition, staff/tenant/school ids, drift column | **CLOSED** |
| 4 | NF-25 verify vs revoked/expired | S1–S6 PASS 3 drivers (revoked/expired/window-ended → 403 `AUTHORIZATION_INVALID`, no write; consumed allowed). pg race N=120: revoke 0/55 wrong-revision 201s, expire 0/32, 0 5xx | revoke 2/58 201s stored a non-live revision (reproduced) | **CLOSED** |
| 5 | C11 party route canonicalization | 5 casing combos × 3 drivers: row, audit, response canonical; same-casing replay no write | UPPER visit → 409 VISIT_MISMATCH; Mixed/UPPER student in audit; lower-case replay creates 2nd reservation | **CLOSED** (+ C11-OBS-1 Info) |
| 6 | C3 Backend static test | kills MA, MB, MC, MF, MG (5/5) + MH, MJ | — | **CLOSED** (MK_var_column survives Backend, killed by Security inv probe — Info) |
| 7 | R-RAW-1 | 17 audit + 3 outbox raw writers all via `rawAudit.ts`, 0 unguarded (control 23 unguarded); 23-key core denylist recursive, normalized, JSON-string-walking, fail-closed: 115/115 rejected, 0 rows, no echo; `guardian_user_id`/`permissions` accepted; AU guard 26 keys intact (auditEvent.ts unchanged) | — | **CLOSED** |
| 7b | R-RAW-2 pin test | Backend tests kill only RB, RE, RF; RA, RC, RD, RG, RH, RI survive Backend (all killed by Security rraw/nf27). Live: `release.commit.after_state` emits `releaseCommitId`, `delegationVersion` not in `RAW_AUDIT_EMITTER_ALLOWED_KEYS` | — | **OPEN Low** |
| 8 | Scope | no diff in `database/`, contracts, openapi; 19 migrations; 0019 sha256 `fda1e2f1…cbdf` identical at a6827d11/c8e0662e/c5874ffa/worktree; no route/role line changed; NF-28 `evidenceReference` still stored as audit `reason` (untouched); mig0019 probe all expectations hold | — | PASS |

### Regression (26 prior probes × 3 drivers, target) — `regr/BATCH-SUMMARY.txt`
All BAD(0) except, each explained:
- `p2-125s4-elines-p2123j` E6 "UPPER visitId refused" → now 200 canonical on all 3 drivers. **Intended behavior change from C11** (old s4 expectation was refusal); write is canonical (C11 probe). Not a regression.
- `p2-125s2-lazy-expiry-claims` BAD(4) A1/A3/B3/B5 — identical to s5 (known, pre-existing).
- FINDINGS only (known): s4-audit (C9), s5-c10 (near-miss keys), s5-rawrow (NF-28).
- cisites pg target: 17 sites 0 5xx / 0 dup (control: 2 findings). `inconsistent2xx` byte-level replay body differences present at s5 too (pre-existing, not semantic-checked here).

### Backend oracles — `backend-oracles/SUMMARY.txt`
ar-au-obs, p2-107, p2-104, C10, AU-3: all pass on sql.js+PGlite and pg. **Backend's own `p2-123l-s5-hardening` FAILS on throwaway pg**: "NF-24 residual: POST /v1/invitations same-key overlap" got 409 `INVITATION_OPEN` instead of replay — independent confirmation of NF-24c. p2-107/p2-104 untouched; ar-au-obs had 2 assert lines replaced (old INV-AR-TERMINAL regex) by the new C3 test, which kills the required mutants.

### Full suites (sequential) — `suites/SUITES-LOG.txt`
tsc cloud-api 0 errors; cloud-api sql.js 1574 tests / 1573 pass / 0 fail (1 skip); cloud-api PGlite 1574/1573/0; rcc typecheck ok, rcc 337/338 (1 fail = `p2044.realapi` "active session already exists for this school date", identical to s5, pre-existing date-dependent); teacher-web typecheck ok, TAP 357/357; parent-web typecheck ok, 79/79; contracts 258/0.

## Findings (new / residual)

**NF-24c (Low, residual of NF-24)** — Concurrent *same-key, same-body* create can return a domain 409 instead of the idempotent replay. pg 24 rounds: invitations 7/24 `INVITATION_OPEN`, visits 6/24 `DISMISSAL_EXISTS` (control 3/24 each, masked by 500s). Also same-key different-body visits 3/12 get `DISMISSAL_EXISTS` instead of `IDEMPOTENCY_KEY_REUSE`. No 5xx, no duplicate write. Workflow: two overlapping POSTs with the same `Idempotency-Key`; loser's `beginIdempotent` runs before winner commits, its READ COMMITTED domain check then sees the winner's row (`guardianService.ts:493`, `visitService.ts:576`) before reaching the idempotency insert. Fix: on a domain conflict inside `createIdempotentInTx` (`idempotency.ts:144`), re-poll `beginIdempotent` for the same key and replay if a record appears (or take a pg advisory lock on the scoped key first). Regression: `p2-125s6-nf24` A/B/C on pg; Backend `p2-123l-s5-hardening` on pg.

**NF-29 (Low, pre-existing; was "NF-24b")** — Concurrent *different-key* genuine conflicts on POST `/v1/invitations` and `/v1/visits` return 500 INTERNAL (26/48 rounds; control 31/48). Unique violation on `guardian_invitation_one_open` / `student_dismissal_session_id_student_id_key`; new code polls ~785 ms for a same-key record, finds none, rethrows raw → 500. Never masked as success, 1 row. Fix: map these unique violations to 409 `INVITATION_OPEN` / `DISMISSAL_EXISTS` after the poll misses. Regression: `p2-125s6-nf24` D + NF-24b.

**R-RAW-2 (Low, OPEN)** — Pin map is inaccurate (`release.commit` emits unpinned `releaseCommitId`, `delegationVersion`), nothing enforces it at runtime, and Backend tests miss 6/9 R-RAW mutants (RA, RC, RD, RG, RH, RI). Fix: a live-emission test that compares emitted keys to the pin per action, plus recursive/normalized/outbox/JSON-string/bypass cases. Regression: `p2-125s6-rraw` section L + `mutants/MUTANTS-SUMMARY.txt`.

**C11-OBS-1 (Info)** — Re-cased same-key retry on the party route adds one `idempotency_record` row (route target uses client-cased params, `register.ts:1502`); no duplicate reservation/audit. Fix: canonicalize params before building the target.

**S6-OBS-1 (Info)** — `auditRelease` (authorizationProtocolService) no longer passes an app-clock `recorded_at`; rows take the DB default. Cosmetic ordering only.

## Closure table

| Item | Verdict |
|---|---|
| NF-24 | 5xx residual **CLOSED**; NF-24c Low **OPEN** (same-key overlap → domain 409, not replay) |
| NF-29 (new label) | **OPEN Low**, pre-existing (different-key concurrent → 500) |
| NF-26 | **CLOSED** |
| NF-27 | **CLOSED** |
| NF-25 | **CLOSED** |
| C11 | **CLOSED** (C11-OBS-1 Info) |
| C3 / INV-AR-TERMINAL | **CLOSED** (5/5; MK Info) |
| R-RAW-1 | **CLOSED** |
| R-RAW-2 | **OPEN Low** |
| NF-28 | **OPEN** (untouched) |
| S4-OBS-1 | Info, unchanged |
| C9 / Q-AUD-READ | **OPEN** (Chandra decision) |
| retention / purge | **OPEN** (Chandra decision) |
| E7 OBS-9 | **OPEN** (UPPER reservationId commit: 200 pg/PGlite vs 404 sql.js) |
| RG-016 | **OPEN** |
| SEC-004 | **OPEN** |

## Local synthetic demo decision
**Conditional GO** for `c5874ffa` / `a6b68304` + 0019 (local, synthetic only). **Supersedes `a6827d11` + 0019.** Production remains **NO-GO**.

GO condition 3 — **partially relaxed**:
- Relaxed: upper/mixed-case invitation ids on approve/deny and party-route ids are safe; same-key double-submit no longer 500s or double-writes.
- Retained: no concurrent double-submit of invitation/visit creates (same key may show a spurious 409; different keys may 500 — NF-24c, NF-29); lower-case reservation ids on commit (E7 OBS-9); lower-case ids preferred generally.
Other GO conditions unchanged.

## Housekeeping
- `df -h` /: start 36% used (83G avail) → end 32% (88G avail). `df -i` /dev/vdb: start 89% (229,753 free) → after worktree 90% (214,116 free) → after cleanup **78% (458,346 free)**, 2026-11-23 22:09 CST.
- No `npm install`; `node_modules` symlinked from s5 and removed at finish. Scratch worktrees `rideguard-wt-security-p2125s5-kb` (control) and `-p2125s5-mutant` removed (`git worktree remove --force`, mutant restored to 0 changes first). `node_modules` deleted from my own clean detached worktrees s3-control, s4-control, s4-mutant, s5-control (each still 0 changes). Ignored build outputs in s6 (`packages/*/dist`, tsbuildinfo, rcc `.vite`) removed; tracked `apps/parent-web/tsconfig.tsbuildinfo` restored after the suite build touched it.
- No other agents' worktrees, `/workspace/rideguard/node_modules`, port 5432 or demo ports touched. Nothing pushed; no `git config`.
