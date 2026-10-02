# Commands (worktree /workspace/rideguard-wt-security-p2025c)

```
git rev-parse HEAD
# ea85097bcba123a0416c31b54ec16cf3a77c8f13
git merge-base --is-ancestor f446e4b HEAD

node --import tsx evidence/test-runs/2026-10-02-p2-025c-security-recheck/sec016-mobile-probe.ts
# SEC016_MOBILE_PROBE 4/4

cd apps/parent-mobile && node --import tsx --test test/*.test.ts
# tests 18, pass 18, fail 0

cd apps/parent-mobile && tsc -p tsconfig.json --noEmit
# exit 0
```

Typecheck used the worktree sources with the existing parent-mobile Expo install (same package.json as tip; no package.json delta since `4551a47`). Probe and unit tests imported worktree `apps/parent-mobile/src` plus `@rideguard/api-client` at this tip.
