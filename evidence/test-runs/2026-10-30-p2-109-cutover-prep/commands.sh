# [0] 2026-10-30T14:08:25-0500
ss -ltnp | grep -E ':(5432|4000|4100|5173|3002|3003|3004|55432)\b'; ps -o pid,lstart,args -p 38233,40516,40522,40465,40548,40558 | cut -c1-160; for p in 40516 40522 40465 40548 40558; do echo "$p cwd=$(readlink /proc/$p/cwd)"; done; for u in http://127.0.0.1:4000/health http://127.0.0.1:4100/health http://127.0.0.1:5173/ http://127.0.0.1:3002/ http://127.0.0.1:3003/; do echo "$u -> $(curl -s -o /dev/null -w '%{http_code}' --max-time 60 $u)"; done; git -C /workspace/rideguard-wt-devops-p2089 rev-parse --short HEAD
# [1] 2026-10-30T14:08:33-0500
git diff --stat 1db6e61 d8a7a17; echo '--- non-evidence/non-docs paths:'; git diff --name-only 1db6e61 d8a7a17 | grep -vE '^(evidence|docs)/' ; echo '--- commits:'; git log --oneline 1db6e61..d8a7a17; echo '--- 1db6e61 is ancestor:'; git merge-base --is-ancestor 1db6e61 d8a7a17 && echo yes
# [1] 2026-10-30T14:08:38-0500
for f in $(git diff --name-only 1db6e61 d8a7a17 | grep -vE '^(evidence|docs)/'); do echo "$f <- $(git log --format='%h %s' 1db6e61..d8a7a17 --no-merges -- $f | cut -c1-90 | tr '\n' ';')"; done; echo '--- runtime product code (apps/ services/ packages/*/src database/):'; git diff --stat 1db6e61 d8a7a17 -- apps services database 'packages/*/src' infra
# [2] 2026-10-30T14:08:39-0500
npm ci
# [3] 2026-10-30T14:08:51-0500
ls database/migrations | sort; echo '--- newer than 0017:'; ls database/migrations | sort | awk '$0 > "0017"' ; echo '--- 0018 last commit:'; git log --format='%h %s' -- database/migrations/0018* ; echo '--- 0018 diff c8def5f..d8a7a17 (empty = unchanged):'; git diff --stat c8def5f d8a7a17 -- database/migrations/0018*; echo '--- blob ids:'; git rev-parse c8def5f:$(git ls-tree --name-only c8def5f database/migrations/ | grep 0018) d8a7a17:$(git ls-tree --name-only d8a7a17 database/migrations/ | grep 0018); echo '--- schema.sql/migrations commits e453dc0..d8a7a17:'; git log --oneline e453dc0..d8a7a17 -- database/; echo '--- migrate.mjs location:'; git ls-files | grep -E 'migrate\.mjs$'
# [2] 2026-10-30T14:09:18-0500
cd infra/tcp-postgres && npm ci && node node_modules/@embedded-postgres/linux-x64/scripts/hydrate-symlinks.js && ls -l node_modules/@embedded-postgres/linux-x64/native/bin | head -30 && node_modules/@embedded-postgres/linux-x64/native/bin/postgres --version && node_modules/@embedded-postgres/linux-x64/native/bin/pg_ctl --version && echo '--- no server started from this worktree:' && ls data 2>/dev/null || echo 'infra/tcp-postgres/data absent (no cluster here)'
# [2] 2026-10-30T14:09:18-0500
npm run build -w @rideguard/domain -w @rideguard/api-client -w @rideguard/device-adapters -w @rideguard/ui && ls -d packages/{domain,api-client,device-adapters,ui}/dist
# [2] 2026-10-30T14:09:22-0500
npm run typecheck -w @rideguard/cloud-api
# [2] 2026-10-30T14:09:23-0500
npm run build -w @rideguard/cloud-api
# [2] 2026-10-30T14:09:23-0500
for b in pg_dump pg_restore psql; do echo "/usr/bin/$b: $(/usr/bin/$b --version)"; done; ls -l /usr/bin/pg_dump /usr/bin/pg_restore /usr/bin/psql; dpkg -l postgresql-client-18 | tail -1; node --version; npm --version
# [2] 2026-10-30T14:09:24-0500
npm run typecheck -w @rideguard/edge
# [2] 2026-10-30T14:09:25-0500
npm run build -w @rideguard/edge
# [2] 2026-10-30T14:09:27-0500
npm run typecheck -w @rideguard/rcc
# [2] 2026-10-30T14:09:30-0500
npm run build -w @rideguard/rcc
# [2] 2026-10-30T14:09:34-0500
npm run typecheck -w @rideguard/teacher-web
# [2] 2026-10-30T14:09:36-0500
npm run build -w @rideguard/teacher-web
# [2] 2026-10-30T14:09:44-0500
npm run typecheck -w @rideguard/parent-web
# [2] 2026-10-30T14:09:47-0500
npm run build -w @rideguard/parent-web
# [2] 2026-10-30T14:10:05-0500
npm run typecheck -w @rideguard/delegate-web
# [2] 2026-10-30T14:10:10-0500
npm run build -w @rideguard/delegate-web
