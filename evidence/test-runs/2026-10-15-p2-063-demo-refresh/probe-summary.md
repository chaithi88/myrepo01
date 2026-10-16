# P2-063 probe summary

| label | actor | request | HTTP | body code |
|---|---|---|---|---|
| 00-plan-before | 3306 | GET /v1/pickup-plans/44444444-4444-4444-8444-444444444404?schoolDate=2026-10-16 | 200 | — |
| 01-create-change-request-avery | 3306 | POST /v1/pickup-plans/44444444-4444-4444-8444-444444444404/change-requests | 201 | — |
| 02-cancel-other-guardian-casey | 3307 | POST /v1/pickup-plan-change-requests/4360abf6-fa70-4563-8c25-61619111946d/cancel | 403 | PERMISSION_DENIED |
| 03-cancel-other-school-guardian-pine | 3308 | POST /v1/pickup-plan-change-requests/4360abf6-fa70-4563-8c25-61619111946d/cancel | 403 | CROSS_SCHOOL_DENIED |
| 04-cancel-rcc-operator-userOakRcc | 3301 | POST /v1/pickup-plan-change-requests/4360abf6-fa70-4563-8c25-61619111946d/cancel | 403 | ROLE_DENIED |
| 05-cancel-stale-version-avery | 3306 | POST /v1/pickup-plan-change-requests/4360abf6-fa70-4563-8c25-61619111946d/cancel | 409 | STALE_VERSION |
| 05c-cancel-no-idem-key-avery | 3306 | POST /v1/pickup-plan-change-requests/4360abf6-fa70-4563-8c25-61619111946d/cancel | 400 | IDEMPOTENCY_KEY_MISSING |
| 06-cancel-own-avery | 3306 | POST /v1/pickup-plan-change-requests/4360abf6-fa70-4563-8c25-61619111946d/cancel | 200 | — |
| 07-cancel-replay-same-key-avery | 3306 | POST /v1/pickup-plan-change-requests/4360abf6-fa70-4563-8c25-61619111946d/cancel | 200 | — |
| 08-cancel-again-new-key-avery | 3306 | POST /v1/pickup-plan-change-requests/4360abf6-fa70-4563-8c25-61619111946d/cancel | 409 | ALREADY_DECIDED |
| 09-get-change-requests-after | 3306 | GET /v1/pickup-plans/44444444-4444-4444-8444-444444444404/change-requests?schoolDate=2026-10-16 | 200 | — |
| 10-plan-after | 3306 | GET /v1/pickup-plans/44444444-4444-4444-8444-444444444404?schoolDate=2026-10-16 | 200 | — |
| 40-me-userOakRcc | 3301 | GET /v1/me | 200 | — |
| 41-me-cover-a6 | 33a6 | GET /v1/me | 200 | — |
