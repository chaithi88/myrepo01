# TASK-P2-061b — hold: non-string responsibleStaffId → 422 RESPONSIBLE_STAFF_INVALID

- **Parent:** `4512fa1c178fe1894ffc8fcc0dfb37e3620a908e` (local main board tip; P2-061 merge `14dde57`).
- **Impl:** `084ea9e3706e4d23c6879d201ebddd78e8e5475a`. Branch `task/P2-061b-hold-staff-id`. Local only; not pushed or merged.
- No migration, schema, seed, policy or new code. RG-016 and SEC-004 stay open. Synthetic only.

## Change
`dismissalService.ts:537` (holdDismissal): a non-string `responsibleStaffId` (number, object, array, boolean) now throws the
shared `responsibleStaffInvalid()` → 422 `RESPONSIBLE_STAFF_INVALID` before any read or write, matching retain (P2-061).
Was 422 `VALIDATION`. An empty/blank string on hold is still 422 `VALIDATION` (unchanged).

**Staff-id normalization: NOT done.** Hold trims the id; retain uses it untrimmed (a trailing space → 422 on retain, 200 on hold).
Unifying it is not a one-liner: retain uses the raw id in four places (pre-check, audit reason text, the detail write, the
in-tx re-check), so it needs a shared normalized variable plus a behavior change on retain. Left for a separate decision.

## Tests
New `services/cloud-api/test/hold-staff-id-p2-061b.test.ts`: 4 type cases + 1 control per driver (sql.js + PGlite = 10).
Each type case asserts 422 `RESPONSIBLE_STAFF_INVALID` and no audit / idempotency / outbox row, dismissal state, version and
`held_responsible_staff_id` unchanged.

| Run | sql.js | PGlite |
|---|---|---|
| Pre-fix new test on `4512fa1` | 4 fail / 5 | 4 fail / 5 (8 of 10 total; they got 422 VALIDATION) |
| Full cloud-api `npm test` (post-fix) | 530/530 | 530/530 |
| `tsc --noEmit` cloud-api | exit 0 | |

Evidence: `evidence/test-runs/2026-10-15-p2-061b/` — `prefix-new-tests-4512fa1.txt`, `npm-test-sqljs.txt`, `npm-test-pglite.txt`, `tsc-cloud-api.txt`.
Demo, ports and Postgres were not touched.
