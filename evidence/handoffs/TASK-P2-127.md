# P2-127 + P2-127b — local synthetic operations only

Input main: 501fe3e2. Serving product ff0554ab, untouched. Observed Nov 7, 2026, approximately 2:48–2:50 PM CST (America/Chicago).

## Objective / requirements
Item 13 dry-run only; NF-13/NF-15 token-at-rest cleanup, SEC privacy; specs 02,06,12–14, item 8 parity deferral. Read AGENTS, README, specs 01/03/05 and requested specs in docs/source-package, coordinator decision record, P2-105/105b cleanup helpers/contracts, P2-072 and P2-109 evidence. Local dependency exception: work requires this shared computer's existing demo; no cloud agent/repo, clone, push or product edits.

## Outcome / exact scope
Scope established unambiguously from cleanup helpers and contracts: cloud public.idempotency_record.response_body JSON acceptToken ONLY for POST /v1/invitations; claimToken ONLY for POST /v1/delegations. Matched rows 0/0, exact composite primary-key row sets EMPTY. Edge check 0/0 (not an apply target). No cleanup needed now. No raw token, response body, request hash or key value selected. Proposed SQL: evidence/test-runs/2026-11-07-p2-127-token-dry-run/proposed-cleanup.NOT-EXECUTED.sql, two exact empty-set FALSE-guarded UPDATE statements as TEXT ONLY. No UPDATE, even rollback-wrapped, executed. History preserved by doing nothing; no DELETE.

## Backups / verification
Private backup path: /workspace/rideguard-backups/2026-11-07-p2-127-144831/
UMASK 077, directory 700; dumps, SHA256SUMS and TOC files 600. Requested 600 directory corrected to traversable private 700. Unix privacy is not encryption or same-user-agent isolation. SHA256SUMS.backups contains safe dump checksums only. Each dump pg_dump 18.6 -Fc, PGOPTIONS default_transaction_read_only=on; sha256sum -c PASS for both; pg_restore --list PASS for both. No restore rehearsal performed. No cross-DB atomic snapshot guarantee.

## Methods / results
psql -X -v ON_ERROR_STOP=1 -h 127.0.0.1 -U rideguard -d <db> -f inventory-readonly.sql, under PGOPTIONS default_transaction_read_only=on; BEGIN REPEATABLE READ READ ONLY + SHOW transaction_read_only=on. Query only metadata, route/key-presence counts and table counts. Both after inventories exactly diff equal to before. No unrelated API reads (claims/delegations may lazy-expire); only GET /health for APIs and / for UIs. API health PASS, all UI HTTP 200; see health JSON, ui-status.txt, listeners.txt and allowlisted live-processes.json. Same PG 38233 and app listener PIDs 440128/440274/440227/440303/440305/440304. Six app cwd paths map to p2109f-serve whose HEAD is ff0554ab. All seven listeners loopback. Edge health live actuation false. No restart, direct data writes, migrations, seeds, sessions, QR helpers or journey operations. Count equality alone cannot prove absence of all concurrent same-count data edits by other agents; read-only transactions and restricted HTTP endpoints are the no-write control for this task.

## Dedicated tool / docs
/workspace/rideguard-tools/embedded-pg-18.4/ installed from existing infra package+lock with npm ci --ignore-scripts --no-audit --no-fund, pinned embedded-postgres 18.4.0-beta.17. Reviewed hydrate-symlinks helper executed in dedicated package cwd. postgres and pg_ctl --version PASS 18.4. Never touched p2089 install/live cluster. No cluster initialization or service created, so none to stop. Version-only smoke; no disposable cluster restore/integration test claimed. Runbook §7b records future copy-only verification, tool maintenance and item8 parity deferral/current metadata. §2 and stale §7b delegate-web startup text corrected. Product/database code unchanged. Interfaces/migrations: none.

## Next owner / readiness / rollback
Coordinator reviews dry-run; no apply performed or necessary at this snapshot. Future workflow verification is documented, NOT RUN; claim/invitation writes prohibited on live. Refresh inventory and backup before any later approval; never widen guarded empty set. Runbook records prerequisites, success/replay/denial checks on isolated copy. Rollback: none for DB (no changes); docs revert by new commit if needed, tool simply retained; m-db rollback remains print-only. Local operations evidence only, no production/pilot/G1 claim.
