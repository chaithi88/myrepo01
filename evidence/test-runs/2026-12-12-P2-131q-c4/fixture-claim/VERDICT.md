# Backend claim: the 2 NF-30 revert failures are a QA fixture defect

**Verdict: confirmed.** Checked from QA code and a QA probe, not from Backend's diagnostic.

## Code (7908990b, tests/acceptance/p2-131q/a8.ts)
- :216 reads the dismissal row (`d.version` = 1 on a fresh provisioned row).
- :217-220 setup mark-absent uses that version and succeeds (200). mark-absent sets `version + 1` (design `docs/architecture/P2-131a_DISPOSITIONS_VISIT_EXIT_BATCH_CLOSE.md:143`: "Effects | `state = absent`, `version + 1`").
- :222 builds the revert body with `expectedVersion: d.version`, the pre-mark-absent value 1. The row is now at 2.
- Contract: revert body `{ expectedVersion, reasonCode }` (openapi.yaml:5737); a stale `expectedVersion` is 409 `VERSION_CONFLICT` in the revert check order (openapi.yaml:5803-5804).

## QA probe (`qa-probe-revert-stale-vs-fresh.txt`, pg 127.0.0.1:55647, 7908990b)
- Stale: before mark-absent version 1; after, row version 2 and mark-absent response version 2. Upper-case revert with expectedVersion 1 → 409 `VERSION_CONFLICT` "expected version 1 but aggregate is at 2"; lower-case same key → 409 `VERSION_CONFLICT`; no idempotency record; audit rows 1 (the setup mark-absent). Same result for upper- and lower-case, so the case of the id is not the cause.
- Fresh (expectedVersion 2 from the mark-absent response): upper-case revert → 200; lower-case same key and body → 200 replay; one idempotency record with lower-case target; audit rows 2.

## Fix (`fixture-fix.diff`)
The revert NF-30 fixture now takes `expectedVersion` from the setup mark-absent response. No assertion changed: status 200, lower-case `idempotency_record.target`, lower-case repeat replays, one record, audit rows 2.
After fix: both revert cells pass (`after-fix/scaffold/run.txt`).

## Same pattern elsewhere?
- a8 window fixture (a8.ts:159-160) re-reads the row after mark-absent and cancel before revert; its setup shows `revert=200/ok`.
- a8 Standard cells read the dismissal row fresh before the request under test (a8.ts:139).
- NF-30 mark-absent and dismiss-other-method cells do no version-bumping setup before the request.
- c3 NF-33 cells: no VERSION_CONFLICT appears in any c3/a8 cell result on 7908990b. The only VERSION_CONFLICT results are the intended stale/concurrency cases (C-STALE-01, C-CONC-01, 10.5.4b), which passed.
No other cell needed a change.
