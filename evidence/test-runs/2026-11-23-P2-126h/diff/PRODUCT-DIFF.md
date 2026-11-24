# Product diff for P2-126h (verified in /workspace/rideguard)

All SHAs resolved in `/workspace/rideguard` on 2026-11-23, America/Chicago (CST, UTC-6).
Coordinator claims were checked against git, not taken as given.

## Verified SHAs

| label | full SHA | subject | date (iso-strict) |
|---|---|---|---|
| local main / P2-126h base | `7be6c7ba34f7431b284d3556772021c1754b4437` | Update board: P2-126g merged (c15fe1a6); assign P2-126h oracle alignment to ADR-013/P2-120f | 2026-11-23T21:09:15-06:00 |
| P2-126g merge | `c15fe1a6ffdfbea42a6a1cf73f668f61471426d4` | Merge task/P2-126g-qa (QA HEAD journey run on 903e70e3; surfaces P2-120f J2.06R/J2S.06R oracle update) | 2026-11-23T21:09:00-06:00 |
| P2-120f merge | `ecca06636dde2d9818f5cde7cf732b78f2fa4172` | Merge P2-120f (Architect: authz revision + audit coverage contracts; pending Security review of contract deltas) | 2026-11-12T18:54:03-06:00 |
| P2-123k-a merge | `6de3764927c70b23417e147965e8c0ceade03429` | Merge P2-123k-a Backend (AR-1/2/3 server-derived revision, C1/C3/C5/C8/C11/C13, OBS-10; pending Security) | 2026-11-20T03:46:24-06:00 |
| P2-126g official3 base | `903e70e3ec8a0e9c2dc03ae0a86b384042925066` | Board: sync Nov 20-23 deliveries through P2-125s5 GO; assign P2-126g QA + P2-123l Backend; record NF-28 | 2026-11-23T20:58:30-06:00 |

Ancestry: `903e70e3`, `c15fe1a6`, `ecca0663`, and `6de37649` are all ancestors of `7be6c7ba`. `903e70e3` is current `main`'s parent range start; `7be6c7ba` is current `main`. `ecca0663` and `6de37649` are also ancestors of `903e70e3`.

`903e70e3..7be6c7ba` commits (4): `02811fd2` (P2-126g evidence), `1c8e7b3a` (P2-126g handoff), `c15fe1a6` (merge), `7be6c7ba` (board).

Exact `git diff --stat 903e70e3..7be6c7ba` is in `stat-903e70e3-7be6c7ba.txt`. Name-status: `names-903e70e3-7be6c7ba.txt`.

```
git diff --shortstat 903e70e3..7be6c7ba
 149 files changed, 15254 insertions(+), 356 deletions(-)
```

Classification of those 149 paths: `docs/delivery/tasks.csv` (1) + P2-126g evidence/handoff (148). **Zero** paths under `apps/`, `packages/`, `services/`, `infra/`, or `database/`.

## Runtime-identical check (blob compare)

Every non-test file under `apps/`, `packages/`, `services/`, `infra/`, and `database/` was blob-compared between `903e70e3` and `7be6c7ba`: no files added, removed, or blob-changed. Product tests in those trees are also unchanged (0).

**Finding:** `7be6c7ba` is runtime- and migration-identical to `903e70e3`. Canonical TCP pg 121 is therefore **not-run** in P2-126h, citing P2-126g tip `1c8e7b3a` on `903e70e3` (`121/0/0/0`, 2026-11-23 21:05:24–21:05:36 CST, migrate through `0019`).

## ADR-013 / P2-120f contract (verified)

`docs/architecture/DECISIONS.md` line 181 (ADR-013 error-code table, SHA `7be6c7ba`):

> `STALE_AUTHORIZATION` | 409 | **P2-120f (follow-on from Security P2-125s2 AR-1/2/3).** (a) as built on delegation-route and party-route **reserve** and both **commits** (`releaseCommit.ts` `decideReserve` / `decideCommit`: sent or reserved `authorizationRevision` is not the grant's current `authorization_revision`). (b) NEW on `recordDriverVerification`: a sent revision that is not the matched delegate grant's current `authorization_revision`; **nothing written**; checked last, after `AUTHORIZATION_INVALID`. | (a) + (b) NEW

`ecca0663` is the P2-120f merge (parents `86c7b76f` + `d5013891`). It added the ADR-013 row, `docs/architecture/P2-120f_AUTHZ_REVISION_AND_AUDIT_COVERAGE.md`, OpenAPI `recordDriverVerification` / `authorizationRevision` / `STALE_AUTHORIZATION` examples, and related contracts. OpenAPI `recordDriverVerification` at `7be6c7ba` states: for a delegate party, a sent `authorizationRevision` that is not the grant's current `authorization_revision` returns **409 `STALE_AUTHORIZATION`** ("Authorization revision mismatch"); nothing written; last refusal after `AUTHORIZATION_INVALID`.

P2-123k-a (`6de37649`) is the Backend implementation of that (b) NEW behavior; it is already in `903e70e3` / `7be6c7ba`. P2-126g showed J2.06R / J2S.06R still expecting 201 then a later 403 handoff — that oracle is what P2-126h updates.
