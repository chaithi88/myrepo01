# TASK P2-117b: QA P2-108g F2, the P2-088 race test fails on the 3rd driver leg (test-only fix)

Owner: Backend. Local only. Branch `task/P2-117b-race-test-gseq` from local main `d30e6713`. Evidence: `evidence/test-runs/2026-10-30-P2-117b/SUMMARY.txt`.

- **Cause:** confirmed as in QA's `ROOT-CAUSE.txt`. The module-level `gSeq` is shared across driver legs and was padded to 2 hex digits, so the 3rd leg's first id is 0x100. That makes a 13-char last group, which pg and PGlite reject; sql.js accepts it as TEXT.
- **Fix:** `test/release-commit-race-p2-088.test.ts` only. Ids are now `33333333-3333-4333-8333-0881` followed by an 8-hex counter, with one shared counter so they stay unique across legs. A canonical lower-case uuid guard fails loud if the generator ever emits a non-canonical id. Assertions, rounds and race logic are unchanged, and no product code changed.
- **Before:** both 3-driver orders gave 14/21. The 3rd leg (pg, or PGlite when pg runs first) was 0/7.
- **After:** all 6 leg orders give 21/21 (7/7 per driver per leg), and the default sqljs,pglite run gives 14/14.
- **Other files:** other tests use their own prefixes. `student-once-per-date-p2-115b.test.ts` already used a 4-hex counter; there are no other changes.
