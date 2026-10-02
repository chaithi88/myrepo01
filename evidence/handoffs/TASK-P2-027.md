# Engineering handoff

Task ID and requirement IDs: **TASK-P2-027** — SEC-010 photo/media URL hardening
Author and reviewer: RG Backend (inventory + fail-closed ingest guard). **Does not close SEC-010.** Independent re-check: RG Security.
Repository branch and commit: `task/P2-027-sec010-media-urls` — parent **`31058fa89190463f1407240c697dc9f8faa7283b`** (`31058fa` Board: queue P2-027). This handoff is on the implementation commit; tip SHA is `git rev-parse HEAD` of that commit.
Specification and contract revisions read: `docs/security/findings.md` SEC-010; `docs/source-package/specs/04_Data_Model_and_API.md` (optional approved photo; MediaObject must not be a public student-photo URL); `specs/05`, `specs/08`, `specs/12`; `docs/security/data-inventory.csv` (`student_photos` = proposed object storage, not implemented); `packages/contracts/openapi/openapi.yaml`; `packages/contracts/commands/observation.schema.json`; `database/schema.sql` `student` + `observation.evidence_pointer`.

## Objective

Inventory photo/media URL producers and consumers on tip `31058fa`. Do not invent a CDN or media API. If a real capability-URL surface exists, gate it (auth, school scope, fail closed, short-lived). If absent, evidence the absence and harden the only write path that could persist a fetchable URL.

## Decision

**SEC-010 stays open** for Security re-check. Severity stays **low**.

Product has **no student photo or media fetch surface**. Specs describe an optional approved photo and a `MediaObject` with access scope; neither is implemented (no table, no column, no route, no signed-URL mint, no object-storage client).

The only related string is observation `evidencePointer`, an opaque synthetic pointer (`sim://lpr/…`, `sim://rfid/…`, `sim://loop/…`, `sim://fixture/…`). It is written on ingest and **not returned** on any read API. Callers could previously store `https://…` in that column. P2-027 **rejects fetchable schemes before write** (`400 EVIDENCE_URL_FORBIDDEN`). That is not a media service.

Security may accept the residual (no media URLs yet; when photos are built they must be auth-gated and school-scoped, not persistent public URLs) or keep SEC-010 open until a real photo surface exists. Backend does not close the finding.

## Inventory (parent `31058fa`)

| Surface | Status | Notes |
|---------|--------|-------|
| Student photo column | **ABSENT** | `student` columns: id, tenant_id, school_id, external_id, display_name, classroom_id, active, created_at, version (`database/schema.sql`, sqlite twin). No photo/media/image/url column. |
| `media_object` / object storage | **ABSENT** | No table in `database/schema.sql` or migrations `0001`–`0008`. No S3/GCS/presign client under `services/` or `packages/`. `OBJECT_STORAGE_BUCKET` is a spec env name only (`specs/18`). |
| HTTP media routes | **ABSENT** | `register.ts` has no `/media`, `/photos`, `/files`, `/objects`, `/uploads`, `/signed-url`. No `@fastify/static`. |
| OpenAPI | **ABSENT** | `packages/contracts/openapi/openapi.yaml` paths are sessions, observations, visits, batches, dismissals, claims, parent, relationships, invitations, imports, pickup-plans, delegations. No photo/media path. |
| Signed / capability URLs | **ABSENT** | No mint of signed media URLs. Claim tokens (`/v1/claims/{claimToken}`) are SEC-014, not photos. |
| Read APIs echoing media | **ABSENT** | Guardian `GET /v1/parent/today`, `GET /v1/pickup-plans`, staff session snapshot: no photo/media/signed/image/avatar/thumbnail/presign/evidencePointer keys and no `http(s)` values (focused test). |
| `evidencePointer` | **EXISTS as opaque text, not a URL** | Ingest body + `observation.evidence_pointer`. Defaults in device-adapters are `sim://…`. Not selected back into API responses (`ObservationReceipt` has no pointer field). |
| App `<img>` | **Brand logo only** | `apps/{teacher-web,parent-web,rcc,delegate-web}` use `src="/rideguard-kit-logo.png"`. Delegate QR is a local `dataUrl` of the presentation QR (SEC-014), not a student photo. |
| Parent-mobile | **ABSENT** | Deep links / API base URL only. No image fetch of student media. |

### Not a media URL

- `sim://` evidence pointers (simulator opaque refs).
- `http://127.0.0.1:4000` API base URLs in clients.
- Static kit logo.

## What changed

`services/cloud-api/src/services/visitService.ts` — `assertOpaqueEvidencePointer` inside `assertObservationShape` (also covers batch ingest, which calls `ingestObservation`):

- Allow null, blank, and opaque refs including `sim://…`.
- Reject `http:`, `https:`, `data:`, `blob:`, and protocol-relative `//…` with **400 `EVIDENCE_URL_FORBIDDEN`** before session write.
- Accepted `sim://` pointers are still stored and still **not** echoed on the 202 receipt.

No new routes. No CDN. No schema migration. Domain and device-adapters source unchanged (dist rebuilt locally for tests; `dist/` gitignored).

## Tests

| Suite | Result |
|-------|--------|
| `services/cloud-api/test/media-url-sec010-p2-027.test.ts` | **5/5** — no media routes; no photo column / media tables; today+plans+snapshot leak-free; five fetchable pointers rejected and not stored; `sim://` accepted and not echoed |
| `npm test` `@rideguard/cloud-api` | **136/136** |
| `npm test` `@rideguard/domain` | **24/24** (unchanged) |
| `npm test` `@rideguard/device-adapters` | **19/19** (unchanged) |
| `npm run typecheck -w @rideguard/cloud-api` | pass |

Artifact: `evidence/test-runs/2026-10-02-p2-027-sec010/media-url-sec010-p2-027.txt`.

Cross-school media denial is **N/A**: there is no media resource to fetch. Existing school scope on observation ingest (`getSessionScoped`) is unchanged. When a photo API is added it must fail closed cross-school; this task does not invent that API.

## Explicit non-touches

| Item | After this task |
|------|-----------------|
| SEC-010 | **Open** — awaiting Security re-check. Not closed, not downgraded. |
| SEC-004 | **Untouched** |
| OIDC / RG-016 | **Untouched** |
| G1 / production / remotes | **Not claimed** |

## Claims / non-claims

- Local synthetic only. Signed-synthetic Bearer as on tip.
- **Not** a photo service, signed-URL issuer, or CDN.
- **Not** FERPA/COPPA. **Not** G1, live-school, or production.
- **Not** closing SEC-010.
