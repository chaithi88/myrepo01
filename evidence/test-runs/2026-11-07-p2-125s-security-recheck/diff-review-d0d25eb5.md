# P2-125s product diff review `a2227ecb..d0d25eb5` (retarget, Thu 2026-11-12 CT)

`git diff --stat a2227ecb..d0d25eb5`: 629 files, but **runtime product code is ONE file**; everything else is tests, docs, evidence and contract prose.

| Path class | Files | Runtime? |
|---|---|---|
| `services/cloud-api/src/services/pickupPersonBinding.ts` | 1 | **YES** (the P2-123e guard) |
| `services/cloud-api/test/consumed-verification-p2-123e.test.ts` | 1 | test |
| `packages/contracts/openapi/openapi.yaml`, `packages/contracts/scripts/validate-schemas.mjs` | 2 | contract prose / validator (no server code) |
| `apps/rcc/realapi/{p2048c,p2096,p2118r,p2118r2}.realapi.test.ts` | 4 | test only (P2-124b) |
| `tests/acceptance/**`, `tests/e2e-journeys/**` | 27 | test |
| `evidence/**`, `docs/**` | ~600 | docs/evidence |

(`git diff --name-only a2227ecb..d0d25eb5 -- apps services packages` lists exactly the 8 files above. Earlier note: `96fc3a26` carries contracts changes, it is not docs-only; the contracts changes are OpenAPI prose and the schema validator, no emitted runtime change.)

## The runtime diff, file:line (`services/cloud-api/src/services/pickupPersonBinding.ts`)
```
30  if(await recordedPickupEligible(db,actor.schoolId,visitId,party.student_id,true)){
31   if(party.delegation_id!=null){
32    const grant=await db.get(`SELECT state FROM delegation WHERE id = ? AND school_id = ? AND tenant_id = ? AND student_id = ?`, ...);
33    if(grant?.state==='consumed'){
34     const live=await db.get(`SELECT id FROM release_reservation WHERE school_id=? AND tenant_id=? AND visit_id=? AND student_id=? AND delegation_id=? AND release_commit_id IS NOT NULL AND invalidated_at IS NULL`, ...);
35     if(!live)continue;          // consumed grant with no LIVE commit: not an eligible bound person
36    }
37   }
38   return resolved;
39  }
42 if(matched)rf5AuthorizationInvalid();   // matched person but no eligible party -> 403 AUTHORIZATION_INVALID
43 throw 422 DRIVER_PERSON_MISMATCH
```

### Guard placement
- Inside `assertDriverPersonBound`, **after** the identity match (`claimed===resolved`, :28) and **after** `recordedPickupEligible` (:30), only for a delegate party (`delegation_id != null`, :31) whose grant is `consumed` (:33). It reads state under the same `school/tenant/student` scoping used everywhere else.
- A consumed grant is valid only while a **live** commit exists: `release_commit_id IS NOT NULL AND invalidated_at IS NULL` (:34). return-to-class nulls `release_commit_id` and sets `invalidated_*` (`dismissalService.ts:904-915`), so a returned-to-class consumed grant takes `continue` at :35, `matched` stays true, and :42 throws the same neutral 403 AUTHORIZATION_INVALID as other ineligible parties (no new code, no detail).
- Guardian parties (no `delegation_id`) are unaffected; a consumed grant with a live commit (normal reserve→commit→verify flow) is still accepted (positive control passes on 3 drivers).

### Every verification route is covered (call sites of `assertDriverPersonBound`)
1. `verificationService.ts:65` — fresh verification **before the insert**, inside the write transaction (the only verification writer; `rg 'INSERT INTO driver_verification' services/cloud-api/src` finds only this path).
2. `routes/register.ts:434` — **idempotent replay** of a cached success re-runs the guard before returning the cached body, so an old key after return-to-class gets 403, not a cached 201 (probe: old-key replay refused ×3 drivers).
No other writer or reader of the cache bypasses it: `assertCachedReleaseUsable` (register.ts:728,759,1420,1442) covers the release routes, which never create verifications.

### No new writer
The diff adds two `SELECT`s only; it cannot write. The refusal path is `continue`/throw before `recordDriverVerification`, so nothing (verification, visit_party, idempotency, audit) is written on refusal — DB-diff verified (`p2123e-*-fixed-d0d25eb5-*`, `p2-125s-r2-p2123e-races`).

### Residual note
The guard keys on `consumed`; a delegate party whose grant is still `active` is governed by `recordedPickupEligible` (unchanged). Same-key concurrent retries are not touched by this diff (NF-21 is pre-existing, see README).

## RCC P2-124b (`2ffe0a2a`, in `d0d25eb5`) — test-only, area 1 is genuine guardian-bound
- **Test-only: YES.** `git diff 9e044888 2ffe0a2a --stat -- . ':!evidence'` is exactly four files under `apps/rcc/realapi/` (64 insertions, 4 deletions), all `*.realapi.test.ts`. No `apps/rcc/src`, no cloud-api, no contracts change.
- **p2096 area 1** (`apps/rcc/realapi/p2096.realapi.test.ts:204-262`): the repair changes `driver_verification.person_ref` from the placeholder `'driver-p2096'` to `GUARDIAN` (the party's `guardian_user_id`). Pre-repair this test failed at the server (`repro-before/p2096.log`: expected AUTHORIZATION_INVALID, got DRIVER_VERIFICATION_REQUIRED), proving the server enforces the person binding at handoff; after the repair it passes. The fixture is a real guardian party (`delegation_id` NULL, `source checkpoint_confirm`) and the flow is real-API reserve → commit → handoff with `partyType='guardian'` and `delegationId` null asserted.
- **Security's independent confirmation** (`tests/security/p2-125s-r2-p2096area1.test.mts`, 3 drivers, 5/5): the same RCC-shaped handoff (no `verificationId`, DB-inserted verification row) is accepted **only** with `person_ref` = the party's guardian id; refused 403 with nothing written for the placeholder, another guardian's id, a delegation-id-shaped value, and empty string. **Verdict: genuinely guardian-bound, not a weakened or placeholder-accepting fixture.** Caveat: the RCC test inserts the verification row by SQL (test-local, no verification route call); the route-level binding (NF-14) is proven separately by the NF-14 probe.
