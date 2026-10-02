# Commands (local, synthetic)

Worktree: `/workspace/rideguard-wt-security-p2027c` on `task/P2-027c-sec010-recheck` from `71e9f87`.
`node_modules` was a temporary symlink to `/workspace/rideguard/node_modules` and is not part of the commit.

```
node --import tsx evidence/test-runs/2026-10-02-p2-027c-security-recheck/sec010-recheck-probe.ts
node --import tsx --test services/cloud-api/test/media-url-sec010-p2-027.test.ts
sha256sum docs/security/findings/SEC-004.md
```
