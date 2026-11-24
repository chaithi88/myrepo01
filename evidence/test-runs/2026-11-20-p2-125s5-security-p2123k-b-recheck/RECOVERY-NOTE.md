# P2-125s5 k-b recovery note (Mon 2026-11-23 20:34 CST)

Work stopped Fri 2026-11-20 ~04:31 CST (usage outage). Resumed Mon 2026-11-23 20:31 CST. Target a6827d11 (local main, unchanged since); control 6de37649.

Recovered state at resume (uncommitted on 5a184993):
- VALID, kept as-is: `mutants/` (C10 mutants K0-K4, KL; summary has "# done 04:31:20 CST" and "restored: 0 changes"; every log has a node:test totals block), `static/static-checks-kb.txt` (complete), `static/diffstat-6de37649-a6827d11.txt` (NB: this diffstat was taken worktree-vs-a6827d11, so it also lists our own evidence/tests; the product-only list is in static-checks-kb.txt and is re-recorded in static/ at resume).
- INVALID (interrupted, no log retained): two pg runs of `p2-125s5-au3.test.mts` on Nov 20 04:29:00 and 04:29:47 CST (guard lines in the k-a pg-guard.jsonl, dbs rg_sec_p2125s2_29a1c0c6..., rg_sec_p2125s2_a88e175d...). No results are claimed from them; AU-3 is rerun cleanly on 3 drivers.
- `fixed/`, `control/`, `suites/` were empty at resume: all those legs run fresh.
- `p2-125s5-au3.test.mts` had an uncommitted edit (import guardian lookup lower(email); C leg reworked to "audit row iff state changed" + NF-26 candidate check). Committed as the version used for every k-b leg.
- The k-a throwaway pg (/tmp/pg-p2125s5-r, port 55896) was found still running (postmaster.pid Nov 20 03:58). It is torn down now (logs into the k-a dir); a fresh k-b cluster (/tmp/pg-p2125s5-kb, port 55896) is started for k-b legs.
