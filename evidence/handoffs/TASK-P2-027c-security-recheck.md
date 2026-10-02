# Engineering handoff

Task ID and requirement IDs: **TASK-P2-027c** — independent Security re-check of **SEC-010** photo/media URL hardening after Backend P2-027
Author and reviewer: RG Security (independent of implementer RG Backend)
Repository branch and commit: `task/P2-027c-sec010-recheck` — docs/evidence on this Security branch; audited tip **`71e9f87f1e1bc6798cf00ee5a34f769abff934a4`** (`71e9f87`); merge **`2139550`** and impl **`771d269`** are ancestors
Worktree: `/workspace/rideguard-wt-security-p2027c` (local only; no push)
Specification and contract revisions read: Coordinator assignment P2-027c; `evidence/handoffs/TASK-P2-027.md`; `evidence/test-runs/2026-10-02-p2-027-sec010/`; `docs/security/findings.md` SEC-010; `database/schema.sql` and sqlite twin; `packages/contracts/openapi/openapi.yaml`; `services/cloud-api/src/routes/register.ts`; `services/cloud-api/src/services/visitService.ts` (`assertOpaqueEvidencePointer`); `services/cloud-api/test/media-url-sec010-p2-027.test.ts`

## Objective

Independently re-verify the Backend claim. Do not rubber-stamp the handoff. Decide **CLOSE vs KEEP OPEN** for SEC-010. Do not downgrade severity. Do not touch SEC-004. Synthetic/local only. No networked, live-school, or production claim.

## Decision

| Item | Decision |
|------|----------|
| **SEC-010** | **CLOSE** with accepted residuals (written below) |
| **SEC-004** | **untouched** (file sha256 `4b9d111b78489b42ec871a6b4d41017569db19c6cb8766bf123b73d9734e5a8c`) |

Severity was **not** downgraded. The close is on evidence that there is no student photo/media fetch surface and that the only observation-pointer write path rejects fetchable URL schemes before write.

## Verification table

| # | Control | Evidence | Result |
|---|---------|----------|--------|
| 1 | No student photo/media/object fetch routes | `register.ts` 50 route literals; OpenAPI 40 paths; runtime `printRoutes`; no `@fastify/static` | **PASS** |
| 2 | No student photo column or `media_object` / `student_photo` table | pg `schema.sql`, sqlite schema, live `PRAGMA table_info(student)` | **PASS** |
| 3 | App images are not student photos | brand `src="/rideguard-kit-logo.png"` only; delegate QR is a local presentation `dataUrl` | **PASS** |
| 4 | Fetchable `http`/`https`/`data:`/`blob:`/protocol-relative pointers rejected `400 EVIDENCE_URL_FORBIDDEN`, not stored, not echoed | Probe 11 variants (case + trim + newline) plus Backend suite's five; error body has code/message/requestId only | **PASS** |
| 5 | Batch ingest uses the same guard | `ingestObservationBatch` calls `ingestObservation`; probe single-item batch `https://` → 400, row not stored, URL not echoed | **PASS** |
| 6 | `sim://` accepted and not echoed | 202 receipt and later snapshot / parent today omit the pointer; row stores `sim://lpr/…` | **PASS** |
| 7 | Read APIs do not leak media URLs | guardian today, pickup plans, staff snapshot: no photo/media/evidencePointer keys and no fetchable or `sim://` string values | **PASS** |
| 8 | SEC-004 untouched | sha256 of `docs/security/findings/SEC-004.md` unchanged | **CONFIRMED** |

`evidence_pointer` is written in `visitService` and is not selected by any cloud-api read path.

## Independent test re-run

| Step | Result |
|------|--------|
| tip `71e9f87`; `2139550` and `771d269` ancestors | **CONFIRMED** |
| independent probe `sec010-recheck-probe.ts` | **10/10 PASS** |
| `node --import tsx --test services/cloud-api/test/media-url-sec010-p2-027.test.ts` | **5 pass / 0 fail** |
| object-storage / CDN / live school | **not run** (no client in tree) |

Artifacts: `evidence/test-runs/2026-10-02-p2-027c-security-recheck/`, `docs/security/evidence/p2-027c-sec010-recheck/`

## Accepted residuals (do not reopen this local close)

| Residual | Why accepted | What reopens SEC-010 |
|----------|----------------|----------------------|
| No photo/media product exists yet | The capability-URL leak needs a fetchable photo surface. Specs still describe an optional approved photo and MediaObject; neither is implemented | A photo/media route, student photo column, object store, or signed/capability URL is added without auth, school scope, and short-lived (non-persistent public) access |
| Guard is trim + scheme-prefix only (`https?:`, `data:`, `blob:`, `//`) | Probe: a zero-width prefix before `https:` returns **202 and is stored**; `file:///tmp/student.jpg` is stored. Neither value is echoed on the receipt or snapshot. Nothing in the tree fetches `evidencePointer` | Any consumer renders or fetches `evidencePointer` (or a broader URL parser treats the column as a URL) |
| `rawPayload` is copied into `observation.metadata_json` without a scheme check | Probe stored `https://cdn.example/raw-payload.jpg` there. No cloud-api read selects `metadata_json` | Observation metadata is returned, exported, or logged to a client |
| OpenAPI / command schema still type `evidencePointer` as a free string | Enforcement is the service guard on both single and batch ingest, which is the only write path | A second write path appears that skips `assertOpaqueEvidencePointer` |

## Explicit non-claims

- Not a photo service, signed-URL issuer, or CDN.
- Not FERPA/COPPA.
- Not a severity downgrade.
- Did not modify SEC-004 status or wording.
- Synthetic / local only. Not a networked, live-school, or production claim.

## Next owner

- **RG Coordinator:** Integrate this Security close. SEC-004 stays open.
