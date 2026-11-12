| Scenario | File | Faketime (America/Chicago) | Seed date read | Derived session dates | Passed | Failed | Skipped | Not-run | Exit |
|---|---|---|---|---|---:|---:|---:|---:|---:|
| real-clock | patched | none (real clock) | 2026-11-12 | 2026-11-13, 2026-11-14 | 3 | 0 | 0 | 0 | 0 |
| 2027-01-31 | patched | 2027-01-31 12:00:00 | 2027-01-31 | 2027-02-01, 2027-02-02 | 3 | 0 | 0 | 0 | 0 |
| 2027-02-01 | patched | 2027-02-01 12:00:00 | 2027-02-01 | 2027-02-02, 2027-02-03 | 3 | 0 | 0 | 0 | 0 |
| 2027-02-02 | patched | 2027-02-02 12:00:00 | 2027-02-02 | 2027-02-03, 2027-02-04 | 3 | 0 | 0 | 0 | 0 |
| 2027-02-03 | patched | 2027-02-03 12:00:00 | 2027-02-03 | 2027-02-04, 2027-02-05 | 3 | 0 | 0 | 0 | 0 |
| 2027-03-13 | patched | 2027-03-13 12:00:00 | 2027-03-13 | 2027-03-14, 2027-03-15 | 3 | 0 | 0 | 0 | 0 |
| 2027-03-14-0130-CST | patched | 2027-03-14 01:30:00 | 2027-03-14 | 2027-03-15, 2027-03-16 | 3 | 0 | 0 | 0 | 0 |
| 2027-03-14-0330-CDT | patched | 2027-03-14 03:30:00 | 2027-03-14 | 2027-03-15, 2027-03-16 | 3 | 0 | 0 | 0 | 0 |
| neg-real-clock-official | unmodified cdbfd354 | see title | n/a (hardcoded 2027-02-01/02) | n/a | 3 | 0 | 0 | 0 | 0 |
| neg-2027-02-01-official | unmodified cdbfd354 | see title | n/a (hardcoded 2027-02-01/02) | n/a | 1 | 2 | 0 | 0 | 1 |
| neg-2027-02-02-official | unmodified cdbfd354 | see title | n/a (hardcoded 2027-02-01/02) | n/a | 2 | 1 | 0 | 0 | 1 |

P2-094 R4 official (sqljs+pglite+pg): **9 passed, 0 failed, 0 skipped, 0 not-run** (exit 0).

Patched pg-path-cases official clock matrix: **24 passed, 0 failed, 0 skipped, 0 not-run** (8 scenarios × 3 tests).
Official negative control: unmodified file **3/0 on real 2026-11-12**; **1 passed / 2 failed** at 2027-02-01 (start of 2027-02-01 is 409 SESSION_DATE_ACTIVE; follow-on close test also fails); **2 passed / 1 failed** at 2027-02-02 (unnamed-hold session start is 409 SESSION_DATE_ACTIVE). These failures are the expected wall-clock defect, not a P2-123g regression.
