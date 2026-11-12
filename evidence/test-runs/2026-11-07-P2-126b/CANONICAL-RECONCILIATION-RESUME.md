# Canonical reconciliation — Nov 12 resume

The original 121/0 official claim is **supported**, not retracted.

Preserved originals (unchanged):
- Complete initial Nov 7 16:53:16–16:53:32 CT: exit 1, 121 tests, 115 passed / 6 failed. Real initial failures; reporting defect was missing attempt authority, not invented counts. See CANONICAL-RECONCILIATION.md and CANONICAL-AUDIT.json.
- Complete official Nov 7 after fixture/provenance pin (actual migrate.mjs CLI, committed QA tree): exit 0, 121/0. Evidence: canonical-official.log and canonical-official/.

Nov 12 resume confirmation on a new throwaway cluster (127.0.0.1:55712, PostgreSQL 18.4, actual migrate.mjs including 0019, no fallback):
- canonical-official-resume, 2026-11-12T17:04:32.237194-06:00 to 2026-11-12T17:04:44.228540-06:00, exit 0, 121 passed / 0 failed / 0 skipped. Product a2227ecb. See canonical-official-resume.log.

Authoritative current result for the complete official canonical TCP suite: **121 passed / 0 failed**, independently confirmed on two complete official runs (Nov 7 and Nov 12). The initial 115/6 remains preserved historical evidence and is not overwritten.
