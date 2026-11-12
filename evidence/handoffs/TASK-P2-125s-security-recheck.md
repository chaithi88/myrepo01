# TASK-P2-125s — Security independent recheck @ a2227ecb

> ## CORRECTION (dated Thu 2026-11-12, CT) — read first
> Commit `1e85391b` ("Security recheck PASS @ a2227ecb ... NF-14 closed") and everything below this section up to the resumed-run results was **INTERIM**, not final. On Sat 2026-11-07 ~4:59 PM CT Security told Coordinator it was interim and not to close anything. That commit was missing its **race legs on throwaway pg (Q5, takeover vs commit/handoff, concurrent session start, lock stress), the 501fe3e2 control legs on PGlite and pg, the independent re-run of the earlier Security probes (incl. NF-18), and a per-line fresh+replay test for every E-line E1-E18**. The "PASS", "CLOSED" and "Final suite counts" statements below are therefore **SUPERSEDED**. No history was rewritten.
> **Dispositions are final only in the resumed run (sections "RESUMED RUN" added below the original text, Thu 2026-11-12 CT).** Until those sections state a final disposition for an item, treat that item as OPEN/interim. RG-016 and SEC-004 stay OPEN.
> Box reboot Thu 2026-11-12 ~2:50 PM CT killed the earlier run's remaining work; recovered files were committed as `229c7705` ("partial, recovered after reboot", UNVERIFIED draft).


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
