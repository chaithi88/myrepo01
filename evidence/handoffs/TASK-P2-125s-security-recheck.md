# TASK-P2-125s — Security independent recheck @ d0d25eb5 (FINAL; interim @ a2227ecb superseded)

> ## CORRECTION (dated Thu 2026-11-12, CT) — read first
> Commit `1e85391b` ("Security recheck PASS @ d0d25eb5 (FINAL; interim @ a2227ecb superseded) ... NF-14 closed") and everything below this section up to the resumed-run results was **INTERIM**, not final. On Sat 2026-11-07 ~4:59 PM CT Security told Coordinator it was interim and not to close anything. That commit was missing its **race legs on throwaway pg (Q5, takeover vs commit/handoff, concurrent session start, lock stress), the 501fe3e2 control legs on PGlite and pg, the independent re-run of the earlier Security probes (incl. NF-18), and a per-line fresh+replay test for every E-line E1-E18**. The "PASS", "CLOSED" and "Final suite counts" statements below are therefore **SUPERSEDED**. No history was rewritten.
> **Dispositions are final only in the resumed run (section "FINAL — RESUMED RUN on d0d25eb5" immediately below this block, Thu 2026-11-12 CT; the code SHA was retargeted from a2227ecb to d0d25eb5 on Nov 12 ~5:25 PM CT).** Until those sections state a final disposition for an item, treat that item as OPEN/interim. RG-016 and SEC-004 stay OPEN.
> Box reboot Thu 2026-11-12 ~2:50 PM CT killed the earlier run's remaining work; recovered files were committed as `229c7705` ("partial, recovered after reboot", UNVERIFIED draft).


**Recorded:** Thu 2026-11-12 ~6:35 PM CT (America/Chicago); the interim was 2026-11-07 ~5:00 PM CT.
**Branch:** `task/P2-125s-security-recheck` (local, unpushed; see `git log -1`)
**Target (final):** `d0d25eb5` = `a2227ecb` + P2-123e. **Control:** `501fe3e2`. **P2-123e baseline:** `a2227ecb`. Main ref `5e4537d1`.
**Evidence:** `evidence/test-runs/2026-11-07-p2-125s-security-recheck/` (README has the full final section; `E1-E18-table.md`, `NEW-STRAND-HOLD.md`, `FINDINGS-NF19-NF20-NF21.md`, `diff-review-d0d25eb5.md`, `migration/0019-analysis.md`).
**Local synthetic only. No push. Demo/5432/rideguard_cloud untouched. RG-016 and SEC-004 stay OPEN.**

## Final dispositions @ `d0d25eb5`
| Item | Disposition |
|---|---|
| NF-14 | **PASS** (closable): fresh, replay, races, 3 drivers; control reproduces forged 201 |
| RF-5 E1–E18 | **PASS**, fresh + replay on every line x3 drivers; CODE-READ (not PASS): E4 edge path, E9 two alt-route reads; NF-19/OBS-9 ride on E5/E7/E17 |
| C1 | **PASS** |
| Q5 | **PASS** (races incl. jitter, 3 drivers) |
| Q3/O2 | **PASS** |
| Sessions / return-to-class | **PASS on invariants**; **NF-20 OPEN (pg deadlock, Medium proposed)** |
| RCC INVALID_STATE | **PASS** (RCC 338/338) |
| P2-120e / P2-123e | **Fixed at d0d25eb5, PASS x3 drivers** (baseline a2227ecb reproduces the 201; fixed = 403, nothing written; RTC-first races 24x2/12x3 0 accepted; old-key replay refused). **Not closed without the process.** |
| NEW-STRAND-HOLD | **Retain does NOT fully recover (NO).** Policy residual for Chandra item 15, OPEN |
| P2-120d ruling 1 | **AGREE**: only `delegation.state/version` written on refusal; flags: no audit row is written for the expiry; QR validate refusal stores an idempotency record; GET delegation and claim mint write on read |
| Q-RTC1 (ruling 2) | fail-closed only |
| P2-124b / p2096 area 1 | test-only **YES**; genuine guardian-bound **YES** |
| Migration 0019 | additive, atomic, reversible; **fails loudly on duplicate operational sessions**; not code-only; read-only pre-apply query in `migration/0019-analysis.md` |
| NF-18 | **Still PASS** (oracle 24/24 x3 + 150-round lock stress) |
| Q-RF5-A/B, PF-2 | fail-closed verified only (unapproved) |
| NF-20 | **OPEN, Medium (proposed)**: pg lock-order inversion, both commit routes vs return-to-class; persists after P2-123e; fix = advisory student lock before reservation row lock (candidate verified in scratch, 0 5xx) |
| NF-21 | **OPEN, Low (proposed)**: pg same-key concurrent retry on driver-verifications / QR validate → 500 (+ duplicate verification row); **no relabel, no NF-14 bypass (measured)**; pre-existing; fix = `createIdempotentInTx` / `completeIdempotentOrReplay` (already in the codebase); ~38 other bare `completeIdempotent` sites not swept |
| NF-19 / OBS-9 | **OPEN, Low / Info**: malformed UUID 500 on PGlite/pg; uppercase reservationId parity |
| RG-016, SEC-004 | **OPEN** |

## Counts (d0d25eb5)
- Races (24x2, 12x3, 160-round stress): sql.js 16/16, PGlite 16/16, pg 16/17 (1 = NF-20); P2-123e races 5/5 x3; NF-14 5/5, 5/5, 5/6 (6th = NF-21); oracle 24/24 x3; strand/ruling1/p2096 all pass x3.
- Suites: tsc 0; cloud-api 1486 = 1483 pass / 2 fail / 1 skip (**both the date-fragile `disposition-unknown-state-r4-p2-094` test, hard-coded 2026-11-12 = today's seed date; control 6/6, date-shifted 6/6; not a product regression**); RCC 338/338; teacher-web 285/285 (TAP); parent-web 79/79; contracts 253/0.

## Demo restart: GO / NO-GO
**Conditional GO** for a local synthetic demo restart on d0d25eb5 — **not code-only because of migration 0019**: (1) operator runs the read-only pre-apply query on the demo DB (expect 0 rows; Security did not touch the demo DB), (2) apply 0019 with the API stopped, (3) accept NF-19/20/21 (pg-only, non-authorization) and NEW-STRAND-HOLD (policy). **NO-GO** for production claims; RG-016/SEC-004 open.

## Tip for Coordinator
Integrate `task/P2-125s-security-recheck` (evidence + `tests/security` only; no product changes). Candidate fix diffs for NF-20/NF-21 are in `candidate-fixes/` for Backend to take or discard.

---
# (Below: INTERIM 2026-11-07 text, SUPERSEDED)
**Recorded:** 2026-11-07 ~5:00 PM CT (America/Chicago)  
**Branch tip:** see `git log -1` on `task/P2-125s-security-recheck`  
**Target:** local main `a2227ecb`  
**Control:** `501fe3e2`  
**Evidence:** `evidence/test-runs/2026-11-07-p2-125s-security-recheck/`  
**Local synthetic only. No push. Demo/5432/rideguard_cloud untouched. RG-016 + SEC-004 stay OPEN.**

## Dispositions — INTERIM (2026-11-07), SUPERSEDED by the resumed run

| Item | Disposition |
|------|-------------|
| **NF-14** | **CLOSED (PASS)** — 422 DRIVER_PERSON_MISMATCH before insert; guardian/delegate binding; stale replay after takeover refused. Control reproduced forged 201. All 3 drivers. |
| **RF-5 E1–E18** | **PASS** — see E1-E18-table.md. By-id scope-gated; no auto-void; no alternate route found. |
| **C1** | **PASS** — Standard per-child eligibility/authz/restriction/hold; no mandatory ID/QR; sibling batch. |
| **Q5** | **PASS** — 409 INVITATION_NOT_ACCEPTED atomic; Backend pg races in focused suite. |
| **Q3/O2** | **PASS** — VISIT_PARTY_CONFLICT; takeover only when dead+no handoff; no revival; Backend races. |
| **Sessions / return-to-class** | **PASS** with residual — one operational session/date (migration 0019); return from `release_authorized` with reason+staff; old permission invalidated; handoff never erased. |
| **RCC INVALID_STATE** | **PASS** — refusal mapping; no id leak; Hold/Retain not hidden. Unit 261/261 (realapi excluded: would need demo listener; not touched). |
| **Q-RF5-A/B, PF-2** | **Fail-closed verified only** (unapproved). |
| **NF-18** | **Still CLOSED** (P2-115b suite green 3 drivers). |
| **RG-016, SEC-004** | **Remain OPEN.** |

### New finding
- **NEW-STRAND-HOLD (Medium, availability):** return-to-class API requires `release_authorized`; commit-then-hold → `held` → 409 INVALID_TRANSITION. Retain from held works. Domain allows held→return; API does not. Chandra item 15 residual.

### Migration / demo
- **0019 additive** — not code-only. P2-129-pre reported 0 demo duplicates; Security did not connect to demo. Coordinator owns apply + demo restart decision.

## Counts
- Security probe: sql.js/PGlite/pg **12/12 BAD=0** each
- Backend focused: 123abc 138+144; 123d/116b/115b 124+130; **0 fail**
- Full cloud-api sql.js+PGlite: **1471 pass / 0 fail / 1 skip**
- tsc 0; contracts **253/0**; teacher-web **285/285**; parent-web (after api-client build); RCC unit **261/261**
- Control gaps: NF-14, E1, C1, Q5, multi-session, return-to-class **reproduced**

## Tip for Coordinator
Integrate `task/P2-125s-security-recheck` (evidence + tests/security only; no product changes).
