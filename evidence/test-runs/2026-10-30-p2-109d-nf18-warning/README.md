# P2-109d — NF-18 demo warning (docs only, 2026-10-30, Coordinator 4:10 PM CT)

There was no restart, and neither the running demo nor `/workspace/rideguard-wt-devops-p2109c-serve` was touched. Branch `task/P2-109d-nf18-warning` is based on main 62a14fdf, which already contains the P2-109c evidence.

- **Warning:** at the top of all three DEMO_SCRIPTs (P2-109, P2-109b, P2-109c) and at the top of runbook §7b. The P2-109 and P2-109b scripts also point to the P2-109c script.
  - Label: "Open / start session" (`apps/rcc/src/App.tsx:53`), exactly as the Coordinator quoted it.
  - Routes: `POST /v1/sessions` (create) and `POST /v1/sessions/:sessionId/start` (`services/cloud-api/src/routes/register.ts:157`, `:188`); reopen is `:250`.
  - Reason: NF-18 is open (High), with the Backend fix P2-115b pending.
- **Audit (`audit.log`):** no scripted step, live or copy, creates, starts or reopens a session.
  - The only `/v1/sessions` use is the read-only `GET /v1/sessions/bbbb…201/snapshot`.
  - Every write step uses the existing session bbbb…201, through `POST /v1/visits` and reserve-release bodies.
  - The copy rehearsals got their sessions from `pg_restore` of the demo dumps, not by creating them, so there is no copy-only session-create step to report.
- **Live (read-only psql):** bbbb…201 is active (2026-09-25, ENHANCED_SECURITY). 54860825… is closed (2026-10-09, STANDARD). There is one active session.
- **Note:** RCC's button creates a session for *today's* school date. The API accepts any `schoolDate`, including 2026-09-25, which is what would create a same-date duplicate of bbbb…201.
