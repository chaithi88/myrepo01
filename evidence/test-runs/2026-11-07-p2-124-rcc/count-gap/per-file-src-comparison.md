# Unit count gap — per-file evidence (vitest run src)

Throwaway clean worktrees of:
- 501fe3e2 = Merge P2-109f (main base that contained merged P2-118r2)
- b0c8bcd9 = Merge P2-120a (current rebase base)
- 7ba4bf7d = P2-118r2 branch tip (the tip that reported 305)

Command: `cd apps/rcc && npx vitest run src`

| tip | files | passed |
|---|---:|---:|
| 501fe3e2 | 25 | 238 |
| b0c8bcd9 | 25 | 238 |
| 7ba4bf7d | 25 | 238 |

Per-file counts identical across all three tips (no missing files, no lost tests):

| count | file |
|---:|---|
| 12 | `src/api/client.test.ts` |
| 5 | `src/api/sse.test.ts` |
| 5 | `src/api/syntheticAuth.test.ts` |
| 2 | `src/lib/adminSections.test.ts` |
| 6 | `src/lib/auditTrail.test.ts` |
| 8 | `src/lib/c3Actions.test.tsx` |
| 10 | `src/lib/dismissalOutcome.test.ts` |
| 5 | `src/lib/eligibility.test.ts` |
| 7 | `src/lib/exceptionAssign.test.tsx` |
| 5 | `src/lib/exceptionBind.test.ts` |
| 9 | `src/lib/exceptions.test.ts` |
| 8 | `src/lib/freshness.test.ts` |
| 14 | `src/lib/p2044Routes.test.tsx` |
| 33 | `src/lib/p2044bProposals.test.tsx` |
| 24 | `src/lib/p2048cOwnerHandoff.test.tsx` |
| 11 | `src/lib/p2048hEligibleOwners.test.tsx` |
| 9 | `src/lib/p2070AckMaxLen.test.tsx` |
| 2 | `src/lib/p2085rNotAssociated.test.ts` |
| 11 | `src/lib/p2096CompletionVerify.test.tsx` |
| 5 | `src/lib/p2096RemainingStudents.test.tsx` |
| 13 | `src/lib/p2096fStageValidation.test.tsx` |
| 16 | `src/lib/p2118r2Followup.test.tsx` |
| 14 | `src/lib/p2118rAlreadyConsumed.test.tsx` |
| 3 | `src/lib/screenState.test.ts` |
| 1 | `src/lib/workspace.test.ts` |

## Full `npx vitest run` (src + realapi default include)

Same throwaways; this is the command P2-118r2 handoff used for "305":

| tip | files | passed |
|---|---:|---:|
| 501fe3e2 | 34 | 305 |
| b0c8bcd9 | 34 | 305 |
| 7ba4bf7d | 34 | 305 |

## Conclusion

The 257 (P2-124 early `vitest run src`) vs 305 (P2-118r2 `vitest run`) gap is **not lost tests**.
It is different commands / include globs:
- `vitest run src` → 238 unit tests on every clean tip (25 files under `src/`)
- `vitest run` → 305 = 238 src + ~67 realapi tests that vitest also discovers
P2-124 added unit cases under `src/` (new file `p2124ReopenReturnDispositions.test.tsx` etc.), so branch `vitest run src` is 238 + P2-124 additions.
No tests present on 7ba4bf7d are absent from 501fe3e2 or b0c8bcd9 under `src/`.
Nothing restored; nothing was missing from main.
