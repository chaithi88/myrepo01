# P2-111s step 1: product delta 66775d3..efce4fd

## Changed files (name-status)
```
M	services/cloud-api/src/services/authorizationProtocolService.ts
M	services/cloud-api/test/authorization-protocol-p2-004.test.ts
A	services/cloud-api/test/qr-validate-student-visit-p2-111.test.ts
A	tests/acceptance/p2-108d/delegation-create-concurrency.test.ts
A	tests/acceptance/p2-108d/delegation-replay-journey.test.ts
A	tests/acceptance/p2-108d/parent-replay-browser.mts
A	tests/acceptance/p2-108d/run-inproc.sh
A	tests/e2e-journeys/p2-091/evidence-check-selftest.sh
M	tests/e2e-journeys/p2-091/evidence-check.sh
M	tests/e2e-journeys/p2-091/lib/http.ts
A	tests/e2e-journeys/p2-091/lib/redact.ts
M	tests/e2e-journeys/p2-091/lib/stack.ts
M	tests/e2e-journeys/p2-091/p2035/run-p2035.sh
A	tests/e2e-journeys/p2-091/redact-evidence.ts
A	tests/e2e-journeys/p2-091/redact-unit.mts
M	tests/e2e-journeys/p2-091/run-p2091.sh
```

## Migration/schema/sql files changed
```
evidence/test-runs/2026-10-30-p2-108d/item10-p2014/p2014-migrate.txt
evidence/test-runs/2026-10-30-p2-108d/item2-journey/migrate.txt
evidence/test-runs/2026-10-30-p2-108d/item3-browser/attempt1/migrate.txt
evidence/test-runs/2026-10-30-p2-108d/item3-browser/attempt2/migrate.txt
evidence/test-runs/2026-10-30-p2-108d/item3-browser/attempt3/migrate.txt
evidence/test-runs/2026-10-30-p2-108d/item3-browser/migrate.txt
evidence/test-runs/2026-10-30-p2-108d/item4-journeys-J2-supplementary/logs/migrate.txt
evidence/test-runs/2026-10-30-p2-108d/item4-journeys-J2-supplementary/selftest/logs/selftest-migrate.txt
evidence/test-runs/2026-10-30-p2-108d/item4-journeys-J3-J4/logs/migrate.txt
evidence/test-runs/2026-10-30-p2-108d/item4-journeys-J3-J4/selftest/logs/selftest-migrate.txt
evidence/test-runs/2026-10-30-p2-108d/item7-concurrency/attempt1-rate-limited/migrate.txt
evidence/test-runs/2026-10-30-p2-108d/item7-concurrency/migrate.txt
evidence/test-runs/2026-10-30-p2-108d/item7-concurrency/negative-control-d8a7a17/migrate.txt
evidence/test-runs/2026-10-30-p2-108d/p2108-blackbox-rerun/migrate.txt
```

## Product hunk (services/cloud-api/src only)
```diff
diff --git a/services/cloud-api/src/services/authorizationProtocolService.ts b/services/cloud-api/src/services/authorizationProtocolService.ts
index f1d7ae3..049101f 100644
--- a/services/cloud-api/src/services/authorizationProtocolService.ts
+++ b/services/cloud-api/src/services/authorizationProtocolService.ts
@@ -609,6 +609,27 @@ export async function validateQrPresentation(
     };
   }
 
+  // P2-111: the pass's student must be on this visit (visit_student row), the same link reserve/commit
+  // require (assertVisitStudentLink). Fail closed before any write: no visit_party row, no audit, no
+  // consume. Reuses the validate route's existing scope refusal (200 valid:false WRONG_SCOPE, as for a visit
+  // outside the school); no student or delegation identifiers echoed.
+  const onVisit = await db.get<{ visit_id: string }>(
+    `SELECT visit_id FROM visit_student WHERE visit_id = ? AND student_id = ?`,
+    [String(visit.id), String(grant.student_id)],
+  );
+  if (!onVisit) {
+    return {
+      valid: false,
+      reasonCode: 'WRONG_SCOPE',
+      message: 'Pass is not for a student on this visit',
+      delegationId: null,
+      studentId: null,
+      state: null,
+      authorizationRevision: null,
+      consumed: false,
+    };
+  }
+
   // Re-read to prove validate did not mutate
   const after = await db.get<{ state: string; consumption_release_commit_id: string | null }>(
     `SELECT state, consumption_release_commit_id FROM delegation WHERE id = ?`,
```

## Inserted check line numbers at efce4fd
```
130:    `SELECT visit_id FROM visit_student WHERE visit_id = ? AND student_id = ?`,
346:async function recordDelegateVisitParty(
457:export async function validateQrPresentation(
617:    `SELECT visit_id FROM visit_student WHERE visit_id = ? AND student_id = ?`,
624:      message: 'Pass is not for a student on this visit',
633:  // Re-read to prove validate did not mutate
640:  await recordDelegateVisitParty(
```

## p2-004 fixture diff
```diff
diff --git a/services/cloud-api/test/authorization-protocol-p2-004.test.ts b/services/cloud-api/test/authorization-protocol-p2-004.test.ts
index 60d4142..58a38e4 100644
--- a/services/cloud-api/test/authorization-protocol-p2-004.test.ts
+++ b/services/cloud-api/test/authorization-protocol-p2-004.test.ts
@@ -271,12 +271,21 @@ describe('P2-004 validate does not consume', () => {
        VALUES (?, ?, ?, ?, ?)`,
       [qrId, delId, sha256(token), '2099-01-01T00:00:00.000Z', 1],
     );
+    // P2-111: validate now requires the pass's student on the visit (visitOakEnhanced carries only Jordan),
+    // so this Riley pass is validated on a visit that carries Riley. The assertions are unchanged.
+    const rileyVisit = randomUUID();
+    await db.run(
+      `INSERT INTO vehicle_visit (id, tenant_id, school_id, session_id, lane_id, vehicle_id, family_id, state, version)
+       VALUES (?, ?, ?, ?, 'L1', NULL, NULL, 'queued', 1)`,
+      [rileyVisit, IDS.tenant, IDS.schoolOak, IDS.sessionOakEnhanced],
+    );
+    await db.run(`INSERT INTO visit_student (visit_id, student_id) VALUES (?, ?)`, [rileyVisit, IDS.studentRiley]);
 
     const v1 = await inject('POST', '/v1/qr-presentations/validate', {
       actorId: IDS.userOakVerifier,
       schoolId: IDS.schoolOak,
       idem: 'p2-004-validate-1',
-      body: { opaqueToken: token, visitId: IDS.visitOakEnhanced },
+      body: { opaqueToken: token, visitId: rileyVisit },
     });
     assert.equal(v1.statusCode, 200, v1.body);
     assert.equal(v1.json().valid, true);
@@ -286,7 +295,7 @@ describe('P2-004 validate does not consume', () => {
       actorId: IDS.userOakVerifier,
       schoolId: IDS.schoolOak,
       idem: 'p2-004-validate-2',
-      body: { opaqueToken: token, visitId: IDS.visitOakEnhanced },
+      body: { opaqueToken: token, visitId: rileyVisit },
     });
     assert.equal(v2.statusCode, 200, v2.body);
     assert.equal(v2.json().valid, true);
```

## Commits 66775d3..efce4fd
```
efce4fd Merge Backend P2-111 (NF-17: QR validate binds pass student to visit; fail-closed WRONG_SCOPE)
349b14d P2-111: handoff, SUMMARY, full runs at 5dea21e, p2-108d pg journey, teardown
5dea21e P2-111: P2-004 'validate does not consume' validated a Riley pass on the Jordan-only seed visit; use a visit carrying Riley (assertions unchanged). Evidence: focused pg, tsc, contracts, full attempt 1 (1 fail = this fixture)
24f7fa9 Merge Security P2-108s: NF-13/15/16 CLOSED; 66775d3 GO-with-notes (local synthetic); NF-17 Low open
d38065c P2-108s phase 2: 66775d3 full sequential suites, README, handoff phase-2 section (NF-17 Low, OBS-6, GO-with-notes for local synthetic demo)
ddf7426 P2-108s phase 2: pg teardown (0 leftover DBs, guard 15/15 on 55883, port free, /tmp removed, manifest unchanged)
3b346ad P2-108s phase 2 (C): QR validate student<->visit binding probe on 66775d3, sqljs/PGlite/pg 8/8 (evidence only)
3fc3dc8 P2-111 fix: QR validate refuses a pass whose student is not on the target visit (200 valid:false WRONG_SCOPE, before any visit_party/audit write; never consumes) + post-fix run 24/24
fe32993 P2-111 failing-first tests: QR validate must bind the pass's student to the visit (same-school other student / no shared / empty / partial / sibling, cross-school, control) on sqljs/PGlite/TCP pg + pre-fix run
356d4e6 P2-108s phase 2: pg P2-110 pre-fix repro (12/24 201+500 dup) + post x2 clean; NF-13/15/16 + short regression on pg (evidence only)
4b66279 P2-108s phase 2 (66775d3): setup, P2-110 probe pre/post, NF-13/15/16 + short regression on sqljs and PGlite (evidence only)
7129761 Merge QA P2-108d delta on 66775d3 (PASS; 0 failed/0 not-run)
b7a6a43 P2-108d: SUMMARY + handoff (66775d3 official: all items pass, 0 failures, finding F1 wording), item6 pre-teardown scan CLEAN with PG password pattern + positive control, teardown, demo PIDs unchanged, git/secret checks
188b776 P2-108s: regression, README, handoff (NF-13/15/16 CLOSED on 1db6e61; approve-without-accept Q5)
e8d8a53 P2-108d item3 on 66775d3: Chrome browser check parent-web 3186 -> API 4185 on pg, 13 passed / 0 failed / 1 finding (literal 'link shown only once' absent); attempts 1-3 kept with harness-defect notes; redact pass
78d1fd4 P2-108d on 66775d3: item2 delegation replay journey 10/10; P2-108 black box 17/17 on pg; item7 negative control vs pre-P2-110 d8a7a17 API fails as expected (500 INTERNAL + duplicate delegation/claim rows)
8534a84 P2-108d item7 on 66775d3: same-key concurrent createDelegation 24x2/24x3 same body + 24x2/24x3 mismatched body, all rounds pass, 0 5xx (attempt1 harness 429 rate-limit kept as evidence)
4d5f94c P2-108d on 66775d3: item4 J3,J4 28/0/1/0 (+J2,J2S supplementary 30/0/0/0), item8 P2-107 33/33 + P2-110 21 + P2-105/105b 9+9 on 3 drivers, item9 acceptance pg 121 / sqljs 128, item10 P2-014 15/15 pg/sqljs/pglite
7d715af P2-108d item1 on 66775d3: parent-web 79, parent-mobile 20, delegate-web 53 (d8a7a17 results kept, labeled)
5b5c0e3 P2-108d: retarget to 66775d3 (merge f4591ec), lockfile unchanged, prebuilds on 66775d3 rc=0
f4591ec Merge main 66775d3 (Backend P2-110 on d8a7a17) into task/P2-108d-delta: retarget P2-108d to 66775d3
e766241 P2-108d item5 (QA): harness redaction of /v1/claims/<token>, /d/<token>, acceptToken/claimToken/opaqueToken (lib/redact.ts in http.ts, API log on stop, run-p2091/run-p2035 evidence pass); evidence-check.sh 4 new token patterns; selftest: unredacted fixtures FAIL, redacted PASS
5730b17 P2-108s: pg teardown (evidence only)
17037c3 P2-108s: pg run2 (nf16, inv) + approve-without-accept probe on 3 drivers (evidence only)
d3b4c69 P2-108d item1: parent-web 79 (73+6 P2-095d), parent-mobile 20, delegate-web 53, all pass
b0413ca P2-108d: setup on d8a7a17 (git verify P2-108 ancestor, npm ci, prebuilds, demo PIDs before)
ebe792a P2-108s: pg milestone run1 (evidence only)
cb69bc8 P2-108s: PGlite milestone (evidence only)
cc3940e P2-108s: probes ported + sqljs milestone (evidence only)
```
