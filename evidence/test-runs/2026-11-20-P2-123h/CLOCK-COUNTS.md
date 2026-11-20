# P2-123h clock-independence counts

Times are America/Chicago (UTC-6). Faketime TZ=America/Chicago; only the node test process is preloaded.
Throwaway PG 127.0.0.1:55770. Closed-port control 55771.

| Scenario | File | Driver | Kind | Faketime (America/Chicago) | Passed | Failed | Skipped | Not-run | Exit | Start CT | End CT |
|---|---|---|---|---|---:|---:|---:|---:|---:|---|---|
| neg-real-clock | tests/acceptance/t01-standard-single-child.unmodified.test.ts | sqljs | unmodified | real-clock | 1 | 0 | 0 | 0 | 0 | 2026-11-20 03:17:18 -0600 | 2026-11-20 03:17:19 -0600 |
| neg-real-clock | tests/acceptance/priority-failures.unmodified.test.ts | sqljs | unmodified | real-clock | 7 | 0 | 0 | 0 | 0 | 2026-11-20 03:17:19 -0600 | 2026-11-20 03:17:19 -0600 |
| neg-real-clock | tests/acceptance/p2-045/disassociation-bypass.unmodified.test.ts | sqljs | unmodified | real-clock | 8 | 0 | 0 | 0 | 0 | 2026-11-20 03:17:19 -0600 | 2026-11-20 03:17:20 -0600 |
| neg-real-clock | tests/security/ab-pd-12-csrf-delegation.unmodified.test.ts | sqljs | unmodified | real-clock | 5 | 0 | 0 | 0 | 0 | 2026-11-20 03:17:20 -0600 | 2026-11-20 03:17:21 -0600 |
| neg-2026-09-17 | tests/acceptance/t01-standard-single-child.unmodified.test.ts | sqljs | unmodified | 2026-09-17 12:00:00 | 0 | 1 | 0 | 0 | 1 | 2026-11-20 03:17:21 -0600 | 2026-11-20 03:17:21 -0600 |
| neg-2026-09-17 | tests/acceptance/priority-failures.unmodified.test.ts | sqljs | unmodified | 2026-09-17 12:00:00 | 7 | 0 | 0 | 0 | 0 | 2026-11-20 03:17:21 -0600 | 2026-11-20 03:17:22 -0600 |
| neg-2026-09-17 | tests/acceptance/p2-045/disassociation-bypass.unmodified.test.ts | sqljs | unmodified | 2026-09-17 12:00:00 | 8 | 0 | 0 | 0 | 0 | 2026-11-20 03:17:22 -0600 | 2026-11-20 03:17:22 -0600 |
| neg-2026-09-17 | tests/security/ab-pd-12-csrf-delegation.unmodified.test.ts | sqljs | unmodified | 2026-09-17 12:00:00 | 5 | 0 | 0 | 0 | 0 | 2026-11-20 03:17:22 -0600 | 2026-11-20 03:17:23 -0600 |
| neg-2026-10-05 | tests/acceptance/t01-standard-single-child.unmodified.test.ts | sqljs | unmodified | 2026-10-05 12:00:00 | 1 | 0 | 0 | 0 | 0 | 2026-11-20 03:17:23 -0600 | 2026-11-20 03:17:24 -0600 |
| neg-2026-10-05 | tests/acceptance/priority-failures.unmodified.test.ts | sqljs | unmodified | 2026-10-05 12:00:00 | 6 | 1 | 0 | 0 | 1 | 2026-11-20 03:17:24 -0600 | 2026-11-20 03:17:24 -0600 |
| neg-2026-10-05 | tests/acceptance/p2-045/disassociation-bypass.unmodified.test.ts | sqljs | unmodified | 2026-10-05 12:00:00 | 8 | 0 | 0 | 0 | 0 | 2026-11-20 03:17:24 -0600 | 2026-11-20 03:17:25 -0600 |
| neg-2026-10-05 | tests/security/ab-pd-12-csrf-delegation.unmodified.test.ts | sqljs | unmodified | 2026-10-05 12:00:00 | 5 | 0 | 0 | 0 | 0 | 2026-11-20 03:17:25 -0600 | 2026-11-20 03:17:25 -0600 |
| neg-2026-10-06 | tests/acceptance/t01-standard-single-child.unmodified.test.ts | sqljs | unmodified | 2026-10-06 12:00:00 | 1 | 0 | 0 | 0 | 0 | 2026-11-20 03:17:25 -0600 | 2026-11-20 03:17:26 -0600 |
| neg-2026-10-06 | tests/acceptance/priority-failures.unmodified.test.ts | sqljs | unmodified | 2026-10-06 12:00:00 | 7 | 0 | 0 | 0 | 0 | 2026-11-20 03:17:26 -0600 | 2026-11-20 03:17:26 -0600 |
| neg-2026-10-06 | tests/acceptance/p2-045/disassociation-bypass.unmodified.test.ts | sqljs | unmodified | 2026-10-06 12:00:00 | 8 | 0 | 0 | 0 | 0 | 2026-11-20 03:17:26 -0600 | 2026-11-20 03:17:27 -0600 |
| neg-2026-10-06 | tests/security/ab-pd-12-csrf-delegation.unmodified.test.ts | sqljs | unmodified | 2026-10-06 12:00:00 | 5 | 0 | 0 | 0 | 0 | 2026-11-20 03:17:27 -0600 | 2026-11-20 03:17:27 -0600 |
| neg-2026-12-20 | tests/acceptance/t01-standard-single-child.unmodified.test.ts | sqljs | unmodified | 2026-12-20 12:00:00 | 1 | 0 | 0 | 0 | 0 | 2026-11-20 03:17:27 -0600 | 2026-11-20 03:17:28 -0600 |
| neg-2026-12-20 | tests/acceptance/priority-failures.unmodified.test.ts | sqljs | unmodified | 2026-12-20 12:00:00 | 7 | 0 | 0 | 0 | 0 | 2026-11-20 03:17:28 -0600 | 2026-11-20 03:17:29 -0600 |
| neg-2026-12-20 | tests/acceptance/p2-045/disassociation-bypass.unmodified.test.ts | sqljs | unmodified | 2026-12-20 12:00:00 | 0 | 0 | 0 | 8 | 1 | 2026-11-20 03:17:29 -0600 | 2026-11-20 03:17:29 -0600 |
| neg-2026-12-20 | tests/security/ab-pd-12-csrf-delegation.unmodified.test.ts | sqljs | unmodified | 2026-12-20 12:00:00 | 5 | 0 | 0 | 0 | 0 | 2026-11-20 03:17:29 -0600 | 2026-11-20 03:17:30 -0600 |
| neg-2026-10-05 | tests/acceptance/priority-failures.unmodified.test.ts | pg | unmodified | 2026-10-05 12:00:00 | 6 | 1 | 0 | 0 | 1 | 2026-11-20 03:17:30 -0600 | 2026-11-20 03:17:31 -0600 |
| real-clock | tests/acceptance/t01-standard-single-child.test.ts | sqljs | patched | real-clock | 1 | 0 | 0 | 0 | 0 | 2026-11-20 03:17:31 -0600 | 2026-11-20 03:17:31 -0600 |
| real-clock | tests/acceptance/t01-standard-single-child.test.ts | pg | patched | real-clock | 1 | 0 | 0 | 0 | 0 | 2026-11-20 03:17:31 -0600 | 2026-11-20 03:17:32 -0600 |
| real-clock | tests/acceptance/priority-failures.test.ts | sqljs | patched | real-clock | 7 | 0 | 0 | 0 | 0 | 2026-11-20 03:17:32 -0600 | 2026-11-20 03:17:33 -0600 |
| real-clock | tests/acceptance/priority-failures.test.ts | pg | patched | real-clock | 7 | 0 | 0 | 0 | 0 | 2026-11-20 03:17:33 -0600 | 2026-11-20 03:17:33 -0600 |
| real-clock | tests/acceptance/p2-045/disassociation-bypass.test.ts | sqljs | patched | real-clock | 8 | 0 | 0 | 0 | 0 | 2026-11-20 03:17:33 -0600 | 2026-11-20 03:17:34 -0600 |
| real-clock | tests/acceptance/p2-045/disassociation-bypass.test.ts | pg | patched | real-clock | 8 | 0 | 0 | 0 | 0 | 2026-11-20 03:17:34 -0600 | 2026-11-20 03:17:34 -0600 |
| real-clock | tests/acceptance/p2-045/disassociation-bypass.test.ts | pglite | patched | real-clock | 8 | 0 | 0 | 0 | 0 | 2026-11-20 03:17:35 -0600 | 2026-11-20 03:17:37 -0600 |
| real-clock | tests/security/ab-pd-12-csrf-delegation.test.ts | sqljs | patched | real-clock | 5 | 0 | 0 | 0 | 0 | 2026-11-20 03:17:37 -0600 | 2026-11-20 03:17:38 -0600 |
| real-clock | tests/security/ab-pd-12-csrf-delegation.test.ts | pg | patched | real-clock | 5 | 0 | 0 | 0 | 0 | 2026-11-20 03:17:38 -0600 | 2026-11-20 03:17:38 -0600 |
| around-t01-2026-09-17 | tests/acceptance/t01-standard-single-child.test.ts | sqljs | patched | 2026-09-17 12:00:00 | 1 | 0 | 0 | 0 | 0 | 2026-11-20 03:17:38 -0600 | 2026-11-20 03:17:39 -0600 |
| around-t01-2026-09-17 | tests/acceptance/t01-standard-single-child.test.ts | pg | patched | 2026-09-17 12:00:00 | 1 | 0 | 0 | 0 | 0 | 2026-11-20 03:17:39 -0600 | 2026-11-20 03:17:39 -0600 |
| around-t01-2026-09-17 | tests/acceptance/priority-failures.test.ts | sqljs | patched | 2026-09-17 12:00:00 | 7 | 0 | 0 | 0 | 0 | 2026-11-20 03:17:40 -0600 | 2026-11-20 03:17:40 -0600 |
| around-t01-2026-09-17 | tests/acceptance/priority-failures.test.ts | pg | patched | 2026-09-17 12:00:00 | 7 | 0 | 0 | 0 | 0 | 2026-11-20 03:17:40 -0600 | 2026-11-20 03:17:41 -0600 |
| around-t01-2026-09-17 | tests/acceptance/p2-045/disassociation-bypass.test.ts | sqljs | patched | 2026-09-17 12:00:00 | 8 | 0 | 0 | 0 | 0 | 2026-11-20 03:17:41 -0600 | 2026-11-20 03:17:41 -0600 |
| around-t01-2026-09-17 | tests/acceptance/p2-045/disassociation-bypass.test.ts | pg | patched | 2026-09-17 12:00:00 | 8 | 0 | 0 | 0 | 0 | 2026-11-20 03:17:41 -0600 | 2026-11-20 03:17:42 -0600 |
| around-t01-2026-09-17 | tests/acceptance/p2-045/disassociation-bypass.test.ts | pglite | patched | 2026-09-17 12:00:00 | 8 | 0 | 0 | 0 | 0 | 2026-11-20 03:17:42 -0600 | 2026-11-20 03:17:44 -0600 |
| around-t01-2026-09-17 | tests/security/ab-pd-12-csrf-delegation.test.ts | sqljs | patched | 2026-09-17 12:00:00 | 5 | 0 | 0 | 0 | 0 | 2026-11-20 03:17:44 -0600 | 2026-11-20 03:17:45 -0600 |
| around-t01-2026-09-17 | tests/security/ab-pd-12-csrf-delegation.test.ts | pg | patched | 2026-09-17 12:00:00 | 5 | 0 | 0 | 0 | 0 | 2026-11-20 03:17:45 -0600 | 2026-11-20 03:17:45 -0600 |
| around-pf-2026-10-05 | tests/acceptance/t01-standard-single-child.test.ts | sqljs | patched | 2026-10-05 12:00:00 | 1 | 0 | 0 | 0 | 0 | 2026-11-20 03:17:45 -0600 | 2026-11-20 03:17:46 -0600 |
| around-pf-2026-10-05 | tests/acceptance/t01-standard-single-child.test.ts | pg | patched | 2026-10-05 12:00:00 | 1 | 0 | 0 | 0 | 0 | 2026-11-20 03:17:46 -0600 | 2026-11-20 03:17:47 -0600 |
| around-pf-2026-10-05 | tests/acceptance/priority-failures.test.ts | sqljs | patched | 2026-10-05 12:00:00 | 7 | 0 | 0 | 0 | 0 | 2026-11-20 03:17:47 -0600 | 2026-11-20 03:17:47 -0600 |
| around-pf-2026-10-05 | tests/acceptance/priority-failures.test.ts | pg | patched | 2026-10-05 12:00:00 | 7 | 0 | 0 | 0 | 0 | 2026-11-20 03:17:47 -0600 | 2026-11-20 03:17:48 -0600 |
| around-pf-2026-10-05 | tests/acceptance/p2-045/disassociation-bypass.test.ts | sqljs | patched | 2026-10-05 12:00:00 | 8 | 0 | 0 | 0 | 0 | 2026-11-20 03:17:48 -0600 | 2026-11-20 03:17:49 -0600 |
| around-pf-2026-10-05 | tests/acceptance/p2-045/disassociation-bypass.test.ts | pg | patched | 2026-10-05 12:00:00 | 8 | 0 | 0 | 0 | 0 | 2026-11-20 03:17:49 -0600 | 2026-11-20 03:17:49 -0600 |
| around-pf-2026-10-05 | tests/acceptance/p2-045/disassociation-bypass.test.ts | pglite | patched | 2026-10-05 12:00:00 | 8 | 0 | 0 | 0 | 0 | 2026-11-20 03:17:49 -0600 | 2026-11-20 03:17:52 -0600 |
| around-pf-2026-10-05 | tests/security/ab-pd-12-csrf-delegation.test.ts | sqljs | patched | 2026-10-05 12:00:00 | 5 | 0 | 0 | 0 | 0 | 2026-11-20 03:17:52 -0600 | 2026-11-20 03:17:53 -0600 |
| around-pf-2026-10-05 | tests/security/ab-pd-12-csrf-delegation.test.ts | pg | patched | 2026-10-05 12:00:00 | 5 | 0 | 0 | 0 | 0 | 2026-11-20 03:17:53 -0600 | 2026-11-20 03:17:53 -0600 |
| around-pf-2026-10-06 | tests/acceptance/t01-standard-single-child.test.ts | sqljs | patched | 2026-10-06 12:00:00 | 1 | 0 | 0 | 0 | 0 | 2026-11-20 03:17:53 -0600 | 2026-11-20 03:17:54 -0600 |
| around-pf-2026-10-06 | tests/acceptance/t01-standard-single-child.test.ts | pg | patched | 2026-10-06 12:00:00 | 1 | 0 | 0 | 0 | 0 | 2026-11-20 03:17:54 -0600 | 2026-11-20 03:17:55 -0600 |
| around-pf-2026-10-06 | tests/acceptance/priority-failures.test.ts | sqljs | patched | 2026-10-06 12:00:00 | 7 | 0 | 0 | 0 | 0 | 2026-11-20 03:17:55 -0600 | 2026-11-20 03:17:55 -0600 |
| around-pf-2026-10-06 | tests/acceptance/priority-failures.test.ts | pg | patched | 2026-10-06 12:00:00 | 7 | 0 | 0 | 0 | 0 | 2026-11-20 03:17:55 -0600 | 2026-11-20 03:17:56 -0600 |
| around-pf-2026-10-06 | tests/acceptance/p2-045/disassociation-bypass.test.ts | sqljs | patched | 2026-10-06 12:00:00 | 8 | 0 | 0 | 0 | 0 | 2026-11-20 03:17:56 -0600 | 2026-11-20 03:17:56 -0600 |
| around-pf-2026-10-06 | tests/acceptance/p2-045/disassociation-bypass.test.ts | pg | patched | 2026-10-06 12:00:00 | 8 | 0 | 0 | 0 | 0 | 2026-11-20 03:17:56 -0600 | 2026-11-20 03:17:57 -0600 |
| around-pf-2026-10-06 | tests/acceptance/p2-045/disassociation-bypass.test.ts | pglite | patched | 2026-10-06 12:00:00 | 8 | 0 | 0 | 0 | 0 | 2026-11-20 03:17:57 -0600 | 2026-11-20 03:17:59 -0600 |
| around-pf-2026-10-06 | tests/security/ab-pd-12-csrf-delegation.test.ts | sqljs | patched | 2026-10-06 12:00:00 | 5 | 0 | 0 | 0 | 0 | 2026-11-20 03:17:59 -0600 | 2026-11-20 03:18:00 -0600 |
| around-pf-2026-10-06 | tests/security/ab-pd-12-csrf-delegation.test.ts | pg | patched | 2026-10-06 12:00:00 | 5 | 0 | 0 | 0 | 0 | 2026-11-20 03:18:00 -0600 | 2026-11-20 03:18:01 -0600 |
| around-disassoc-2026-12-20 | tests/acceptance/t01-standard-single-child.test.ts | sqljs | patched | 2026-12-20 12:00:00 | 1 | 0 | 0 | 0 | 0 | 2026-11-20 03:18:01 -0600 | 2026-11-20 03:18:01 -0600 |
| around-disassoc-2026-12-20 | tests/acceptance/t01-standard-single-child.test.ts | pg | patched | 2026-12-20 12:00:00 | 1 | 0 | 0 | 0 | 0 | 2026-11-20 03:18:01 -0600 | 2026-11-20 03:18:02 -0600 |
| around-disassoc-2026-12-20 | tests/acceptance/priority-failures.test.ts | sqljs | patched | 2026-12-20 12:00:00 | 7 | 0 | 0 | 0 | 0 | 2026-11-20 03:18:02 -0600 | 2026-11-20 03:18:02 -0600 |
| around-disassoc-2026-12-20 | tests/acceptance/priority-failures.test.ts | pg | patched | 2026-12-20 12:00:00 | 7 | 0 | 0 | 0 | 0 | 2026-11-20 03:18:02 -0600 | 2026-11-20 03:18:03 -0600 |
| around-disassoc-2026-12-20 | tests/acceptance/p2-045/disassociation-bypass.test.ts | sqljs | patched | 2026-12-20 12:00:00 | 8 | 0 | 0 | 0 | 0 | 2026-11-20 03:18:03 -0600 | 2026-11-20 03:18:03 -0600 |
| around-disassoc-2026-12-20 | tests/acceptance/p2-045/disassociation-bypass.test.ts | pg | patched | 2026-12-20 12:00:00 | 8 | 0 | 0 | 0 | 0 | 2026-11-20 03:18:03 -0600 | 2026-11-20 03:18:04 -0600 |
| around-disassoc-2026-12-20 | tests/acceptance/p2-045/disassociation-bypass.test.ts | pglite | patched | 2026-12-20 12:00:00 | 8 | 0 | 0 | 0 | 0 | 2026-11-20 03:18:04 -0600 | 2026-11-20 03:18:06 -0600 |
| around-disassoc-2026-12-20 | tests/security/ab-pd-12-csrf-delegation.test.ts | sqljs | patched | 2026-12-20 12:00:00 | 5 | 0 | 0 | 0 | 0 | 2026-11-20 03:18:06 -0600 | 2026-11-20 03:18:07 -0600 |
| around-disassoc-2026-12-20 | tests/security/ab-pd-12-csrf-delegation.test.ts | pg | patched | 2026-12-20 12:00:00 | 5 | 0 | 0 | 0 | 0 | 2026-11-20 03:18:07 -0600 | 2026-11-20 03:18:08 -0600 |
| month-boundary-2026-09-30 | tests/acceptance/t01-standard-single-child.test.ts | sqljs | patched | 2026-09-30 23:30:00 | 1 | 0 | 0 | 0 | 0 | 2026-11-20 03:18:08 -0600 | 2026-11-20 03:18:08 -0600 |
| month-boundary-2026-09-30 | tests/acceptance/t01-standard-single-child.test.ts | pg | patched | 2026-09-30 23:30:00 | 1 | 0 | 0 | 0 | 0 | 2026-11-20 03:18:08 -0600 | 2026-11-20 03:18:09 -0600 |
| month-boundary-2026-09-30 | tests/acceptance/priority-failures.test.ts | sqljs | patched | 2026-09-30 23:30:00 | 7 | 0 | 0 | 0 | 0 | 2026-11-20 03:18:09 -0600 | 2026-11-20 03:18:10 -0600 |
| month-boundary-2026-09-30 | tests/acceptance/priority-failures.test.ts | pg | patched | 2026-09-30 23:30:00 | 7 | 0 | 0 | 0 | 0 | 2026-11-20 03:18:10 -0600 | 2026-11-20 03:18:10 -0600 |
| month-boundary-2026-09-30 | tests/acceptance/p2-045/disassociation-bypass.test.ts | sqljs | patched | 2026-09-30 23:30:00 | 8 | 0 | 0 | 0 | 0 | 2026-11-20 03:18:10 -0600 | 2026-11-20 03:18:11 -0600 |
| month-boundary-2026-09-30 | tests/acceptance/p2-045/disassociation-bypass.test.ts | pg | patched | 2026-09-30 23:30:00 | 8 | 0 | 0 | 0 | 0 | 2026-11-20 03:18:11 -0600 | 2026-11-20 03:18:11 -0600 |
| month-boundary-2026-09-30 | tests/acceptance/p2-045/disassociation-bypass.test.ts | pglite | patched | 2026-09-30 23:30:00 | 8 | 0 | 0 | 0 | 0 | 2026-11-20 03:18:11 -0600 | 2026-11-20 03:18:14 -0600 |
| month-boundary-2026-09-30 | tests/security/ab-pd-12-csrf-delegation.test.ts | sqljs | patched | 2026-09-30 23:30:00 | 5 | 0 | 0 | 0 | 0 | 2026-11-20 03:18:14 -0600 | 2026-11-20 03:18:15 -0600 |
| month-boundary-2026-09-30 | tests/security/ab-pd-12-csrf-delegation.test.ts | pg | patched | 2026-09-30 23:30:00 | 5 | 0 | 0 | 0 | 0 | 2026-11-20 03:18:15 -0600 | 2026-11-20 03:18:15 -0600 |
| month-boundary-2026-10-01 | tests/acceptance/t01-standard-single-child.test.ts | sqljs | patched | 2026-10-01 00:30:00 | 1 | 0 | 0 | 0 | 0 | 2026-11-20 03:18:15 -0600 | 2026-11-20 03:18:16 -0600 |
| month-boundary-2026-10-01 | tests/acceptance/t01-standard-single-child.test.ts | pg | patched | 2026-10-01 00:30:00 | 1 | 0 | 0 | 0 | 0 | 2026-11-20 03:18:16 -0600 | 2026-11-20 03:18:16 -0600 |
| month-boundary-2026-10-01 | tests/acceptance/priority-failures.test.ts | sqljs | patched | 2026-10-01 00:30:00 | 7 | 0 | 0 | 0 | 0 | 2026-11-20 03:18:16 -0600 | 2026-11-20 03:18:17 -0600 |
| month-boundary-2026-10-01 | tests/acceptance/priority-failures.test.ts | pg | patched | 2026-10-01 00:30:00 | 7 | 0 | 0 | 0 | 0 | 2026-11-20 03:18:17 -0600 | 2026-11-20 03:18:17 -0600 |
| month-boundary-2026-10-01 | tests/acceptance/p2-045/disassociation-bypass.test.ts | sqljs | patched | 2026-10-01 00:30:00 | 8 | 0 | 0 | 0 | 0 | 2026-11-20 03:18:17 -0600 | 2026-11-20 03:18:18 -0600 |
| month-boundary-2026-10-01 | tests/acceptance/p2-045/disassociation-bypass.test.ts | pg | patched | 2026-10-01 00:30:00 | 8 | 0 | 0 | 0 | 0 | 2026-11-20 03:18:18 -0600 | 2026-11-20 03:18:19 -0600 |
| month-boundary-2026-10-01 | tests/acceptance/p2-045/disassociation-bypass.test.ts | pglite | patched | 2026-10-01 00:30:00 | 8 | 0 | 0 | 0 | 0 | 2026-11-20 03:18:19 -0600 | 2026-11-20 03:18:21 -0600 |
| month-boundary-2026-10-01 | tests/security/ab-pd-12-csrf-delegation.test.ts | sqljs | patched | 2026-10-01 00:30:00 | 5 | 0 | 0 | 0 | 0 | 2026-11-20 03:18:21 -0600 | 2026-11-20 03:18:21 -0600 |
| month-boundary-2026-10-01 | tests/security/ab-pd-12-csrf-delegation.test.ts | pg | patched | 2026-10-01 00:30:00 | 5 | 0 | 0 | 0 | 0 | 2026-11-20 03:18:21 -0600 | 2026-11-20 03:18:22 -0600 |
| month-boundary-2026-12-31 | tests/acceptance/t01-standard-single-child.test.ts | sqljs | patched | 2026-12-31 23:30:00 | 1 | 0 | 0 | 0 | 0 | 2026-11-20 03:18:22 -0600 | 2026-11-20 03:18:23 -0600 |
| month-boundary-2026-12-31 | tests/acceptance/t01-standard-single-child.test.ts | pg | patched | 2026-12-31 23:30:00 | 1 | 0 | 0 | 0 | 0 | 2026-11-20 03:18:23 -0600 | 2026-11-20 03:18:23 -0600 |
| month-boundary-2026-12-31 | tests/acceptance/priority-failures.test.ts | sqljs | patched | 2026-12-31 23:30:00 | 7 | 0 | 0 | 0 | 0 | 2026-11-20 03:18:23 -0600 | 2026-11-20 03:18:24 -0600 |
| month-boundary-2026-12-31 | tests/acceptance/priority-failures.test.ts | pg | patched | 2026-12-31 23:30:00 | 7 | 0 | 0 | 0 | 0 | 2026-11-20 03:18:24 -0600 | 2026-11-20 03:18:25 -0600 |
| month-boundary-2026-12-31 | tests/acceptance/p2-045/disassociation-bypass.test.ts | sqljs | patched | 2026-12-31 23:30:00 | 8 | 0 | 0 | 0 | 0 | 2026-11-20 03:18:25 -0600 | 2026-11-20 03:18:25 -0600 |
| month-boundary-2026-12-31 | tests/acceptance/p2-045/disassociation-bypass.test.ts | pg | patched | 2026-12-31 23:30:00 | 8 | 0 | 0 | 0 | 0 | 2026-11-20 03:18:25 -0600 | 2026-11-20 03:18:26 -0600 |
| month-boundary-2026-12-31 | tests/acceptance/p2-045/disassociation-bypass.test.ts | pglite | patched | 2026-12-31 23:30:00 | 8 | 0 | 0 | 0 | 0 | 2026-11-20 03:18:26 -0600 | 2026-11-20 03:18:28 -0600 |
| month-boundary-2026-12-31 | tests/security/ab-pd-12-csrf-delegation.test.ts | sqljs | patched | 2026-12-31 23:30:00 | 5 | 0 | 0 | 0 | 0 | 2026-11-20 03:18:29 -0600 | 2026-11-20 03:18:29 -0600 |
| month-boundary-2026-12-31 | tests/security/ab-pd-12-csrf-delegation.test.ts | pg | patched | 2026-12-31 23:30:00 | 5 | 0 | 0 | 0 | 0 | 2026-11-20 03:18:29 -0600 | 2026-11-20 03:18:30 -0600 |
| month-boundary-2027-01-01 | tests/acceptance/t01-standard-single-child.test.ts | sqljs | patched | 2027-01-01 00:30:00 | 1 | 0 | 0 | 0 | 0 | 2026-11-20 03:18:30 -0600 | 2026-11-20 03:18:30 -0600 |
| month-boundary-2027-01-01 | tests/acceptance/t01-standard-single-child.test.ts | pg | patched | 2027-01-01 00:30:00 | 1 | 0 | 0 | 0 | 0 | 2026-11-20 03:18:30 -0600 | 2026-11-20 03:18:31 -0600 |
| month-boundary-2027-01-01 | tests/acceptance/priority-failures.test.ts | sqljs | patched | 2027-01-01 00:30:00 | 7 | 0 | 0 | 0 | 0 | 2026-11-20 03:18:31 -0600 | 2026-11-20 03:18:31 -0600 |
| month-boundary-2027-01-01 | tests/acceptance/priority-failures.test.ts | pg | patched | 2027-01-01 00:30:00 | 7 | 0 | 0 | 0 | 0 | 2026-11-20 03:18:31 -0600 | 2026-11-20 03:18:32 -0600 |
| month-boundary-2027-01-01 | tests/acceptance/p2-045/disassociation-bypass.test.ts | sqljs | patched | 2027-01-01 00:30:00 | 8 | 0 | 0 | 0 | 0 | 2026-11-20 03:18:32 -0600 | 2026-11-20 03:18:32 -0600 |
| month-boundary-2027-01-01 | tests/acceptance/p2-045/disassociation-bypass.test.ts | pg | patched | 2027-01-01 00:30:00 | 8 | 0 | 0 | 0 | 0 | 2026-11-20 03:18:32 -0600 | 2026-11-20 03:18:33 -0600 |
| month-boundary-2027-01-01 | tests/acceptance/p2-045/disassociation-bypass.test.ts | pglite | patched | 2027-01-01 00:30:00 | 8 | 0 | 0 | 0 | 0 | 2026-11-20 03:18:33 -0600 | 2026-11-20 03:18:35 -0600 |
| month-boundary-2027-01-01 | tests/security/ab-pd-12-csrf-delegation.test.ts | sqljs | patched | 2027-01-01 00:30:00 | 5 | 0 | 0 | 0 | 0 | 2026-11-20 03:18:35 -0600 | 2026-11-20 03:18:36 -0600 |
| month-boundary-2027-01-01 | tests/security/ab-pd-12-csrf-delegation.test.ts | pg | patched | 2027-01-01 00:30:00 | 5 | 0 | 0 | 0 | 0 | 2026-11-20 03:18:36 -0600 | 2026-11-20 03:18:36 -0600 |
| dst-start-2026-03-08-0130-CST | tests/acceptance/t01-standard-single-child.test.ts | sqljs | patched | 2026-03-08 01:30:00 | 1 | 0 | 0 | 0 | 0 | 2026-11-20 03:18:36 -0600 | 2026-11-20 03:18:37 -0600 |
| dst-start-2026-03-08-0130-CST | tests/acceptance/t01-standard-single-child.test.ts | pg | patched | 2026-03-08 01:30:00 | 1 | 0 | 0 | 0 | 0 | 2026-11-20 03:18:37 -0600 | 2026-11-20 03:18:38 -0600 |
| dst-start-2026-03-08-0130-CST | tests/acceptance/priority-failures.test.ts | sqljs | patched | 2026-03-08 01:30:00 | 7 | 0 | 0 | 0 | 0 | 2026-11-20 03:18:38 -0600 | 2026-11-20 03:18:38 -0600 |
| dst-start-2026-03-08-0130-CST | tests/acceptance/priority-failures.test.ts | pg | patched | 2026-03-08 01:30:00 | 7 | 0 | 0 | 0 | 0 | 2026-11-20 03:18:38 -0600 | 2026-11-20 03:18:39 -0600 |
| dst-start-2026-03-08-0130-CST | tests/acceptance/p2-045/disassociation-bypass.test.ts | sqljs | patched | 2026-03-08 01:30:00 | 8 | 0 | 0 | 0 | 0 | 2026-11-20 03:18:39 -0600 | 2026-11-20 03:18:39 -0600 |
| dst-start-2026-03-08-0130-CST | tests/acceptance/p2-045/disassociation-bypass.test.ts | pg | patched | 2026-03-08 01:30:00 | 8 | 0 | 0 | 0 | 0 | 2026-11-20 03:18:40 -0600 | 2026-11-20 03:18:40 -0600 |
| dst-start-2026-03-08-0130-CST | tests/acceptance/p2-045/disassociation-bypass.test.ts | pglite | patched | 2026-03-08 01:30:00 | 8 | 0 | 0 | 0 | 0 | 2026-11-20 03:18:40 -0600 | 2026-11-20 03:18:43 -0600 |
| dst-start-2026-03-08-0130-CST | tests/security/ab-pd-12-csrf-delegation.test.ts | sqljs | patched | 2026-03-08 01:30:00 | 5 | 0 | 0 | 0 | 0 | 2026-11-20 03:18:43 -0600 | 2026-11-20 03:18:43 -0600 |
| dst-start-2026-03-08-0130-CST | tests/security/ab-pd-12-csrf-delegation.test.ts | pg | patched | 2026-03-08 01:30:00 | 5 | 0 | 0 | 0 | 0 | 2026-11-20 03:18:43 -0600 | 2026-11-20 03:18:44 -0600 |
| dst-start-2026-03-08-0330-CDT | tests/acceptance/t01-standard-single-child.test.ts | sqljs | patched | 2026-03-08 03:30:00 | 1 | 0 | 0 | 0 | 0 | 2026-11-20 03:18:44 -0600 | 2026-11-20 03:18:44 -0600 |
| dst-start-2026-03-08-0330-CDT | tests/acceptance/t01-standard-single-child.test.ts | pg | patched | 2026-03-08 03:30:00 | 1 | 0 | 0 | 0 | 0 | 2026-11-20 03:18:44 -0600 | 2026-11-20 03:18:45 -0600 |
| dst-start-2026-03-08-0330-CDT | tests/acceptance/priority-failures.test.ts | sqljs | patched | 2026-03-08 03:30:00 | 7 | 0 | 0 | 0 | 0 | 2026-11-20 03:18:45 -0600 | 2026-11-20 03:18:46 -0600 |
| dst-start-2026-03-08-0330-CDT | tests/acceptance/priority-failures.test.ts | pg | patched | 2026-03-08 03:30:00 | 7 | 0 | 0 | 0 | 0 | 2026-11-20 03:18:46 -0600 | 2026-11-20 03:18:47 -0600 |
| dst-start-2026-03-08-0330-CDT | tests/acceptance/p2-045/disassociation-bypass.test.ts | sqljs | patched | 2026-03-08 03:30:00 | 8 | 0 | 0 | 0 | 0 | 2026-11-20 03:18:47 -0600 | 2026-11-20 03:18:47 -0600 |
| dst-start-2026-03-08-0330-CDT | tests/acceptance/p2-045/disassociation-bypass.test.ts | pg | patched | 2026-03-08 03:30:00 | 8 | 0 | 0 | 0 | 0 | 2026-11-20 03:18:47 -0600 | 2026-11-20 03:18:48 -0600 |
| dst-start-2026-03-08-0330-CDT | tests/acceptance/p2-045/disassociation-bypass.test.ts | pglite | patched | 2026-03-08 03:30:00 | 8 | 0 | 0 | 0 | 0 | 2026-11-20 03:18:48 -0600 | 2026-11-20 03:18:51 -0600 |
| dst-start-2026-03-08-0330-CDT | tests/security/ab-pd-12-csrf-delegation.test.ts | sqljs | patched | 2026-03-08 03:30:00 | 5 | 0 | 0 | 0 | 0 | 2026-11-20 03:18:51 -0600 | 2026-11-20 03:18:52 -0600 |
| dst-start-2026-03-08-0330-CDT | tests/security/ab-pd-12-csrf-delegation.test.ts | pg | patched | 2026-03-08 03:30:00 | 5 | 0 | 0 | 0 | 0 | 2026-11-20 03:18:52 -0600 | 2026-11-20 03:18:53 -0600 |
| dst-end-2026-11-01-0030-CDT | tests/acceptance/t01-standard-single-child.test.ts | sqljs | patched | 2026-11-01 00:30:00 | 1 | 0 | 0 | 0 | 0 | 2026-11-20 03:18:53 -0600 | 2026-11-20 03:18:53 -0600 |
| dst-end-2026-11-01-0030-CDT | tests/acceptance/t01-standard-single-child.test.ts | pg | patched | 2026-11-01 00:30:00 | 1 | 0 | 0 | 0 | 0 | 2026-11-20 03:18:53 -0600 | 2026-11-20 03:18:54 -0600 |
| dst-end-2026-11-01-0030-CDT | tests/acceptance/priority-failures.test.ts | sqljs | patched | 2026-11-01 00:30:00 | 7 | 0 | 0 | 0 | 0 | 2026-11-20 03:18:54 -0600 | 2026-11-20 03:18:55 -0600 |
| dst-end-2026-11-01-0030-CDT | tests/acceptance/priority-failures.test.ts | pg | patched | 2026-11-01 00:30:00 | 7 | 0 | 0 | 0 | 0 | 2026-11-20 03:18:55 -0600 | 2026-11-20 03:18:55 -0600 |
| dst-end-2026-11-01-0030-CDT | tests/acceptance/p2-045/disassociation-bypass.test.ts | sqljs | patched | 2026-11-01 00:30:00 | 8 | 0 | 0 | 0 | 0 | 2026-11-20 03:18:55 -0600 | 2026-11-20 03:18:56 -0600 |
| dst-end-2026-11-01-0030-CDT | tests/acceptance/p2-045/disassociation-bypass.test.ts | pg | patched | 2026-11-01 00:30:00 | 8 | 0 | 0 | 0 | 0 | 2026-11-20 03:18:56 -0600 | 2026-11-20 03:18:57 -0600 |
| dst-end-2026-11-01-0030-CDT | tests/acceptance/p2-045/disassociation-bypass.test.ts | pglite | patched | 2026-11-01 00:30:00 | 8 | 0 | 0 | 0 | 0 | 2026-11-20 03:18:57 -0600 | 2026-11-20 03:19:00 -0600 |
| dst-end-2026-11-01-0030-CDT | tests/security/ab-pd-12-csrf-delegation.test.ts | sqljs | patched | 2026-11-01 00:30:00 | 5 | 0 | 0 | 0 | 0 | 2026-11-20 03:19:00 -0600 | 2026-11-20 03:19:01 -0600 |
| dst-end-2026-11-01-0030-CDT | tests/security/ab-pd-12-csrf-delegation.test.ts | pg | patched | 2026-11-01 00:30:00 | 5 | 0 | 0 | 0 | 0 | 2026-11-20 03:19:01 -0600 | 2026-11-20 03:19:02 -0600 |
| dst-end-2026-11-01-0230-CST | tests/acceptance/t01-standard-single-child.test.ts | sqljs | patched | 2026-11-01 02:30:00 | 1 | 0 | 0 | 0 | 0 | 2026-11-20 03:19:02 -0600 | 2026-11-20 03:19:03 -0600 |
| dst-end-2026-11-01-0230-CST | tests/acceptance/t01-standard-single-child.test.ts | pg | patched | 2026-11-01 02:30:00 | 1 | 0 | 0 | 0 | 0 | 2026-11-20 03:19:03 -0600 | 2026-11-20 03:19:04 -0600 |
| dst-end-2026-11-01-0230-CST | tests/acceptance/priority-failures.test.ts | sqljs | patched | 2026-11-01 02:30:00 | 7 | 0 | 0 | 0 | 0 | 2026-11-20 03:19:04 -0600 | 2026-11-20 03:19:05 -0600 |
| dst-end-2026-11-01-0230-CST | tests/acceptance/priority-failures.test.ts | pg | patched | 2026-11-01 02:30:00 | 7 | 0 | 0 | 0 | 0 | 2026-11-20 03:19:05 -0600 | 2026-11-20 03:19:06 -0600 |
| dst-end-2026-11-01-0230-CST | tests/acceptance/p2-045/disassociation-bypass.test.ts | sqljs | patched | 2026-11-01 02:30:00 | 8 | 0 | 0 | 0 | 0 | 2026-11-20 03:19:06 -0600 | 2026-11-20 03:19:06 -0600 |
| dst-end-2026-11-01-0230-CST | tests/acceptance/p2-045/disassociation-bypass.test.ts | pg | patched | 2026-11-01 02:30:00 | 8 | 0 | 0 | 0 | 0 | 2026-11-20 03:19:06 -0600 | 2026-11-20 03:19:07 -0600 |
| dst-end-2026-11-01-0230-CST | tests/acceptance/p2-045/disassociation-bypass.test.ts | pglite | patched | 2026-11-01 02:30:00 | 8 | 0 | 0 | 0 | 0 | 2026-11-20 03:19:07 -0600 | 2026-11-20 03:19:09 -0600 |
| dst-end-2026-11-01-0230-CST | tests/security/ab-pd-12-csrf-delegation.test.ts | sqljs | patched | 2026-11-01 02:30:00 | 5 | 0 | 0 | 0 | 0 | 2026-11-20 03:19:09 -0600 | 2026-11-20 03:19:10 -0600 |
| dst-end-2026-11-01-0230-CST | tests/security/ab-pd-12-csrf-delegation.test.ts | pg | patched | 2026-11-01 02:30:00 | 5 | 0 | 0 | 0 | 0 | 2026-11-20 03:19:10 -0600 | 2026-11-20 03:19:11 -0600 |
| neg-2026-10-02 | tests/acceptance/priority-failures.unmodified.test.ts | sqljs | unmodified | 2026-10-02 12:00:00 | 6 | 1 | 0 | 0 | 1 | 2026-11-20 03:19:47 -0600 | 2026-11-20 03:19:48 -0600 |
| neg-2026-10-03 | tests/acceptance/priority-failures.unmodified.test.ts | sqljs | unmodified | 2026-10-03 12:00:00 | 6 | 1 | 0 | 0 | 1 | 2026-11-20 03:19:48 -0600 | 2026-11-20 03:19:48 -0600 |
| neg-2026-10-04 | tests/acceptance/priority-failures.unmodified.test.ts | sqljs | unmodified | 2026-10-04 12:00:00 | 6 | 1 | 0 | 0 | 1 | 2026-11-20 03:19:48 -0600 | 2026-11-20 03:19:49 -0600 |
