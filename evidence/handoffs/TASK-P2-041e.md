# TASK-P2-041e: visit batch codes (contracts only)

Base: main `4e710b3` (Merge P2-042f). Local only, not pushed. Docs/contracts only.

- `POST /batches` 409 now lists `VISIT_ALREADY_BATCHED` (visit already assigned to a batch), as built in `batchService.createBatch`.
- `VISIT_DISASSOCIATED` reworded on create, stage, and authorize-exit to "the visit has a recorded disassociation" (was "no vehicle or family"). Matches Backend P2-042f record-keyed check.
- Not added to lock, handoff, or Enhanced reserve/commit. Handoff and reserve/commit remain a pending Chandra decision.
- Validation script checks `VISIT_ALREADY_BATCHED` on `/batches` 409.
- `npm test -w @rideguard/contracts`: 59/59 pass.

RG-016, SEC-004, D08 stay open.
