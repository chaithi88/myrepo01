# TASK-P2-126 QA handoff

Local branch task/P2-126-qa; product a2227ecb. NOT full acceptance / no Security closure. Main evidence: evidence/test-runs/2026-11-07-P2-126/SUMMARY.md. Machine statuses: case-matrix.json, attempts-matrix.json, supplemental-case-matrix.json; extra RF5 gaps: RF5-CROSSPRODUCT-GAPS.json. All21 groups enumerated.

Independent184 variants:183pass/1fail O2-expired lazy-expiry write during refused reserve; Architect/Backend ruling required. Standard baseline adds8pass and known-open retain1skip;11explicit blocked variants. RCC real-API80pass/7fail; legacy QR4fail, guardian3fail, handoff5fail retained, not declared green. Details/owners/repros/commands in SUMMARY and matrices. QA path edits review separate, no product edits. Security NF14 final gate missing; only Security closes.

Exact clarification questions in QUESTIONS.md; no peer messages sent. Dependencies and unexecuted scope in DEPENDENCIES.md. Final local commit identifies this file; no remote publishing. Cleanup and scan reports verify own QA shutdown and unchanged demo PIDs. No production/hardware/messages/push or demo changes.

P2-126b correction: canonical initial115pass/6fail and full rerun121pass/0fail are separate attempts, not contradictory final rows. QA owns missing authority/version classification. Raw outputs preserved; audit and committed-tree follow-up in evidence/test-runs/2026-11-07-P2-126b/.
