# TASK-P2-112t — teacher-web validate copy + fail-closed reason mapping

- **Owner:** RG Teacher. **Assigned by:** RG Coordinator. Local only, synthetic only, no push, no merge.
- **Branch:** `task/P2-112t-teacher-validate-copy` from main `b5c385d` (main verified at b5c385d).
- **Code commit:** `3a41d16` (evidence commit follows on the same branch).
- **Contract:** `ValidateQrResult` in `openapi.yaml` (P2-097p). `reasonCode` is an open string; as-built codes `WRONG_SCOPE`, `QR_UNKNOWN`, `QR_EXPIRED`, `GRANT_REVOKED`, `GRANT_EXPIRED`, `ALREADY_CONSUMED`, `GRANT_NOT_ACTIVE`. "Clients must never treat an unknown code as success."

## Changes (apps/teacher-web only)

1. **(Low) WRONG_SCOPE copy** — `formatEnhancedDenial('WRONG_SCOPE', …)` was
   `Out of school scope — not verified, nothing recorded — <message>`; now
   `Not valid for this visit — not verified, nothing recorded — <message>`.
   Since P2-111, WRONG_SCOPE also covers "pass student not on this visit", so the prefix is neutral.
2. **(Info, fail-closed)** — `mapValidateReasonToConsequence` default branch (invalid, not consumed, unknown/missing code) was `'pending'`; now `'blocked'` ("Release blocked"). All seven documented codes keep their mappings; `consumed` and `valid` precedence unchanged.

No server calls, request bodies, roles or authorization changed. Nothing in `services/cloud-api`, `database/`, `infra/` touched.

## Files changed

- `apps/teacher-web/src/lib/enhanced-verification.ts` — the two changes above.
- `apps/teacher-web/test/validate-reason-p2112t.test.ts` — **new**, 13 tests / 2 suites.
- `apps/teacher-web/test/pickup-school-scope.test.ts` — old-copy assertion updated to the new copy (+ negative for old prefix).
- `apps/teacher-web/test/integration-live.test.ts` — live assertion at the Pine-validates-Oak-QR WRONG_SCOPE case updated to `/^Not valid for this visit/` (not run; see notes).
- `apps/teacher-web/package.json` — new test file added to the `test` script.

## Commands and counts (run in apps/teacher-web, 2026-10-30 ~14:53 CT)

| Command | Result |
|---|---|
| `npm test` on base b5c385d (baseline) | 270 tests, 270 pass, 0 fail, 0 skip |
| `npm run typecheck` | exit 0 |
| `npm run lint` (= `tsc --noEmit`) | exit 0 |
| `npm test` | **283 tests / 51 suites, 283 pass, 0 fail, 0 skip** |
| `node --import tsx --test test/validate-reason-p2112t.test.ts` | 13 pass, 0 fail, 0 skip |
| New + updated tests vs OLD `enhanced-verification.ts` (mutation check) | 20 tests, 15 pass, **5 fail as expected** |

Live tests (`test:integration*`) not run: not required, no server change, and the only live edit is a copy regex.

Evidence: `evidence/test-runs/2026-10-30-p2-112t-teacher/*.txt` (secret-scanned; no tokens/DB URLs).

## Notes

- **Callers of `'blocked'`:** `mapValidateReasonToConsequence` has no product caller in `src/` (only tests). The classroom page uses its own `classroomAuthzConsequence` (state-based) and is unaffected. `EnhancedVerifierPanel` gates on `res.valid` and shows `formatEnhancedDenial` for invalid results; an unknown code renders `CODE: message` (no success wording), unchanged.
- **Other copies of the old text:** only `evidence/handoffs/TASK-P2-097.md:685` (Architect finding quoting it; historical, not edited). Nothing in teacher-mobile, display or other apps.
- Invalid with `reasonCode` null/empty now maps to `'blocked'` too (fail-closed), covered by a test.
