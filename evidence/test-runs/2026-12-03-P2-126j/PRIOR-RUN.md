# What happened to the Nov 23 P2-126j run

Investigated 2026-12-03, America/Chicago (CST, UTC-6), in `/workspace/rideguard` and on this box. This Dec 3 run is a fresh baseline; the Nov 23 work is not recoverable here.

## Findings

- `/workspace/rideguard-wt-qa-p2126j` does not exist on disk (checked at 19:00:33 CST).
- `git rev-parse d3ece920` and `git rev-parse b16695d1` fail. Those SHAs (Nov 23 tip and evidence commit) are not in this object database.
- `git branch -a`, `git show-ref`, and `git log --all --grep=126j` find **no** `task/P2-126j-qa` branch or P2-126j QA commits. The only history hit is the board commit `5015e797` (“assign QA P2-126j…”), which is on `main`.
- `git reflog --all` likewise has no `d3ece920` / `b16695d1` / `task/P2-126j-qa` entries — only the `5015e797` board line dated 2026-11-23T23:12:07-06:00.
- No `evidence/test-runs/*126j*` directories exist under `/workspace/rideguard` or other `/workspace/*` worktrees. `/tmp/*p2126j*` is also absent.
- Because no stale `task/P2-126j-qa` ref exists, this fresh run uses branch name `task/P2-126j-qa` (not `-r2`). Nothing was deleted.

## What is still in `/workspace/rideguard` history

These SHAs all resolve and are ancestors of current `main` `ba009a1a`:

| SHA | subject |
|---|---|
| `c72f57fe` | Merge task/P2-126i-qa (official3 138/0/5/0 + canonical pg 121/0/0/0) |
| `7b5b1f80` | P2-126i QA handoff (still checked out in `/workspace/rideguard-wt-qa-p2126i`) |
| `a826b8c1` | Merge task/P2-123m-s6-followup (Security GO runtime) |
| `5bc366e8` | Merge task/P2-125s7-security-p2123m-recheck |
| `5015e797` | Board: P2-125s7 merged; assign QA P2-126j (Nov 23 base of the lost run) |

There is **no** merge of P2-126j QA into `main`. The Nov 23 task was local-commits-only and was never merged or pushed, so its objects lived only on the worktree branch.

## Likely cause

The Nov 23 box root filesystem was `/dev/vdb` with ~42G used and inode use ~80%. This box has root on `/dev/vdc` (5.4G used, inode use 4%) and mounts `/workspace` on `/dev/vdb`. That matches a box replacement / refresh: `main` history through later merged work (P2-129b, P2-131, …) was restored, but unpushed worktree branches such as `task/P2-126j-qa` (`d3ece920`) were not in the snapshot and are gone.
