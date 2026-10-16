# TASK-P2-065 — close-session acknowledgement 500 code-point cap

- **Base:** main `86ee2ca24f6c7b8671392647984845944b234cb5` (contains P2-065a contracts, merge `921e917`). Impl: `7936508cb1162e5bf43f013f6764e3a63772248b`. Branch `task/P2-065-066-session-validation`. Local only.
- No migration, schema, seed or new code. RG-016 / SEC-004 open. No guardian-arrival work.

## Route
POST /v1/sessions/{sessionId}/close is the only route that writes these fields. Reopen only reads the stored report.

## Change
`sessionService.parseAcknowledgements`: after the unchanged required/non-blank checks, `assertRequestTextMaxLength` (P2-059c textLimits, `Array.from` code points) runs on `reasonForRemainingOpen` and `nextFollowUp`. Exactly 500 is accepted; 501 → 422 `VALIDATION` naming the field. There is no truncation, and it runs before any DB read or write. The textLimits comment is updated.

## Contract alignment
Aligned to P2-065a (on main): OpenAPI `maxLength: 500` on both fields in `UnresolvedCaseAcknowledgement` and `UnresolvedCaseAcknowledgementRecord`, 422 `VALIDATION`. The field names, limit and code match. JSON Schema maxLength counts code points, which matches the server. **No contract gap.** `npm test -w @rideguard/contracts` exit 0 (`contracts-test.txt`).

## Tests
`test/close-ack-cap-p2-065.test.ts`, 7 per driver:
- 501 ASCII and 501 emoji for each field → 422 with nothing written (session, report, audit, outbox, idempotency).
- 500 emoji (1000 UTF-16 units) plus 500 ASCII → 200, stored untruncated.
- Required-field rules unchanged.
- A pre-cap 2000-char report row seeded directly still reads back through reopen, unchanged.

| Run | sql.js | PGlite |
|---|---|---|
| New test pre-fix on `86e6093` | 4 fail / 7 | 4 fail / 7 (8 of 14 total) |
| Full cloud-api `npm test` | 591/591 | 591/591 |
| `tsc --noEmit` | exit 0 | |

The full runs ran at `597ce80` (on `c4b502d`). The rebase onto `86ee2ca24f6c7b8671392647984845944b234cb5` changed nothing under services/, packages/ or database/.
Observation (not changed): the close UPDATE in closeSessionInTransaction uses a version read-back, not a row-count check (same pattern as P2-061 NEW-4). It is a candidate follow-up.
