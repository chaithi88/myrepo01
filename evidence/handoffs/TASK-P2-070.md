# TASK-P2-070 (RCC): close-session acknowledgement 500-character cap

- Base: main c4b502d (this includes Architect P2-065a 7ef8ff7, merged as 921e917). The branch started at 86e6093 and was fast-forwarded to c4b502d before any commit. There was no merge commit and no rebase of shared work.
- Branch: task/P2-070-rcc-ack-maxlen (worktree /workspace/rideguard-wt-rcc-p2070), local only, not pushed.
- Impl commit: 313952c. This handoff and the evidence are in the next commit.
- Scope: apps/rcc, RCC tests, and evidence. No services, packages, OpenAPI, or seed edits.

## Contract on main (`packages/contracts/openapi/openapi.yaml` at c4b502d)
- `UnresolvedCaseAcknowledgement` (in `CloseSessionRequest`) and `UnresolvedCaseAcknowledgementRecord`:
  - `reasonForRemainingOpen: { type: string, minLength: 1, maxLength: 500 }`
  - `nextFollowUp: { type: string, minLength: 1, maxLength: 500 }`
- The 422 response on `POST /v1/sessions/{sessionId}/close` says: "`VALIDATION`, including `reasonForRemainingOpen` or `nextFollowUp` over 500 characters (P2-065a; exactly 500 is accepted)". No new named code exists.
- RG016 doc §5 says these fields are capped at 500 the same way as the other reason fields: over 500 is 422 `VALIDATION`, and exactly 500 is accepted.

## What was sent before, and what is sent now
- **Before:** the RCC used fixed-choice selects for both fields (P2-044 lists) and blocked any other value. The contract fields are plain strings, i.e. free text.
- **Now:** the RCC binds to the contract shape. Each field is a single-line `<input type="text">`, not a textarea, with the helper text "Operational note only, no custody details. Up to 500 characters." The text is sent exactly as typed, with no trim and no cut.
- The old lists are kept only as known-good test values.
- Reopen reasons stay fixed-choice (out of scope).

## Limit and counting rule
- The limit is 500 per field (`ACK_TEXT_MAX_LENGTH`), checked independently for each field and each case.
- **Counting rule: Unicode code points** (`Array.from(value).length`).
  - The contract's `maxLength` is JSON Schema maxLength, which counts code points.
  - The server already uses code points for its other 500 caps (`services/cloud-api/src/util/textLimits.ts`).
  - The doc doesn't state a separate rule. So the RCC does not use `String.length`, and an emoji counts as one character.
- **Blocking:** over 500 gives planner code `ACKNOWLEDGEMENT_TOO_LONG` (client-only; it is not a server code). The field shows `aria-invalid`, a live "N / 500" counter, and a message such as "Reason it remains open is 501 characters; the limit is 500. Shorten it to close. Nothing was cut." Close stays disabled, so nothing is sent while any field is over 500.
- **Required rule unchanged:** a blank or whitespace-only field is still `ACKNOWLEDGEMENT_INCOMPLETE`, checked before the length check.
- **No `maxLength` attribute:** the user sees the overflow and the message, and typing never silently stops. No existing pattern required one; the reconciliation id input keeps its own `maxLength={36}`, unchanged.

## Server 422
- **Server code: `VALIDATION`.** The server on c4b502d does **not** enforce the cap yet. `textLimits.ts` says the acknowledgement fields are intentionally not capped, and `sessionService` checks only that they are non-blank. Backend P2-065 is not merged.
- **How the RCC shows a 422:** any 422 is shown through the existing server-code display (`explainSessionError` → "VALIDATION: The request was rejected as invalid. (<server message>)"). No specific code was invented. This is covered by a mocked test.
- **Real-API tests:** there are no 500-accepted or 501→422 cases for these fields, because the server doesn't enforce the cap. Faking them would be wrong. Add them once Backend P2-065 lands.

## Stored records
- The RCC's only display of stored close acknowledgements is the close result line (closure report id and acknowledgement count). The RCC never renders the acknowledgement text.
- That display is unchanged. A mocked test confirms a close response with 650-character records is handled normally, with nothing cut or rejected. No new record display was added.

## Real-API drift fixed (RCC tests only)
Main changed under two existing RCC real-API tests (the server is unchanged by me):
- **p2048c:** P2-059c caps the owner `reason` at 500, so the test now checks that 500 is accepted and that a test-only 501 gets 422 `VALIDATION`. The RCC owner panel still has no client cap (`OWNER_REASON_MAX_LENGTH` null); that is a follow-up.
- **p2048h:** under P2-059a's owner policy, only school_admin and exception_operator are eligible. A classroom_staff-only user is now absent from the list, and the test asserts the RCC doesn't add them.

## Tests
- Total 209, all passing: 32 real-API (p2044 12, p2048c 9, p2048h 11) and 177 mocked.
- New file `src/lib/p2070AckMaxLen.test.tsx` has 9 tests covering:
  - exactly 500 allowed and sent unchanged;
  - 501 in the reason alone, and 501 in the follow-up alone, each blocked with the count and limit;
  - blank still required;
  - code-point counting (500 emoji pass, 501 blocked);
  - padded text sent as typed;
  - the panel has no maxlength attribute and no textarea, keeps the overflow visible, shows the counter and message, disables Close, and sends nothing;
  - correcting a field to 500 sends the full text;
  - a server 422 is shown as VALIDATION in plain words;
  - a stored over-500 record is handled.
- `p2044Routes.test.tsx` is updated for free text (blank still blocked).
- Build and type-check are green. Logs are in `evidence/test-runs/2026-10-15-p2-070-rcc-ack-maxlen/`.

## Confirmations
- Local only: not pushed, no cloud agent, ports 4000/5173 untouched (tests use OS-assigned ports).
- No guardian routes and no guardian-arrival UI. No QR bypass.
- No userOakRcc change. No role switcher, registry, or re-link.
- No narrative field: the acknowledgement fields are single-line operational inputs bound to the contract, capped at 500, with no textarea.
- Close and reopen stay school_admin only. Screens never send exception resolve.
- RG-016 and SEC-004 remain open.

## Follow-ups
- Add real-API 500/501 acknowledgement cases once Backend P2-065 enforces the cap.
- Optionally add a client 500 cap to the owner-assign reason, to match P2-059c.
