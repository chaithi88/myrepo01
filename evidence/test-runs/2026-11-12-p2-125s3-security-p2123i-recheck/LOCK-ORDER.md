# P2-125s3 item 1 — lock-order enumeration at 86c7b76f (services/cloud-api/src)
Recorded 2026-11-20 03:14 CST. Static read; dynamic confirmation = lockstress (180 rounds/driver) + Nov-12 NF-20 legs.

Lock kinds: **A** = `lockStudentRelease` advisory xact lock, key `rg:p2-115b:student-release:${schoolId}:${studentId}` (studentDateRelease.ts:18-21; pg only, no-op on sql.js/PGlite);
**VP** = `lockVisitParty` no-op UPDATE on visit_party (authorizationProtocolService.ts:306); **SD** = student_dismissal CAS; **RR** = release_reservation guarded UPDATE.

| Path | file:line | Order | Key source |
|---|---|---|---|
| handoff (authorize_release) guardInTx | dismissalService.ts:637 | A → SD | DB `student_id` |
| confirm physical handoff guardInTx | dismissalService.ts:692 | A → SD | DB |
| return-to-class | dismissalService.ts:900 (893-922) | A → SD → RR → VP → audit | DB |
| party-neutral reserve (visit route) | authorizationProtocolService.ts:744-745 | A → VP → RR | **client `body.studentId`** |
| delegation reserve-release | authorizationProtocolService.ts:1205-1206 | A → VP → RR | **client studentId** |
| commit consumption | authorizationProtocolService.ts:861 / 872 | A → RR | DB |
| commit reservation (neutral) | authorizationProtocolService.ts:1283 / 1292 | A → RR | DB |
| guardian takeover | guardianArrivalService.ts:359-360 | A → VP | **client body studentId** |
| driver verification | verificationService.ts:62-64 | VP only, sorted by student_id | — |
| QR validate (delegate party record) | authorizationProtocolService.ts:466 → recordDelegateVisitParty 330 / 348 | VP only (single) | — |
| hold / retain / other SD transitions | dismissalService.ts:725, 801 | SD only | — |
| delegation revoke / lazy expiry | delegationService.ts:379-430 / 166 | delegation row only | — |
| session start | sessions route | dismissal_session row only | — |

**Result:** every path that takes A takes it first; every multi-lock path is A → (VP|SD) → RR in one direction; non-A paths hold a single row class (VP in sorted order).
No opposite-order pair, no cycle. Dynamic: fixed 0/180 lockstress rounds with 5xx on pg/PGlite/sql.js, 0 server 40P01 in fixed windows; control 6d6d7da1 27/180 rounds 5xx, 28 server 40P01 (session 2) / 35 (session 1).

**OBS-10 (Info, new):** the A key is not canonicalised. Three paths (marked **client**) build it from the client string; pg accepts an UPPER-case uuid, so the key differs from the lower-case DB-derived key used by handoff/confirm/RTC/commit → those pairs do not serialise on A.
Probed (24 UPPER races vs RTC + UPPER variants inside lockstress): 0 5xx, 0 40P01, 0 invariant breaks — VP row locks and RR guards still serialise. Fix (Backend, low): `studentId.toLowerCase()` inside `lockStudentRelease`, or reject non-canonical ids (OBS-9 class).
