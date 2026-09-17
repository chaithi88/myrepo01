# Engineering handoff

Task ID and requirement IDs: **TASK-W1-006 / RG-006 follow-on + Edge ingest wiring (RG-007 consumer) + Enhanced verification write (PRD-003 path for M1)** — INV-04/05 exercised; **RG-011 not expanded**
Author and reviewer: RG Backend (implementer); reviewer: RG Coordinator
Repository branch and commit: `task/W1-006-backend-observations-enhanced-write` — implementation `fb7763d3cb19b823c56729ef27f91eef6e730959`
Specification and contract revisions read: `packages/contracts/commands/observation.schema.json`, OpenAPI `/observations` + `/visits/{visitId}/driver-verifications`, Edge `NormalizedObservation` (`packages/device-adapters/src/types.ts`), fixtures under `tests/device-fixtures/`, `database/schema.sql`, W1-001 handoff

## What is implemented
- Edge-aligned `POST /v1/observations` accepting NormalizedObservation field names (`observationType`, `credentialRef`, `plateNormalized`, `plateJurisdiction`, `quality`, `evidencePointer`, `simulationMode`, `receivedAt`, optional `loopOccupied`).
- **sessionId required** via JSON body **or** `X-Session-Id` header — Edge host must supply school-scoped session binding.
- Persist simulation/quality/evidence/jurisdiction/loop metadata; school-scoped; no bay fields; synthetic only; receipts labeled **SIMULATED**.
- Plate/credential match against seeded vehicles/`rfid_credential` → create/link visit (`detected` or `needs_resolution`). **Plate/RFID is NOT driver authorization.**
- RFID vs LPR mismatch within lane/window → `associationConflict: true`, visit forced to `needs_resolution`, `autoAuthorize: false` (no release from observation alone).
- Idempotency: duplicate `deviceId+deviceSequence` → same `receiptId`, `duplicate: true`.
- `POST /v1/observations/batch` + Backend fixture replay helper (`fixtureReplay.ts`) mapping Edge fixture events (skips signal/feedback).
- **Enhanced verification WRITE**: `POST /v1/visits/:visitId/driver-verifications` (Enhanced-only; Standard → 403 `ENHANCED_ONLY`). Enables M1 Enhanced handoff when paired with authorized_driver. **Not** RG-011.

## Files changed
- `services/cloud-api/src/services/visitService.ts` — Edge ingest + batch
- `services/cloud-api/src/services/verificationService.ts` — Enhanced verification write
- `services/cloud-api/src/util/fixtureReplay.ts` — Edge fixture → ingest mapper
- `services/cloud-api/src/routes/register.ts` — routes
- `services/cloud-api/src/db/ids.ts`, `seed.ts` — RFID credentials for Oak
- `services/cloud-api/test/observations-w1-006.test.ts`
- `services/cloud-api/README.md`
- `database/sqlite/schema.sqlite.sql`, `database/schema.sql`, `database/migrations/0002_w1_006_observation_metadata.sql`
- `evidence/handoffs/TASK-W1-006.md`, `evidence/test-runs/2026-09-17-w1-006-obs-enhanced/`

## Interfaces and migrations
- HTTP: `POST /v1/observations`, `POST /v1/observations/batch`, `POST /v1/visits/:visitId/driver-verifications`
- Headers: `Authorization`, `X-School-Id`, `Idempotency-Key`; observations also accept `X-Session-Id`
- Additive observation columns + `rfid_credential` on SQLite; Postgres ALTER in `0002_w1_006_observation_metadata.sql` (L01 apply later)

## How Edge host should supply sessionId
1. Prefer JSON `sessionId` on each observation (or batch envelope).
2. Or set `X-Session-Id: <uuid>` on the request (same school as `X-School-Id`).
3. Missing both → `400 SESSION_REQUIRED`.

## Exact verification commands
```bash
cd /workspace/rideguard-wt-backend
npm install
npm test
# equivalent: npm test -w @rideguard/domain && npm test -w @rideguard/device-adapters && npm test -w @rideguard/cloud-api
```

## Observed pass fail blocked or not run results
- Domain: **17 pass / 0 fail**
- Device-adapters (incl. Edge fixtures): **15 pass / 0 fail**
- Cloud-api: **19 pass / 0 fail** (11 prior + 8 W1-006: match, RFID, duplicate, cross-school, fixture replay, conflict no-auto-auth, Enhanced write+handoff / Standard deny, session required)
- Postgres live apply of 0002: **not run** (L01)

## Screenshots logs and test artifacts
- `evidence/test-runs/2026-09-17-w1-006-obs-enhanced/npm-test.txt`
- `evidence/test-runs/2026-09-17-w1-006-obs-enhanced/SUMMARY.txt`

## Negative case and side-effect evidence
- Cross-school observation (Pine actor + Oak session) → 404 `SESSION_NOT_FOUND`
- Duplicate device sequence → `duplicate: true`, same receipt
- RFID/LPR mismatch fixture → `associationConflict`, no `release_commit_id`
- Standard mode verification write → 403 `ENHANCED_ONLY`
- Missing sessionId → 400 `SESSION_REQUIRED`
- Bay fields still rejected (prior)

## Security privacy and operational implications
- Synthetic IDs only; SIMULATED label on ingest receipts
- Observation never auto-authorizes release / driver identity
- Signal actuation still proposed-only / Edge-owned

## Known limitations and unresolved decisions
- L01 Postgres/Docker still open
- Edge host still does not POST to cloud-api (in-memory pipeline); Backend provides ingest + fixture replay for M1 demo wiring
- **RG-011** delegation/QR consume protocol **not** implemented
- OIDC / SSE still absent

## Rollback and compatibility
- Disposable SQLite; additive migration 0002; no production deploy

## Next owner and concrete next task
- **RG Edge**: wire EdgeHost flush → `POST /v1/observations` (or batch) with session header
- **RG RCC / Teacher**: consume visits from observation-driven queue; Enhanced verifier UI against verification write
- Optional Backend: Postgres adapter when L01 resolved

## Readiness stage
**implemented** (local simulated persistence + Enhanced verification write) — **not** production-ready / not field-tested; **RG-011 not expanded**
