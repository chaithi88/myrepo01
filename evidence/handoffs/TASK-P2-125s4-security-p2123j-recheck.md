# TASK-P2-125s4 — Security recheck of Backend P2-123j (23f16cb2) — HANDOFF
Author: RG Security. Evidence: evidence/test-runs/2026-11-20-p2-125s4-security-p2123j-recheck/README.md (all logs force-added; tracked == disk).
Constraints honoured: local + synthetic only; no push/PR/product-code change/git config; RG Security env-var commits; throwaway pg 127.0.0.1:55895 only (torn down, manifest UNCHANGED); tests sequential.

## Decision
GO-with-conditions: 23f16cb2 + 0019 may replace 86c7b76f + 0019 as the demo SHA.

## Dispositions
- NF-22 (revoke vs commit lost update): PASS / CLOSED. pg 144 races + NF22b 48, 0 violations, 66/66 commit-wins -> already_committed, audit matches winner; control reproduced (9 lost-update responses, 56 409s).
- NF-23 (concurrent mint): PASS / CLOSED. live presentations == 1 in 24/24 rounds of 12; control up to 12 live, dup key_version 24/24.
- AU-1 (delegation lifecycle + release audits): PASS (implementation verified: same-tx, exactly-one-row, no refusal audits, exact key sets, no tokens/contact data).
- AU-2 (guardian_invitation.expired): PASS (per-row CAS, 1 row per invitation under 4 concurrent sweeps on pg).
- P2-120f (iv) conditions: C9 OPEN (rcc_operator reads free-text revoke reason via /v1/audit-events; Q-AUD-READ), C10 OPEN (forbiddenPayloadKeys not widened), C11 met-by-refusal (non-canonical ids refused 409 STUDENT_MISMATCH; create stores canonical), C12 OPEN (AU-3 doc), C13 OPEN (no ORDER BY in sweep). Retention/purge absent. AR-1/2/3 OPEN.
- Oracles p2-107/p2-104: NOT weakened (M1/M2/M3/M5 killed; M4 killed on pg only).
- Regressions: none. NF-14/18/20/21/P2-123e/E1-E18 PASS on pg/PGlite/sql.js. Suites: only the 8 known SESSION_DATE_ACTIVE failures, identical on control.
- 0019: unchanged, pre-check + atomic failure + remediation verified; no new migrations.
- Unchanged: NF-19 OPEN Low, NF-24 OPEN Low (revoke site improved 10 -> 0 5xx), OBS-10 Info. RG-016, SEC-004 OPEN.

## New observations (Info)
- S4-OBS-1: P route commit after a revoke win returns 409 VISIT_MISMATCH (not GRANT_REVOKED); fails closed, misleading code; pre-existing.
- S4-OBS-2: row-count gate (M4) is only caught under concurrency on pg; keep RG_TEST_TCP_PG=1 for invitation audit-coverage in official runs.
- S4-OBS-3: Security probe E2/E14 lines updated for the P2-123j contract (stricter; control reproduces). Security-side only.
