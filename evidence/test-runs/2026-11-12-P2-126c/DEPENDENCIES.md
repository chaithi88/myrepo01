# Dependencies and boundaries — P2-126c

- Architect P2-120e ruling (b) and recorded decisions are input, not independently obtained user approval. The consumed-verification-fresh oracle in tests/acceptance/p2-126b/rulings.mts was not modified.
- Q-RTC1 remains a pending product decision. Current fail-closed 409 VISIT_PARTY_CONFLICT was re-tested and passed; this is not an approved swap policy.
- PF-2 guardian-on-foot and person-specific authorized_driver mapping remain unapproved. As-built tests ran; final policy was not invented.
- NF-14 Security closure is still prep-only. QA verification controls passed; Security alone closes the gate.
- disposition-unknown-state-r4-p2-094 is a known date-dependent failure (Backend P2-123f). It was not run in this task and is not a P2-126c regression.
- No new database migrations after 0019 on d0d25eb5. No production, hardware, messages, push, demo ports, or run-p2091.sh invocation (RG_QA_PG_* would have been unset by run.py if it had been used).
