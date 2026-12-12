# P2-131q failure classification (scaffold on 7af092b3, base 5a892535)

Raw counts unchanged: SUMMARY passed=63 failed=19 skipped=14 not-run=19 total=115 unexpected=none derived_exit=1

Classification is a separate reported list; the harness exit policy and allowlist are unchanged (derived_exit=1).

| case | class | expected | actual |
|---|---|---|---|
| Q131q-13.2.1-reserveVisitRelease-cancelled | expected-fail: NF-33 awaiting Backend c3 (NF-33/30/31 class) | 409 INVALID_TRANSITION | 409/STUDENT_UNAVAILABLE |
| Q131q-13.2.1-reserveVisitRelease-exited | expected-fail: NF-33 awaiting Backend c3 (NF-33/30/31 class) | 409 INVALID_TRANSITION | 409/ALREADY_CONSUMED |
| Q131q-13.2.1-reserveVisitRelease-pickup_resolved | expected-fail: NF-33 awaiting Backend c3 (NF-33/30/31 class) | 409 INVALID_TRANSITION | 409/ALREADY_CONSUMED |
| Q131q-13.2.1-commitReservation-exited | expected-fail: NF-33 awaiting Backend c3 (NF-33/30/31 class) | 409 INVALID_TRANSITION | 409/ALREADY_CONSUMED |
| Q131q-13.2.1-commitReservation-pickup_resolved | expected-fail: NF-33 awaiting Backend c3 (NF-33/30/31 class) | 409 INVALID_TRANSITION | 409/ALREADY_CONSUMED |
| Q131q-13.2.1-recordDriverVerification-cancelled | expected-fail: NF-33 awaiting Backend c3 (NF-33/30/31 class) | 409 INVALID_TRANSITION | 409/STUDENT_UNAVAILABLE |
| Q131q-13.2.1-recordDriverVerification-exited | expected-fail: NF-33 awaiting Backend c3 (NF-33/30/31 class) | 409 INVALID_TRANSITION | 201/ok |
| Q131q-13.2.1-recordDriverVerification-pickup_resolved | expected-fail: NF-33 awaiting Backend c3 (NF-33/30/31 class) | 409 INVALID_TRANSITION | 201/ok |
| Q131q-13.2.1-validateQrPresentation-cancelled | expected-fail: NF-33 awaiting Backend c3 (NF-33/30/31 class) | 409 INVALID_TRANSITION | 200/ok |
| Q131q-13.2.1-validateQrPresentation-exited | expected-fail: NF-33 awaiting Backend c3 (NF-33/30/31 class) | 409 INVALID_TRANSITION | 200/ok |
| Q131q-13.2.1-validateQrPresentation-pickup_resolved | expected-fail: NF-33 awaiting Backend c3 (NF-33/30/31 class) | 409 INVALID_TRANSITION | 200/ok |
| Q131q-13.2.1-authorizeHandoff-cancelled | expected-fail: NF-33 awaiting Backend c3 (NF-33/30/31 class) | 409 INVALID_TRANSITION | 409/STUDENT_UNAVAILABLE |
| Q131q-13.2.1-authorizeHandoff-exited | expected-fail: NF-33 awaiting Backend c3 (NF-33/30/31 class) | 409 INVALID_TRANSITION | 403/NOT_READY |
| Q131q-13.2.1-authorizeHandoff-pickup_resolved | expected-fail: NF-33 awaiting Backend c3 (NF-33/30/31 class) | 409 INVALID_TRANSITION | 403/NOT_READY |
| Q131q-13.2.1-confirmPhysicalHandoff-exited | expected-fail: NF-33 awaiting Backend c3 (NF-33/30/31 class) | 409 INVALID_TRANSITION | 403/NOT_AUTHORIZED |
| Q131q-13.2.1-confirmPhysicalHandoff-pickup_resolved | expected-fail: NF-33 awaiting Backend c3 (NF-33/30/31 class) | 409 INVALID_TRANSITION | 403/NOT_AUTHORIZED |
| Q131q-13.2.2-stale-link | expected-fail: NF-33 awaiting Backend c3 (NF-33/30/31 class) | see detail | stale link authorized or unexpected result; writes=visit_party,release_reservation,audit_event,idempotency_record. arriv |
| Q131q-13.2.3a-revert-party-cancelled | expected-fail: NF-33 awaiting Backend c3 (NF-33/30/31 class) | see detail | 200/ok |
| Q131q-13.2.4-C2W-STALE-PARTY | expected-fail: NF-33 awaiting Backend c3 (NF-33/30/31 class) | see detail | C2W-STALE-PARTY did not PASS: revert 200 but reserve 200/ok writes=release_reservation,audit_event,idempotency_record. a |

NF-33 expected-fail count: 19. Other classes (close-precedence, T01, p2048b): 0 failures in this run; official3 138/0/5/0, canonical 123/0/0/0.
