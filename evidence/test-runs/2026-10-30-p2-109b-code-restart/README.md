# P2-109b — code-only demo restart to product efce4fd (Coordinator GO 3:02 PM CT 2026-10-30)
Gates: QA P2-108e PASS; Security P2-111s GO-with-notes (code-only). Worktree /workspace/rideguard-wt-devops-p2109b, branch task/P2-109b-code-restart, base efce4fd.
P2-109 evidence (cutover to 66775d3, 0018, cv copy journeys) is referenced, not copied: /workspace/rideguard-wt-devops-p2109 branch task/P2-109-cutover-prep @ 433811b,
evidence/test-runs/2026-10-30-p2-109-cutover-prep/.
- `git diff --name-only 66775d3 efce4fd -- '*migrations*'` -> empty (no database/ or seed changes either; product delta = services/cloud-api/src/services/authorizationProtocolService.ts +21, P2-111).
- restart.sh base|plan|restart|verify; logs in run/. npm ci: 10-root-npm-ci.log; prebuilds: 11-prebuilds.log.
- Backup: /workspace/rideguard-backups/2026-10-30-p2-109b-restart/ (run/base-SHA256SUMS). Data-only diff vs P2-109's post-0018 dump: identical except pg_dump \restrict keys.
- Leftovers: next dev (Next 16) rewrites apps/{teacher,parent,delegate}-web/next-env.d.ts to `.next/dev/types/...` at every start; reverted with git checkout
  after start (stays reverted while running; reappears on the next `next dev` start, so revert again; do not commit).
  next dev scaffolds AGENTS.md/CLAUDE.md into apps/ only when it detects an AI-agent env (next/dist/server/lib/generate-agent-files.js via @vercel/detect-agent);
  restart.sh unsets those env vars, so none were created in p2109b. The 4 copies in p2109 (apps/{delegate,parent}-web/{AGENTS,CLAUDE}.md, created 14:48:11 by
  P2-109 step d/e) were verified auto-generated (Next marker block / "@AGENTS.md") and deleted; p2109 next-env.d.ts reverted.
  Not touched: the same untracked pair + next-env.d.ts changes in /workspace/rideguard-wt-devops-p2089 (old demo worktree).
