# TASK-P2-065a — close-session acknowledgement 500-char cap (contracts)

- Branch: `task/P2-065a-close-reason-cap` (local only, not pushed)
- Base: main `86e6093`
- Authority: Chandra-approved (relayed by RG Coordinator), local synthetic only. RG-016 / SEC-004 stay open.

## Changes
- OpenAPI: `maxLength: 500` on `reasonForRemainingOpen` and `nextFollowUp` in
  `UnresolvedCaseAcknowledgement` (used by `CloseSessionRequest`) and the
  `UnresolvedCaseAcknowledgementRecord`. `POST /v1/sessions/{sessionId}/close`
  422 now documents: over 500 → 422 `VALIDATION`; exactly 500 accepted. No new codes.
- RG016 doc: 500-cap surface list now includes the close-session acknowledgement fields (was "open question").
- Fixtures: `close-session-request.ack-500.json` (pass),
  `close-session-request.ack-reason-501.invalid.json`, `close-session-request.ack-follow-up-501.invalid.json` (reject).
- Validator: new P2-065a check (schema maxLength, fixtures, 422 text).
- Validator fix: P2-048i server cross-check regex made whitespace-tolerant. It failed on main
  `86e6093` because Backend reformatted `new ApiError(\n 422,\n 'OWNER_NOT_STAFF'` over lines;
  codes are unchanged (OWNER_NOT_STAFF / REVIEWER_NOT_QUALIFIED).

## Evidence
`npm test -w @rideguard/contracts` → passed=134 failed=0 (main was 132/1 from the regex drift above).

## Backend/RCC
Enforce 422 `VALIDATION` server-side when either field exceeds 500 characters; RCC may add a counter.
