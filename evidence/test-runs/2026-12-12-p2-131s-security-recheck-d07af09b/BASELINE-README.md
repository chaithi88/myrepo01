# P2-131s on d07af09b — BASELINE (pre-c4), RG Security, Sat 2026-12-12 CT

This folder is the **d07af09b baseline**, kept as evidence of the state before Backend c4 (7908990b). The final target is 7908990b; see
evidence/test-runs/2026-12-12-p2-131s-security-recheck-7908990b/ and evidence/handoffs/TASK-P2-131s-security-recheck-7908990b.md.

Key baseline results (local synthetic only):
- NF-33 (Enhanced): ENH matrix 40 cells 409 INVALID_TRANSITION + 0 writes on sqljs/pglite/pg; C2W-STALE-PARTY PASS (PROBE_EXPECT=fixed); pg races R1-R3 PASS; guard mutants detected (MT2/MT7/MT8 equivalent alone; MT7b/MT8b detected).
- **NF-33-STD (NEW, High): REPRODUCED on sqljs, pglite and pg** (nf33/, regr/p2-131s-d07-nf33-*.log): Standard visit [Jordan, Riley], both checkpoint_confirm parties, Riley absent, Jordan released, authorize-exit, exit -> revert Riley 200 (blockers=[]) -> stage Riley unbound -> handoff with the EXITED visitId 200 -> confirm 200 -> handed_over bound to the exited visit. Root cause dismissalService.ts:610/:699-701/:731/:786 (requireEnhanced / mode wrapper). Fix candidate validated by mutant FIX on sqljs+pg (mutants/).
- NF-30: residual on mark-absent / dismiss-other-method / revert (UPPER idempotency.target on pg/PGlite; case-variant retry 409 VERSION_CONFLICT, KEY_REUSE undetected; no duplicate effect/audit). OPEN.
- NW-CANON: true defect = the NF-30 residual above. NF-31: PASS.
- Lazy-expiry A1/A3/B3/B5: stale oracle (pre P2-123j AU-1 audit); amended probe BAD(0) on 3 drivers.
- Regression batch 40 probes x 3 drivers (regr/BATCH-SUMMARY.txt): no new BAD beyond known E6/OBS-9 (elines) and lazy-expiry stale oracle.
- Sections probe S1/S2/S4/S6/S7/S9/S12/S13: 7/7 x 3 drivers PASS.
- QA P2-131q run.ts on pg: passed=82 failed=0 skipped=14 not-run=19 (qa-p2-131q/).
- Suites (suites/SUITES-LOG.txt): tsc 0; cloud-api sqljs 1649/1650 (1 skip); PGlite 1649/1650 (1 skip); Backend c3/c2/131bc/au3/s6 on TCP pg 149/149; contracts exit 0.
