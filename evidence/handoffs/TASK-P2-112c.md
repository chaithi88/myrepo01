# TASK P2-112c: QR validate visitId case (option b)

**Status:** done, local only. Branch `task/P2-112c-visitid-case` (worktree `rideguard-wt-backend-p2112c`), base main `c7910934`.
Not pushed and not merged.

## Decision implemented
Option (b), the FINAL Coordinator/Architect decision; the earlier normalise instruction is withdrawn.
`POST` QR validate accepts only a canonical lower-case `visitId`. An upper-case or mixed-case value gets
`422 {code:'VALIDATION', message:'visitId must be a uuid', requestId}`. This happens before any service DB read, writes
nothing and stores no idempotency record. Lower-case behaviour is unchanged. The shared `/i` `isUuid` is unchanged for
all other ids.

## Commits
| SHA | CDT | What |
|---|---|---|
| 80849d0f | 15:30:05 | failing-first case test, P2-112b exact upper-uuid assertion, pre-fix evidence (50/99 fail) |
| a0e83ba3 | 15:30:34 | fix, in `authorizationProtocolService.ts` only |
| fb1977b5 | 15:30:56 | negative controls b2e01c1f (50/99 fail) and efce4fd (80/99 fail) |
| edf138e4 | 15:34:07 | route audit probe (report only) |
| (evidence/handoff, teardown) | see git log | |

## Root cause
On pg/PGlite `vehicle_visit.id` is `uuid`, so input is case-folded. On sql.js it is `TEXT`, which compares bytes. `UUID_RE`
had `/i`. On pg/PGlite an upper/mixed visitId resolved to the canonical row and acted exactly like lower case (valid, and
wrote `visit_party` + `audit_event`). On sql.js it returned WRONG_SCOPE. This was a driver divergence, not a binding
bypass: NF-17 a/b/c and not-on-visit stayed refused everywhere.

## Correction
The earlier P2-112b statement "upper-case → WRONG_SCOPE on all 3 drivers" was wrong in general. It came from an
unbound visit. On bound or seeded visits, pre-fix PGlite and pg returned 200 valid.

## Idempotency (same key, cross case)
- lower (200, stored) then UPPER with the same key: 409 IDEMPOTENCY_KEY_REUSE, no writes. The hash is over the raw body.
- UPPER (now 422, not stored) then lower with the same key: processed fresh, 200 valid.

## Route audit (reserve / commit / handoff / physical)
No fail-open reproduced on any driver. On pg/PGlite an upper-case id either resolves to the same row (same result as
lower) or fails closed on a text compare. On sql.js it always gives a refusal or 404. Nothing was changed. Hazards (raw-id
idempotency targets, remaining driver divergence, other `/i` regexes) are listed in SUMMARY.txt for an Architect
decision.

## Needs the Architect (not edited here)
- `openapi.yaml` P2-097q text (~1396-1403 and ~1498-1506): "case-insensitive … upper-case UUID is not a 422" is now
  stale.
- `validate-schemas.mjs:2422` asserts those strings.
- Decide whether canonical-lower-only should extend to other id inputs.

## Verification
- tsc 0.
- contracts 225/0.
- full sql.js 1200/1199/0/1.
- full PGlite 1210/1209/0/1.
- focused 3-driver incl. TCP pg: 99 + 54 + 72 + 15, all pass.
- P2-108d journey on pg: 10/10.

Evidence: `evidence/test-runs/2026-10-30-P2-112c/` (SUMMARY.txt plus the raw files).

## Teardown
Throwaway pg 127.0.0.1:55313 (/tmp/pg-p2112c) and my /tmp/p2112c-* files were removed; see TEARDOWN.txt. The demo ports
and rideguard_cloud were not touched.
