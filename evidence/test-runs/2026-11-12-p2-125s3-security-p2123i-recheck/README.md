# P2-125s3 — Security recheck of P2-123i (NF-19 / NF-20 / NF-21) at 86c7b76f
Owner: RG Security. Local + synthetic only; no production claim. Target **86c7b76f** (fix) vs control **6d6d7da1**.
Work: Thu 2026-11-12 ~18:45–19:11 CST; stopped Nov 13 (usage outage); resumed Fri 2026-11-20 02:48–03:20 CST (see RECOVERY-2026-11-20.md).
`86c7b76f..main` delta = docs + packages/contracts only (P2-120f, board) — **runtime unchanged, target kept at 86c7b76f**.

## Dispositions
| Item | Disposition | Evidence |
|---|---|---|
| NF-20 lock-order deadlock | **PASS → CLOSED** | dlk2 0/24 (ctl 1/24); dlk3 0/12 (ctl 3/12); stress 0/200 (ctl 18); delegate 24×2 0 (ctl 5); 12×3 0 (ctl 6); **lockstress 180 rounds (reserve both routes, takeover, verify, QR, RTC, commit, hold): fixed 0/180 on pg, PGlite, sql.js; control pg 27/180 rounds with 5xx**; server 40P01 fixed windows 0, control 35 (s1) / 28 (s2) — `pg-40P01-windows.txt`; static order `LOCK-ORDER.md` |
| NF-21 same-key retry (driver verification, QR validate) | **PASS → CLOSED** | `s3-nf21-consistency-r2` 8/8 on all 3 drivers, fixed; ×2/×4 one effect row, consistent replay; diff body 409 IDEMPOTENCY_KEY_REUSE; diff person 422/409; replay after RTC 403, nothing written. (Nov-12 QR legs on pg/PGlite = INVALID harness error, superseded.) |
| NF-19 non-UUID id → 500 | **NOT CLOSED — OPEN, Low** (reduced, not eliminated) | path sweep 48 routes × 7 malformed × 5 actors: fixed pg/PGlite **85/1750 → 500** on 12 routes (ctl 166); body uuid fields 11/102 (ctl 17); sql.js 0. No write, generic message, no leak. Residual list below. |
| Regression NF-14, P2-123e, NF-18 oracle, recheck, E1–E18 | **PASS, no regression** (committed Nov 12) | NF-14 5/5, P2-123e 5/5, NF-18 24/24, recheck 12/12 on 3 drivers; E1–E18 sql.js 18/18; pg/PGlite 18/19 — the 1 = known OBS-9 FINDING (UPPER reservationId on neutral commit), unchanged |
| Suites | **PASS with pre-existing failures only** | `suites/SUITES-SUMMARY.md`: tsc 0; cloud-api 1477/8/1 (sqljs+pglite blocks) and identical under CLOUD_DB_DRIVER=pglite; rcc 337/1; teacher-web TAP 284/1; parent-web, contracts 253/0. **All 10 failures reproduce on control 6d6d7da1** (SESSION_DATE_ACTIVE date dependency; P2-085v reporter regex; rcc p2044) |
| completeIdempotent (35 bare sites) | **NEW FINDING NF-24, Low, pre-existing** | rg count 35 confirmed (33 register.ts + dismissalService.ts:921 + guardianArrivalService.ts:423). Table below |
| Migration 0019 | **PASS** | unchanged vs d0d25eb5 (empty diff); throwaway pg 55894: additive, idempotent, atomic fail-loud on duplicates, reversible, 0-row pre-apply query — `migration/` |
| Lock key canonicalisation | **OBS-10, Info, new** | `LOCK-ORDER.md` |

### NF-19 residual (fixed, pg + PGlite, 500 on malformed id)
sessions/:id/start · batches/:id/hold · invitations/:id/approve · invitations/:id/deny · pickup-plans/:studentId (GET) · pickup-plans/:studentId/change-requests (GET, POST; guardian) · imports/:id (GET) · imports/:id/preview · imports/:id/commit · exceptions/:id (GET) · exceptions/:id/secondary-review.
Body fields: delegations reserve-release studentId (missing/malformed) and visitId (malformed); handoff verificationId (malformed). Root cause pg 22P02 (diag log). UPPER of an existing id on reserve-release → 409 VISIT_MISMATCH (fails closed).

### NF-24 — bare completeIdempotent same-key overlap (pg)
Measured: same key ×2 concurrently, 24 rounds, pg (fixed / control):
| Site | 5xx rounds | duplicate-effect rounds | duplicate created | Risk |
|---|---|---|---|---|
| POST /v1/sessions | 10 / 8 | 10 / 8 | draft session + 2 audit rows | Low (draft; 0019 blocks 2nd operational) |
| POST pickup-plans/:id/change-requests | 9 / 11 | 9 / 11 | duplicate change request | Low–Med (admin sees 2 requests) |
| POST /v1/exceptions | 12 / 11 | 12 / 11 | exception case + 2 outbox events | Low–Med (duplicate notification) |
| POST /v1/invitations | 6 / 4 | 0 | — | Low |
| POST delegations/:id/revoke | 10 / 7 | 0 | — (revoke still applied; client sees 500 — NF22 messaging) | Low |
| POST /v1/visits | 12 / 9 | 0 | — | Low |
Clean (0 5xx, 0 dup): invitation approve/deny/accept, memberships, session start, handoff, confirm, RTC (in-tx), retain, takeover (in-tx), exception secondary approval. PGlite and sql.js: 0 on every site (single connection).
Unprobed register.ts sites (close, reopen, visit resolve, batches ×5, acknowledge-staging, ready, hold, pickup decide/cancel, imports ×2, exception proposals/owner/resolve) are the same code class: expected same 500-on-overlap, duplicate effect only where the write is a plain INSERT.
**Verdict:** no duplicate in authorization, relationship, grant, release, reservation or verification data; fails safe (500, effect applied once or duplicated only on create-type admin records). Low, pre-existing, **not a demo blocker**. Fix: convert to `completeIdempotentOrReplay` / `createIdempotentInTx` (Backend).

## GO / NO-GO
**GO-with-conditions** for the local synthetic demo refresh to **86c7b76f + migration 0019**:
1. Operator runs the read-only pre-apply query (`evidence/test-runs/2026-11-07-p2-125s-security-recheck/migration/0019-analysis.md`) on the demo DB, expects 0 rows; any row blocks the apply (Security did not touch the demo DB).
2. Apply 0019 with the API stopped; a failed apply is atomic and must not be auto-remediated.
3. Accept as known/non-blocking: NF-19 residual (Low), NF-24 (Low), OBS-9/OBS-10 (Info), NF22/NF23 (separate Backend tasks), pre-existing suite failures.
4. **NO-GO for any production claim.** RG-016 and SEC-004 stay OPEN.

## Hygiene
Throwaway pg session 2: 127.0.0.1:55894, private /tmp copy, unique DB per probe (`pg-guard.jsonl`), 0 leftover DBs, torn down 2026-11-20 03:11:20 CST, port closed, /tmp/pg-p2125s3-r* gone, source manifest UNCHANGED. 5432 / rideguard_cloud / demo ports never touched. No product code changed.
