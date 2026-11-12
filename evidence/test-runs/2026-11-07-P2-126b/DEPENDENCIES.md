# Dependencies and boundaries (P2-126b, including Nov 12 resume)

Recorded decisions and P2-120d rulings are input, not independently obtained user approval. Q-RF5-A/B, guardian-on-foot PF2, and Q2 values remain UNAPPROVED; fail-closed working behavior was tested only. Q1/Q2/Q4, custody, bypass, delegate-without-QR, unresolved RG016 remain out of scope. No audit purge or automatic retention.

Explicit not-run blockers unchanged: school-local midnight and DST clock controls; final guardian-on-foot policy; person-specific authorized_driver mapping; Security NF14 closure; fresh different-delegate after return (Q-RTC1, fail-closed cell executed separately); concurrent fresh-delegate/stale permission; absent and dismissed-other public transition races; HTTP invitation-revoke race; visual browser regression; p2-080 embedded-only baseline not run on TCP (no fallback used).

RF5 classification of the 177 candidate cells: 21 required (all executed; 20 passed, 1 failed consumed-verification), 106 covered-by-E-line (not accepted as additional executed passes), 50 N/A, each recorded with reasons in RF5-177-CLASSIFICATION.json.

Product under test remains a2227ecb. Main 2ffe0a2a/5e4537d1 used only as a recorded overlay of four RCC real-API test fixtures (P2-124b / ac4fdb22). P2-120c OpenAPI and validate-schemas.mjs were not overlaid (see MAIN-SHA-DIFF.md).
