# TASK-P2-123b — NF-14 / recorded pickup-person binding

2026-11-07 16:01:06 CST. Local-only, base **ce96cb41**, branch `task/P2-123b-pickup-person-binding`, own worktree and plain npm ci. Step A cancelled: no P2-123a rebase;59e3787a untouched. No push/merge.

## SHAs / repro first
-3c0772df first failing test commit;28ff3efe clean failing repro after correcting two fixture mistakes (arrival200; nested student reserve route). Initial invalid-fixture outputs kept, not counted as the defect repro.
-0c01df3d product fix;ccce66a7 positive fixture compatibility (assertions unchanged).
-Valid before per driver sql.js/PGlite/TCP pg: **9 tests,1pass,8fail**. After: **9/9pass** each. `before-3drivers.txt` / `after-3drivers.txt`.

## Implementation / decisions
`pickupPersonBinding.ts` resolves a canonical identity from the scoped recorded visit party and its linked child, validating delegation scope. A guardian is the guardian user ID; a delegate is the **actual delegation ID**, expressly supported by merged P2-120a item8/OpenAPI. Never substitute the creator guardian, a name/contact string, another user's UUID, or an arbitrary client ID. Multiple grants are not heuristically merged into a person. The supplied ID is only compared to server-controlled data; the stored/returned value is the server result.

`recordDriverVerification`: existing role/scope/mode/body/version checks retained, then sorted existing `lockVisitParty` locks and binding check before insert. Verification and audit are one transaction. The existing lock is the **no-op UPDATE row lock**, not an advisory lock. No migration. Replay rechecks the current recorded person so an old delegate replay cannot relabel a guardian takeover.

Handoff compares `person_ref` for the target child (not any party elsewhere on the visit), alongside existing party/revision/time/return-to-class invalidation checks. Both named and unnamed verification paths reject legacy mismatches. Verification remains an observation: it does not create authorization, commit or handoff.

### Contracts / policy boundaries
-422 **DRIVER_PERSON_MISMATCH**, exact message `driverPersonId must match the recorded pickup person on this visit`, before insert.403 **DRIVER_VERIFICATION_REQUIRED** at consume, preserving check order (P2-120a item8).
-No contract edits. OpenAPI prose allows guardian/delegation canonical IDs, but `DriverVerificationRequest` schema description still calls the field free text: Architect should reconcile the description; executable contracts253/0.
-**PF-2 guardian-on-foot write path still pending Chandra.** No authorized_driver write API. Per P2-120a item11 the as-built any-active-student authorized_driver gate remains unchanged; seed placeholder person_ref has no approved mapping to guardian/grant IDs. No invented binding policy for that table, and no delegate-without-QR path.
-NF-14 is implemented, **not independently closed**: Security must verify.
-Item10 Hold/Retain remains pickup_staff+rcc_operator (`auth/roles.ts:52`, `register.ts:783,827`); no mismatch with approved behavior found and no changes.

## Security E-line mapping
-E16: new test file cases1–6 (forged client identity; actual delegate not creator; legacy wrong person; named+unnamed; wrong child).
-E10 identity binding: case7 stale successful replay after actual takeover, case8 legitimate one-record replay and refusal key correction. Full eligibility replay Q-RF5-A/B remains **FAIL-CLOSED pending Chandra**, to implement in P2-123c; this handoff does not claim all E10 enforcement.
-E11 return-to-class / E12–13 takeover/Q3: full P2-123d/P2-116b regressions plus case9 real takeover race. No pass revival introduced.
-E17 existing scope/association gates retained, full route/scope regression suites green. E1–E18 broad eligibility enforcement remains P2-123c; not claimed complete by this focused NF-14 task.

## Verification
-27new focused tests pass;12TCP pg race rounds (+4each embedded driver), old verification never authorizes the replacement guardian, fresh verification succeeds.
-New/P2-086/P2-101 chunk:114/114pass,38each driver. P2-115b/P2-116b/P2-123d chunk:186/186pass,62each driver.
-Full sql.js/PGlite: **1382tests,1381pass,0fail,1skip,0cancelled**,2–3files per chunk. Diagnostic89/3fail runs preserved; positive fixtures now record valid identities, without weakening expected refusal codes or timestamp assertions.
-TCP pg P2-108d HTTP journey+create races:14/14pass;24create races. Throwaway55330, API45330, fail-loud, migrated databases.
-tsc0, plain npm ci0, domain build0, actual merged contracts253/0.

## QA review / consumers
**Edits under QA-owned `tests/state-machine`: NONE.**
QA review requested for `tests/acceptance/p2-108d/delegation-replay-journey.test.ts`: third verify argument now the known `st.delegationId`, not a free-text placeholder; assertions unchanged. Other cloud-api positive fixtures now use recorded identity/party data; intentionally unbound/negative fixtures remain unbound. Timestamp/other-visit negative tests explicitly carry the right identity so they still isolate their original check. No seed changes.
Teacher/RCC clients that still send free-text driver labels must use the recorded canonical guardian user/delegation ID; they must not substitute creator guardian for delegate. No new read/write API is invented here.

## Evidence / teardown
`evidence/test-runs/2026-11-07-P2-123b/SUMMARY.txt` and full logs. CST chronology15:46 through the final timestamp above on Nov7. Own pg55330 stopped; API45330 children stopped; task databases dropped; only postgres/templates remained before stop. Demo ports and rideguard_cloud untouched; no seed reset. Own scratch and task dependencies removed after verification; credential scan including synthetic secret positive control recorded separately. No migration or non-additive operation.
