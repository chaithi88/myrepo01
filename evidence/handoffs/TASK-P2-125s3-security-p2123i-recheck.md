# TASK-P2-125s3 — Security recheck of P2-123i at 86c7b76f (handoff)
**Owner:** RG Security · **Branch:** task/P2-125s3-security-p2123i-recheck · **Recorded:** Fri 2026-11-20 ~03:20 CST (America/Chicago); work Nov 12 18:45–19:11 CST + Nov 20 02:48–03:20 CST.
**Evidence:** `evidence/test-runs/2026-11-12-p2-125s3-security-p2123i-recheck/` (README.md, LOCK-ORDER.md, RECOVERY-2026-11-20.md, control/, fixed/, suites/, migration/, pg-40P01-windows.txt, pg-guard.jsonl).

- **NF-20 PASS → CLOSED.** No opposite-order lock pair (A → VP/SD → RR everywhere). Fixed 0 failures on every race leg (dlk2 0/24, dlk3 0/12, stress 0/200, delegate 0/24 + 0/12, lockstress 0/180 × 3 drivers); control reproduces (1/24, 3/12, 18/200, 5, 6, 27/180; 40P01 35 + 28).
- **NF-21 PASS → CLOSED** on all 3 drivers (r2 probe; Nov-12 QR legs INVALID harness, superseded).
- **NF-19 OPEN, Low** — 85/1750 path + 11/102 body malformed-id requests still 500 on pg/PGlite (ctl 166 / 17); no write, no leak; residual list in README.
- **No regression:** NF-14, P2-123e, NF-18 oracle, recheck, E1–E18 (OBS-9 unchanged); suites' 10 failures all reproduce on control.
- **NEW NF-24 (Low, pre-existing):** bare completeIdempotent same-key overlap on pg → 500 and, for sessions/change-requests/exceptions create, a duplicate row. Not in authorization/release data.
- **NEW OBS-10 (Info):** advisory key from client studentId not lower-cased (reserve ×2, takeover); probed harmless; recommend canonicalising.
- **Observation for Architect (AU):** handoff, confirm-physical-handoff, session start and every invitation transition (incl. approve → guardian_student_relationship) write no `audit_event` on any driver (cisites gAud=0); only hold/retain/RTC/takeover/memberships/session create/exception approvals do.
- **Migration 0019 PASS** (unchanged, additive, atomic fail-loud, reversible, 0-row pre-check).
- **GO-with-conditions** for the local demo refresh to 86c7b76f + 0019 (pre-apply 0-row query by operator; API stopped; NF-19/NF-24/OBS non-blocking). **NO-GO for production claims; RG-016 and SEC-004 OPEN.**

**Addendum 2026-11-20 03:20 CST:** main moved to `23f16cb2` at 03:11 CST (P2-123j merged: runtime changes in delegationService, guardianService, claimPresentationService, authorizationProtocolService, util/auditEvent — NF22/NF23 + AU audit writes; new delegation row lock in revoke). This GO covers **86c7b76f + 0019 only**. A demo refresh to 23f16cb2 or later is **not covered** until Security rechecks P2-123j (lock order, NF22/NF23, audit rows) on 3 drivers + throwaway pg.
