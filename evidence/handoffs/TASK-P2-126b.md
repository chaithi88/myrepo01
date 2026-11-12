# TASK-P2-126b QA handoff

Local branch `task/P2-126-qa` (tip recorded at handoff write 2026-11-12T17:07:51.613546-06:00; see the commit that adds this file). Product remains `a2227ecb`. Not full acceptance. Security does not close NF-14.

Main evidence: `evidence/test-runs/2026-11-07-P2-126b/SUMMARY.md`.

Authoritative current primary: 217 passed / 1 failed / 1 skipped / 11 not-run. The failure is RF5 consumed-verification 201 after RTC versus the P2-120d required refusal cell; downstream release stays refused. O2 lazy-expiry permitted per P2-120d and rerun passed. Canonical official 121/0 is supported (Nov 7 and Nov 12). Legacy official guardian 11/0, handoff 7/0, QR 10/0 + 2 superseded skips confirmed. RCC real-API 77/0 on a2227ecb plus P2-124b test fixtures from 2ffe0a2a/5e4537d1; fixtures reverted after the run.

Open: NF14 Security gate, Q-RTC1, PF2 pending items, and other DEPENDENCIES.md blockers. Questions in QUESTIONS.md; no peer messages sent. No production/hardware/messages/push, no demo changes, no push/merge/history rewrite.
