# P2-108s probe porting notes (from P2-106s @ 1353e75)

- All probes/helpers copied from evidence/test-runs/2026-10-30-p2-106s-security-final-recheck/ at 1353e75.
- Mechanical substitutions: worktree path -> /workspace/rideguard-wt-security-p2108s; evidence dir -> this dir;
  port 55882 -> 55883; DB prefix rg_sec_p2106s -> rg_sec_p2108s; /tmp/pg-p2106s -> /tmp/pg-p2108s;
  /tmp/p2106s-pgdir -> /tmp/p2108s-pgdir; RG_QA_TASK=P2-108s.
- run-probes.sh (new) exports PROBE_NF16=fixed PROBE_NF13=fixed PROBE_FIXED=1 so the probes assert the FIXED
  behaviour (pre-fix "defect reproduced" branches are not used). No expectation was relaxed.
- probe-p2106s-inv: C2 assertion fixed per Coordinator - now asserts both200==0 AND count of DENIED invitations
  with an ACTIVE relationship == 0 AND per-round bad list empty. X1-X3 fixed-mode expectations
  (409 INVITATION_EXPIRED / INVITATION_NOT_OPEN, 0 rels). New X4 (deny after approve), X5 (accept after deny),
  X6 (stale-version accept). N1 additionally checks replay shape + accept with original token under NF13=fixed.
- probe-p2108s-nf16 (new): per-round judge (exactly one 200 unless scenario allows 0/1, losers 409, no 5xx,
  state consistent with relationships, <=1 active relationship). Scenarios A,B,E,F,G,H,I. pg default N2=24/N3=12.
- probe-p2108s-tokens (new): raw scan of every column of every table for plaintext acceptToken/claimToken;
  bearer-from-DB attempts on resolve / approve-access / presentations; legit claim/approve/QR/renew flow;
  legacy cleanup scripts (dry-run/apply/re-run). Cleanup modules imported lazily inside L1 so the probe also
  loads against pre-fix trees for control runs.
- p2099-recheck carries the P2-106s 422 staging change unchanged.
