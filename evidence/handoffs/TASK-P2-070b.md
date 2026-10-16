# TASK-P2-070b (RCC): real-API cases for the close-session acknowledgement 500-character cap

- Base: main 10aacbb. It contains Backend P2-065 (42c921b, branch task/P2-065-066-session-validation), so the server now enforces the cap.
- Branch: task/P2-070b-rcc-ack-maxlen-realapi (worktree /workspace/rideguard-wt-rcc-p2070b), local only, not pushed.
- Scope: one new RCC real-API test file plus this handoff and the test evidence. No app source, services, packages, OpenAPI, or seed edits.

## Why
P2-070 left a follow-up: add real-API 500-accepted and 501-rejected cases for `reasonForRemainingOpen` and `nextFollowUp` once Backend P2-065 enforces the cap. Before this task no RCC real-API test covered either field's limit (only p2044 sent short fixed-choice values), so the cases were still missing.

## New file: `apps/rcc/realapi/p2070b.realapi.test.ts` (7 tests)
In-process cloud-api (buildApp, in-memory sql.js, synthetic seed) on 127.0.0.1 with an OS-assigned port. Each case uses a fresh started STANDARD session with one owned, unresolved case, so close needs exactly one acknowledgement.
- Harness: port is not 4000 or 5173; userOakRcc keeps rcc_operator and has no school_admin or exception_operator; `ACK_TEXT_MAX_LENGTH` is 500.
- Exactly 500 ASCII characters in both fields: the RCC planner sends the text unchanged, the server returns 200 closed, and the response and the stored `report_json` hold the full text. The case stays unresolved.
- Exactly 500 emoji in both fields (1000 UTF-16 units): planned, sent, accepted, and stored unchanged. This confirms the RCC and server both count code points.
- For each field, with 501 ASCII and with 501 emoji (4 tests):
  - the RCC planner blocks with `ACKNOWLEDGEMENT_TOO_LONG` and "501 characters; the limit is 500", so the UI sends nothing;
  - a test-only raw `CloudApiClient.request` POST to `/v1/sessions/{id}/close` with that body gets 422 `VALIDATION`, the server message names the field, and `explainSessionError` shows it as `VALIDATION: ...`;
  - nothing is written: the session is not closed, its version is unchanged, and there is no `session_closure_report` row;
  - correcting the field to exactly 500 then closes through the normal RCC planner and client.

## Tests
- `tsc --noEmit` clean; `npm run build -w @rideguard/rcc` green.
- `npm test -w @rideguard/rcc`: 23 files, 216 passed (39 real-API, 177 mocked).
- Real-API suite alone: 4 files, 39 passed (p2044 12, p2048c 9, p2048h 11, p2070b 7).
- Logs: `evidence/test-runs/2026-10-15-p2-070b-rcc-ack-maxlen-realapi/`.

## Confirmations
- Local only: not pushed, ports 4000/5173 untouched (tests use OS-assigned ports).
- Only apps/rcc (test file), RCC tests, and evidence changed.
- No guardian routes and no guardian-arrival UI. No userOakRcc change; test-local identities only.
- Server guards stay authoritative; the raw 501 calls are test-only and the RCC UI never sends them.
- RG-016 and SEC-004 remain open.

## Follow-ups (unchanged from P2-070)
- Optionally add a client 500 cap to the owner-assign reason, to match P2-059c.
