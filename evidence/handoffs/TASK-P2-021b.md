# Engineering handoff

Task ID and requirement IDs: **TASK-P2-021b** — SEC-008 remediation: staff live-read role gate on session SSE/events + snapshot (LOCAL only)
Author and reviewer: RG Backend (implementer); reviewer: RG Security (re-check required before any SEC-008 close)
Repository branch and commit: `task/P2-021b-sse-live-read-roles` — implementation **`79b56894eedf66f06e191d00516e835023d95c66`** (`79b5689`); parent main tip **`eea543972c8482d8eb416be1dd67dfd111ae84ee`** (`eea5439`); branch tip: `evidence/test-runs/2026-09-25-p2-021b-sse-live-read-roles/tip-sha.txt`
Worktree: `/workspace/rideguard-wt-backend-p2021b` (local only; no remotes/push)
Specification and contract revisions read: `docs/security/findings.md` SEC-008; `docs/security/findings/SEC-008.md`; `docs/security/ROLE_PERMISSIONS.md`; `docs/security/access-matrix.csv`; P2-021a handoff; `services/cloud-api/src/auth/roles.ts` / `actor.ts`; `routes/register.ts`; `sessionEventsService.ts`; `snapshotService.ts`; `test/live-freshness-w1-017.test.ts`

## Objective

Fail-closed staff live-read role gate on schoolwide live session aggregate surfaces so **guardian** (and device_adapter) cannot open SSE/snapshot schoolwide data. Cross-school remain 404. Do **not** close SEC-008. Export/workers deferred (P2-021c/d).

## What is implemented

### Role set — `LIVE_SESSION_READ_ROLES`
Defined in `services/cloud-api/src/auth/roles.ts` (matrix-aligned staff live-board ops):

| Included | Excluded |
|----------|----------|
| `school_admin`, `rcc_operator`, `classroom_staff`, `pickup_staff`, `enhanced_verifier`, `exception_operator` | `guardian`, `device_adapter` |

### Gates
1. **Route (mandatory):** `requireRole(actor, LIVE_SESSION_READ_ROLES)` immediately after `resolveActor` on:
   - `GET /v1/sessions/:sessionId/events` (SSE)
   - `GET /v1/sessions/:sessionId/snapshot`
2. **Defense in depth:** same `requireRole` at start of `getSessionSnapshot` and `openSessionEventStream` (covers non-route callers).

### Behavior
| Actor | Surface | Result |
|-------|---------|--------|
| Oak guardian Avery | events + snapshot | **403** `ROLE_DENIED` — no SSE body / no schoolwide aggregate |
| Oak RCC | events + snapshot | **200** — stream opens / snapshot OK |
| Pine RCC + Pine school on Oak session | events + snapshot | **404** `SESSION_NOT_FOUND` (regression) |

## Tests
- New: `services/cloud-api/test/sse-live-read-roles-p2-021b.test.ts` — **6/6**
- Regression: `test/live-freshness-w1-017.test.ts` — **4/4**
- `npm test`: domain **24** + device-adapters **19** + cloud-api **129** — all pass
- `npm run typecheck -w @rideguard/cloud-api` — PASS
- Auth: signed-synthetic Bearer (P2-018); Standard mode; synthetic fixture only

## Files changed
- `services/cloud-api/src/auth/roles.ts` — `LIVE_SESSION_READ_ROLES`
- `services/cloud-api/src/routes/register.ts` — route gates
- `services/cloud-api/src/services/snapshotService.ts` — defense in depth
- `services/cloud-api/src/services/sessionEventsService.ts` — defense in depth
- `services/cloud-api/test/sse-live-read-roles-p2-021b.test.ts` — focused tests
- `docs/security/findings.md` / `docs/security/findings/SEC-008.md` — note remediation awaiting Security re-check (**SEC-008 still OPEN**)
- `evidence/test-runs/2026-09-25-p2-021b-sse-live-read-roles/`
- `evidence/handoffs/TASK-P2-021b.md`

## Explicit non-claims / residuals
- **Does not close SEC-008** — awaiting independent Security re-check of subscription slice.
- **Not** G1 / live-school / production.
- **Does not** remediate or claim **SEC-004**.
- **P2-021c** (export when built) and **P2-021d** (async workers when landed) **deferred**.
- WebSocket still absent (SSE is live channel); future WS must match school+role rules.
- SEC-015 / SEC-016 untouched.

## How to verify
See `evidence/test-runs/2026-09-25-p2-021b-sse-live-read-roles/COMMANDS.md`.

```bash
cd /workspace/rideguard-wt-backend-p2021b
npm test
npm run typecheck -w @rideguard/cloud-api
cd services/cloud-api && node --import tsx --test test/sse-live-read-roles-p2-021b.test.ts
```
