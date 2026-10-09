# TASK-P2-050c: hold/retain detail on dismissal read surfaces (contracts only)

Base: `7b62ac9` (P2-050 Teacher merge). Branch `task/P2-050c-dismissal-hold-detail`. Local only, not pushed, no remotes (D02). Synthetic data only. Docs/contracts only; no product code (cloud-api, apps, database untouched). RG-016 and SEC-004 stay open.

## Surfaces

None of the three were in OpenAPI before. They are added minimally, as cloud-api serves them, and all share one row schema, `DismissalRow`:
- `GET /dismissals?sessionId=&classroomId=` → `listDismissals` → `DismissalListResponse { dismissals: DismissalRow[] }`. Codes: 400 `SESSION_REQUIRED` / `CLASSROOM_REQUIRED`, 403 `CLASSROOM_DENIED`, 404 `SESSION_NOT_FOUND`.
- `GET /sessions/{sessionId}/snapshot` → `getSessionSnapshot` → `SessionSnapshot` (`dismissals: DismissalRow[]`), `If-None-Match`/304. Roles as built (`LIVE_SESSION_READ_ROLES`).
- `GET /sessions/{sessionId}/events` → `streamSessionEvents`, `text/event-stream`. The `x-sse-events` map is `hello` → `SessionEventsHello`, `snapshot` → `SessionSnapshot`, `ping` → `SessionPing`.
- `SessionSnapshot.visits` and `.batches` items are plain objects and are not frozen here.

## DismissalRow hold detail (optional)
- `disposition`: `DismissalHoldDisposition` enum `held` | `retained`
- `reason`: string | null. Operational reason, not a custody narrative (E1). Not authoritative for release; never clears a restriction. No fixed list (open decision).
- `safeDisposition`: string (minLength 1) | null, retained only. Mirrors the cloud-api retain body `safeDisposition`, a required non-blank free string. Backend has no enum, so none is defined.
- `responsibleStaffId`: uuid | null. Held: `held_responsible_staff_id`. Retained: the staff named on the retain action.

Schema rules: held ⇔ `state: held`; retained ⇔ `state: dismissed_other_method`; other states carry none of the four fields; any detail field implies `disposition`; `safeDisposition` is absent or null on held rows. Retain route still absent; `retain_missing_student` still blocked (note on `DismissalRow`).

## Tests
`npm test -w @rideguard/contracts`: exit 0, **90/90** (was 70; +20 for P2-050c).
- Positives: held row with detail, retained row with `safeDisposition`, plain `ready_for_pickup` row with no detail, held row with no detail (today's Backend), held row with null detail, both existing hold-response fixtures as `DismissalRow`, list, snapshot, hello, ping.
- Negatives: `disposition: 'collected'`, `safeDisposition` on held, disposition/state mismatch, detail on a non-held row, reason without disposition, extra custody-narrative field, a snapshot carrying a `collected` row, a list with a retained row in `handed_over`.
- Cross-check: field names parsed from `services/cloud-api/src/services/dismissalService.ts` `toDto` (9 keys) and the hold/retain response keys all exist in `DismissalRow`. Required set equals `toDto`.

## Backend drift (not edited)
- `toDto` serves none of the four fields on any surface. Current rows still validate (fields optional) but lack the detail.
- Hold `reason` is persisted only in `audit_event.reason`. Retain `reason`/`safeDisposition`/`responsibleStaffId` exist only in a concatenated audit string. `held_responsible_staff_id` is stored but not served. Backend must persist and serve them.
- Pre-existing: retain validates `responsibleStaffId` as any active membership at the school, while hold requires a staff role. Not changed by this contract.

## Files
- `packages/contracts/openapi/openapi.yaml`
- `packages/contracts/scripts/validate-schemas.mjs`
- `packages/contracts/fixtures/responses/` (17 new fixtures: `dismissal-row.*`, `dismissal-list.*`, `session-snapshot.*`, `session-events.*`)
- `docs/architecture/RG016_SESSION_CLOSE_AND_RESOLUTIONS.md` (P2-050c section)
- `evidence/handoffs/TASK-P2-050c.md`
