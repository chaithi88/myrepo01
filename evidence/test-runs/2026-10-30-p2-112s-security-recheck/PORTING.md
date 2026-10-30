# P2-112s porting notes
- probe-p2112s.test.mts: new; helpers from probe-p2111s-nf17 (P2-111s). Whole-DB snapshot (every base table) replaces the P2-111s 8-table list.
- Run 1 on b2e01c1f sqljs (not kept separately, overwritten): two probe bugs, fixed before any result was used:
  (a) O right-visit checks used vA after the consumed setup had rebound A's dismissal to vK -> right-visit validates were (correctly) WRONG_SCOPE; now uses vK.
  (b) F input-echo check matched the 1-char value ' ' against the body; now only checks trimmed values of >= 3 chars.
- Control tree efce4fd = /workspace/rideguard-wt-security-p2111s (HEAD has P2-111s evidence-only commits; run.sh logs the non-evidence diff vs efce4fd = 0 files).
- Regression probes copied from P2-111s with paths repointed to the p2112s worktree; PGlite/pg replay compare is canonical JSON (P2-111s PORTING).
- (c) PGlite/pg idempotency_record.response_body comes back as a parsed JSONB object; canon() now stringifies objects (run 1 on PGlite failed 14/17 only on that compare; bodies themselves were neutral).
