# TASK-P2-059b (+ P2-059c add-on) — Backend server implementation

- Branch: `task/P2-059b-owner-reserve-rules` (local only; no push, no remotes)
- Parent: main `d8b6d12f000552b347f8649f10e6ad17c65779f0`
- P2-059c contracts merge (ancestor): `eb251bee023af8ea3a42dc19194c6dd459a1f16a`
- Earlier tip that was superseded for rebase target: `9ee8cb4` (do not use)
- Scope: cloud-api + schema/migration + related tests. No demo restart, no live migration, no push.
- RG-016 open, SEC-004 open.

## Part A — P2-059a (server)

Owner route: eligibility `school_admin` | `exception_operator` only (`OWNER_NOT_ELIGIBLE`); after version check order `ALREADY_RESOLVED`, `SESSION_CLOSED`, `OWNER_NOT_ELIGIBLE`, `OWNER_UNCHANGED`. Create-time owner uses the same narrowed rule (`OWNER_NOT_STAFF` path unchanged aside from eligibility). Enhanced reserve: `visitId` required (`VISIT_REQUIRED`); visit in school/session; `visit_student`; dismissal.visit_id match when set; `VISIT_DISASSOCIATED` when disassociated. Commit: `RESERVATION_VISIT_MISSING` when reservation has no visit. confirm-physical-handoff: `VISIT_DISASSOCIATED`, writes nothing, no auto-hold.

## Part B — P2-059c six rules (server)

1. Family match fail-closed via additive `visit_party` (guardian XOR delegation). No vehicle/family_id. QR validate writes c2 (delegation party). Missing party → 409 `VISIT_MISMATCH`.
2. 409 `DELEGATION_DATE_MISMATCH` when delegation.school_date ≠ session.school_date (reserve + commit). PG Date normalized via `schoolDateOnly`.
3. `GET .../eligible-owners` → 200 `[]` when case resolved or session closed (reopened ≠ closed).
4. Any ownership change (including first assign) invalidates secondary approvals → resolve `SECONDARY_APPROVAL_STALE`.
5. maxLength 500 Unicode code points on listed reason / retain `safeDisposition` surfaces → 422 `VALIDATION`. Close-session acknowledgements (`reasonForRemainingOpen`, `nextFollowUp`) intentionally not capped.
6. Former-owner / past-owner approval separation unchanged (P2-048d).

## Migration

- `database/migrations/0016_p2_059c_visit_party.sql` (also wired in `pglite-store.ts`)
- Schemas: `database/schema.sql`, `database/sqlite/schema.sqlite.sql`

## Frozen codes (no provisional)

| Code | Status | Where |
|------|--------|--------|
| OWNER_NOT_ELIGIBLE | 422 | owner assign / eligibility |
| OWNER_NOT_STAFF | 422 | create exception (narrowed roles) |
| ALREADY_RESOLVED | 409 | owner assign |
| SESSION_CLOSED | 409 | owner assign |
| OWNER_UNCHANGED | 409 | owner assign |
| SECONDARY_APPROVAL_STALE | 409 | resolve after ownership invalidation |
| VISIT_REQUIRED | 422 | reserve-release |
| VISIT_MISMATCH | 409 | reserve/commit family match (and dismissal visit mismatch) |
| RESERVATION_VISIT_MISSING | 409 | commit-consumption |
| VISIT_DISASSOCIATED | 409 | confirm-physical-handoff (+ existing handoff paths) |
| DELEGATION_DATE_MISMATCH | 409 | reserve/commit |
| VALIDATION | 422 | reason/safeDisposition over 500 code points |

## Capped routes (500 code points)

| Surface | Field(s) |
|---------|----------|
| POST /v1/sessions/{id}/reopen | reason |
| POST /v1/visits/{id}/resolve | reason |
| POST /v1/dismissals/{id}/hold | reason |
| POST /v1/dismissals/{id}/retain | reason, safeDisposition |
| POST /v1/delegations/{id}/revoke | reason |
| POST /v1/guardian-invitations/... decide | reason |
| POST /v1/pickup-plans/... change-request create/decide/cancel | reason |
| POST /v1/exceptions (create) | reason |
| POST /v1/exceptions/{id}/resolve | reason |
| POST /v1/exceptions/{id}/owner | reason |
| POST /v1/exceptions/{id}/membership (assignMembership) | reason |

Not capped: session close acknowledgement `reasonForRemainingOpen` / `nextFollowUp`.

## Client breakage (fail-closed)

- Enhanced reserve/commit without a prior QR validate (no `visit_party` row) → 409 `VISIT_MISMATCH` ("No arriving party recorded...").
- Omitting `visitId` on reserve → 422 `VISIT_REQUIRED` (teacher-web integration-live denial expectation updated from `MODE_NOT_ENHANCED`).
- Clients sending reason/safeDisposition over 500 code points → 422 `VALIDATION`.
- Clients expecting approvals to survive first assignment or reassignment → `SECONDARY_APPROVAL_STALE` on resolve.
- Clients expecting eligible-owners on resolved/closed → now `[]` (200), not a populated list / not 409.

## Tests

- New: `services/cloud-api/test/owner-reserve-rules-p2-059b.test.ts` — 14/14 sql.js + 14/14 pglite
- Full cloud-api: 496/496 both drivers
- Related suites: 114/114
- Pre-fix on base d8b6d12: 1/14 (util control only)
- tsc: clean

## Commits

- Impl (Part A+B): `073eddc36bbfb4a0d95fb3c9deb6c7869995f28c` — product A and B share assertEnhancedVisitBinding / assignExceptionOwner, so one green impl commit (no red intermediate).
- Evidence/handoff: this commit (branch tip after impl).

## Out of scope / open

- No push, merge, demo restart, or live migration
- TCP pg driver not re-run here
- RG-016, SEC-004 remain open
